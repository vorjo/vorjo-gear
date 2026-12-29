// The API client against a small fake Vorjo: retries only when safe, Retry-After, the Idempotency-Key kept across retries,
// paging, the three error shapes, rate limit headers. Run: cd sdk && npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import {
    VorjoClient,
    VorjoError,
    checkManifest,
    defineGear,
    ManifestError,
    formatFindings,
    createPkce,
    authorizeUrl,
    readCallback,
    exchangeCode,
} from "../src/index.js";

const TOKEN = `vgt_${"t".repeat(40)}`;
let server, base;
const seen = [];
let plan = [];
/** the next answers, in order: [status, body, headers] */
const answer = (...xs) => {
    plan = xs;
};
before(async () => {
    server = http.createServer((req, res) => {
        let raw = "";
        req.on("data", (d) => (raw += d));
        req.on("end", () => {
            seen.push({
                method: req.method,
                url: req.url,
                auth: req.headers.authorization,
                key: req.headers["idempotency-key"],
                body: raw,
            });
            const [status, body, headers = {}] = plan.length ? plan.shift() : [200, { ok: true }];
            if (status === "drop") return req.socket.destroy();
            res.writeHead(status, {
                "content-type": "application/json",
                "x-ratelimit-limit": "120",
                "x-ratelimit-remaining": "119",
                ...headers,
            });
            res.end(JSON.stringify(body));
        });
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
const client = (o = {}) =>
    new VorjoClient({
        token: TOKEN,
        apiBase: base,
        ...o,
    });

test("routes: admin calls go to /v1/admin, REST calls to /v1/sites/<site>, with the token", async () => {
    seen.length = 0;
    answer(
        [200, { shop: { slug: "s" }, gear: {}, scopes: [] }],
        [200, { orders: [{ id: "1" }] }],
        [200, { data: [], hasMore: false }],
    );
    const c = client({
        site: "harbor-coffee",
    });
    await c.shop();
    assert.deepEqual(
        await c.orders.list({
            status: "open",
        }),
        [{ id: "1" }],
    );
    await c.rest.inventory.list({
        low: 1,
        sku: "MUG-01",
    });
    assert.deepEqual(
        seen.map((s) => s.url),
        [
            "/v1/admin/shop",
            "/v1/admin/store/orders?status=open",
            "/v1/sites/harbor-coffee/inventory?low=1&sku=MUG-01",
        ],
    );
    assert.ok(seen.every((s) => s.auth === `Bearer ${TOKEN}`));
    assert.deepEqual(c.rateLimit, {
        limit: 120,
        remaining: 119,
    });
    seen.length = 0;
    answer([200, { data: [] }]);
    await client().rest.orders.list();
    assert.equal(seen[0].url, "/v1/sites/me/orders", "the token's own site by default");
    assert.equal(
        new VorjoClient({
            token: TOKEN,
            apiBase: `${base}/v1/admin`,
        }).apiBase,
        base,
        "an apiBase from the install notice works as it is",
    );
});
test("downloads: a product's files and settings through the REST API", async () => {
    seen.length = 0;
    answer([201, { id: "3", name: "Guide.pdf" }], [200, {}], [200, {}], [200, { files: [] }]);
    const p = client().rest.products;
    const f = await p.addFile("12", { url: "https://files.example.com/a.pdf", name: "Guide.pdf" });
    assert.equal(f.id, "3");
    await p.setDigital("12", { enabled: true, downloadLimit: 3 });
    await p.removeFile("12", "3");
    await p.files("12");
    assert.deepEqual(
        seen.map((r) => `${r.method} ${r.url.replace(/^.*\/sites\/[^/]+\//, "")}`),
        [
            "POST products/12/files",
            "PATCH products/12/digital",
            "DELETE products/12/files/3",
            "GET products/12/files",
        ],
    );
});
test("429: waits Retry-After and tries again, even for a POST (nothing was done)", async () => {
    seen.length = 0;
    answer(
        [429, { error: "Too many requests" }, { "retry-after": "1" }],
        [200, { order: { id: "9" } }],
    );
    const t0 = Date.now(),
        o = await client().orders.addNote("9", "Packed");
    assert.equal(o.id, "9");
    assert.ok(Date.now() - t0 >= 900);
    assert.equal(seen.length, 2);
    answer([429, { error: "Too many requests" }, { "retry-after": "120" }]);
    const e = await client()
        .orders.list()
        .catch((x) => x);
    assert.ok(e instanceof VorjoError);
    assert.equal(e.status, 429);
    assert.equal(e.retryAfter, 120, "a long wait is handed back, not slept");
});
test("5xx: GET is retried; an admin POST is not (it may have gone through)", async () => {
    seen.length = 0;
    answer([502, {}], [200, { products: [] }]);
    assert.deepEqual(await client().products.list(), []);
    assert.equal(seen.length, 2);
    seen.length = 0;
    answer([500, { error: "boom" }]);
    const e = await client()
        .orders.fulfill("9", {
            carrier: "Post",
        })
        .catch((x) => x);
    assert.equal(e.status, 500);
    assert.equal(seen.length, 1, "not retried");
    seen.length = 0;
    answer(["drop"]);
    const n = await client()
        .orders.addNote("9", "x")
        .catch((x) => x);
    assert.equal(n.code, "network_error");
    assert.match(n.message, /wasn't retried/);
    assert.equal(seen.length, 1);
});
test("REST POST: an Idempotency-Key is added and kept the same on every retry", async () => {
    seen.length = 0;
    answer([503, {}], ["drop"], [200, { variantId: "4182", inventory: 17 }]);
    const r = await client({
        site: "s",
    }).rest.inventory.adjust("4182", {
        delta: -1,
        reason: "POS sale #42",
    });
    assert.equal(r.inventory, 17);
    assert.equal(seen.length, 3);
    assert.ok(seen[0].key);
    assert.ok(seen.every((s) => s.key === seen[0].key));
    assert.deepEqual(JSON.parse(seen[2].body), {
        delta: -1,
        reason: "POS sale #42",
    });
    seen.length = 0;
    answer([200, {}]);
    await client().rest.inventory.adjust(
        "4182",
        {
            set: 3,
            reason: "Count",
        },
        {
            idempotencyKey: "sale-0042-1",
        },
    );
    assert.equal(seen[0].key, "sale-0042-1");
    seen.length = 0;
    answer(
        [409, { error: { code: "idempotency_in_progress", message: "wait" } }],
        [200, { ok: 1 }],
    );
    await client().rest.bookings.cancel("812");
    assert.equal(seen.length, 2);
});
test("paging: all() walks every page with the cursor", async () => {
    seen.length = 0;
    answer(
        [200, { data: [{ id: "3" }, { id: "2" }], hasMore: true, nextCursor: "Mg" }],
        [200, { data: [{ id: "1" }], hasMore: false, nextCursor: null }],
    );
    const ids = [];
    for await (const o of client().rest.orders.all({
        status: "open",
        updatedSince: "2026-12-01T00:00:00Z",
        limit: 2,
    }))
        ids.push(o.id);
    assert.deepEqual(ids, ["3", "2", "1"]);
    assert.match(seen[1].url, /cursor=Mg/);
    assert.match(seen[0].url, /updated_since=2026-12-01/);
});
test("errors: the REST, admin and OAuth shapes all become a VorjoError with a code and a plain message", async () => {
    answer([
        403,
        {
            error: {
                code: "insufficient_scope",
                message: "This app can't do that: it needs inventory:write.",
            },
        },
    ]);
    let e = await client()
        .rest.inventory.adjust("1", {
            delta: 1,
            reason: "x",
        })
        .catch((x) => x);
    assert.equal(e.code, "insufficient_scope");
    assert.match(e.message, /inventory:write/);
    answer([
        403,
        { error: "This needs the write_orders permission, which this Gear wasn't given." },
    ]);
    e = await client()
        .orders.fulfill("1")
        .catch((x) => x);
    assert.equal(e.code, "insufficient_scope");
    assert.match(e.message, /write_orders/);
    answer([
        401,
        {
            error: "This access token isn't valid (the Gear was removed, or the token was revoked).",
        },
    ]);
    e = await client()
        .shop()
        .catch((x) => x);
    assert.equal(e.code, "invalid_token");
    assert.equal(e.status, 401);
    answer([400, { error: "invalid_grant", error_description: "This code has expired." }]);
    e = await client()
        .request("POST", "/v1/oauth/token")
        .catch((x) => x);
    assert.equal(e.code, "invalid_grant");
    assert.match(e.message, /expired/);
});
test("exchangeCode sends the client secret (Vorjo answers 401 invalid_client without it)", async () => {
    const sent = [];
    const f = async (url, init) => {
        sent.push(new URLSearchParams(init.body));
        return new Response(
            JSON.stringify({
                access_token: TOKEN,
                token_type: "Bearer",
                scope: "read_orders",
                install_id: "42",
                site: { id: "1", slug: "harbor-coffee" },
            }),
            {
                status: 200,
            },
        );
    };
    await assert.rejects(
        exchangeCode({
            gearId: "front-desk-pos-k7q2m9xd",
            code: "vgc_1",
            redirectUri: "https://pos.example.com/cb",
            verifier: "v",
            fetch: f,
        }),
        /client secret/,
    );
    assert.equal(sent.length, 0);
    const x = await exchangeCode({
        gearId: "front-desk-pos-k7q2m9xd",
        clientSecret: "vgs_test",
        code: "vgc_1",
        redirectUri: "https://pos.example.com/cb",
        verifier: "v",
        apiBase: "https://api.example.com",
        fetch: f,
    });
    assert.equal(sent[0].get("client_secret"), "vgs_test");
    assert.equal(sent[0].get("client_id"), "front-desk-pos-k7q2m9xd");
    assert.equal(x.installId, "42");
});
test("PKCE and the consent address", () => {
    const p = createPkce();
    assert.match(p.verifier, /^[A-Za-z0-9_-]{43}$/);
    assert.match(p.challenge, /^[A-Za-z0-9_-]{43}$/);
    const u = new URL(
        authorizeUrl({
            gearId: "front-desk-pos",
            redirectUri: "https://pos.example.com/cb",
            challenge: p.challenge,
            state: "st",
            site: "harbor-coffee",
        }),
    );
    assert.equal(u.origin + u.pathname, "https://portal.vorjo.com/oauth/authorize");
    assert.equal(u.searchParams.get("code_challenge_method"), "S256");
    assert.equal(u.searchParams.get("site"), "harbor-coffee");
    assert.deepEqual(
        readCallback("https://pos.example.com/cb?code=vgc_1&state=st&site=harbor-coffee", {
            expectedState: "st",
        }),
        {
            code: "vgc_1",
            state: "st",
            site: "harbor-coffee",
        },
    );
    assert.throws(
        () =>
            readCallback("https://pos.example.com/cb?code=vgc_1&state=other", {
                expectedState: "st",
            }),
        /state/,
    );
    assert.throws(
        () =>
            readCallback("https://pos.example.com/cb?error=access_denied&error_description=No", {
                expectedState: "st",
            }),
        (e) => e.code === "access_denied",
    );
});
test("manifest: Vorjo's own rules and messages, plus the SDK's hints", () => {
    const ok = checkManifest({
        id: "front-desk-pos",
        type: "private",
        name: "Front Desk POS",
        scopes: ["inventory:write", "orders:read"],
        webhooks: [{ event: "order.paid", url: "https://pos.example.com/vorjo" }],
    });
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.manifest.scopes, ["write_inventory", "read_orders"]);
    assert.match(ok.warnings.join(), /example address/);
    const bad = checkManifest({
        id: "Bad ID",
        name: "x",
        scopes: ["delete_everything"],
        webhooks: [{ event: "inventory.low", url: "http://localhost:3000/h" }],
    });
    assert.equal(bad.ok, false);
    assert.ok(bad.errors.some((e) => /^id:/.test(e)));
    assert.ok(bad.errors.some((e) => /"delete_everything" isn't a permission/.test(e)));
    assert.ok(
        bad.errors.some((e) => /webhooks\[0\]\.url: the address must start with https/.test(e)),
        bad.errors.join("\n"),
    );
    assert.equal(
        checkManifest(
            {
                id: "dev-gear",
                type: "private",
                name: "Dev",
                webhooks: [{ event: "order.paid", url: "http://localhost:3000/h" }],
                scopes: ["read_orders"],
            },
            {
                local: true,
            },
        ).ok,
        true,
        "local addresses only with local: true",
    );
    assert.throws(
        () =>
            defineGear({
                id: "x",
            }),
        (e) => e instanceof ManifestError && e.errors.length > 0 && /problems?:/.test(e.message),
    );
    assert.match(formatFindings(ok), /valid \(private Gear\)/);
    assert.match(formatFindings(bad), /to fix/);
    const pub = checkManifest({
        id: "review-booster",
        type: "public",
        name: "Review Booster",
        category: "reviews",
        scopes: ["read_orders"],
        install: { webhook: "https://hooks.example.com/i" },
    });
    assert.equal(pub.ok, true);
    assert.ok(
        pub.missing.some((m) => /scopeReasons\.read_orders/.test(m)),
        "a public Gear needs a reason per permission to submit",
    );
});
