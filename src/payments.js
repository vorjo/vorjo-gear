// The careful parts of a Payment Gear: opening the signed payment session Vorjo sends the shopper
// with, checking Vorjo's signed verify and refund calls, and telling Vorjo how a payment went.
//
// Money moves through these, so read the rules first: https://vorjo.com/developers/payment-gears
import crypto from "node:crypto";
import { hmacHex, safeEqual, header, secretsOf, nowSeconds, GearError } from "./util.js";
import { signWebhook, verifyWebhook, WebhookError } from "./webhooks.js";
import { PAYMENT } from "./rules.generated.js";

/** How long a payment session lasts, in seconds. That's 30 minutes. */
export const PAYMENT_SESSION_SECONDS = PAYMENT.sessionMinutes * 60;

/** Something about a payment session isn't right. Its status is what your payment page answers. */
export class PaymentError extends GearError {
    constructor(code, message, status = 400) {
        super(code, message, status);
        this.name = "PaymentError";
    }
}

/*
 * Amounts
 */
const places = (currency) =>
    PAYMENT.zeroDecimal.includes(String(currency || "").toUpperCase()) ? 0 : 2;

/**
 * Turn an amount like "99.00" into whole cents (or whole units for a currency without cents, like
 * JPY), so you never add up money with decimals. Gives null when it isn't an exact amount.
 *
 * @example
 * toMinorUnits("99.00", "USD"); // 9900
 * toMinorUnits("1500", "JPY"); // 1500
 */
export const toMinorUnits = (amount, currency) => {
    if (amount == null || amount === "" || typeof amount === "boolean") return null;
    const n = Number(amount) * 10 ** places(currency);
    if (!Number.isFinite(n)) return null;
    const whole = Math.round(n);
    return Math.abs(n - whole) < 1e-6 ? whole : null;
};

/** The way back: 9900 and "USD" give "99.00". This is how Vorjo writes amounts. */
export const fromMinorUnits = (minor, currency) =>
    (Number(minor) / 10 ** places(currency)).toFixed(places(currency));

/*
 * The payment session
 */

/** Make a payment session the way Vorjo does, for your own tests. */
export const signPaymentSession = (secret, session) => {
    const [s] = secretsOf(secret),
        part = Buffer.from(JSON.stringify(session)).toString("base64url");
    return `${part}.${hmacHex(s, part)}`;
};

/**
 * Open the session from your payment page's address (?session=...).
 *
 * If it's good you get the payment Vorjo asks for: the order, the exact amount and currency, and
 * where to send the shopper afterwards. If not, this throws a PaymentError. Its code says why:
 * malformed, bad_signature, expired or wrong_gear. Answer with its status and take no money.
 *
 * @param {string} token The value of the "session" parameter.
 * @param {object} options
 * @param {string|string[]} options.secret Your signing secret. While you rotate it, pass a list
 *   with the newest first.
 * @param {string} [options.gearId] Your Gear's ID, to refuse a session made for another Gear.
 */
export const verifyPaymentSession = (token, { secret, gearId, now = nowSeconds() } = {}) => {
    const secrets = secretsOf(secret),
        [part, sig, more] = String(token || "").split(".");
    if (!part || !sig || more !== undefined)
        throw new PaymentError("malformed", "This address has no payment session from Vorjo.");
    if (!secrets.some((s) => safeEqual(sig, hmacHex(s, part))))
        throw new PaymentError(
            "bad_signature",
            "This payment session wasn't made by Vorjo for this Gear, or it was changed.",
        );
    let session;
    try {
        session = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    } catch {}
    if (!session || typeof session !== "object" || !session.session)
        throw new PaymentError("malformed", "This payment session can't be read.");
    if (gearId && session.gear !== gearId)
        throw new PaymentError("wrong_gear", "This payment session is for another Gear.");
    if (!(Number(session.exp) > now))
        throw new PaymentError(
            "expired",
            "This payment session has expired (they last 30 minutes). Go back to the shop and check out again.",
        );
    return session;
};

/*
 * Signed calls, both ways
 */

/**
 * Check a verify or refund call from Vorjo and return its parsed body.
 *
 * It throws a WebhookError when the call isn't signed by Vorjo for this Gear, or is more than 5
 * minutes old. Answer with the error's status (401) and do nothing else.
 *
 * @param {object} options
 * @param {string|Buffer} options.body The raw body, exactly as it arrived.
 * @param {object|Headers|Map} options.headers The request's headers.
 * @param {string|string[]} options.secret Your signing secret.
 * @param {string} [options.gearId] Your Gear's ID, to refuse a call meant for another Gear.
 */
export const verifyPaymentCall = ({ body, headers, secret, gearId, now } = {}) => {
    const call = verifyWebhook({
            body,
            headers,
            secret,
            now,
        }),
        to = header(headers, "x-vorjo-gear");
    if (gearId && to && to !== gearId)
        throw new WebhookError("wrong_gear", "This call is for another Gear.");
    return call;
};

/**
 * Tell Vorjo how a payment went, with a signed call to the session's webhookUrl.
 *
 * Save the payment in your own records first: Vorjo calls your verifyUrl before it answers this.
 * The order, amount and currency always come from the session, so they can't be wrong by accident.
 *
 * @param {object} session The session from verifyPaymentSession.
 * @param {object} event
 * @param {string} [event.type] payment.succeeded (the default), payment.failed or dispute.updated.
 * @param {string} [event.reference] Your own payment ID. Vorjo sends it back on verify and refund.
 * @param {string} [event.id] A unique ID for this event. Didn't get an answer? Send the same ID
 *   again: Vorjo counts it once.
 * @param {string} [event.reason] For a failed payment: why, in a few words.
 * @param {object} [event.dispute] For dispute.updated: the dispute.
 * @param {string} [event.createdAt] For dispute.updated: when this change happened.
 * @param {object} options
 * @param {string} options.gearId Your Gear's ID.
 * @param {string} options.secret Your signing secret.
 * @returns {object} { ok, status, result, error, event }. The order is paid only when result is
 *   "paid" (or "already paid").
 */
export const sendPaymentEvent = async (
    session,
    { type = "payment.succeeded", reference, id, reason, dispute, createdAt } = {},
    { gearId, secret, fetch: f = globalThis.fetch, timeout = 25e3 } = {},
) => {
    const event = {
        id: id || `evt_${crypto.randomBytes(12).toString("hex")}`,
        type,
        session: session.session,
        ...(type === "dispute.updated"
            ? { createdAt: createdAt || new Date().toISOString(), dispute }
            : {
                  order: session.order,
                  amount: session.amount,
                  currency: session.currency,
                  reference,
                  reason,
              }),
    };
    const body = JSON.stringify(event);
    let status = 0,
        answer = {},
        failed = "";
    try {
        const res = await f(session.webhookUrl, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "x-vorjo-gear": gearId || session.gear,
                ...signWebhook(secret, body),
            },
            body,
            signal: AbortSignal.timeout(timeout),
        });
        status = res.status;
        answer = (await res.json().catch(() => null)) || {};
    } catch (e) {
        failed = e?.cause?.code || e?.message || String(e);
    }
    return {
        ok: status === 200,
        status,
        result: answer.result || "",
        error: failed || answer.error || "",
        event,
    };
};
