// The security parts, written before the code: webhook signatures, signed links, admin page sessions, one shop's token never
// used for another shop, and tokens never logged. Run: cd sdk && npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
    verifyWebhook,
    isValidWebhook,
    signWebhook,
    WebhookError,
    verifyLink,
    signLink,
    verifySession,
    signSession,
    createGear,
    MemoryTokenStore,
    VorjoClient,
} from "../src/index.js";

const SECRET = "vgs_test_secret_aaaaaaaaaaaaaaaaaaaaaa",
    OTHER = "vgs_someone_else_bbbbbbbbbbbbbbbbbbbbbb";
const now = () => Math.floor(Date.now() / 1000);
const body = (
    event = "order.paid",
    shop = {
        id: "s1",
        slug: "linen-and-loom",
        name: "Linen & Loom",
        url: "https://linen-and-loom.example.com",
    },
    data = { id: "1042", total: 29 },
) =>
    JSON.stringify({
        id: crypto.randomUUID(),
        event,
        createdAt: new Date().toISOString(),
        gear: { id: "my-gear" },
        shop,
        data,
    });
/** the headers Vorjo sends, signed the way Vorjo signs them */
const sent = (
    raw,
    {
        secret = SECRET,
        ts = now(),
        event = JSON.parse(raw).event,
        delivery = JSON.parse(raw).id,
    } = {},
) => ({
    "x-vorjo-event": event,
    "x-vorjo-delivery": delivery,
    "x-vorjo-timestamp": String(ts),
    "x-vorjo-signature": `v1=${crypto.createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex")}`,
    "x-vorjo-gear": "my-gear",
    "x-vorjo-shop": "linen-and-loom",
});
const code = (fn, want) => {
    try {
        fn();
    } catch (e) {
        assert.ok(e instanceof WebhookError || e.code, `not our error: ${e}`);
        assert.equal(e.code, want, e.message);
        return;
    }
    assert.fail(`expected ${want}`);
};

/*
 * Webhooks
 */
test("after a Rotate: a server with the old secret checks X-Vorjo-Signature-Old", () => {
    const raw = body(),
        ts = Math.floor(Date.now() / 1000),
        OLD = "vgs_old_secret_for_tests";
    const h = {
        ...signWebhook(SECRET, raw, ts),
        "x-vorjo-signature-old": signWebhook(OLD, raw, ts)["x-vorjo-signature"],
    };
    assert.equal(
        verifyWebhook({
            body: raw,
            headers: h,
            secret: OLD,
        }).event,
        "order.paid",
    );
    assert.equal(
        verifyWebhook({
            body: raw,
            headers: h,
            secret: SECRET,
        }).event,
        "order.paid",
    );
    assert.throws(
        () =>
            verifyWebhook({
                body: raw,
                headers: h,
                secret: "vgs_someone_else",
            }),
        (e) => e.code === "bad_signature",
    );
});

test("webhook: a correct signature passes and gives the event", () => {
    const raw = body(),
        ev = verifyWebhook({
            body: raw,
            headers: sent(raw),
            secret: SECRET,
        });
    assert.equal(ev.event, "order.paid");
    assert.equal(ev.shop.slug, "linen-and-loom");
    assert.equal(ev.data.id, "1042");
    assert.equal(
        verifyWebhook({
            body: Buffer.from(raw),
            headers: sent(raw),
            secret: SECRET,
        }).event,
        "order.paid",
        "a Buffer works too",
    );
    assert.equal(
        verifyWebhook({
            body: raw,
            headers: new Headers(sent(raw)),
            secret: SECRET,
        }).event,
        "order.paid",
        "a Headers object works too",
    );
    const upper = Object.fromEntries(
        Object.entries(sent(raw)).map(([k, v]) => [
            k.replace(/(^|-)([a-z])/g, (m) => m.toUpperCase()),
            v,
        ]),
    );
    assert.equal(
        verifyWebhook({
            body: raw,
            headers: upper,
            secret: SECRET,
        }).event,
        "order.paid",
        "header names in any case",
    );
});
test("webhook: our own signWebhook matches what Vorjo sends", () => {
    const raw = body(),
        ts = now(),
        h = signWebhook(SECRET, raw, ts);
    assert.equal(
        h["x-vorjo-signature"],
        sent(raw, {
            ts,
        })["x-vorjo-signature"],
    );
    assert.equal(h["x-vorjo-timestamp"], String(ts));
});
test("webhook: the wrong secret is refused", () => {
    const raw = body();
    code(
        () =>
            verifyWebhook({
                body: raw,
                headers: sent(raw, {
                    secret: OTHER,
                }),
                secret: SECRET,
            }),
        "bad_signature",
    );
    assert.equal(
        isValidWebhook({
            body: raw,
            headers: sent(raw, {
                secret: OTHER,
            }),
            secret: SECRET,
        }),
        false,
    );
});
test("webhook: a changed body is refused (even one byte, even the same JSON re-spaced)", () => {
    const raw = body(),
        h = sent(raw);
    code(
        () =>
            verifyWebhook({
                body: raw.replace('"total":29', '"total":2900'),
                headers: h,
                secret: SECRET,
            }),
        "bad_signature",
    );
    code(
        () =>
            verifyWebhook({
                body: JSON.stringify(JSON.parse(raw), null, 2),
                headers: h,
                secret: SECRET,
            }),
        "bad_signature",
    );
    code(
        () =>
            verifyWebhook({
                body: raw + " ",
                headers: h,
                secret: SECRET,
            }),
        "bad_signature",
    );
});
test("webhook: an old timestamp is refused (a replay), and one from the future too", () => {
    const raw = body();
    code(
        () =>
            verifyWebhook({
                body: raw,
                headers: sent(raw, {
                    ts: now() - 301,
                }),
                secret: SECRET,
            }),
        "too_old",
    );
    code(
        () =>
            verifyWebhook({
                body: raw,
                headers: sent(raw, {
                    ts: now() + 301,
                }),
                secret: SECRET,
            }),
        "too_old",
    );
    assert.ok(
        verifyWebhook({
            body: raw,
            headers: sent(raw, {
                ts: now() - 290,
            }),
            secret: SECRET,
        }),
        "inside 5 minutes is fine",
    );
    // the signature covers the timestamp: changing only the header doesn't help
    const h = sent(raw, {
        ts: now() - 1000,
    });
    h["x-vorjo-timestamp"] = String(now());
    code(
        () =>
            verifyWebhook({
                body: raw,
                headers: h,
                secret: SECRET,
            }),
        "bad_signature",
    );
    code(
        () =>
            verifyWebhook({
                body: raw,
                headers: { ...sent(raw), "x-vorjo-timestamp": "soon" },
                secret: SECRET,
            }),
        "bad_timestamp",
    );
});
test("webhook: missing headers are refused", () => {
    const raw = body();
    for (const k of ["x-vorjo-signature", "x-vorjo-timestamp"]) {
        const h = sent(raw);
        delete h[k];
        code(
            () =>
                verifyWebhook({
                    body: raw,
                    headers: h,
                    secret: SECRET,
                }),
            "missing_header",
        );
    }
    code(
        () =>
            verifyWebhook({
                body: raw,
                headers: { ...sent(raw), "x-vorjo-signature": "sha256=abc" },
                secret: SECRET,
            }),
        "bad_signature",
    );
    code(
        () =>
            verifyWebhook({
                body: raw,
                headers: { ...sent(raw), "x-vorjo-signature": "v1=" },
                secret: SECRET,
            }),
        "bad_signature",
    );
});
test("webhook: a parsed body is a mistake we name, not a silent failure", () => {
    const raw = body();
    assert.throws(
        () =>
            verifyWebhook({
                body: JSON.parse(raw),
                headers: sent(raw),
                secret: SECRET,
            }),
        /raw body/,
    );
    assert.throws(
        () =>
            verifyWebhook({
                body: raw,
                headers: sent(raw),
                secret: "",
            }),
        /signing secret/,
    );
});
test("webhook: during a secret change both secrets can be given", () => {
    const raw = body();
    assert.ok(
        verifyWebhook({
            body: raw,
            headers: sent(raw, {
                secret: OTHER,
            }),
            secret: [SECRET, OTHER],
        }),
    );
    code(
        () =>
            verifyWebhook({
                body: raw,
                headers: sent(raw, {
                    secret: "vgs_third_cccccccccccccccccccccc",
                }),
                secret: [SECRET, OTHER],
            }),
        "bad_signature",
    );
});

/**
 * Signed links (widgets and the setup page)
 */
test("signed links: right kind passes; a widget link never passes as the setup page; old or changed links fail", () => {
    const q = signLink(SECRET, {
        kind: "widget",
        shop: "linen-and-loom",
        install: "41",
        slot: "product",
        test: "0",
        product: "903",
    });
    const p = verifyLink(`https://gear.example.com/widget?${q}`, {
        secret: SECRET,
        kind: "widget",
    });
    assert.equal(p.shop, "linen-and-loom");
    assert.equal(p.product, "903");
    assert.equal(p.install, "41");
    assert.throws(
        () =>
            verifyLink(`https://gear.example.com/setup?${q}`, {
                secret: SECRET,
                kind: "setup",
            }),
        (e) => e.code === "wrong_kind",
    );
    assert.throws(
        () =>
            verifyLink(`?${q.replace("product=903", "product=904")}`, {
                secret: SECRET,
                kind: "widget",
            }),
        (e) => e.code === "bad_signature",
    );
    assert.throws(
        () =>
            verifyLink(
                `?${signLink(
                    SECRET,
                    {
                        kind: "widget",
                        shop: "x",
                        install: "1",
                    },
                    now() - 601,
                )}`,
                {
                    secret: SECRET,
                    kind: "widget",
                },
            ),
        (e) => e.code === "too_old",
    );
    assert.throws(
        () =>
            verifyLink(
                `?${signLink(OTHER, {
                    kind: "widget",
                    shop: "x",
                    install: "1",
                })}`,
                {
                    secret: SECRET,
                    kind: "widget",
                },
            ),
        (e) => e.code === "bad_signature",
    );
    assert.throws(
        () =>
            verifyLink("?kind=widget&shop=x&install=1&ts=1", {
                secret: SECRET,
                kind: "widget",
            }),
        (e) => e.code === "bad_signature",
    );
    assert.throws(
        () =>
            verifyLink(`?${q}`, {
                secret: SECRET,
            }),
        /kind/,
        "kind must be said",
    );
    // a name with characters that need encoding signs and checks the same way Vorjo does
    const odd = signLink(SECRET, {
        kind: "setup",
        shop: "café & co",
        install: "7",
    });
    assert.equal(
        verifyLink(`?${odd}`, {
            secret: SECRET,
            kind: "setup",
        }).shop,
        "café & co",
    );
});

/*
 * Admin page sessions
 */
test("admin page session: checked with the signing secret, for this Gear only, while fresh", () => {
    const claims = {
        aud: "my-gear",
        app: "my-gear",
        sub: "u1",
        project: "s1",
        site: "linen-and-loom",
        install: "41",
        page: "stock",
        owner: true,
    };
    const { token } = signSession(SECRET, claims);
    assert.equal(
        verifySession(token, {
            secret: SECRET,
            gearId: "my-gear",
        }).site,
        "linen-and-loom",
    );
    assert.throws(
        () =>
            verifySession(token, {
                secret: OTHER,
                gearId: "my-gear",
            }),
        (e) => e.code === "bad_signature",
    );
    assert.throws(
        () =>
            verifySession(token, {
                secret: SECRET,
                gearId: "another-gear",
            }),
        (e) => e.code === "wrong_app",
    );
    assert.throws(
        () =>
            verifySession(signSession(SECRET, claims, -10).token, {
                secret: SECRET,
                gearId: "my-gear",
            }),
        (e) => e.code === "expired",
    );
    const [h, p] = token.split("."),
        forged = Buffer.from(
            JSON.stringify({
                ...JSON.parse(Buffer.from(p, "base64url")),
                project: "s2",
            }),
        ).toString("base64url");
    assert.throws(
        () =>
            verifySession(`${h}.${forged}.${token.split(".")[2]}`, {
                secret: SECRET,
                gearId: "my-gear",
            }),
        (e) => e.code === "bad_signature",
    );
    const none = Buffer.from(
        JSON.stringify({
            alg: "none",
            typ: "JWT",
        }),
    ).toString("base64url");
    assert.throws(
        () =>
            verifySession(`${none}.${p}.`, {
                secret: SECRET,
                gearId: "my-gear",
            }),
        (e) => e.code === "malformed",
    );
    assert.throws(
        () =>
            verifySession("not-a-token", {
                secret: SECRET,
                gearId: "my-gear",
            }),
        (e) => e.code === "malformed",
    );
    assert.throws(
        () =>
            verifySession(token, {
                secret: SECRET,
            }),
        /gearId/,
        "the Gear's ID must be given",
    );
});

/**
 * The Gear: installs, shops and tokens
 */
const deliver = (gear, raw, opts) =>
    gear.webhook({
        body: raw,
        headers: sent(raw, opts),
    });
const install = (shop, token, installId = "41") =>
    body("app.installed", shop, {
        installId,
        scopes: ["read_orders"],
        mode: "live",
        apiBase: "https://api.example.com/v1/admin",
        restBase: `https://api.example.com/v1/sites/${shop.slug}`,
        accessToken: token,
    });
const A = { id: "sa", slug: "shop-a", name: "Shop A", url: "https://shop-a.example.com" },
    B = { id: "sb", slug: "shop-b", name: "Shop B", url: "https://shop-b.example.com" };
const TA = `vgt_${"a".repeat(40)}`,
    TB = `vgt_${"b".repeat(40)}`;
/** a fetch that answers like GET /v1/admin/shop and remembers which token was sent */
const sentTokens = [];
const recorder = async (url, init) => {
    sentTokens.push(String(new Headers(init.headers).get("authorization")).replace(/^Bearer /, ""));
    return new Response(
        JSON.stringify({
            shop: {},
            gear: {},
            scopes: [],
        }),
        {
            status: 200,
            headers: { "content-type": "application/json" },
        },
    );
};
/** the token a client really sends */
const tokenOf = async (client) => {
    sentTokens.length = 0;
    await client.shop();
    return sentTokens[0];
};

test("gear: refuses unsigned or wrongly signed deliveries, answers ping, ignores unknown events", async () => {
    const gear = createGear({
        id: "my-gear",
        secret: SECRET,
        store: new MemoryTokenStore(),
        logger: null,
    });
    const raw = body();
    assert.equal(
        (
            await gear.webhook({
                body: raw,
                headers: sent(raw, {
                    secret: OTHER,
                }),
            })
        ).status,
        401,
    );
    assert.equal(
        (
            await gear.webhook({
                body: raw,
                headers: {},
            })
        ).status,
        401,
    );
    const ping = JSON.stringify({
        id: "ping_1",
        event: "ping",
        createdAt: new Date().toISOString(),
        gear: { id: "my-gear" },
        shop: null,
        data: { review: true },
    });
    assert.equal((await deliver(gear, ping)).status, 200);
    assert.equal((await deliver(gear, body("order.whatever"))).status, 200);
});
test("gear: a delivery for another Gear is refused even when signed (the secret was shared by mistake)", async () => {
    const gear = createGear({
        id: "my-gear",
        secret: SECRET,
        store: new MemoryTokenStore(),
        logger: null,
    });
    const raw = JSON.stringify({
        ...JSON.parse(body()),
        gear: { id: "their-gear" },
    });
    assert.equal(
        (
            await gear.webhook({
                body: raw,
                headers: { ...sent(raw), "x-vorjo-gear": "their-gear" },
            })
        ).status,
        401,
    );
});
test("gear: each shop's events get that shop's own token, never another one", async () => {
    const store = new MemoryTokenStore(),
        gear = createGear({
            id: "my-gear",
            secret: SECRET,
            store,
            logger: null,
            fetch: recorder,
        }),
        seen = [];
    assert.equal((await deliver(gear, install(A, TA, "41"))).status, 200);
    assert.equal((await deliver(gear, install(B, TB, "42"))).status, 200);
    gear.on("order.paid", async (ev, ctx) => {
        seen.push({
            shop: ev.shop.slug,
            install: ctx.install.installId,
            token: await tokenOf(ctx.client),
        });
    });
    await deliver(gear, body("order.paid", A));
    await deliver(gear, body("order.paid", B));
    assert.deepEqual(seen, [
        { shop: "shop-a", install: "41", token: TA },
        { shop: "shop-b", install: "42", token: TB },
    ]);
    // a delivery that names shop A in the header but carries shop B in the (signed) body uses the body; the header is only a hint
    const raw = body("order.paid", B);
    seen.length = 0;
    await gear.webhook({
        body: raw,
        headers: { ...sent(raw), "x-vorjo-shop": "shop-a" },
    });
    assert.equal(seen[0].token, TB);
    // the same delivery twice (a retry after we answered too slowly) runs the handler once
    const once = body("order.paid", A);
    seen.length = 0;
    await deliver(gear, once);
    await deliver(gear, once);
    assert.equal(seen.length, 1);
    // after uninstall the token is gone and events for that shop get no client
    await deliver(
        gear,
        body("app.uninstalled", A, {
            installId: "41",
        }),
    );
    assert.equal(await store.get("sa"), null);
    assert.ok(await store.get("sb"));
});
test("gear: an admin page session or a signed link only ever reaches the shop it names", async () => {
    const store = new MemoryTokenStore(),
        gear = createGear({
            id: "my-gear",
            secret: SECRET,
            store,
            logger: null,
            fetch: recorder,
        });
    await deliver(gear, install(A, TA, "41"));
    await deliver(gear, install(B, TB, "42"));
    const s = await gear.adminSession(
        signSession(SECRET, {
            aud: "my-gear",
            app: "my-gear",
            project: "sa",
            site: "shop-a",
            install: "41",
            page: "stock",
        }).token,
    );
    assert.equal(s.shop.slug, "shop-a");
    assert.equal(await tokenOf(s.client), TA);
    // claims that name shop B with shop A's install id (or an install that isn't ours) are refused
    await assert.rejects(
        gear.adminSession(
            signSession(SECRET, {
                aud: "my-gear",
                app: "my-gear",
                project: "sb",
                site: "shop-b",
                install: "41",
                page: "stock",
            }).token,
        ),
        (e) => e.code === "not_installed",
    );
    await assert.rejects(
        gear.adminSession(
            signSession(SECRET, {
                aud: "my-gear",
                app: "my-gear",
                project: "sc",
                site: "shop-c",
                install: "43",
                page: "stock",
            }).token,
        ),
        (e) => e.code === "not_installed",
    );
    const w = await gear.widget(
        `https://gear.example.com/w?${signLink(SECRET, {
            kind: "widget",
            shop: "shop-b",
            install: "42",
            slot: "product",
            test: "0",
        })}`,
    );
    assert.equal(w.shop.slug, "shop-b");
    assert.equal(await tokenOf(w.client), TB);
    await assert.rejects(
        gear.widget(
            `https://gear.example.com/w?${signLink(SECRET, {
                kind: "widget",
                shop: "shop-b",
                install: "41",
                slot: "product",
                test: "0",
            })}`,
        ),
        (e) => e.code === "not_installed",
    );
    await assert.rejects(
        gear.setup(
            `https://gear.example.com/s?${signLink(SECRET, {
                kind: "widget",
                shop: "shop-b",
                install: "42",
            })}`,
        ),
        (e) => e.code === "wrong_kind",
    );
});
test("tokens are never logged, printed or put in errors", async () => {
    const lines = [],
        logger = {
            info: (...a) => lines.push(a.join(" ")),
            warn: (...a) => lines.push(a.join(" ")),
            error: (...a) => lines.push(a.join(" ")),
        };
    const orig = { log: console.log, info: console.info, warn: console.warn, error: console.error };
    for (const k of Object.keys(orig)) console[k] = (...a) => lines.push(a.map(String).join(" "));
    try {
        const store = new MemoryTokenStore(),
            gear = createGear({
                id: "my-gear",
                secret: SECRET,
                store,
                logger,
            });
        await deliver(gear, install(A, TA));
        gear.on("order.paid", () => {
            throw new Error("boom");
        });
        await deliver(gear, body("order.paid", A));
        const client = new VorjoClient({
            token: TA,
            apiBase: "http://127.0.0.1:9",
            retries: 0,
            fetch: async () => {
                throw new Error("connect ECONNREFUSED");
            },
        });
        const err = await client.shop().catch((e) => e);
        lines.push(
            String(err),
            err.stack,
            JSON.stringify(err),
            String(client),
            JSON.stringify(client),
            (await import("node:util")).inspect(client),
            (await import("node:util")).inspect(await store.get("sa")),
        );
    } finally {
        Object.assign(console, orig);
    }
    const all = lines.join("\n");
    assert.ok(lines.length > 3);
    assert.ok(!all.includes(TA), `a token was printed:\n${all}`);
    assert.ok(!all.includes(SECRET));
});

test("gear: Send again for the install notice replaces the old token, and is answered 200 only once the new one is saved", async () => {
    const events = [];
    class SlowStore extends MemoryTokenStore {
        fail = false;
        async set(shopId, install) {
            await new Promise((r) => setTimeout(r, 30));
            if (this.fail) throw new Error("the database is down");
            await super.set(shopId, install);
            events.push(`saved ${install.token.slice(-3)}`);
        }
    }
    const store = new SlowStore(),
        used = [];
    const gear = createGear({
        id: "my-gear",
        secret: SECRET,
        store,
        logger: null,
    }).on("app.installed", (_, { install }) => used.push(install.token));
    // Each notice has its own event ID; the install ID stays the same.
    const installed = async (token) => {
        const raw = body("app.installed", undefined, {
            installId: "7",
            scopes: ["read_orders"],
            mode: "live",
            accessToken: token,
        });
        const r = await gear.webhook({
            body: raw,
            headers: signWebhook(SECRET, raw),
        });
        events.push(`answered ${r.status}`);
        return r.status;
    };
    const one = `vgt_${"1".repeat(40)}`,
        two = `vgt_${"2".repeat(40)}`,
        three = `vgt_${"3".repeat(40)}`;
    assert.equal(await installed(one), 200);
    assert.equal(await installed(two), 200);
    assert.deepEqual(events, ["saved 111", "answered 200", "saved 222", "answered 200"]);
    assert.equal((await store.get("s1")).token, two);
    assert.deepEqual(used, [one, two], "handlers get the new token");
    assert.equal((await store.list()).length, 1, "still one install");
    // Not saved? Not a 2xx, so Vorjo keeps the token we do have working.
    store.fail = true;
    assert.equal(await installed(three), 500);
    assert.equal((await store.get("s1")).token, two);
});

/*
 * Boxes beside an editor
 */
const boxClaims = (over = {}) => ({
    aud: "my-gear",
    app: "my-gear",
    project: "sa",
    site: "shop-a",
    install: "41",
    box: "seo",
    place: "product",
    item: "903",
    kind: "box",
    ...over,
});
test("gear: a box's session opens only a box, for the place and item it names", async () => {
    const gear = createGear({
        id: "my-gear",
        secret: SECRET,
        store: new MemoryTokenStore(),
        logger: null,
        fetch: recorder,
    });
    await deliver(gear, install(A, TA, "41"));
    const token = signSession(SECRET, boxClaims()).token;
    const s = await gear.boxSession(token, { place: "product", item: "903" });
    assert.equal(s.claims.item, "903");
    assert.equal(await tokenOf(s.client), TA);
    const refused = async (run, code) => assert.rejects(run, (e) => e.code === code);
    await refused(gear.boxSession(token, { place: "order", item: "903" }), "wrong_place");
    await refused(gear.boxSession(token, { place: "product", item: "904" }), "wrong_item");
    await refused(gear.adminSession(token), "wrong_kind");
    const page = signSession(SECRET, boxClaims({ kind: "page", page: "stock" })).token;
    await refused(gear.boxSession(page), "wrong_kind");
    const old = signSession(SECRET, boxClaims(), -10).token;
    await refused(gear.boxSession(old), "expired");
    const other = signSession(OTHER, boxClaims()).token;
    await refused(gear.boxSession(other), "bad_signature");
    // a product that isn't saved yet has no ID
    const fresh = signSession(SECRET, boxClaims({ item: "" })).token;
    assert.equal((await gear.boxSession(fresh, { item: "" })).claims.item, "");
    await refused(gear.boxSession(fresh, { item: "903" }), "wrong_item");
});
test("browser: a box listens only to the Admin Panel, and a suggestion waits for the owner's answer", async () => {
    const sent = [],
        handlers = new Set(),
        parent = { postMessage: (m, to) => sent.push([m, to]) };
    globalThis.window = {
        parent,
        addEventListener: (_, f) => handlers.add(f),
        removeEventListener: (_, f) => handlers.delete(f),
    };
    const say = (data, over = {}) => {
        for (const f of handlers)
            f({ origin: "https://portal.vorjo.com", source: parent, data, ...over });
    };
    try {
        const { connectEditorBox } = await import("../src/browser.js"),
            box = connectEditorBox(),
            seen = [];
        assert.deepEqual(sent.shift(), [{ type: "vorjo:ready" }, "https://portal.vorjo.com"]);
        box.onItem((x) => seen.push(x.item.id));
        const item = { type: "vorjo:item", place: "product", item: { id: "903" } };
        say(item, { origin: "https://evil.example.com" });
        say(item, { source: {} });
        assert.deepEqual(seen, []);
        say(item);
        assert.deepEqual(seen, ["903"]);
        const answer = box.suggest("title", "Better");
        const [m, to] = sent.shift();
        assert.equal(to, "https://portal.vorjo.com");
        assert.equal(m.field, "title");
        say({ type: "vorjo:suggest", id: m.id, status: "shown" });
        say({ type: "vorjo:suggest", id: m.id, status: "applied" });
        assert.deepEqual(await answer, { status: "applied" });
        box.close();
        assert.equal(handlers.size, 0);
    } finally {
        delete globalThis.window;
    }
});
