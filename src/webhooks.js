// Checking webhook signatures (and, for your tests, creating them).
//
// Vorjo signs every webhook, the install notice and Ask Vorjo calls the same way. The
// X-Vorjo-Signature header is "v1=" followed by an HMAC-SHA256 of "<X-Vorjo-Timestamp>.<raw body>",
// made with your signing secret. If you work in another language, the docs show the same steps.
// https://vorjo.com/developers/webhook-events
import { hmacHex, safeEqual, header, rawText, secretsOf, nowSeconds, GearError } from "./util.js";

/** How old (or how far in the future) a signed request may be, in seconds. That's 5 minutes. */
export const WEBHOOK_TOLERANCE = 300;

export class WebhookError extends GearError {
    constructor(code, message, status = 401) {
        super(code, message, status);
        this.name = "WebhookError";
    }
}

/**
 * Make the headers Vorjo would send for a body. Handy in your own tests and in the local simulator.
 */
export const signWebhook = (secret, body, timestamp = nowSeconds()) => {
    const [s] = secretsOf(secret),
        raw = rawText(body);
    return {
        "x-vorjo-timestamp": String(timestamp),
        "x-vorjo-signature": `v1=${hmacHex(s, `${timestamp}.${raw}`)}`,
    };
};

/**
 * Check that a webhook really came from Vorjo, and return its parsed body.
 *
 * If anything is wrong this throws a WebhookError. Its code says why: missing_header,
 * bad_timestamp, too_old, bad_signature or bad_json. Answer with a 401 and do nothing else.
 *
 * @param {object} options
 * @param {string|Buffer} options.body The raw body, exactly as it arrived. Never pass parsed JSON,
 *   because the signature covers the exact bytes.
 * @param {object|Headers|Map} options.headers The request's headers.
 * @param {string|string[]} options.secret Your signing secret. While you rotate it, pass a list
 *   with the newest first.
 * @param {number} [options.tolerance] How old a request may be, in seconds. Default 300.
 * @returns The parsed event.
 *
 * @example
 * const event = verifyWebhook({ body: rawBody, headers: req.headers, secret });
 */
export const verifyWebhook = ({
    body,
    headers,
    secret,
    tolerance = WEBHOOK_TOLERANCE,
    now = nowSeconds(),
} = {}) => {
    const raw = rawText(body),
        secrets = secretsOf(secret);
    const sig = header(headers, "x-vorjo-signature"),
        tsText = header(headers, "x-vorjo-timestamp");
    if (!sig || !tsText)
        throw new WebhookError(
            "missing_header",
            `This request has no ${!sig ? "X-Vorjo-Signature" : "X-Vorjo-Timestamp"} header, so it isn't from Vorjo.`,
        );
    if (!/^\d{1,12}$/.test(tsText.trim()))
        throw new WebhookError("bad_timestamp", "X-Vorjo-Timestamp isn't a time in Unix seconds.");
    const ts = Number(tsText.trim());
    // We check the signature first and the time second. That way a stranger learns nothing from
    // our answers, and a real delivery that's merely late gets a clear "too_old" message.
    //
    // After you press "Rotate" in the dashboard, Vorjo also sends X-Vorjo-Signature-Old for 24
    // hours. It's the same signature made with your old secret, so a server that hasn't been
    // updated yet keeps working.
    const sigs = [sig, header(headers, "x-vorjo-signature-old")]
        .filter(Boolean)
        .map((x) => x.trim());
    const ok = secrets.some((s) => {
        const want = `v1=${hmacHex(s, `${ts}.${raw}`)}`;
        return sigs.some((g) => safeEqual(g, want));
    });
    if (!ok)
        throw new WebhookError(
            "bad_signature",
            "The signature doesn't match. Check that you use this Gear's signing secret and the raw body, unchanged.",
        );
    if (Math.abs(now - ts) > tolerance)
        throw new WebhookError(
            "too_old",
            `This request was signed ${Math.abs(now - ts)} seconds ${now >= ts ? "ago" : "in the future"}: more than ${tolerance} seconds is treated as a replay. Check your server's clock.`,
        );
    let event;
    try {
        event = JSON.parse(raw);
    } catch {
        throw new WebhookError("bad_json", "The body isn't JSON.", 400);
    }
    if (!event || typeof event !== "object")
        throw new WebhookError("bad_json", "The body isn't a JSON object.", 400);
    // Webhooks set up from a site's Developers settings call the event "type". Give both names.
    if (event.event == null && typeof event.type === "string") event.event = event.type;
    return event;
};

/** Same check as verifyWebhook, but gives you true or false instead of throwing. */
export const isValidWebhook = (opts) => {
    try {
        verifyWebhook(opts);
        return true;
    } catch (e) {
        if (e instanceof TypeError) throw e;
        return false;
    }
};
