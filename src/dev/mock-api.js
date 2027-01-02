// A mock Vorjo API that runs on your own computer, for `vorjo-gear dev` and for your own tests.
//
// It answers the routes a Gear's token can call, using sample data kept in memory. It also checks
// the token and its permissions the same way the real API does, so a call your Gear isn't allowed
// to make fails here too. It isn't the real API, though: the answers are shaped the same, but the
// data is sample data and disappears when you stop it.
import http from "node:http";
import crypto from "node:crypto";
import { scopeFor, restAllowed, hasScope, Lists } from "../validate.generated.js";
import { SHOP, products, order, booking } from "./samples.js";

const send = (res, status, obj, headers = {}) => {
    res.writeHead(status, {
        "content-type": "application/json",
        ...headers,
    });
    res.end(JSON.stringify(obj));
};
const restErr = (res, status, code, message, h) =>
    send(
        res,
        status,
        {
            error: { code, message },
        },
        h,
    );
const page = (list, q) => {
    const limit = Math.min(100, Math.max(1, Number(q.get("limit")) || 50)),
        after = q.get("cursor") ? Buffer.from(q.get("cursor"), "base64url").toString() : null;
    const sorted = [...list].sort((a, b) => Number(b.id) - Number(a.id)),
        from = after ? sorted.filter((x) => Number(x.id) < Number(after)) : sorted;
    const data = from.slice(0, limit),
        more = from.length > limit;
    return {
        data,
        hasMore: more,
        nextCursor: more ? Buffer.from(String(data.at(-1).id)).toString("base64url") : null,
    };
};

/**
 * Start a mock Vorjo API.
 *
 * @param {object} options
 * @param {string} options.gearId The Gear it treats as installed.
 * @param {string[]} options.scopes The permissions that Gear has, as listed in your manifest.
 * @param {object} [options.settings] The owner's settings for your Gear. Your Gear reads them from
 *   GET /v1/admin/gear/settings.
 * @param {object} [options.lists] Your manifest's "lists" part, so column values are checked.
 * @param {Function} [options.onCall] Called after every request with { method, path, status }.
 * @param {Function} [options.onStockLow] Called when a stock change leaves a tracked variant with
 *   3 or fewer, so the simulator can send an inventory.low event.
 * @returns A running server: { url, apiBase, token, installId, shop, state, calls, stop() }.
 *   Call stop() when you're done.
 */
export const createMockVorjo = async ({
    gearId = "my-gear",
    scopes = [],
    settings = {},
    lists = {},
    port = 0,
    host = "127.0.0.1",
    onCall = () => {},
    onStockLow = () => {},
} = {}) => {
    const token = `vgt_dev_${crypto.randomBytes(18).toString("base64url")}`,
        installId = "1";
    const state = {
        products: products(),
        orders: [
            order(),
            order({
                paymentStatus: "pending",
            }),
        ],
        bookings: [booking()],
        blocks: [],
        settings: { ...settings },
        idem: new Map(),
        // Your columns' values: "product/903" → { columnId: value }
        lists: new Map(),
        lowStock: 3,
    };
    const calls = [];
    // What we return. createSimulator adds `payments` to it when the Gear takes payments.
    const mock = { payments: null };
    const variants = () =>
        state.products.flatMap((p) =>
            p.variants.map((v) => ({
                variantId: v.id,
                productId: p.id,
                product: p.title,
                variant: v.title,
                sku: v.sku,
                inventory: v.inventory,
                trackInventory: v.trackInventory,
                allowBackorder: v.allowBackorder,
                low: v.trackInventory && v.inventory <= state.lowStock,
                id: v.id,
            })),
        );
    const findVariant = (id) => {
        for (const p of state.products) {
            const v = p.variants.find((x) => x.id === String(id));
            if (v) return { p, v };
        }
        return null;
    };
    const change = (id, b) => {
        const f = findVariant(id);
        if (!f) return null;
        const prev = f.v.inventory;
        if (typeof b.set === "number") f.v.inventory = Math.max(0, Math.round(b.set));
        else f.v.inventory = prev + Math.round(Number(b.delta) || 0);
        f.v.trackInventory = true;
        if (f.v.inventory <= state.lowStock && prev > state.lowStock)
            setImmediate(() =>
                onStockLow({
                    variantId: f.v.id,
                    productId: f.p.id,
                    product: f.p.title,
                    variant: f.v.title,
                    sku: f.v.sku,
                    inventory: f.v.inventory,
                    threshold: state.lowStock,
                }),
            );
        return {
            variantId: f.v.id,
            productId: f.p.id,
            product: f.p.title,
            variant: f.v.title,
            sku: f.v.sku,
            inventory: f.v.inventory,
            trackInventory: true,
            allowBackorder: f.v.allowBackorder,
            low: f.v.inventory <= state.lowStock,
            previous: prev,
            delta: f.v.inventory - prev,
            reason: String(b.reason || ""),
        };
    };
    const server = http.createServer((req, res) => {
        let raw = "";
        req.setEncoding("utf8");
        req.on("data", (d) => {
            raw += d;
            if (raw.length > 65536) req.destroy();
        });
        req.on("end", async () => {
            const u = new URL(req.url, "http://x"),
                parts = u.pathname.split("/").filter(Boolean),
                M = req.method,
                q = u.searchParams;
            const done = (status) => {
                const c = { method: M, path: u.pathname + u.search, status };
                calls.push(c);
                onCall(c);
            };
            const reply = (status, obj, h) => {
                done(status);
                send(res, status, obj, h);
            };
            // ---- Payment Gears: your signed webhook, and the shop's pages a shopper comes back to.
            const payments = mock.payments;
            if (payments && M === "POST" && /^\/v1\/payments\/[^/]+\/webhook$/.test(u.pathname)) {
                const r = await payments.webhook(parts[2], req.headers, raw);
                return reply(r.code, r.body);
            }
            if (payments && M === "GET" && parts[0] === "checkout") {
                const s =
                    parts[1] === "return" ? await payments.comeBack(q.get("o"), q.get("t")) : null;
                const text = !parts[1]
                    ? "The shopper went back to the checkout without paying."
                    : s?.status === "paid"
                      ? `Order #${s.order} is paid.`
                      : `Order ${s ? `#${s.order} ` : ""}isn't paid: coming back never marks an order paid.`;
                res.writeHead(200, {
                    "content-type": "text/plain; charset=utf-8",
                });
                return res.end(`Test store. ${text} You can close this page.\n`);
            }
            const auth = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || ""))?.[1];
            let body = {};
            if (raw) {
                try {
                    body = JSON.parse(raw);
                } catch {
                    return reply(400, {
                        error: "Bad request",
                    });
                }
            }
            const rl = { "x-ratelimit-limit": "120", "x-ratelimit-remaining": "119" };
            if (parts[0] !== "v1")
                return reply(404, {
                    error: "Not found",
                });
            // ---- Admin API routes
            if (parts[1] === "admin") {
                if (auth !== token)
                    return reply(401, {
                        error: "This access token isn't valid (the Gear was removed, or the token was revoked).",
                    });
                const p = parts.slice(2);
                if (p[0] === "shop" && p.length === 1 && M === "GET")
                    return reply(
                        200,
                        {
                            shop: SHOP,
                            gear: { id: gearId, installId, mode: "dev" },
                            scopes,
                        },
                        rl,
                    );
                if (p[0] === "gear" && p[1] === "settings" && M === "GET")
                    return reply(
                        200,
                        {
                            settings: state.settings,
                        },
                        rl,
                    );
                const need = scopeFor(p, M);
                if (!need)
                    return reply(404, {
                        error: "This address isn't open to Gears.",
                    });
                if (!hasScope(scopes, need))
                    return reply(403, {
                        error: `This needs the ${need} permission, which this Gear wasn't given.`,
                    });
                const [, x, id, act] = p;
                if (x === "products" && M === "GET") {
                    if (id) {
                        const pr = state.products.find((y) => y.id === id);
                        return pr
                            ? reply(
                                  200,
                                  {
                                      product: pr,
                                  },
                                  rl,
                              )
                            : reply(404, {
                                  error: "Product not found.",
                              });
                    }
                    return reply(
                        200,
                        {
                            products: state.products,
                        },
                        rl,
                    );
                }
                if (x === "inventory" && M === "GET")
                    return reply(
                        200,
                        {
                            items: variants().map((v) => ({
                                variantId: v.variantId,
                                productId: v.productId,
                                productTitle: v.product,
                                variantTitle: v.variant,
                                sku: v.sku,
                                image: "",
                                inventory: v.inventory,
                                trackInventory: v.trackInventory,
                                allowBackorder: v.allowBackorder,
                            })),
                        },
                        rl,
                    );
                if (x === "inventory" && id && M === "POST") {
                    const r = change(id, body);
                    return r
                        ? reply(
                              200,
                              {
                                  inventory: r.inventory,
                              },
                              rl,
                          )
                        : reply(404, {
                              error: "Variant not found.",
                          });
                }
                if (x === "collections" && M === "GET")
                    return reply(
                        200,
                        {
                            collections: [],
                        },
                        rl,
                    );
                if (x === "orders" && M === "GET") {
                    if (id) {
                        const o = state.orders.find((y) => y.id === id);
                        return o
                            ? reply(
                                  200,
                                  {
                                      order: o,
                                  },
                                  rl,
                              )
                            : reply(404, {
                                  error: "Order not found.",
                              });
                    }
                    return reply(
                        200,
                        {
                            orders: state.orders,
                        },
                        rl,
                    );
                }
                if (x === "orders" && id && M === "POST") {
                    const o = state.orders.find((y) => y.id === id);
                    if (!o)
                        return reply(404, {
                            error: "Order not found.",
                        });
                    if (act === "note") o.internalNote = String(body.text || "");
                    if (act === "fulfill") {
                        o.fulfillmentStatus = "fulfilled";
                        o.fulfillments.push({
                            id: `f${o.fulfillments.length + 1}`,
                            lines: [],
                            carrier: body.carrier || "",
                            trackingNumber: body.trackingNumber || "",
                            trackingUrl: body.trackingUrl || "",
                            status: "shipped",
                            createdAt: new Date().toISOString(),
                        });
                    }
                    return reply(
                        200,
                        {
                            order: o,
                        },
                        rl,
                    );
                }
                if (x === "customers" && M === "GET")
                    return reply(
                        200,
                        {
                            customers: [
                                {
                                    email: "ana@example.com",
                                    name: "Ana Silva",
                                    phone: "",
                                    orders: state.orders.length,
                                    spent: 82,
                                    firstOrderAt: state.orders[0].createdAt,
                                    lastOrderAt: state.orders[0].createdAt,
                                    lastAddress: null,
                                },
                            ],
                        },
                        rl,
                    );
                if (x === "stats" && M === "GET")
                    return reply(
                        200,
                        {
                            series: [],
                            totals: {
                                sales: 82,
                                orders: state.orders.length,
                                aov: 41,
                                customers: 1,
                                returning: 0,
                                refunded: 0,
                            },
                            top: [],
                            lowStock: variants().filter((v) => v.low),
                            pending: { toFulfill: 1, awaitingPayment: 1 },
                        },
                        rl,
                    );
                return reply(
                    200,
                    {
                        ok: true,
                        note: "The local simulator doesn't keep this kind of data. The real API does.",
                    },
                    rl,
                );
            }
            // ---- REST API routes
            if (parts[1] === "sites" && parts[2]) {
                if (auth !== token)
                    return (
                        restErr(
                            res,
                            401,
                            "invalid_token",
                            "This access token isn't valid. The app may have been removed, or the token replaced.",
                        ),
                        done(401)
                    );
                if (parts[2] !== "me" && parts[2] !== SHOP.slug && parts[2] !== SHOP.id)
                    return (
                        restErr(
                            res,
                            403,
                            "wrong_site",
                            "This access token belongs to another site. Use the site it was made for.",
                        ),
                        done(403)
                    );
                const p = parts.slice(3),
                    [r, id, act] = p;
                const NEED = {
                    orders: "orders",
                    products: "products",
                    bookings: "bookings",
                    contacts: "contacts",
                    inventory: "inventory",
                    availability: "availability",
                }[r];
                if (r === "me" && M === "GET")
                    return reply(
                        200,
                        {
                            site: { id: SHOP.id, slug: SHOP.slug, name: SHOP.name },
                            key: { id: `app${installId}`, name: gearId, scopes, rateLimit: 120 },
                        },
                        rl,
                    );
                if (r === "lists" && act === "values") {
                    const need = Lists.LIST_PLACES[id]?.need,
                        cols = lists[id]?.columns || [],
                        stop = (status, code, message) => (
                            restErr(res, status, code, message, rl),
                            done(status)
                        );
                    if (!need) return stop(404, "not_found", "There's no such list.");
                    if (!hasScope(scopes, need))
                        return stop(
                            403,
                            "insufficient_scope",
                            `This needs the ${need} permission.`,
                        );
                    if (!cols.length)
                        return stop(
                            404,
                            "no_columns",
                            `Your manifest has no columns for the list "${id}".`,
                        );
                    const at = (x) => `${id}/${x}`;
                    if (M === "GET") {
                        const want = q.get("ids")?.split(",");
                        const data = [...state.lists]
                            .filter(([k]) => k.startsWith(at("")))
                            .map(([k, values]) => ({ id: k.slice(at("").length), values }))
                            .filter((x) => !want || want.includes(x.id));
                        return reply(200, { data, hasMore: false, nextCursor: null }, rl);
                    }
                    if (M === "DELETE") {
                        const keys = body.all
                            ? [...state.lists.keys()].filter((k) => k.startsWith(at("")))
                            : (body.ids || []).map((x) => at(x));
                        const deleted = keys.filter((k) => state.lists.delete(k)).length;
                        return reply(200, { deleted }, rl);
                    }
                    if (M === "PUT") {
                        if (!Array.isArray(body.items) || !body.items.length)
                            return stop(
                                400,
                                "invalid_request",
                                "Send items: a list of { id, values }.",
                            );
                        if (body.items.length > 500)
                            return stop(400, "too_many_items", "Send up to 500 items at a time.");
                        const failed = [];
                        let saved = 0;
                        for (const it of body.items) {
                            const values = { ...state.lists.get(at(it.id)) };
                            let bad = false;
                            for (const [k, v] of Object.entries(it.values || {})) {
                                const col = cols.find((c) => c.id === k),
                                    c = col
                                        ? Lists.cleanValue(col, v)
                                        : { error: "no such column" };
                                if (c.error) {
                                    failed.push({ id: String(it.id), column: k, why: c.error });
                                    bad = true;
                                } else if (c.value === null) delete values[k];
                                else values[k] = c.value;
                            }
                            if (bad) continue;
                            state.lists.set(at(it.id), values);
                            saved++;
                        }
                        return reply(200, { saved, failed }, rl);
                    }
                }
                if (!NEED)
                    return (
                        restErr(
                            res,
                            404,
                            "not_found",
                            "There's no such endpoint. See the REST API docs.",
                        ),
                        done(404)
                    );
                const lvl = M === "GET" ? "read" : "write";
                if (!restAllowed(scopes, `${NEED}:${lvl}`))
                    return (
                        restErr(
                            res,
                            403,
                            "insufficient_scope",
                            `This app can't do that: it needs ${NEED}:${lvl}. Add it to the app's scopes; the owner accepts it once.`,
                        ),
                        done(403)
                    );
                if (M === "POST") {
                    // Like the real API, answer a repeated Idempotency-Key with the same result.
                    // The real one remembers for 24 hours, and here it lasts while dev is running.
                    const k = req.headers["idempotency-key"];
                    if (r === "inventory" && act === "adjust" && !k)
                        return (
                            restErr(
                                res,
                                400,
                                "idempotency_key_required",
                                "Send an Idempotency-Key header (any unique text, like a UUID) so a retry never counts twice.",
                            ),
                            done(400)
                        );
                    if (k) {
                        const was = state.idem.get(k),
                            hash = `${M} ${p.join("/")} ${raw}`;
                        if (was) {
                            if (was.hash !== hash)
                                return (
                                    restErr(
                                        res,
                                        409,
                                        "idempotency_conflict",
                                        "This Idempotency-Key was already used for a different request.",
                                    ),
                                    done(409)
                                );
                            return reply(was.status, was.body, {
                                ...rl,
                                "idempotent-replayed": "true",
                            });
                        }
                        res.idem = (status, obj) =>
                            state.idem.set(k, {
                                hash,
                                status,
                                body: obj,
                            });
                    }
                }
                const ok = (status, obj) => {
                    res.idem?.(status, obj);
                    reply(status, obj, rl);
                };
                if (r === "orders") {
                    if (M === "GET")
                        return id
                            ? ok(200, state.orders.find((o) => o.id === id) || {})
                            : ok(200, page(state.orders, q));
                    if (act === "fulfillments") {
                        const o = state.orders.find((y) => y.id === id);
                        if (!o)
                            return (
                                restErr(
                                    res,
                                    404,
                                    "not_found",
                                    "No order with that id on this site.",
                                ),
                                done(404)
                            );
                        o.fulfillmentStatus = "fulfilled";
                        return ok(201, o);
                    }
                }
                if (r === "products") {
                    if (M === "GET")
                        return id
                            ? ok(200, state.products.find((x) => x.id === id) || {})
                            : ok(200, page(state.products, q));
                    if (M === "POST") {
                        const pr = {
                            id: String(905 + state.products.length),
                            status: "draft",
                            variants: [],
                            ...body,
                        };
                        state.products.push(pr);
                        return ok(201, pr);
                    }
                }
                if (r === "inventory") {
                    if (M === "GET" && !id) {
                        let list = variants();
                        if (q.get("sku")) list = list.filter((v) => v.sku === q.get("sku"));
                        if (q.get("low") === "1") list = list.filter((v) => v.low);
                        return ok(200, {
                            ...page(list, q),
                            lowStock: state.lowStock,
                        });
                    }
                    if (M === "GET") {
                        const v = variants().find((x) => x.variantId === id);
                        return v
                            ? ok(200, v)
                            : (restErr(
                                  res,
                                  404,
                                  "not_found",
                                  "No variant with that id on this site.",
                              ),
                              done(404));
                    }
                    if (M === "POST" && act === "adjust") {
                        if (typeof body.reason !== "string" || !body.reason.trim())
                            return (
                                restErr(
                                    res,
                                    400,
                                    "invalid_request",
                                    "Say why the stock changes (reason).",
                                ),
                                done(400)
                            );
                        const r2 = change(id, body);
                        return r2
                            ? ok(200, r2)
                            : (restErr(
                                  res,
                                  404,
                                  "not_found",
                                  "No variant with that id on this site.",
                              ),
                              done(404));
                    }
                }
                if (r === "bookings") {
                    if (M === "GET")
                        return id
                            ? ok(200, state.bookings.find((b) => b.id === id) || {})
                            : ok(200, page(state.bookings, q));
                    if (act === "cancel") {
                        const b = state.bookings.find((x) => x.id === id);
                        if (!b)
                            return (
                                restErr(res, 404, "not_found", "No booking with that id."),
                                done(404)
                            );
                        b.status = "cancelled";
                        return ok(200, b);
                    }
                    if (M === "POST") {
                        const b = booking({
                            id: String(813 + state.bookings.length),
                            ...body,
                        });
                        state.bookings.push(b);
                        return ok(201, b);
                    }
                }
                if (r === "contacts" && M === "GET")
                    return ok(
                        200,
                        page(
                            [
                                {
                                    id: "1",
                                    name: "Ana Silva",
                                    email: "ana@example.com",
                                    phone: "",
                                    company: "",
                                    tags: ["Customer"],
                                    createdAt: new Date().toISOString(),
                                },
                            ],
                            q,
                        ),
                    );
                if (r === "availability") {
                    if (M === "GET")
                        return ok(200, {
                            data: state.blocks,
                            timezone: "UTC",
                        });
                    if (M === "POST") {
                        const b = {
                            id: String(state.blocks.length + 1),
                            allDay: !body.start,
                            staff: null,
                            createdBy: gearId,
                            mine: true,
                            ...body,
                        };
                        state.blocks.push(b);
                        return ok(201, {
                            ...b,
                            conflicts: [],
                        });
                    }
                    if (M === "DELETE") {
                        state.blocks = state.blocks.filter((b) => b.id !== id);
                        return ok(200, {
                            id,
                            deleted: true,
                        });
                    }
                }
                return (
                    restErr(res, 405, "method_not_allowed", `${M} isn't supported here.`),
                    done(405)
                );
            }
            if (parts[1] === "oauth")
                return reply(400, {
                    error: "invalid_request",
                    error_description:
                        "The local simulator doesn't do OAuth. Test OAuth on your own Vorjo site.",
                });
            return reply(404, {
                error: "Not found",
            });
        });
    });
    await new Promise((r, j) => {
        server.once("error", j);
        server.listen(port, host, r);
    });
    const url = `http://${host}:${server.address().port}`;
    Object.assign(mock, {
        url,
        apiBase: `${url}/v1/admin`,
        token,
        installId,
        shop: SHOP,
        state,
        calls,
        stop: () =>
            new Promise((r) => {
                server.closeAllConnections?.();
                server.close(() => r());
            }),
    });
    return mock;
};
