// Signed links: the query string Vorjo adds to a widget frame's address and to your setup page
// (install.configUrl).
//
// The "sig" part is an HMAC-SHA256 of all the other parameters, made with your signing secret.
// The parameters are sorted by name and joined like key=value&key=value, with each value
// URL-encoded. It's the same recipe Vorjo uses when it signs the link.
import { hmacHex, safeEqual, nowSeconds, GearError } from "./util.js";

/** A signed link works for 10 minutes. */
export const LINK_MAX_AGE = 600;

export class LinkError extends GearError {
    constructor(code, message, status = 401) {
        super(code, message, status);
        this.name = "LinkError";
    }
}

const canonical = (entries) =>
    entries
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
        .join("&");

/**
 * Make a signed query string, for your tests and the local simulator.
 *
 * @example
 * signLink(secret, { kind: "widget", shop, install, slot });
 * // "install=...&kind=widget&...&sig=..."
 */
export const signLink = (secret, params, ts = nowSeconds()) => {
    const base = canonical(
        Object.entries({
            ...params,
            ts: String(ts),
        }).map(([k, v]) => [k, String(v)]),
    );
    return `${base}&sig=${hmacHex(secret, base)}`;
};

/**
 * Check a signed link and return its parameters (kind, shop, install and so on).
 *
 * It throws a LinkError if the link isn't a fresh, genuine link from Vorjo for this kind of page.
 * The error's code is wrong_kind, bad_signature or too_old.
 *
 * @param {object} options
 * @param {string|URLSearchParams} options.url The full address, just the "?query", or a
 *   URLSearchParams.
 * @param {"widget"|"setup"} options.kind Which page you're checking: "widget" inside a widget,
 *   "setup" on your setup page. You must say, because widget links are public (any shop visitor
 *   gets one). A setup page that accepted a widget link would let strangers act as the owner.
 */
export const verifyLink = (
    url,
    { secret, kind, maxAge = LINK_MAX_AGE, now = nowSeconds() } = {},
) => {
    if (kind !== "widget" && kind !== "setup")
        throw new TypeError(
            'Say which kind of link this page takes: kind: "widget" or kind: "setup".',
        );
    if (!secret) throw new TypeError("Give your Gear's signing secret (vgs_…).");
    const q =
        url instanceof URLSearchParams
            ? new URLSearchParams(url)
            : new URLSearchParams(
                  String(url).includes("?")
                      ? String(url).slice(String(url).indexOf("?") + 1)
                      : String(url),
              );
    const sig = q.get("sig") || "";
    q.delete("sig");
    if (q.get("kind") !== kind)
        throw new LinkError(
            "wrong_kind",
            kind === "setup"
                ? "This isn't a setup link. Widget links are public and are never accepted on the setup page."
                : `This isn't a ${kind} link.`,
        );
    const base = canonical([...q.keys()].map((k) => [k, q.get(k)]));
    const secrets = Array.isArray(secret) ? secret : [secret];
    if (!secrets.some((s) => s && safeEqual(sig, hmacHex(s, base))))
        throw new LinkError(
            "bad_signature",
            "This link's signature doesn't match. It wasn't made by Vorjo for this Gear, or it was changed.",
        );
    const ts = Number(q.get("ts"));
    if (!Number.isFinite(ts) || Math.abs(now - ts) > maxAge)
        throw new LinkError(
            "too_old",
            "This link has expired (links last 10 minutes). Reload the page.",
        );
    return Object.fromEntries(q.entries());
};
