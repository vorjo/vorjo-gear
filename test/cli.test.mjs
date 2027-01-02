// The command line and the starters: `create` makes each starter with flags only (as an AI tool would), the starters' manifests
// pass Vorjo's rules, `check` explains problems and fails, and `dev --send all --exit` runs each starter against the mock API.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync, spawn } from "node:child_process";
import { VorjoClient, checkManifest, rules } from "../src/index.js";
import { createMockVorjo } from "../src/dev/mock-api.js";
import { dataFor } from "../src/dev/samples.js";

const SDK = path.resolve(path.dirname(new URL(import.meta.url).pathname), ".."),
    CLI = path.join(SDK, "bin/vorjo-gear.js");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "vorjo-gear-cli-"));
after(() =>
    fs.rmSync(TMP, {
        recursive: true,
        force: true,
    }),
);
const run = (args, cwd = TMP) =>
    spawnSync(process.execPath, [CLI, ...args], {
        cwd,
        encoding: "utf8",
        env: { ...process.env, NODE_ENV: "test" },
        timeout: 60e3,
    });
const STARTERS = ["minimal", "widget", "stock-sync", "admin-page", "payment"];

test("create: every starter from flags alone, with the SDK from npm; bad input is refused with a clear message", () => {
    for (const s of STARTERS) {
        const r = run(["create", `g-${s}`, "--name", `My ${s}`, "--starter", s, "--yes"]);
        assert.equal(r.status, 0, r.stderr);
        const dir = path.join(TMP, `g-${s}`),
            pj = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
        assert.equal(
            pj.dependencies["@vorjo/gear-sdk"],
            `^${JSON.parse(fs.readFileSync(path.join(SDK, "package.json"), "utf8")).version}`,
        );
        assert.ok(!fs.existsSync(path.join(dir, "vendor")));
        assert.ok(
            fs.existsSync(path.join(dir, ".gitignore")) &&
                fs.existsSync(path.join(dir, ".env.example")),
        );
        assert.match(
            fs.readFileSync(path.join(dir, ".gitignore"), "utf8"),
            /\.env\n[\s\S]*\.vorjo-tokens\.json/,
        );
        const mf = JSON.parse(fs.readFileSync(path.join(dir, "vorjo.gear.json"), "utf8"));
        assert.equal(mf.type, "private");
        assert.equal(mf.id, `my-${s}`);
        const c = checkManifest(mf);
        assert.deepEqual(c.errors, [], `${s}: ${c.errors}`);
        assert.ok(c.warnings.some((w) => /example address/.test(w)));
        assert.doesNotMatch(fs.readFileSync(path.join(dir, "server.js"), "utf8"), /__GEAR_/);
    }
    const pub = run(["create", "g-pub", "--name", "Review Helper", "--type", "public", "--yes"]);
    assert.equal(pub.status, 0, pub.stderr);
    const pm = JSON.parse(fs.readFileSync(path.join(TMP, "g-pub/vorjo.gear.json"), "utf8"));
    assert.equal(pm.type, "public");
    assert.deepEqual(Object.keys(pm.scopeReasons), ["read_orders"]);
    assert.deepEqual(
        checkManifest(pm).errors,
        [],
        "a public starter still saves; what a review needs is listed as missing",
    );
    for (const [args, msg] of [
        [["create", "x1", "--type", "payments", "--yes"], /invite-only/],
        [["create", "x2", "--starter", "nope", "--yes"], /--starter/],
        [["create", "x3", "--name", "Vorjo", "--yes"], /reserved/],
        [["create", "g-minimal", "--yes"], /isn't empty/],
    ]) {
        const r = run(args);
        assert.equal(r.status, 1);
        assert.match(r.stderr, msg);
    }
});

test("create: a copy of the SDK that isn't on npm puts itself in the new Gear's vendor folder", () => {
    const copy = path.join(TMP, "unpublished"),
        pkg = JSON.parse(fs.readFileSync(path.join(SDK, "package.json"), "utf8"));
    for (const f of ["bin", "src", "types", "templates", "README.md", "LICENSE"])
        fs.cpSync(path.join(SDK, f), path.join(copy, f), { recursive: true });
    pkg.vorjo.published = false;
    fs.writeFileSync(path.join(copy, "package.json"), JSON.stringify(pkg));
    const r = spawnSync(
        process.execPath,
        [path.join(copy, "bin/vorjo-gear.js"), "create", "g-vendored", "--yes"],
        { cwd: TMP, encoding: "utf8" },
    );
    assert.equal(r.status, 0, r.stderr);
    const dir = path.join(TMP, "g-vendored"),
        pj = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    assert.equal(pj.dependencies["@vorjo/gear-sdk"], "file:./vendor/@vorjo/gear-sdk");
    assert.ok(
        fs.existsSync(path.join(dir, "vendor/@vorjo/gear-sdk/src/index.js")) &&
            !fs.existsSync(path.join(dir, "vendor/@vorjo/gear-sdk/templates")),
    );
});

test("check: valid, broken and missing manifests", () => {
    const dir = path.join(TMP, "g-minimal");
    const ok = run(["check"], dir);
    assert.equal(ok.status, 0, ok.stdout);
    assert.match(ok.stdout, /valid \(private Gear\)/);
    fs.writeFileSync(
        path.join(TMP, "bad.json"),
        JSON.stringify({
            id: "bad-gear",
            type: "private",
            name: "Bad",
            scopes: ["read_everything"],
            webhooks: [{ event: "order.paid", url: "http://example.com/h" }],
        }),
    );
    const bad = run(["check", "bad.json"]);
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /"read_everything" isn't a permission/);
    assert.match(bad.stdout, /https/);
    const json = JSON.parse(run(["check", "bad.json", "--json"]).stdout);
    assert.equal(json.ok, false);
    assert.ok(json.errors.length >= 2);
    fs.writeFileSync(path.join(TMP, "broken.json"), "{ nope");
    assert.match(run(["check", "broken.json"]).stderr, /isn't valid JSON/);
    assert.match(run(["check", "missing.json"]).stderr, /There's no missing\.json here/);
    const sub = run(["check", "--submit"], path.join(TMP, "g-pub"));
    assert.equal(sub.status, 1);
    assert.match(sub.stdout, /before you submit it for review/);
});

test("dev: each starter answers every signed event and page on the mock API", async () => {
    let port = 3990;
    for (const s of STARTERS) {
        const dir = path.join(TMP, `g-${s}`);
        fs.mkdirSync(path.join(dir, "node_modules/@vorjo"), {
            recursive: true,
        });
        fs.symlinkSync(SDK, path.join(dir, "node_modules/@vorjo/gear-sdk"));
        const r = await new Promise((resolve) => {
            const c = spawn(
                process.execPath,
                [
                    CLI,
                    "dev",
                    "--send",
                    "all",
                    "--exit",
                    "--port",
                    String(port++),
                    ...(s === "payment" ? ["--pay-cmd", "node pay.js"] : []),
                ],
                {
                    cwd: dir,
                    env: { ...process.env, NODE_ENV: "test" },
                },
            );
            let out = "";
            c.stdout.on("data", (d) => (out += d));
            c.stderr.on("data", (d) => (out += d));
            c.on("exit", (code) =>
                resolve({
                    code,
                    out,
                }),
            );
        });
        assert.equal(r.code, 0, `${s}:\n${r.out}`);
        assert.match(r.out, /✓ Everything answered/);
        assert.doesNotMatch(r.out, /✗/);
        assert.match(r.out, /✓ ping/);
        assert.match(r.out, /✓ app\.installed/);
        assert.match(r.out, /✓ app\.uninstalled/);
        if (s === "payment") {
            assert.match(r.out, /✓ settings\.action/);
            assert.match(r.out, /the owner sees: Add your merchant ID and secret key/);
            assert.match(r.out, /✓ Payment test passed: \d+ checks/);
            for (const label of Object.values(rules.PAYMENT.checks))
                assert.match(r.out, new RegExp(`[✓•] ${label}`), "the review's own names");
            assert.match(r.out, /Not checked here\n- real money/);
        }
        assert.doesNotMatch(r.out, /vgt_dev_[A-Za-z0-9_-]{10}/, "the mock token is never printed");
    }
});

test("an order in a test event is in the test store too: a handler can add a note to it", async () => {
    const api = await createMockVorjo({
        gearId: "my-gear",
        scopes: ["read_orders", "write_orders"],
    });
    try {
        for (const event of ["order.paid", "order.cancelled"]) {
            const sent = dataFor(event, api.state),
                client = new VorjoClient({ token: api.token, apiBase: api.url });
            await client.orders.addNote(sent.id, "Hello");
            assert.equal((await client.orders.get(sent.id)).id, sent.id);
        }
    } finally {
        await api.stop();
    }
});

test("the mock API checks the token and the permissions with Vorjo's rules", async () => {
    const api = await createMockVorjo({
        gearId: "my-gear",
        scopes: ["read_orders"],
    });
    try {
        const get = (p, token = api.token) =>
            fetch(`${api.url}${p}`, {
                headers: { authorization: `Bearer ${token}` },
            });
        assert.equal((await get("/v1/admin/store/orders")).status, 200);
        assert.equal((await get("/v1/admin/store/orders", "vgt_wrong")).status, 401);
        const no = await get("/v1/admin/store/products");
        assert.equal(no.status, 403);
        assert.match((await no.json()).error, /read_products/);
        assert.equal((await get("/v1/sites/me/orders")).status, 200);
        assert.equal(
            (await (await get("/v1/sites/another-shop/orders")).json()).error.code,
            "wrong_site",
        );
        assert.equal(
            (await (await get("/v1/sites/me/inventory")).json()).error.code,
            "insufficient_scope",
        );
    } finally {
        await api.stop();
    }
});
