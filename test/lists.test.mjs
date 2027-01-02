// Columns and actions in the Admin Panel's lists: writing values (500 at a time, retried safely), doing an action with the signature
// checked, and the whole road against the local test store. Run: cd sdk && npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createGear, MemoryTokenStore, signWebhook, checkManifest } from "../src/index.js";
import { createMockVorjo, createSimulator } from "../src/dev/testing.js";

const U = "https://market.example.com",
    SECRET = "vgs_test_secret";
const MANIFEST = {
    id: "northwind-market",
    name: "Northwind Market",
    type: "private",
    scopes: ["read_products"],
    origins: [U],
    install: { webhook: `${U}/hooks` },
    lists: {
        product: {
            columns: [
                {
                    id: "state",
                    label: "Listing",
                    type: "choice",
                    options: [
                        { value: "listed", label: "Listed", color: "green" },
                        { value: "error", label: "Error", color: "red" },
                    ],
                },
            ],
            actions: [
                {
                    id: "list",
                    label: "List selected",
                    confirm: "They go live on Northwind Market.",
                    url: `${U}/hooks`,
                },
            ],
        },
    },
};
const call = (data, { secret = SECRET, id = crypto.randomUUID() } = {}) => {
    const body = JSON.stringify({ id, event: "list.action", gear: { id: MANIFEST.id }, data });
    return {
        body,
        headers: { ...signWebhook(secret, body), "x-vorjo-delivery": id },
    };
};
const quiet = { info() {}, warn() {}, error() {} };
const gearOf = () =>
    createGear({
        id: MANIFEST.id,
        secret: SECRET,
        store: new MemoryTokenStore(),
        logger: quiet,
    });

test("the manifest's lists part is checked with Vorjo's own rules", () => {
    assert.deepEqual(checkManifest(MANIFEST).errors, []);
    const bad = structuredClone(MANIFEST);
    bad.lists.product.columns[0].label = "Status";
    assert.match(checkManifest(bad).errors.join(), /Vorjo's own words/);
});

test("an action: only with Vorjo's signature, only once, and mistakes come back as words", async () => {
    const gear = gearOf(),
        did = [];
    gear.onListAction("list", async ({ place, ids }) => {
        did.push([place, ids]);
        if (ids.includes("9")) throw new Error("No market account yet");
        return { failed: [{ id: ids[0], why: "No photo" }] };
    });
    const data = { place: "product", action: "list", ids: [1, 2] };
    const good = call(data),
        r = await gear.webhook(good);
    assert.equal(r.status, 200);
    assert.deepEqual(JSON.parse(r.body), { ok: true, failed: [{ id: "1", why: "No photo" }] });
    assert.equal((await gear.webhook(good)).status, 409, "the same delivery again");
    assert.equal((await gear.webhook(call(data, { secret: "vgs_other" }))).status, 401);
    assert.deepEqual(did, [["product", ["1", "2"]]], "the handler ran once");
    const e = await gear.webhook(call({ ...data, ids: [9] }));
    assert.equal(e.status, 422);
    assert.equal(JSON.parse(e.body).error, "No market account yet");
    assert.equal((await gear.webhook(call({ ...data, action: "nope" }))).status, 404);
    assert.throws(() => gear.onListAction("x"), TypeError);
});

test("the whole road on the local test store: the action runs, its values show", async () => {
    const api = await createMockVorjo({
        gearId: MANIFEST.id,
        scopes: MANIFEST.scopes,
        lists: MANIFEST.lists,
    });
    const gear = gearOf();
    gear.onListAction("list", async ({ place, ids, client }) => {
        const items = ids.map((id) => ({ id, values: { state: "listed" } }));
        const r = await client.rest.lists.set(place, items);
        return { done: r.saved, message: "Listed." };
    });
    const server = http.createServer((req, res) => {
        let raw = "";
        req.on("data", (d) => (raw += d));
        req.on("end", async () => {
            const r = await gear.webhook({ body: raw, headers: req.headers });
            res.writeHead(r.status, r.headers);
            res.end(r.body);
        });
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    try {
        const sim = createSimulator({
            manifest: MANIFEST,
            local: `http://127.0.0.1:${server.address().port}`,
            secret: SECRET,
            api,
        });
        await sim.install();
        const x = await sim.listAction("list");
        assert.equal(x.status, 200, x.text);
        const client = await gear.clientFor(api.shop.id),
            got = await client.rest.lists.get("product");
        assert.ok(got.data.length > 0 && got.data.every((i) => i.values.state === "listed"));
        const bad = await client.rest.lists.set("product", [{ id: 1, values: { state: "nope" } }]);
        assert.equal(bad.failed.length, 1);
        await assert.rejects(
            client.rest.lists.set("order", [{ id: 1, values: {} }]),
            /read_orders/,
        );
        // more than 500 items go in steps
        const before = api.calls.length,
            many = Array.from({ length: 1100 }, (_, i) => ({
                id: 5000 + i,
                values: { state: "listed" },
            }));
        assert.equal((await client.rest.lists.set("product", many)).saved, 1100);
        assert.equal(api.calls.length - before, 3);
        assert.equal(
            (await client.rest.lists.delete("product", "all")).deleted,
            1100 + got.data.length,
        );
    } finally {
        server.close();
        await api.stop();
    }
});
