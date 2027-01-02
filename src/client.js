// The API client for one site's access token (it starts with "vgt_").
//
// It talks to two APIs, and you rarely need to think about which:
//   - The admin API (/v1/admin/...) manages the site: products, orders, stock, blog posts
//     and so on.
//   - The REST API (/v1/sites/<site>/...) is the paged, cursor-based API that is also open to
//     site API keys.
// Your Gear's permissions (scopes) decide which calls a token may make. A call outside them
// fails with a clear "insufficient_scope" error.
//
// Retries are built in, and they're careful:
//   - A "429 Too Many Requests" is always retried after the wait Vorjo asks for, because
//     nothing was done.
//   - Network errors and 5xx answers are retried only when doing the request twice is harmless:
//     GET, PUT, DELETE, or a REST POST that carries an Idempotency-Key. The client adds that
//     key to REST POSTs for you.
import crypto from "node:crypto";
import { inspect } from "node:util";
import { hint } from "./util.js";
import { LIST_LIMITS } from "./rules.generated.js";

export const API_BASE = "https://api.vorjo.com";

export class VorjoError extends Error {
    constructor({ status, code, message, body = null, retryAfter = null, method, path }) {
        super(message);
        this.name = "VorjoError";
        this.status = status;
        this.code = code;
        this.body = body;
        this.retryAfter = retryAfter;
        this.method = method;
        this.path = path;
    }
}
const CODE_OF = {
    400: "invalid_request",
    401: "invalid_token",
    403: "insufficient_scope",
    404: "not_found",
    405: "method_not_allowed",
    409: "conflict",
    413: "too_large",
    422: "invalid_request",
    429: "rate_limited",
};
// Vorjo's APIs report errors in three slightly different shapes (REST, admin and OAuth).
// This turns any of them into one VorjoError, so your code only has to handle one.
const errorOf = (status, body, method, path, retryAfter) => {
    const e = body?.error,
        rest = e && typeof e === "object" ? e : null;
    const code =
        rest?.code ||
        (typeof e === "string" && /^[a-z_]+$/.test(e) ? e : null) ||
        CODE_OF[status] ||
        (status >= 500 ? "server_error" : "error");
    const message =
        rest?.message ||
        body?.error_description ||
        (typeof e === "string" ? e : "") ||
        `Vorjo answered ${status} to ${method} ${path}.`;
    return new VorjoError({
        status,
        code,
        message,
        body,
        retryAfter,
        method,
        path,
    });
};
const SAFE = new Set(["GET", "HEAD", "PUT", "DELETE"]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const qs = (query) => {
    if (!query) return "";
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(query))
        if (v !== undefined && v !== null && v !== "")
            p.set(k, v instanceof Date ? v.toISOString() : String(v));
    const s = p.toString();
    return s ? `?${s}` : "";
};
const seg = (v) => encodeURIComponent(String(v));

export class VorjoClient {
    #token;
    /**
     * Create a client for one site.
     *
     * @param {object} options
     * @param {string} options.token The site's access token (vgt_...). You get it from the install
     *   notice, the Developer dashboard or OAuth. Keep it in your database, never in your code.
     * @param {string} [options.apiBase] Where Vorjo's API lives. The install notice tells you; the
     *   local simulator uses its own address. Defaults to https://api.vorjo.com.
     * @param {string} [options.site] The site's address name for the REST API. Defaults to "me",
     *   which means "the site this token belongs to".
     * @param {number} [options.retries] How many times to try again after a failure. Default 3.
     * @param {number} [options.maxRetryWait] The longest "Retry-After" wait we'll accept, in
     * seconds.
     *   Default 60.
     * @param {number} [options.timeout] How long to wait for each try, in milliseconds. Default
     * 30000.
     * @param {typeof fetch} [options.fetch] Your own fetch, handy for tests and proxies.
     *
     * @example
     * const client = new VorjoClient({ token: process.env.VORJO_TOKEN });
     * const orders = await client.orders.list({ status: "open" });
     */
    constructor({
        token,
        apiBase = API_BASE,
        site = "me",
        retries = 3,
        maxRetryWait = 60,
        timeout = 30000,
        fetch = globalThis.fetch,
        userAgent = "vorjo-gear-sdk/0.2",
    } = {}) {
        if (!token || typeof token !== "string")
            throw new TypeError(
                "Give the site's access token (vgt_…). Keep it in your database or an environment variable, never in your code.",
            );
        this.#token = token;
        this.apiBase = String(apiBase)
            .replace(/\/+$/, "")
            .replace(/\/v1\/(admin|sites\/[^/]+)$/, "");
        this.site = site;
        this.retries = retries;
        this.maxRetryWait = maxRetryWait;
        this.timeout = timeout;
        this.fetch = fetch;
        this.userAgent = userAgent;
        // After every call we remember what Vorjo said about your rate limit, so you can slow
        // down before you hit it: { limit, remaining }.
        // (The limit is per Gear, per site, per minute.)
        this.rateLimit = { limit: null, remaining: null };
        const a = (m, r, o) => this.adminRequest(m, r, o),
            R = (m, r, o) => this.restRequest(m, r, o);
        // ---- The admin API. The shape of every answer is described at
        // ---- https://vorjo.com/developers/commerce-api
        this.products = {
            list: async (q = {}) => (await a("GET", `store/products${qs(q)}`)).products,
            get: async (id) => (await a("GET", `store/products/${seg(id)}`)).product,
            create: async (p) =>
                (
                    await a("POST", "store/products", {
                        body: p,
                    })
                ).product,
            update: async (id, p) =>
                (
                    await a("PUT", `store/products/${seg(id)}`, {
                        body: p,
                    })
                ).product,
            remove: (id) => a("DELETE", `store/products/${seg(id)}`),
        };
        this.collections = {
            list: async () => (await a("GET", "store/collections")).collections,
            create: async (c) =>
                (
                    await a("POST", "store/collections", {
                        body: c,
                    })
                ).collection,
            update: async (id, c) =>
                (
                    await a("PUT", `store/collections/${seg(id)}`, {
                        body: c,
                    })
                ).collection,
            remove: (id) => a("DELETE", `store/collections/${seg(id)}`),
        };
        this.inventory = {
            /**
             * List the stock level of every product variant (variantId, sku, inventory and more).
             */
            list: async (q = {}) => (await a("GET", `store/inventory${qs(q)}`)).items,
            /**
             * Set stock to a number with { set }, or add and remove with { delta }. Always give a
             * reason.
             * Careful: repeating this call changes stock twice. For sales, use
             * rest.inventory.adjust instead, because it is safe to retry.
             */
            set: (variantId, change) =>
                a("POST", `store/inventory/${seg(variantId)}`, {
                    body: change,
                }),
        };
        this.orders = {
            list: async (q = {}) => (await a("GET", `store/orders${qs(q)}`)).orders,
            get: async (id) => (await a("GET", `store/orders/${seg(id)}`)).order,
            /**
             * Mark an order as sent. You can pass the lines, carrier, trackingNumber, trackingUrl
             * and whether to notify the customer. With no options, everything is marked as sent.
             */
            fulfill: async (id, f = {}) =>
                (
                    await a("POST", `store/orders/${seg(id)}/fulfill`, {
                        body: f,
                    })
                ).order,
            addNote: async (id, text) =>
                (
                    await a("POST", `store/orders/${seg(id)}/note`, {
                        body: { text },
                    })
                ).order,
            markDelivered: async (id, fulfillmentId) =>
                (
                    await a(
                        "POST",
                        `store/orders/${seg(id)}/fulfillments/${seg(fulfillmentId)}/delivered`,
                        {
                            body: {},
                        },
                    )
                ).order,
        };
        this.customers = {
            list: async (q = {}) => (await a("GET", `store/customers${qs(q)}`)).customers,
            get: (email) => a("GET", `store/customers/${seg(email)}`),
        };
        this.sales = {
            list: async () => (await a("GET", "store/sales")).sales,
            get: async (id) => (await a("GET", `store/sales/${seg(id)}`)).sale,
            create: async (s) =>
                (
                    await a("POST", "store/sales", {
                        body: s,
                    })
                ).sale,
            update: async (id, s) =>
                (
                    await a("PUT", `store/sales/${seg(id)}`, {
                        body: s,
                    })
                ).sale,
            remove: (id) => a("DELETE", `store/sales/${seg(id)}`),
        };
        this.content = {
            list: (collection, q = {}) => a("GET", `content/${seg(collection)}${qs(q)}`),
            create: (collection, item) =>
                a("POST", `content/${seg(collection)}`, {
                    body: item,
                }),
            update: (collection, id, patch) =>
                a("PATCH", `content/${seg(collection)}/${seg(id)}`, {
                    body: patch,
                }),
            remove: (collection, id) => a("DELETE", `content/${seg(collection)}/${seg(id)}`),
        };
        this.blog = {
            posts: {
                list: async (q = {}) => (await a("GET", `blog/posts${qs(q)}`)).posts,
                get: async (id) => (await a("GET", `blog/posts/${seg(id)}`)).post,
                create: async (p) =>
                    (
                        await a("POST", "blog/posts", {
                            body: p,
                        })
                    ).post,
                update: async (id, p) =>
                    (
                        await a("PUT", `blog/posts/${seg(id)}`, {
                            body: p,
                        })
                    ).post,
                remove: (id) => a("DELETE", `blog/posts/${seg(id)}`),
            },
            categories: { list: async () => (await a("GET", "blog/categories")).categories },
        };
        // ---- The REST API: lists come in pages, and POSTs accept an Idempotency-Key.
        // ---- See https://vorjo.com/developers/rest-api
        const lists = (name) => ({
            list: (q = {}) => R("GET", `${name}${qs(listQuery(q))}`),
            get: (id) => R("GET", `${name}/${seg(id)}`),
            all: (q = {}) => this.paginate(name, q),
        });
        this.rest = {
            me: () => R("GET", "me"),
            orders: {
                ...lists("orders"),
                /** Mark an order as sent. Needs the write_orders permission. */
                fulfill: (id, f = {}, o = {}) =>
                    R("POST", `orders/${seg(id)}/fulfillments`, {
                        body: f,
                        ...o,
                    }),
            },
            products: {
                ...lists("products"),
                /** Create a product. It always starts as a draft. Needs write_products. */
                create: (p, o = {}) =>
                    R("POST", "products", {
                        body: p,
                        ...o,
                    }),
                /** The product's downloads: { productId, digital, files, maxFileBytes, maxFiles }. */
                files: (id) => R("GET", `products/${seg(id)}/files`),
                /** Attach a file from its https address: { url, name }. Vorjo copies it. */
                addFile: (id, f, o = {}) =>
                    R("POST", `products/${seg(id)}/files`, {
                        body: f,
                        ...o,
                    }),
                removeFile: (id, fileId) => R("DELETE", `products/${seg(id)}/files/${seg(fileId)}`),
                /** Make it a download, or change how: { enabled, downloadLimit, expiryDays }. */
                setDigital: (id, d) =>
                    R("PATCH", `products/${seg(id)}/digital`, {
                        body: d,
                    }),
            },
            bookings: {
                ...lists("bookings"),
                create: (b, o = {}) =>
                    R("POST", "bookings", {
                        body: b,
                        ...o,
                    }),
                cancel: (id, { notify } = {}, o = {}) =>
                    R("POST", `bookings/${seg(id)}/cancel`, {
                        body: notify === undefined ? {} : { notify },
                        ...o,
                    }),
            },
            contacts: lists("contacts"),
            /**
             * Your own columns in the Admin Panel's lists (the "lists" part of your manifest).
             * place: "product", "order", "customer", "collection" or "post".
             */
            lists: {
                get: (place, { ids, ...q } = {}) =>
                    R("GET", `lists/${seg(place)}/values${qs({ ...q, ids: ids?.join(",") })}`),
                /**
                 * Write values, for as many items as you like: we send them 500 at a time.
                 * Items that couldn't be saved come back in `failed`, each with the reason.
                 */
                set: async (place, items) => {
                    const out = { saved: 0, failed: [] };
                    for (let i = 0; i < items.length; i += LIST_LIMITS.items) {
                        const r = await R("PUT", `lists/${seg(place)}/values`, {
                            body: { items: items.slice(i, i + LIST_LIMITS.items) },
                        });
                        out.saved += r.saved;
                        out.failed.push(...r.failed);
                    }
                    return out;
                },
                /** Remove your values: a list of item ids, or "all" for the whole list. */
                delete: async (place, ids) => {
                    if (ids === "all")
                        return R("DELETE", `lists/${seg(place)}/values`, { body: { all: true } });
                    const out = { deleted: 0 };
                    for (let i = 0; i < ids.length; i += LIST_LIMITS.items)
                        out.deleted += (
                            await R("DELETE", `lists/${seg(place)}/values`, {
                                body: { ids: ids.slice(i, i + LIST_LIMITS.items) },
                            })
                        ).deleted;
                    return out;
                },
            },
            inventory: {
                ...lists("inventory"),
                /**
                 * Change stock with { delta: -1, reason } or set it with { set: 24, reason }.
                 * Pass your own idempotencyKey for each sale line. Then a retry, even one after
                 * a restart, is counted once.
                 */
                adjust: (variantId, change, o = {}) =>
                    R("POST", `inventory/${seg(variantId)}/adjust`, {
                        body: change,
                        ...o,
                    }),
            },
            availability: {
                list: () => R("GET", "availability"),
                block: (b, o = {}) =>
                    R("POST", "availability", {
                        body: b,
                        ...o,
                    }),
                unblock: (id) => R("DELETE", `availability/${seg(id)}`),
            },
            /** Make any REST call yourself, for example request("GET", "inventory?low=1"). */
            request: R,
        };
    }

    /**
     * Ask which site this token belongs to, which Gear it is, and which permissions it has.
     *
     * @returns {Promise<{ shop: object, gear: object, scopes: string[] }>}
     */
    shop() {
        return this.adminRequest("GET", "shop");
    }
    /** Get the settings the site owner saved for your Gear, including secret fields. */
    async settings() {
        return (await this.adminRequest("GET", "gear/settings")).settings;
    }
    /** Get sales figures for the last few days, e.g. stats({ days: 7 }). Needs read_analytics. */
    stats(q = {}) {
        return this.adminRequest("GET", `store/stats${qs(q)}`);
    }
    /** Get the site's visit and traffic numbers. Needs read_analytics. */
    analytics(q = {}) {
        return this.adminRequest("GET", `analytics${qs(q)}`);
    }

    /**
     * Call any admin API route, for example adminRequest("GET", "store/orders").
     * Most of the time the shortcuts above (client.orders.list() and friends) are nicer.
     */
    adminRequest(method, route, opts = {}) {
        return this.request(method, `/v1/admin/${String(route).replace(/^\/+/, "")}`, {
            ...opts,
            idempotencyKey: false,
        });
    }
    /**
     * Call any REST API route, for example restRequest("GET", "inventory?low=1").
     *
     * We add an Idempotency-Key to every POST, so a retry can never create or charge twice.
     * Pass { idempotencyKey: false } to turn that off, or your own key to control it.
     */
    restRequest(method, route, opts = {}) {
        return this.request(
            method,
            `/v1/sites/${seg(opts.site || this.site)}/${String(route).replace(/^\/+/, "")}`,
            opts,
        );
    }
    /**
     * Go through every item of a REST list, fetching the next page whenever it's needed.
     *
     * @example
     * for await (const order of client.paginate("orders", { status: "open" })) {
     *     console.log(order.name);
     * }
     */
    async *paginate(resource, q = {}) {
        let cursor = q.cursor;
        for (;;) {
            const page = await this.restRequest(
                "GET",
                `${resource}${qs(
                    listQuery({
                        ...q,
                        cursor,
                    }),
                )}`,
            );
            for (const item of page.data || []) yield item;
            if (!page.hasMore || !page.nextCursor) return;
            cursor = page.nextCursor;
        }
    }

    /**
     * Make any call to Vorjo and get the answer back as parsed JSON.
     * This is what every other method uses underneath: it adds your token, handles retries and
     * rate limits, and throws a VorjoError when something goes wrong.
     *
     * @example
     * const info = await client.request("GET", "/v1/admin/shop");
     */
    async request(
        method,
        path,
        { query, body, idempotencyKey, retries = this.retries, headers = {} } = {},
    ) {
        method = String(method).toUpperCase();
        const url = `${this.apiBase}${path}${qs(query)}`,
            key =
                idempotencyKey === false
                    ? null
                    : idempotencyKey ||
                      (method === "POST" && path.startsWith("/v1/sites/")
                          ? crypto.randomUUID()
                          : null);
        const safe = SAFE.has(method) || !!key,
            h = {
                accept: "application/json",
                "user-agent": this.userAgent,
                ...headers,
                authorization: `Bearer ${this.#token}`,
            };
        if (body !== undefined) h["content-type"] = "application/json";
        if (key) h["idempotency-key"] = String(key);
        for (let attempt = 0; ; attempt++) {
            let res;
            try {
                res = await this.fetch(url, {
                    method,
                    headers: h,
                    body: body === undefined ? undefined : JSON.stringify(body),
                    signal: AbortSignal.timeout(this.timeout),
                    redirect: "error",
                });
            } catch (e) {
                if (safe && attempt < retries) {
                    await wait(backoff(attempt));
                    continue;
                }
                throw new VorjoError({
                    status: 0,
                    code: "network_error",
                    message: `Couldn't reach Vorjo (${method} ${path}): ${e?.cause?.code || e?.name === "TimeoutError" ? "no answer in time" : e?.message || e}.${safe ? "" : " It wasn't retried, because it may have gone through: check before trying again."}`,
                    method,
                    path,
                });
            }
            const lim = res.headers.get("x-ratelimit-limit"),
                rem = res.headers.get("x-ratelimit-remaining");
            if (lim != null)
                this.rateLimit = {
                    limit: Number(lim),
                    remaining: rem == null ? null : Number(rem),
                };
            const text = await res.text();
            let json = null;
            try {
                json = text ? JSON.parse(text) : null;
            } catch {
                json = null;
            }
            if (res.ok) return json ?? {};
            const ra = Number(res.headers.get("retry-after")),
                retryAfter = Number.isFinite(ra) && ra >= 0 ? ra : null;
            const err = errorOf(res.status, json, method, path, retryAfter);
            if (attempt < retries) {
                if (res.status === 429 && (retryAfter ?? 1) <= this.maxRetryWait) {
                    await wait((retryAfter ?? 1) * 1000 + Math.random() * 250);
                    continue;
                } // Nothing was done on Vorjo's side, so waiting and retrying is always safe.
                if (res.status === 409 && err.code === "idempotency_in_progress") {
                    await wait(1000);
                    continue;
                }
                if (safe && [500, 502, 503, 504].includes(res.status)) {
                    await wait(backoff(attempt));
                    continue;
                }
            }
            throw err;
        }
    }
    toJSON() {
        return { apiBase: this.apiBase, site: this.site, token: hint(this.#token) };
    }
    toString() {
        return `VorjoClient(${this.apiBase}, token ${hint(this.#token)})`;
    }
    [inspect.custom]() {
        return this.toString();
    }
}
// The REST API calls this "updated_since"; we also accept the friendlier camelCase "updatedSince".
const listQuery = ({ updatedSince, updated_since, ...q } = {}) => ({
    ...q,
    updated_since: updatedSince ?? updated_since,
});
const backoff = (n) => Math.min(8000, 500 * 2 ** n) * (0.75 + Math.random() * 0.5);
