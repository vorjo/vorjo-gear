// Plays Vorjo's side of a payment, so you can try a Payment Gear from the first click to the refund
// on your own computer. `vorjo-gear dev --send payment` uses it, and your own tests can too.
//
// It does what the real checkout does and nothing more: it signs a payment session, takes your
// signed webhook, calls your verifyUrl, marks the order paid only when both say the same, and asks
// your refundUrl for refunds. The answers and messages are the real ones. No money moves, and
// nothing here talks to Vorjo or to your payment provider.
import crypto from "node:crypto";
import { hmacHex, safeEqual, header, nowSeconds } from "../util.js";
import { signWebhook } from "../webhooks.js";
import { signPaymentSession, toMinorUnits, fromMinorUnits } from "../payments.js";
import { plain } from "../validate.generated.js";
import { PAYMENT } from "../rules.generated.js";
import { SHOP } from "./samples.js";

const DAY = 86400;
const random = (bytes) => crypto.randomBytes(bytes).toString("base64url");
const parse = (text) => {
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
};
const short = (text, max = 160) =>
    String(text ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max);

/*
 * Vorjo's side
 */

/** Every way an answer can differ from the session. An empty list means they say the same. */
const differences = (s, got, { session = false } = {}) => {
    const list = [];
    if (session && String(got.session ?? "") !== s.id)
        list.push({ field: "session", expected: s.id, got: got.session ?? null });
    if (String(got.order ?? "") !== String(s.order))
        list.push({ field: "order", expected: s.order, got: got.order ?? null });
    if (String(got.currency ?? "") !== s.currency)
        list.push({ field: "currency", expected: s.currency, got: got.currency ?? null });
    const amount = toMinorUnits(got.amount, s.currency);
    if (amount === null || amount !== toMinorUnits(s.amount, s.currency))
        list.push({ field: "amount", expected: s.amount, got: got.amount ?? null });
    return list;
};

/** The dispute in a dispute.updated event: what's wrong with it, or "" when it's fine. */
const disputeProblem = (d, s) => {
    if (!d || typeof d !== "object") return "Send dispute: { id, status, amount, currency }.";
    if (!/^[A-Za-z0-9_.:-]{1,120}$/.test(String(d.id ?? "")))
        return "dispute.id must be letters, numbers, dots, dashes, colons or underscores (up to 120).";
    if (!PAYMENT.disputeStatuses.includes(d.status))
        return `dispute.status must be one of: ${PAYMENT.disputeStatuses.join(", ")}.`;
    if (String(d.currency ?? "") !== s.currency)
        return "dispute.currency must be the payment's currency.";
    const amount = Number(d.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > Number(s.amount) + 0.001)
        return "dispute.amount must be more than 0 and no more than the payment.";
    return "";
};

/**
 * Create Vorjo's side of the payments for one Payment Gear.
 *
 * @param {object} options
 * @param {object} options.manifest The manifest, with its addresses pointing at your local server.
 * @param {string} options.secret The signing secret your server was started with.
 * @param {string} [options.origin] Where your server sends its webhook (the mock API's address).
 * @param {object} [options.shop] The test store.
 */
export const createPaymentSimulator = ({
    manifest,
    secret,
    origin = "http://127.0.0.1",
    shop = SHOP,
    fetch: f = globalThis.fetch,
}) => {
    const gear = manifest.id,
        payment = manifest.payment,
        sessions = new Map(),
        seen = new Set(),
        refused = [];
    let lastOrder = 1041;

    /** One POST from Vorjo to the Gear: 10 seconds, no redirects, at most 16 KB of the answer. */
    const post = async (url, body, headers) => {
        try {
            const res = await f(url, {
                method: "POST",
                headers: {
                    "content-type": "application/json",
                    "user-agent": "Vorjo-Gears/1 (local simulator)",
                    "x-vorjo-gear": gear,
                    ...headers,
                },
                body,
                redirect: "manual",
                signal: AbortSignal.timeout(10e3),
            });
            return { status: res.status, text: (await res.text()).slice(0, 16384) };
        } catch (e) {
            const late = e?.name === "TimeoutError";
            return {
                status: 0,
                text: "",
                error: late
                    ? "No answer within 10 seconds"
                    : e?.cause?.code || e?.message || String(e),
            };
        }
    };

    /** Make an order and its signed payment session, and the address the shopper is sent to. */
    const start = ({
        amount = "49.00",
        currency = payment.currencies[0],
        expired = false,
    } = {}) => {
        const id = `ps_${random(18)}`,
            order = ++lastOrder,
            orderToken = random(12),
            iat = nowSeconds() - (expired ? DAY : 0);
        const done = encodeURIComponent(`${origin}/checkout/thank-you`);
        const payload = {
            v: 1,
            session: id,
            gear,
            shop: { id: shop.id, slug: shop.slug, name: shop.name },
            order,
            orderName: `#${order}`,
            amount,
            currency,
            test: true,
            returnUrl: `${origin}/checkout/return?o=${order}&t=${orderToken}&back=${done}`,
            cancelUrl: `${origin}/checkout`,
            webhookUrl: `${origin}/v1/payments/${gear}/webhook`,
            nonce: random(16),
            iat,
            exp: iat + PAYMENT.sessionMinutes * 60,
        };
        const s = {
            id,
            order,
            orderToken,
            amount,
            currency,
            payload,
            token: signPaymentSession(secret, payload),
            status: "open",
            reference: null,
            webhookIn: false,
            verifyError: "",
            flag: null,
            events: [],
            refunds: new Map(),
        };
        s.url = pageUrl(s.token);
        sessions.set(id, s);
        return s;
    };
    const pageUrl = (token) =>
        `${payment.sessionUrl}${payment.sessionUrl.includes("?") ? "&" : "?"}session=${encodeURIComponent(token)}`;

    const flag = (s, stage, list) => {
        s.status = "mismatch";
        s.flag = { stage, differences: list };
        return "mismatch";
    };

    /** Ask verifyUrl about a session. Gives the raw answer, without deciding anything. */
    const askVerify = (s, headers) => {
        const body = JSON.stringify({
            session: s.id,
            order: s.order,
            reference: s.reference,
        });
        return post(payment.verifyUrl, body, headers || signWebhook(secret, body));
    };

    /** The webhook is in and matched: the order is paid only when verifyUrl says the same. */
    const settle = async (s) => {
        if (s.status !== "open") return s.status;
        if (!s.webhookIn) return "waiting for the webhook";
        const r = await askVerify(s),
            j = r.status === 200 ? parse(r.text) : null;
        if (s.status !== "open") return s.status === "paid" ? "already paid" : s.status;
        if (!j) {
            s.verifyError =
                r.error || (r.status === 200 ? "the answer isn't JSON" : `HTTP ${r.status}`);
            return "verify pending";
        }
        if (j.status === "failed") return (s.status = "failed");
        const list = differences(s, j, {
            session: true,
        });
        if (
            !list.length &&
            s.reference &&
            j.reference != null &&
            String(j.reference) !== s.reference
        )
            list.push({ field: "reference", expected: s.reference, got: j.reference });
        if (list.length) return flag(s, "verify", list);
        if (j.status !== "paid") {
            s.verifyError = `status ${short(j.status, 40)}`;
            return "verify pending";
        }
        s.verifyError = "";
        return (s.status = "paid");
    };

    const onEvent = async (s, ev) => {
        if (s.status === "paid") return "already paid";
        if (s.status === "mismatch") return "flagged";
        if (ev.type === "payment.failed") {
            if (s.status === "open") s.status = "failed";
            return s.status;
        }
        const list = differences(s, ev);
        if (list.length) return s.status === "open" ? flag(s, "webhook", list) : "flagged";
        if (s.status === "open") {
            s.webhookIn = true;
            s.reference = plain(ev.reference, 200) || null;
        }
        return settle(s);
    };

    /**
     * Take the Gear's webhook, like POST /v1/payments/<gear id>/webhook on Vorjo's API.
     * Gives { code, body }: the status and the JSON to answer with.
     */
    const webhook = async (gearId, headers, raw) => {
        const no = (code, error) => {
            refused.push({ code, error });
            return { code, body: { error } };
        };
        if (gearId !== gear) return no(404, "No such Gear.");
        // The signature comes first and the time second, like Vorjo.
        const ts = Number(header(headers, "x-vorjo-timestamp")),
            sig = header(headers, "x-vorjo-signature") || "";
        if (!ts || !safeEqual(sig, `v1=${hmacHex(secret, `${ts}.${raw}`)}`))
            return no(401, "Bad signature.");
        if (Math.abs(nowSeconds() - ts) > PAYMENT.window)
            return no(400, "Stale timestamp: sign each call when you send it.");
        const ev = parse(raw);
        if (!ev || typeof ev !== "object") return no(400, "Send JSON.");
        const eventId = String(ev.id ?? "").slice(0, 120);
        if (!eventId) return no(400, "Each event needs an id.");
        if (!["payment.succeeded", "payment.failed", "dispute.updated"].includes(ev.type))
            return no(
                400,
                'type must be "payment.succeeded", "payment.failed" or "dispute.updated".',
            );
        const s = sessions.get(String(ev.session ?? ""));
        if (!s) return no(404, "No such payment session for this Gear.");
        const answer = (result) => {
            s.events.push({
                type: ev.type,
                id: eventId,
                amount: ev.amount,
                reference: ev.reference == null ? null : String(ev.reference),
                result,
            });
            return { code: 200, body: { ok: true, result } };
        };
        if (ev.type === "dispute.updated") {
            if (s.status !== "paid")
                return no(409, "That payment session isn't paid, so it can't be disputed.");
            const problem = disputeProblem(ev.dispute, s);
            if (problem) return no(400, problem);
            const key = `dispute ${eventId}`;
            if (seen.has(key)) return answer("duplicate");
            seen.add(key);
            return answer("saved");
        }
        if (seen.has(eventId)) return answer("duplicate");
        seen.add(eventId);
        return answer(await onEvent(s, ev));
    };

    /** The shopper came back to returnUrl: Vorjo asks verify again if the webhook is already in. */
    const comeBack = async (order, token) => {
        const s = [...sessions.values()].find(
            (x) => String(x.order) === String(order) && x.orderToken === token,
        );
        if (s?.webhookIn) await settle(s);
        return s || null;
    };

    /**
     * Refund a paid session, like the owner's Refund button.
     *
     * @returns {object} { outcome, id, status, answer, message }. The outcome is "succeeded",
     *   "failed" (nothing was refunded) or "unknown" (the owner has to check).
     */
    const refund = async (s, { amount = s.amount, id = "", reason = "" } = {}) => {
        if (s.status !== "paid")
            throw new Error("There's no confirmed payment on this order to refund.");
        const again = s.refunds.get(id),
            minor = toMinorUnits(amount, s.currency),
            used = [...s.refunds.values()].reduce((sum, r) => sum + r.minor, 0),
            left = toMinorUnits(s.amount, s.currency) - used;
        if (!again && (!(minor > 0) || minor > left))
            throw new Error("That's more than is left to refund.");
        if (!again && !payment.partialRefunds && minor < toMinorUnits(s.amount, s.currency))
            throw new Error(`${payment.label} only refunds the full amount.`);
        const rid = /^rf_[a-z0-9]{10,40}$/.test(id)
                ? id
                : `rf_${crypto.randomBytes(12).toString("hex")}`,
            text = fromMinorUnits(minor, s.currency);
        const body = JSON.stringify({
            refund: rid,
            session: s.id,
            order: s.order,
            reference: s.reference,
            amount: text,
            currency: s.currency,
            reason,
        });
        const r = await post(payment.refundUrl, body, signWebhook(secret, body)),
            j = r.status === 200 ? parse(r.text) : null;
        const end = (outcome, message = "") => {
            // A refund we aren't sure about counts as refunded, so it can't be given twice.
            if (outcome === "failed") s.refunds.delete(rid);
            else s.refunds.set(rid, { minor, outcome });
            return { outcome, id: rid, status: r.status, answer: j, message };
        };
        if (!j)
            return end(
                r.status >= 400 && r.status < 500 ? "failed" : "unknown",
                r.error ||
                    (r.status === 200 ? "the answer isn't JSON" : `it answered HTTP ${r.status}`),
            );
        if (j.status !== "succeeded")
            return end(
                j.status === "failed" ? "failed" : "unknown",
                short(j.message) || `it said ${short(j.status, 30) || "nothing"}`,
            );
        if (
            String(j.refund ?? "") !== rid ||
            toMinorUnits(j.amount, s.currency) !== minor ||
            String(j.currency ?? "") !== s.currency
        )
            return end("unknown", "its answer didn't match the refund (id, amount or currency)");
        return end("succeeded");
    };

    return {
        payment,
        secret,
        sessions,
        refused,
        start,
        pageUrl,
        webhook,
        settle,
        comeBack,
        askVerify,
        refund,
        post,
    };
};

/*
 * The test
 */

/** What this test can't know. The terminal prints it after every run. */
export const NOT_CHECKED = [
    "real money, or whether your provider really took it or gave it back",
    "declined payments and disputes (send payment.failed and dispute.updated yourself)",
    "your public https:// addresses: here your server runs on your own computer",
    "that your company, privacy policy and terms are real: a person reads those",
];

const said = (r) => (r.error ? r.error : `HTTP ${r.status}`);
const list = (flag) =>
    flag.differences
        .map((d) => `${d.field} should be ${d.expected}, got ${d.got ?? "nothing"}`)
        .join("; ");

/** Why a payment isn't paid, in one line that says what to fix. */
const whyNotPaid = (s, refused) => {
    if (s.status === "mismatch")
        return `flagged, because your ${s.flag.stage === "webhook" ? "webhook" : "verify answer"} doesn't match the session: ${list(s.flag)}`;
    if (s.status === "failed") return "your server said the payment failed";
    if (s.webhookIn)
        return `your webhook matched, but verifyUrl didn't confirm it: ${s.verifyError}`;
    const last = refused.at(-1);
    if (last) return `Vorjo refused your webhook: ${last.code} ${last.error}`;
    return "your server sent no payment.succeeded webhook to the session's webhookUrl";
};

/**
 * Run the whole payment test: three payments, refunds, and the calls your server must refuse.
 *
 * @param {object} options
 * @param {object} options.payments From createPaymentSimulator (or `payments` on createSimulator).
 * @param {object} [options.manifest] Your manifest with its real addresses, for the review's list.
 * @param {Function} [options.pay] Finishes one payment like a shopper: it gets { url, session,
 *   again } and returns when it has paid. `again` is true when the session was paid already. Leave
 *   it out when a person pays in a browser.
 * @param {Function} [options.onOpen] Called with { url, session } when a person has to open the
 *   page.
 * @param {Function} [options.onResult] Called with each result as it comes: { group, label, ok,
 *   detail }.
 * @param {number} [options.wait] How long a person may take for each payment, in seconds.
 * @param {number} [options.grace] How long the webhook may take after `pay` returns, in seconds.
 * @returns {object} { ok, failed, results, review, notChecked }
 */
export const runPaymentTest = async ({
    payments: sim,
    manifest,
    pay,
    onOpen = () => {},
    onResult = () => {},
    wait = 300,
    grace = 10,
}) => {
    const results = [],
        { payment, secret } = sim;
    let group = "";
    const result = (label, ok, detail = "") => {
        const r = { group, label, ok: !!ok, detail: ok ? "" : short(detail, 300) };
        results.push(r);
        onResult(r);
        return r.ok;
    };
    const currency = payment.currencies[0],
        price = (cents) =>
            PAYMENT.zeroDecimal.includes(currency) ? String(cents) : (cents / 100).toFixed(2);
    const open = async (url) => {
        try {
            const res = await fetch(url, {
                redirect: "manual",
                signal: AbortSignal.timeout(10e3),
            });
            await res.arrayBuffer();
            return { status: res.status };
        } catch (e) {
            return { status: 0, error: e?.cause?.code || e.message };
        }
    };
    const refuses = (r) => r.status >= 400 && r.status < 500;
    const until = async (s, seconds) => {
        const end = Date.now() + seconds * 1000;
        while (s.status === "open" && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
    };

    // ---- The payment page
    group = "Payment page";
    const looked = sim.start({
        amount: price(4900),
    });
    const page = await open(looked.url);
    result(
        "opens with a signed session",
        page.status >= 200 && page.status < 400,
        `sessionUrl answered ${said(page)}`,
    );
    const changed = (change) => {
        const part = Buffer.from(JSON.stringify({ ...looked.payload, ...change })).toString(
            "base64url",
        );
        return sim.pageUrl(`${part}.${looked.token.split(".")[1]}`);
    };
    const other = payment.currencies[1] || (currency === "USD" ? "EUR" : "USD");
    for (const [what, url] of [
        ["a changed amount", changed({ amount: price(100) })],
        ["a changed currency", changed({ currency: other })],
        ["a changed order number", changed({ order: looked.order + 1 })],
        [
            "a session signed with another secret",
            sim.pageUrl(signPaymentSession(`${secret}x`, looked.payload)),
        ],
        ["an expired session", sim.start({ amount: price(4900), expired: true }).url],
    ]) {
        const r = await open(url);
        result(`refuses ${what}`, refuses(r), `answer 400, not ${said(r)}, and take no money`);
    }

    // ---- What verifyUrl says before anything is paid
    group = "Verify endpoint";
    const saysPaid = (r) => r.status === 200 && parse(r.text)?.status === "paid";
    const unpaid = await sim.askVerify(looked);
    result(
        "doesn't call an unpaid session paid",
        !unpaid.error && unpaid.status < 500 && !saysPaid(unpaid),
        unpaid.error || unpaid.status >= 500
            ? `verifyUrl answered ${said(unpaid)}`
            : 'it said "paid", but nobody paid. Answer from your own records',
    );
    const unknown = await sim.askVerify({
        id: "ps_unknown",
        order: 1,
        reference: null,
    });
    result(
        "answers 404 for an unknown session",
        unknown.status === 404,
        `it answered ${said(unknown)}`,
    );
    // This is the exact call the review makes.
    const probe = await sim.post(
        payment.verifyUrl,
        JSON.stringify({
            session: "ps_probe",
            order: 0,
            reference: null,
        }),
        {
            "x-vorjo-timestamp": String(nowSeconds()),
            "x-vorjo-signature": "v1=0000",
        },
    );
    const denies = (r) => r.status === 401 || r.status === 403;
    const signature = result(
        "refuses a wrongly signed call (401 or 403)",
        denies(probe),
        `it answered ${said(probe)}`,
    );

    // ---- Three payments, like the review needs
    group = "Payments";
    const paid = [];
    for (const [i, cents] of [4900, 10000, 1250].entries()) {
        const s = sim.start({
                amount: price(cents),
            }),
            name = `payment ${i + 1} (${s.amount} ${s.currency})`,
            before = sim.refused.length;
        let trouble = "";
        if (pay) {
            const r = await Promise.resolve(
                pay({
                    url: s.url,
                    session: s.payload,
                    again: false,
                }),
            ).catch((e) => ({ ok: false, detail: e.message }));
            if (r?.ok === false) trouble = `the pay step failed: ${r.detail || "no reason given"}`;
            // The shopper is back at the shop, where Vorjo asks verify again if it has to.
            if (s.webhookIn) await sim.settle(s);
            await until(s, trouble ? 0 : grace);
        } else {
            await onOpen({
                url: s.url,
                session: s.payload,
            });
            await until(s, wait);
            if (s.status === "open" && !s.webhookIn)
                trouble = `nobody finished it within ${wait} seconds`;
        }
        const ok = s.status === "paid";
        result(
            `${name}: webhook and verify match, so the order is paid`,
            ok,
            [
                trouble,
                s.status === "open" && trouble && !s.webhookIn && sim.refused.length === before
                    ? ""
                    : whyNotPaid(s, sim.refused.slice(before)),
            ]
                .filter(Boolean)
                .join("; "),
        );
        if (ok) paid.push(s);
    }

    // ---- A session is good for one payment
    const [first, second] = paid;
    if (first) {
        group = "Used twice";
        const events = first.events.length,
            reference = first.reference;
        if (pay)
            await Promise.resolve(
                pay({
                    url: first.url,
                    session: first.payload,
                    again: true,
                }),
            ).catch(() => {});
        else await open(first.url);
        await new Promise((r) => setTimeout(r, 200));
        const extra = first.events
            .slice(events)
            .find((e) => e.type === "payment.succeeded" && e.reference !== reference);
        result(
            pay
                ? "paying the same session again takes no second payment"
                : "opening a paid session again starts no second payment",
            !extra,
            `your server reported a second payment (${extra?.reference}) for a session that was already paid`,
        );
        const r = await sim.askVerify(first),
            j = r.status === 200 ? parse(r.text) : null,
            diff = j
                ? differences(first, j, {
                      session: true,
                  })
                : [];
        if (j && reference && j.reference != null && String(j.reference) !== reference)
            diff.push({ field: "reference", expected: reference, got: j.reference });
        result(
            "verify still gives the first payment",
            j?.status === "paid" && !diff.length,
            diff.length ? list({ differences: diff }) : `it answered ${said(r)} ${short(r.text)}`,
        );
    }

    // ---- Calls that aren't from Vorjo, or are too old, on a payment that does exist
    let refunded = 0;
    if (first) {
        group = "Signatures";
        const verifyBody = JSON.stringify({
                session: first.id,
                order: first.order,
                reference: first.reference,
            }),
            refundBody = (amount) =>
                JSON.stringify({
                    refund: `rf_${crypto.randomBytes(12).toString("hex")}`,
                    session: first.id,
                    order: first.order,
                    reference: first.reference,
                    amount,
                    currency: first.currency,
                    reason: "",
                });
        const old = nowSeconds() - PAYMENT.window * 2,
            one = refundBody(price(100));
        for (const [label, url, body, headers, good] of [
            [
                "verify refuses another secret",
                payment.verifyUrl,
                verifyBody,
                signWebhook(`${secret}x`, verifyBody),
                denies,
            ],
            [
                "verify refuses a call signed 10 minutes ago",
                payment.verifyUrl,
                verifyBody,
                signWebhook(secret, verifyBody, old),
                refuses,
            ],
            ["refund refuses a call with no signature", payment.refundUrl, one, {}, denies],
            [
                "refund refuses another secret",
                payment.refundUrl,
                one,
                signWebhook(`${secret}x`, one),
                denies,
            ],
            [
                "refund refuses an amount changed after signing",
                payment.refundUrl,
                refundBody(first.amount),
                signWebhook(secret, one),
                denies,
            ],
            [
                "refund refuses a call signed 10 minutes ago",
                payment.refundUrl,
                one,
                signWebhook(secret, one, old),
                refuses,
            ],
        ]) {
            const r = await sim.post(url, body, headers);
            result(label, good(r), `answer 401, not ${said(r)}`);
        }
    }

    // ---- Refunds
    const same = (a, b) =>
        ["refund", "status", "amount", "currency", "reference"].every(
            (k) => String(a.answer?.[k] ?? "") === String(b.answer?.[k] ?? ""),
        );
    const refundTwice = async (s, amount, what) => {
        const a = await sim.refund(s, {
            amount,
            reason: "Test refund",
        });
        if (
            !result(
                `${what} (${amount} ${s.currency}) succeeds`,
                a.outcome === "succeeded",
                `${a.outcome === "failed" ? "nothing was refunded" : "Vorjo can't tell if it went through"}: ${a.message}`,
            )
        )
            return false;
        refunded++;
        const b = await sim.refund(s, {
            amount,
            id: a.id,
            reason: "Test refund",
        });
        return result(
            `${what}: the same refund ID again gives the same answer`,
            b.outcome === "succeeded" && same(a, b),
            b.outcome === "succeeded"
                ? "the second answer is different, so it may have refunded twice"
                : b.message,
        );
    };
    if (first) {
        group = "Refunds";
        await refundTwice(first, first.amount, "full refund");
        if (payment.partialRefunds && second) {
            await refundTwice(second, price(2500), "partial refund");
            const rest = await sim.refund(second, {
                amount: price(7500),
            });
            if (rest.outcome === "succeeded") refunded++;
            result(
                `the rest (${price(7500)} ${second.currency}) can still be refunded`,
                rest.outcome === "succeeded",
                `${rest.message}. Was the repeated partial refund counted twice?`,
            );
        }
    }

    // ---- The review's own list, with its names
    const mf = manifest || {},
        dev = mf.developer || {},
        p = mf.payment || payment;
    const publicHttps = (u) => {
        try {
            const x = new URL(u);
            return (
                x.protocol === "https:" &&
                !/(^|\.)example(\.(com|net|org))?$|^localhost$|^127\./i.test(x.hostname)
            );
        } catch {
            return false;
        }
    };
    const missing = (names) =>
        Object.entries(names)
            .filter(([, v]) => !v)
            .map(([k]) => k)
            .join(", ");
    const addresses = {
        sessionUrl: p.sessionUrl,
        verifyUrl: p.verifyUrl,
        refundUrl: p.refundUrl,
        ...(dev.privacyUrl ? { privacyUrl: dev.privacyUrl } : {}),
        ...(dev.termsUrl ? { termsUrl: dev.termsUrl } : {}),
    };
    const notPublic = Object.keys(addresses)
            .filter((k) => !publicHttps(addresses[k]))
            .join(", "),
        policies = missing({
            "developer.privacyUrl": dev.privacyUrl,
            "developer.termsUrl": dev.termsUrl,
        }),
        company = missing({
            "developer.name": dev.name,
            "developer.supportEmail": dev.supportEmail,
            "developer.website": dev.website,
        });
    // "todo" is something in your manifest to fill in before the review. It doesn't fail the test.
    const item = (id, state, detail) => ({ id, label: PAYMENT.checks[id], state, detail });
    const review = [
        item(
            "https",
            notPublic ? "todo" : "pass",
            notPublic ? `put your server's real https:// address in: ${notPublic}` : "",
        ),
        item("signature", signature ? "pass" : "fail", "verifyUrl must answer 401 or 403"),
        item("verify", paid.length ? "pass" : "fail", "no payment was confirmed"),
        item("refund", refunded ? "pass" : "fail", "no refund went through"),
        item("policies", policies ? "todo" : "pass", policies && `add ${policies}`),
        item("company", company ? "todo" : "pass", company && `add ${company}`),
        item(
            "tests",
            paid.length >= PAYMENT.testsNeeded ? "pass" : "fail",
            `${paid.length} of ${PAYMENT.testsNeeded} were paid`,
        ),
    ].map((r) => ({ ...r, detail: r.state === "pass" ? "" : r.detail }));
    const failed = results.filter((r) => !r.ok).length;
    return {
        ok: failed === 0,
        failed,
        results,
        review,
        notChecked: [
            ...NOT_CHECKED,
            ...(pay
                ? []
                : ["paying the same session twice (add --pay-cmd, or press Pay twice yourself)"]),
        ],
    };
};
