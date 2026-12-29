// Admin pages: your page opens inside the owner's Admin Panel, at an address like
// <your-url>?session=<token>&site=<site>.
//
// The session token tells you which site and which person opened the page. It's a signed token
// (a JWT made with your signing secret) that lasts 5 minutes, and never more than 10. Always
// check it before you show anything.
import crypto from "node:crypto";
import { hmacB64url, safeEqual, nowSeconds, GearError } from "./util.js";
import { SESSION } from "./rules.generated.js";

/** The Admin Panel's address. It's the only page allowed to show your admin pages in a frame. */
export const PORTAL_ORIGIN = "https://portal.vorjo.com";

export class SessionError extends GearError {
    constructor(code, message, status = 401) {
        super(code, message, status);
        this.name = "SessionError";
    }
}

const parse = (s) => {
    try {
        return JSON.parse(Buffer.from(String(s), "base64url").toString("utf8"));
    } catch {
        return null;
    }
};

/**
 * Make a session token, for your tests and the local simulator.
 * Pass a negative ttl to get one that has already expired. Returns { token, claims }.
 */
export const signSession = (secret, claims, ttl = SESSION.ttl, { issuer = PORTAL_ORIGIN } = {}) => {
    const iat = nowSeconds(),
        exp = ttl < 0 ? iat + ttl : iat + Math.min(SESSION.max, Math.max(30, ttl));
    const body = {
        iss: issuer,
        iat: ttl < 0 ? exp - 60 : iat,
        exp,
        jti: crypto.randomUUID(),
        ...claims,
    };
    const h = Buffer.from(
            JSON.stringify({
                alg: "HS256",
                typ: "JWT",
            }),
        ).toString("base64url"),
        p = Buffer.from(JSON.stringify(body)).toString("base64url");
    return { token: `${h}.${p}.${hmacB64url(secret, `${h}.${p}`)}`, claims: body };
};

/**
 * Check an admin page's session token and return what it says: which site, which install,
 * which page and which person.
 *
 * If the token is bad this throws a SessionError, with a code of malformed, bad_signature,
 * expired, wrong_app, wrong_kind, wrong_place or wrong_item. When that happens, show nothing.
 *
 * @param {string} token The value of ?session= from the page's address.
 * @param {object} options
 * @param {string|string[]} options.secret Your signing secret.
 * @param {string} options.gearId Your Gear's ID. A token made for a different Gear is refused.
 * @param {string} [options.kind] "page" for an admin page or "box" for a box beside an editor.
 * @param {string} [options.place] A box: the editor you expect ("product", "post", "order" or
 *   "customer").
 * @param {string} [options.item] A box: the ID of the item you expect.
 */
export const verifySession = (
    token,
    { secret, gearId, kind, place, item, now = nowSeconds() } = {},
) => {
    if (!gearId)
        throw new TypeError(
            "Give your Gear's ID (gearId), so a session made for another Gear is refused.",
        );
    if (!secret) throw new TypeError("Give your Gear's signing secret (vgs_…).");
    const [h, p, s, extra] = String(token || "").split(".");
    if (!h || !p || !s || extra !== undefined)
        throw new SessionError("malformed", "This isn't a session token from Vorjo.");
    if (parse(h)?.alg !== "HS256")
        throw new SessionError("malformed", "This isn't a session token from Vorjo.");
    const secrets = Array.isArray(secret) ? secret : [secret];
    if (!secrets.some((x) => x && safeEqual(s, hmacB64url(x, `${h}.${p}`))))
        throw new SessionError(
            "bad_signature",
            "The session token's signature doesn't match your signing secret.",
        );
    const c = parse(p);
    if (!c || !Number.isInteger(c.exp) || !Number.isInteger(c.iat))
        throw new SessionError("malformed", "This isn't a session token from Vorjo.");
    if (c.exp < now)
        throw new SessionError(
            "expired",
            "The session has expired. Ask the Admin Panel for a fresh one (vorjo:session), or reload the page.",
        );
    if (c.iat > now + 60 || c.exp - c.iat > SESSION.max)
        throw new SessionError("malformed", "This session token's times aren't possible.");
    if (c.aud !== gearId)
        throw new SessionError("wrong_app", "This session was made for another Gear.");
    // A token for a box doesn't open an admin page, and the other way round. Tokens made before
    // boxes existed don't say what they're for: those are admin pages.
    if (kind && (c.kind || "page") !== kind)
        throw new SessionError("wrong_kind", `This session isn't for a ${kind}.`);
    if (place !== undefined && c.place !== place)
        throw new SessionError("wrong_place", "This session is for a box beside another editor.");
    if (item !== undefined && String(c.item ?? "") !== String(item))
        throw new SessionError("wrong_item", "This session is for another item.");
    return c;
};

/**
 * The response headers an admin page needs, so that only the Admin Panel can show it in a frame.
 * Vorjo checks for them before approving your Gear and each time the page opens.
 *
 * Use them on every admin page response. Don't add an X-Frame-Options header next to them,
 * because it would block the Admin Panel too.
 */
export const adminPageHeaders = ({ portal = PORTAL_ORIGIN } = {}) => ({
    "content-security-policy": `frame-ancestors ${portal}`,
    "referrer-policy": "strict-origin",
    "cache-control": "no-store",
});
