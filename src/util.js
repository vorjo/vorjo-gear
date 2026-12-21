// Small helpers shared by the rest of the SDK. They only use Node's own modules.
import crypto from "node:crypto";

export const nowSeconds = () => Math.floor(Date.now() / 1000);
export const hmacHex = (secret, text) =>
    crypto.createHmac("sha256", secret).update(text).digest("hex");
export const hmacB64url = (secret, text) =>
    crypto.createHmac("sha256", secret).update(text).digest("base64url");

/**
 * Compare two strings in constant time, so timing can't leak anything. Different lengths are simply
 * "not equal".
 */
export const safeEqual = (a, b) => {
    const x = Buffer.from(String(a ?? ""), "utf8"),
        y = Buffer.from(String(b ?? ""), "utf8");
    return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
};

/**
 * Read one header from a plain object (any letter case), a Headers object or a Map. If it's a list,
 * you get the first value.
 */
export const header = (headers, name) => {
    if (!headers) return undefined;
    const want = name.toLowerCase();
    if (typeof headers.get === "function") {
        const v = headers.get(name) ?? headers.get(want);
        return v == null ? undefined : Array.isArray(v) ? v[0] : String(v);
    }
    for (const [k, v] of Object.entries(headers))
        if (k.toLowerCase() === want)
            return v == null ? undefined : Array.isArray(v) ? String(v[0]) : String(v);
    return undefined;
};

/** An error with a short code, a plain-English message, and an HTTP status you can answer with. */
export class GearError extends Error {
    constructor(code, message, status = 400) {
        super(message);
        this.name = "GearError";
        this.code = code;
        this.status = status;
    }
}

/**
 * Turn a raw request body (a string, Buffer or Uint8Array) into text. If you hand us already-parsed
 * JSON, we say so, because that's a common mistake.
 */
export const rawText = (body) => {
    if (typeof body === "string") return body;
    if (body instanceof Uint8Array)
        return Buffer.from(body.buffer, body.byteOffset, body.byteLength).toString("utf8");
    if (body instanceof ArrayBuffer) return Buffer.from(body).toString("utf8");
    throw new TypeError(
        "Pass the raw body (a string or Buffer) exactly as it arrived, before any JSON parsing. The signature is over the raw bytes: a parsed and re-serialized body won't match.",
    );
};

/**
 * The signing secrets to try, newest first. An empty secret means setup went wrong, so we say so.
 */
export const secretsOf = (secret) => {
    const list = (Array.isArray(secret) ? secret : [secret])
        .map((s) => (s == null ? "" : String(s)))
        .filter(Boolean);
    if (!list.length)
        throw new TypeError(
            "Give your Gear's signing secret (vgs_…, from the Developer dashboard). Set it as an environment variable, never in your code.",
        );
    return list;
};

/**
 * A short, safe hint about a secret or token for messages (its last 4 characters), never the whole
 * thing.
 */
export const hint = (t) => (t ? `…${String(t).slice(-4)}` : "none");
