// Payment Gears: the helpers (session, signed calls, the webhook, amounts), the settings button, and the simulator that plays
// Vorjo's side of a payment. A careful Gear passes; each careless one fails on exactly the check that's about its mistake.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawnSync, spawn } from "node:child_process";
import {
    createGear,
    signWebhook,
    signPaymentSession,
    verifyPaymentSession,
    verifyPaymentCall,
    sendPaymentEvent,
    toMinorUnits,
    fromMinorUnits,
    PaymentError,
    WebhookError,
} from "../src/index.js";
import { createMockVorjo, createSimulator, runPaymentTest } from "../src/dev/testing.js";

const SECRET = "vgs_test_secret_aaaaaaaaaaaaaaaaaaaaaa",
    ID = "acme-pay";
const now = () => Math.floor(Date.now() / 1000);
const session = (over = {}) => ({
    v: 1,
    session: "ps_1",
    gear: ID,
    shop: { id: "s1", slug: "lamp-house", name: "Lamp House" },
    order: 1042,
    orderName: "#1042",
    amount: "99.00",
    currency: "USD",
    test: true,
    returnUrl: "https://lamp-house.example/checkout/return",
    cancelUrl: "https://lamp-house.example/checkout",
    webhookUrl: "https://api.example/v1/payments/acme-pay/webhook",
    nonce: "n",
    iat: now(),
    exp: now() + 1800,
    ...over,
});

/*
 * The helpers
 */
test("payment session: a genuine one opens; changed, expired, malformed and another Gear's are refused", () => {
    const token = signPaymentSession(SECRET, session()),
        opts = { secret: SECRET, gearId: ID };
    // The recipe in the docs, written out: base64url(JSON) + "." + hex HMAC-SHA256(secret, that part)
    const [part, sig] = token.split(".");
    assert.equal(sig, crypto.createHmac("sha256", SECRET).update(part).digest("hex"));
    assert.equal(verifyPaymentSession(token, opts).amount, "99.00");
    assert.equal(
        verifyPaymentSession(token, {
            ...opts,
            secret: ["vgs_new", SECRET],
        }).order,
        1042,
        "both secrets work during a Rotate",
    );
    const cheaper = Buffer.from(JSON.stringify(session({ amount: "1.00" }))).toString("base64url");
    for (const [bad, code] of [
        [`${cheaper}.${sig}`, "bad_signature"],
        [signPaymentSession("vgs_other", session()), "bad_signature"],
        [signPaymentSession(SECRET, session({ exp: now() - 1 })), "expired"],
        [signPaymentSession(SECRET, session({ gear: "another-gear" })), "wrong_gear"],
        ["", "malformed"],
        [null, "malformed"],
        [part, "malformed"],
        [`${token}.x`, "malformed"],
    ])
        assert.throws(
            () => verifyPaymentSession(bad, opts),
            (e) => e instanceof PaymentError && e.code === code && e.status === 400,
            code,
        );
    assert.throws(() => verifyPaymentSession(token, {}), TypeError);
});

test("verify and refund calls: signed and fresh ones pass, everything else is a 401", () => {
    const body = JSON.stringify({ session: "ps_1", order: 1042, reference: null });
    const check = (headers, raw = body) =>
        verifyPaymentCall({
            body: raw,
            headers,
            secret: SECRET,
            gearId: ID,
        });
    const good = { "x-vorjo-gear": ID, ...signWebhook(SECRET, body) };
    assert.equal(check(good).session, "ps_1");
    for (const [headers, raw, code] of [
        [{}, body, "missing_header"],
        [{ ...good, "x-vorjo-signature": "v1=0000" }, body, "bad_signature"],
        [good, body.replace("1042", "1043"), "bad_signature"],
        [signWebhook(SECRET, body, now() - 600), body, "too_old"],
        [{ ...good, "x-vorjo-gear": "another-gear" }, body, "wrong_gear"],
    ])
        assert.throws(
            () => check(headers, raw),
            (e) => e instanceof WebhookError && e.code === code && e.status === 401,
            code,
        );
});

test("sendPaymentEvent: the amount comes from the session, it's signed, and a lost answer is reported", async () => {
    let got;
    const send = (event, answer = new Response('{"ok":true,"result":"paid"}')) =>
        sendPaymentEvent(session(), event, {
            gearId: ID,
            secret: SECRET,
            fetch: async (url, o) => {
                got = { url, ...o };
                if (answer instanceof Error) throw answer;
                return answer;
            },
        });
    const r = await send({ reference: "acme_1", amount: "1.00" });
    assert.deepEqual([r.ok, r.status, r.result, r.error], [true, 200, "paid", ""]);
    const body = verifyPaymentCall({
        body: got.body,
        headers: got.headers,
        secret: SECRET,
        gearId: ID,
    });
    assert.equal(got.url, session().webhookUrl);
    assert.deepEqual(
        [body.type, body.session, body.order, body.amount, body.currency, body.reference],
        ["payment.succeeded", "ps_1", 1042, "99.00", "USD", "acme_1"],
    );
    assert.equal(body.id, r.event.id);
    assert.equal((await send({ id: "evt_mine" })).event.id, "evt_mine");
    const refused = await send({}, new Response('{"error":"Bad signature."}', { status: 401 }));
    assert.deepEqual([refused.ok, refused.status, refused.error], [false, 401, "Bad signature."]);
    const lost = await send({}, new Error("ECONNREFUSED"));
    assert.deepEqual([lost.ok, lost.status, lost.error], [false, 0, "ECONNREFUSED"]);
    const d = await send({ type: "dispute.updated", dispute: { id: "dp_1" } });
    assert.deepEqual(d.event.dispute, { id: "dp_1" });
    assert.ok(d.event.createdAt && !("amount" in d.event));
});

test("amounts: whole cents, currencies without cents, and never a rounded guess", () => {
    for (const [v, cur, want] of [
        ["99.00", "USD", 9900],
        ["0.29", "USD", 29],
        [19.99, "usd", 1999],
        ["1500", "JPY", 1500],
        ["12.501", "USD", null],
        ["15.5", "JPY", null],
        ["", "USD", null],
        [null, "USD", null],
        [true, "USD", null],
        ["ten", "USD", null],
    ])
        assert.equal(toMinorUnits(v, cur), want, `${v} ${cur}`);
    assert.equal(fromMinorUnits(9900, "USD"), "99.00");
    assert.equal(fromMinorUnits(1500, "JPY"), "1500");
});

test("a settings button: the owner gets the handler's message, a throw is a clear no, an unknown button is a 404", async () => {
    const gear = createGear({
        id: ID,
        secret: SECRET,
        logger: null,
    });
    gear.settingsAction("checkKeys", async ({ requestedBy, shop }) => ({
        message: `Hi ${requestedBy} at ${shop.slug}`,
    }));
    gear.settingsAction("broken", async () => {
        throw new Error("That key is for another account");
    });
    const press = async (action, g = gear) => {
        const body = JSON.stringify({
            id: crypto.randomUUID(),
            event: "settings.action",
            gear: { id: ID },
            shop: { id: "s1", slug: "lamp-house" },
            data: { installId: "1", action, requestedBy: "Hana" },
        });
        const r = await g.webhook({
            body,
            headers: signWebhook(SECRET, body),
        });
        return [r.status, JSON.parse(r.body)];
    };
    assert.deepEqual(await press("checkKeys"), [200, { message: "Hi Hana at lamp-house" }]);
    assert.deepEqual(await press("broken"), [422, { error: "That key is for another account" }]);
    assert.equal((await press("nope"))[0], 404);
    // Gears made before settingsAction, with gear.on("settings.action"), keep working.
    let heard = "";
    const older = createGear({
        id: ID,
        secret: SECRET,
        logger: null,
    }).on("settings.action", (e) => (heard = e.data.action));
    assert.equal((await press("checkKeys", older))[0], 200);
    assert.equal(heard, "checkKeys");
});

/*
 * The simulator
 */
const U = "https://gear.example.com";
const manifest = (over = {}) => ({
    id: ID,
    name: "Acme Pay",
    type: "private",
    category: "payments",
    origins: [U],
    payment: {
        label: "Acme Pay",
        methods: ["wallet"],
        currencies: ["USD"],
        sessionUrl: `${U}/pay`,
        verifyUrl: `${U}/verify`,
        refundUrl: `${U}/refund`,
        partialRefunds: true,
        ...over,
    },
});

/** A small, careful Payment Gear. `careless` turns off one careful thing at a time. */
const startGear = async (careless = "") => {
    const is = (...x) => x.includes(careless),
        gear = createGear({
            id: ID,
            secret: SECRET,
            logger: null,
        }),
        payments = new Map(),
        refunds = new Map();
    let n = 0;
    const read = async (req) => {
        let t = "";
        for await (const c of req) t += c;
        return t;
    };
    const server = http.createServer(async (req, res) => {
        const u = new URL(req.url, "http://x"),
            raw = await read(req);
        const json = (status, o) => {
            res.writeHead(status, {
                "content-type": "application/json",
            });
            res.end(JSON.stringify(o));
        };
        try {
            if (u.pathname === "/pay") {
                const token = u.searchParams.get("session");
                const s = is("unsigned-session")
                    ? JSON.parse(Buffer.from(token.split(".")[0], "base64url"))
                    : is("expired-session")
                      ? verifyPaymentSession(token, {
                            secret: SECRET,
                            now: 0,
                        })
                      : gear.paymentSession(token);
                if (req.method === "GET") return res.end("Pay");
                if (!payments.has(s.session) || is("pays-twice")) {
                    const p = { ...s, reference: `acme_${++n}` };
                    payments.set(s.session, p);
                    const told = {
                        ...s,
                        ...(is("wrong-amount") ? { amount: "1.00" } : {}),
                        ...(is("wrong-order") ? { order: s.order + 1 } : {}),
                        ...(is("wrong-currency") ? { currency: "EUR" } : {}),
                    };
                    if (!is("no-webhook"))
                        await sendPaymentEvent(
                            told,
                            { reference: p.reference },
                            {
                                gearId: ID,
                                secret: is("bad-webhook-signature") ? "vgs_x" : SECRET,
                            },
                        );
                }
                return json(200, { ok: true });
            }
            let q;
            if (is("unsigned-calls")) q = JSON.parse(raw);
            else if (is("stale-calls"))
                q = verifyPaymentCall({
                    body: raw,
                    headers: req.headers,
                    secret: SECRET,
                    now: Number(req.headers["x-vorjo-timestamp"]),
                });
            else
                q = gear.paymentCall({
                    body: raw,
                    headers: req.headers,
                });
            const p = payments.get(q.session);
            if (u.pathname === "/verify") {
                if (is("echo")) return json(200, { ...q, status: "paid" });
                if (!p) return json(404, { error: "unknown" });
                return json(is("verify-down") ? 500 : 200, {
                    session: p.session,
                    order: p.order,
                    amount: is("verify-amount") ? "5.00" : p.amount,
                    currency: p.currency,
                    status: "paid",
                    reference: p.reference,
                });
            }
            if (refunds.has(q.refund) && !is("refunds-twice"))
                return json(200, refunds.get(q.refund));
            p.left ??= toMinorUnits(p.amount, p.currency);
            const minor = toMinorUnits(q.amount, p.currency);
            if (is("refund-down")) return json(500, {});
            if (minor > p.left) return json(200, { status: "failed", message: "Too much" });
            p.left -= minor;
            const out = {
                refund: q.refund,
                status: "succeeded",
                amount: q.amount,
                currency: q.currency,
                reference: `re_${++n}`,
            };
            refunds.set(q.refund, out);
            json(200, out);
        } catch (e) {
            json(e.status || 500, { error: e.code });
        }
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    return {
        server,
        payments,
        local: `http://127.0.0.1:${server.address().port}`,
    };
};
const pay = async ({ url }) => {
    const r = await fetch(url, {
        method: "POST",
    });
    await r.text();
    return { ok: r.ok, detail: `HTTP ${r.status}` };
};
const run = async (careless, { mf = manifest(), ...over } = {}) => {
    const g = await startGear(careless),
        api = await createMockVorjo({
            gearId: ID,
        });
    try {
        const sim = createSimulator({
            manifest: mf,
            local: g.local,
            secret: SECRET,
            api,
        });
        const t = await runPaymentTest({
            payments: sim.payments,
            manifest: mf,
            pay,
            grace: 0.3,
            ...over,
        });
        return { ...t, failures: t.results.filter((r) => !r.ok).map((r) => r.label), sim };
    } finally {
        await api.stop();
        g.server.closeAllConnections();
        g.server.close();
    }
};

test("simulator: a careful Gear passes everything, and the review's list has the review's names", async () => {
    const t = await run("");
    assert.deepEqual(t.failures, []);
    assert.equal(t.ok, true);
    assert.ok(t.results.length >= 20);
    assert.deepEqual(
        t.review.map((r) => [r.label, r.state]),
        [
            ["HTTPS only", "todo"],
            ["Signature check", "pass"],
            ["Verify endpoint", "pass"],
            ["Refund endpoint", "pass"],
            ["Privacy and terms", "todo"],
            ["Company info", "todo"],
            ["3 test payments", "pass"],
        ],
    );
    const filled = manifest();
    filled.origins = ["https://pay.acme-pay.dev"];
    for (const k of ["sessionUrl", "verifyUrl", "refundUrl"])
        filled.payment[k] = filled.payment[k].replace(U, filled.origins[0]);
    filled.developer = {
        name: "Acme",
        supportEmail: "help@acme-pay.dev",
        website: "https://acme-pay.dev",
        privacyUrl: "https://acme-pay.dev/privacy",
        termsUrl: "https://acme-pay.dev/terms",
    };
    const all = await run("", {
        mf: filled,
    });
    assert.ok(
        all.review.every((r) => r.state === "pass"),
        "payment addresses on any origin are swapped for the local server",
    );
});

test("simulator: without partial refunds only the full one is tried; a currency without cents works", async () => {
    const t = await run("", {
        mf: manifest({
            partialRefunds: false,
            currencies: ["JPY"],
        }),
    });
    assert.deepEqual(t.failures, []);
    assert.ok(!t.results.some((r) => /partial/.test(r.label)));
    assert.ok(t.results.some((r) => /payment 1 \(4900 JPY\)/.test(r.label)));
});

for (const [careless, label, detail] of [
    ["unsigned-session", /refuses a changed amount/, /answer 400/],
    ["unsigned-session", /refuses a changed currency/],
    ["unsigned-session", /refuses a changed order number/],
    ["expired-session", /refuses an expired session/],
    ["unsigned-calls", /refuses a wrongly signed call/, /HTTP 404|HTTP 200/],
    ["unsigned-calls", /refund refuses an amount changed after signing/],
    ["stale-calls", /verify refuses a call signed 10 minutes ago/],
    ["stale-calls", /refund refuses a call signed 10 minutes ago/],
    ["echo", /doesn't call an unpaid session paid/, /own records/],
    ["wrong-amount", /payment 1/, /webhook doesn't match.*amount should be 49\.00, got 1\.00/],
    ["wrong-order", /payment 1/, /order should be/],
    ["wrong-currency", /payment 1/, /currency should be USD, got EUR/],
    ["verify-amount", /payment 1/, /verify answer doesn't match.*amount/],
    ["verify-down", /payment 1/, /verifyUrl didn't confirm it: HTTP 500/],
    ["no-webhook", /payment 1/, /sent no payment\.succeeded webhook/],
    ["bad-webhook-signature", /payment 1/, /401 Bad signature/],
    ["pays-twice", /takes no second payment/, /second payment \(acme_/],
    ["refund-down", /full refund .* succeeds/, /can't tell/],
    ["refunds-twice", /same refund ID again/],
])
    test(`simulator: ${careless} fails "${label.source}"`, async () => {
        const t = await run(careless),
            bad = t.results.find((r) => !r.ok && label.test(r.label));
        assert.ok(bad, `not found in: ${t.failures.join(" | ")}`);
        if (detail) assert.match(bad.detail, detail);
        assert.equal(t.ok, false);
    });

test("simulator: a person can pay in the browser instead, and nobody paying is a clear failure", async () => {
    const opened = [];
    const t = await run("", {
        pay: undefined,
        wait: 5,
        onOpen: ({ url }) => {
            opened.push(url);
            setTimeout(() => pay({ url }), 100);
        },
    });
    assert.deepEqual(t.failures, []);
    assert.equal(opened.length, 3);
    assert.ok(t.notChecked.some((x) => /twice/.test(x)));
    const none = await run("", {
        pay: undefined,
        wait: 0.1,
    });
    assert.match(
        none.results.find((r) => /payment 1/.test(r.label)).detail,
        /nobody finished it within 0\.1 seconds/,
    );
});

test("command line: a broken Payment Gear exits with 1, --pay-cmd is asked for by name, and it never waits for an answer", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vorjo-pay-")),
        SDK = path.resolve(import.meta.dirname, ".."),
        cli = path.join(SDK, "bin/vorjo-gear.js");
    try {
        const made = spawnSync(
            process.execPath,
            [cli, "create", "acme-pay", "--starter", "payment", "--yes"],
            {
                cwd: tmp,
                encoding: "utf8",
            },
        );
        assert.equal(made.status, 0, made.stderr);
        const dir = path.join(tmp, "acme-pay");
        fs.mkdirSync(path.join(dir, "node_modules/@vorjo"), { recursive: true });
        fs.symlinkSync(SDK, path.join(dir, "node_modules/@vorjo/gear-sdk"));
        const dev = (...args) =>
            new Promise((resolve) => {
                const c = spawn(
                    process.execPath,
                    [cli, "dev", "--port", "3981", "--exit", ...args],
                    {
                        cwd: dir,
                        env: { ...process.env, NODE_ENV: "test" },
                        stdio: ["ignore", "pipe", "pipe"],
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
        const all = await dev("--send", "all");
        assert.equal(all.code, 0, all.out);
        assert.match(all.out, /Payments aren't tested in this run\. Add --send payment/);
        const manual = await dev("--send", "payment", "--pay-wait", "0.2");
        assert.equal(manual.code, 1);
        assert.match(manual.out, /open this address and finish the payment/);
        const no = await dev("--send", "payment", "--pay-cmd", "exit 3");
        assert.equal(no.code, 1);
        assert.match(no.out, /--pay-cmd ended with exit code 3/);
        // The most common mistake: the webhook goes out before the payment is saved.
        const file = path.join(dir, "server.js"),
            src = fs.readFileSync(file, "utf8"),
            save = "    if (!findPayment(session.session)) savePayment(payment);\n";
        assert.ok(src.includes(save));
        fs.writeFileSync(file, src.replace(save, ""));
        const early = await dev("--send", "payment", "--pay-cmd", "node pay.js", "--pay-wait", "1");
        assert.equal(early.code, 1, early.out);
        assert.match(early.out, /verifyUrl didn't confirm it: HTTP 404/);
        assert.match(early.out, /✗ Payment test failed/);
    } finally {
        fs.rmSync(tmp, {
            recursive: true,
            force: true,
        });
    }
});
