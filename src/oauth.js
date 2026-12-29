// OAuth 2 with PKCE, for unlisted and public Gears.
//
// How it works: the site owner approves your Gear on a consent page in their Admin Panel. Vorjo
// then sends them back to you with a one-time code, and your server swaps that code for the
// site's access token, using your client secret. Never do that swap in a browser.
//
// A code lasts 5 minutes and works once. If someone uses it a second time, Vorjo revokes the
// token it gave out, to be safe.
import crypto from "node:crypto";
import { API_BASE, VorjoError } from "./client.js";
import { PORTAL_ORIGIN } from "./session.js";

/**
 * Make a fresh PKCE pair: a secret "verifier" and the "challenge" made from it.
 * Send the challenge to Vorjo, and keep the verifier on your server (with the state) until the
 * owner comes back.
 */
export const createPkce = () => {
    const verifier = crypto.randomBytes(32).toString("base64url");
    return {
        verifier,
        challenge: crypto.createHash("sha256").update(verifier).digest("base64url"),
        method: "S256",
    };
};
/**
 * Make a random "state" value. Store it, and compare it when the owner comes back. That stops
 * other sites from tricking your server into finishing a sign-in the owner never started.
 */
export const createState = () => crypto.randomBytes(16).toString("base64url");

/**
 * Build the address of the consent page, where you send the site owner.
 *
 * @param {object} options
 * @param {string} options.gearId Your Gear's ID (OAuth calls it the client_id).
 * @param {string} options.redirectUri Where Vorjo sends the owner afterwards. It must match one of
 *   the oauth.redirectUrls in your manifest exactly.
 * @param {string} options.challenge From createPkce().
 * @param {string} options.state From createState().
 * @param {string} [options.site] The site's address name, if you already know it.
 * @param {string} [options.link] The install link value of an unlisted Gear, so the owner can
 *   install and approve in one step.
 */
export const authorizeUrl = ({
    gearId,
    redirectUri,
    challenge,
    state,
    site,
    link,
    scope,
    portal = PORTAL_ORIGIN,
}) => {
    if (!gearId || !redirectUri || !challenge || !state)
        throw new TypeError("authorizeUrl needs gearId, redirectUri, challenge and state.");
    const q = new URLSearchParams({
        client_id: gearId,
        redirect_uri: redirectUri,
        response_type: "code",
        code_challenge: challenge,
        code_challenge_method: "S256",
        state,
    });
    if (site) q.set("site", site);
    if (link) q.set("link", link);
    if (scope) q.set("scope", Array.isArray(scope) ? scope.join(" ") : scope);
    return `${String(portal).replace(/\/+$/, "")}/oauth/authorize?${q}`;
};

/**
 * Read the address the owner comes back to. Returns { code, state, site }.
 * If the owner said no, or something went wrong, this throws with the reason (like access_denied).
 */
export const readCallback = (url, { expectedState } = {}) => {
    const q = new URL(url, "http://x").searchParams;
    if (q.get("error"))
        throw Object.assign(new Error(q.get("error_description") || q.get("error")), {
            code: q.get("error"),
        });
    if (expectedState !== undefined && (!q.get("state") || q.get("state") !== expectedState))
        throw Object.assign(new Error("The state doesn't match: start again."), {
            code: "bad_state",
        });
    if (!q.get("code"))
        throw Object.assign(new Error("No code in the address."), {
            code: "invalid_request",
        });
    return { code: q.get("code"), state: q.get("state"), site: q.get("site") };
};

const post = async (fetchFn, url, form) => {
    const res = await fetchFn(url, {
        method: "POST",
        headers: {
            "content-type": "application/x-www-form-urlencoded",
            accept: "application/json",
        },
        body: new URLSearchParams(form).toString(),
        redirect: "error",
    });
    const text = await res.text();
    let j = null;
    try {
        j = JSON.parse(text);
    } catch {}
    if (!res.ok)
        throw new VorjoError({
            status: res.status,
            code: j?.error || "oauth_error",
            message: j?.error_description || `Vorjo answered ${res.status}.`,
            body: j,
            method: "POST",
            path: new URL(url).pathname,
        });
    return j || {};
};

/**
 * Swap the one-time code for the site's access token. Do it within 5 minutes, and only once.
 *
 * Run this on your server only: it sends your client secret (VORJO_CLIENT_SECRET, which is the
 * same value as your signing secret). Without it Vorjo answers 401 invalid_client.
 *
 * You get back { accessToken, scopes, installId, site, restBase, apiBase }. Turn it into an
 * install with installFromExchange() and save it in your token store.
 */
export const exchangeCode = async ({
    gearId,
    clientSecret,
    secret,
    code,
    redirectUri,
    verifier,
    apiBase = API_BASE,
    fetch: f = globalThis.fetch,
}) => {
    const cs = clientSecret || secret;
    if (!cs)
        throw new TypeError(
            "exchangeCode needs your Gear's client secret (clientSecret: process.env.VORJO_CLIENT_SECRET).",
        );
    const j = await post(f, `${String(apiBase).replace(/\/+$/, "")}/v1/oauth/token`, {
        grant_type: "authorization_code",
        client_id: gearId,
        client_secret: cs,
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
    });
    return {
        accessToken: j.access_token,
        tokenType: j.token_type,
        scopes: String(j.scope || "")
            .split(" ")
            .filter(Boolean),
        installId: j.install_id,
        site: j.site,
        restBase: j.rest_base,
        apiBase: j.api_base,
    };
};
/** Turn the answer from exchangeCode() into the install record your token store keeps. */
export const installFromExchange = (x) => ({
    shopId: String(x.site?.id || ""),
    shopSlug: x.site?.slug || "",
    shopName: x.site?.name || "",
    shopUrl: x.site?.url || "",
    installId: String(x.installId || ""),
    scopes: x.scopes || [],
    mode: "live",
    apiBase: x.apiBase || "",
    restBase: x.restBase || "",
    installedAt: new Date().toISOString(),
    token: x.accessToken,
});

/**
 * Hand a token back to Vorjo when the owner disconnects from inside your Gear. It always succeeds.
 */
export const revokeToken = async ({
    gearId,
    token,
    apiBase = API_BASE,
    fetch: f = globalThis.fetch,
}) => {
    await post(f, `${String(apiBase).replace(/\/+$/, "")}/v1/oauth/revoke`, {
        client_id: gearId,
        token,
    });
    return { ok: true };
};

/**
 * Ask Vorjo whether an admin page session is still good. It also checks that your Gear is still
 * installed there. Returns { valid, claims, error }.
 */
export const verifySessionRemote = async ({
    session,
    secret,
    expectKind = "page",
    expectPlace,
    expectItem,
    apiBase = API_BASE,
    fetch: f = globalThis.fetch,
}) => {
    const res = await f(`${String(apiBase).replace(/\/+$/, "")}/v1/apps/session/verify`, {
        method: "POST",
        headers: {
            authorization: `Bearer ${secret}`,
            "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
            token: session,
            expect_kind: expectKind,
            ...(expectPlace === undefined ? {} : { expect_place: String(expectPlace) }),
            ...(expectItem === undefined ? {} : { expect_item: String(expectItem) }),
        }).toString(),
    });
    const j = await res.json().catch(() => ({}));
    return { valid: !!j.valid, claims: j.claims, error: j.error };
};
