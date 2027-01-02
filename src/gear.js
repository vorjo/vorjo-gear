// createGear gives your server one object that does the careful parts for you.
//
// For every webhook it:
//   - checks the signature, so you know the request really came from Vorjo,
//   - answers Vorjo's "ping" check,
//   - saves each site's access token when your Gear is installed, and forgets it on uninstall,
//   - skips deliveries it has already handled, because webhooks can arrive twice,
//   - hands your code a ready-to-use API client for the right shop.
//
// It also checks admin page sessions and the signed links used by widgets and setup pages.
import { verifyWebhook, WebhookError } from "./webhooks.js";
import { verifyLink, LinkError } from "./links.js";
import { verifySession, SessionError, PORTAL_ORIGIN, adminPageHeaders } from "./session.js";
import { verifyPaymentSession, verifyPaymentCall, sendPaymentEvent } from "./payments.js";
import { VorjoClient } from "./client.js";
import { MemoryTokenStore } from "./store.js";
import { header, GearError } from "./util.js";

const json = (status, obj) => ({
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify(obj),
});
const defaultLogger = {
    info: (...a) => console.log("[vorjo-gear]", ...a),
    warn: (...a) => console.warn("[vorjo-gear]", ...a),
    error: (...a) => console.error("[vorjo-gear]", ...a),
};
const silent = { info() {}, warn() {}, error() {} };

export class Gear {
    #secret;
    #handlers = new Map();
    #ask = new Map();
    #seen = new Map();
    #busy = new Set();
    /**
     * Create your Gear. Most people call createGear() instead of using this directly.
     *
     * @param {object} options
     * @param {string} options.id Your Gear's ID, like "my-gear-k7q2m9xd".
     * @param {string|string[]} options.secret Your signing secret (vgs_...) from the Developer
     *   dashboard. While you rotate it, pass both the new and the old one in a list, newest first.
     * @param {object} [options.store] Where each site's token is kept. The default keeps them in
     *   memory, which is fine for trying things out. Use your own database in production.
     * @param {string} [options.apiBase] Point the API clients somewhere else. Only the local
     *   simulator needs this. Normally the install notice says where Vorjo's API is.
     * @param {string} [options.portal] The Admin Panel's address, used for admin page headers.
     * @param {object|null} [options.logger] An object with info, warn and error, or null to stay
     *   quiet. Tokens are never logged.
     * @param {typeof fetch} [options.fetch] Your own fetch, passed to every API client.
     */
    constructor({
        id,
        secret,
        store = new MemoryTokenStore(),
        apiBase = null,
        portal = PORTAL_ORIGIN,
        logger = defaultLogger,
        fetch,
        clientOptions = {},
    } = {}) {
        if (!id || !/^[a-z][a-z0-9-]{2,39}$/.test(String(id)))
            throw new TypeError(
                `Give your Gear's ID, like "my-gear" (3-40 lowercase letters, numbers or dashes). Got ${JSON.stringify(id)}.`,
            );
        if (!secret || (Array.isArray(secret) && !secret.filter(Boolean).length))
            throw new TypeError(
                "Give your Gear's signing secret (vgs_…, from the Developer dashboard). Read it from an environment variable, never write it in your code.",
            );
        this.id = String(id);
        this.#secret = secret;
        this.store = store;
        this.apiBase = apiBase;
        this.portal = portal;
        this.log = logger === null ? silent : logger;
        this.clientOptions = { ...clientOptions, ...(fetch ? { fetch } : {}) };
    }

    /**
     * Run your code when an event arrives, like "order.paid" or "inventory.low".
     * Use "*" to hear about every event.
     *
     * Your handler gets the event, plus { shop, install, client, deliveryId }. The client is
     * already set up for the site that sent the event. If your handler throws, Vorjo sends the
     * event again later.
     *
     * @example
     * gear.on("order.paid", async (event, { client }) => {
     *     await client.orders.addNote(event.data.id, "Thanks for your order!");
     * });
     */
    on(event, handler) {
        if (typeof handler !== "function")
            throw new TypeError("on(event, handler): the handler must be a function");
        const l = this.#handlers.get(event) || [];
        l.push(handler);
        this.#handlers.set(event, l);
        return this;
    }
    /**
     * Answer an Ask Vorjo action that you listed in your manifest's "ask" section.
     * Whatever your handler returns is sent back to the site owner.
     *
     * @example
     * gear.askAction("push_order", async (params, { client }) => ({ message: "Done!" }));
     */
    askAction(id, handler) {
        this.#ask.set(`action:${id}`, handler);
        return this;
    }
    /**
     * Answer an Ask Vorjo question (a "tool") that you listed in your manifest. Works like
     * askAction.
     */
    askTool(id, handler) {
        this.#ask.set(`tool:${id}`, handler);
        return this;
    }

    /**
     * Answer a button (a field of type "action") on your settings form, by its key.
     * The owner sees the message you return. If your handler throws, they see its message instead.
     *
     * @example
     * gear.settingsAction("checkKeys", async ({ client }) => {
     *     const settings = await client.settings();
     *     return { message: settings.apiKey ? "Your key works." : "Add your key first." };
     * });
     */
    settingsAction(key, handler) {
        this.#ask.set(`button:${key}`, handler);
        return this;
    }

    /**
     * Do an action that you added to a list in your manifest's "lists" part, by its id.
     *
     * You get the ids the owner picked, up to 500 at a time. Return how many you did, which ones
     * failed and why, and a message if you like. The owner sees all of it as plain text. Answer
     * within 10 seconds: for longer work, start it, say so in the message, and update your column
     * when it's done. If your handler throws, the owner sees its message.
     *
     * @example
     * gear.onListAction("list", async ({ place, ids, client }) => {
     *     await client.rest.lists.set(place, ids.map((id) => ({ id, values: { state: "listed" } })));
     *     return { done: ids.length, message: "They're live in a few minutes." };
     * });
     */
    onListAction(id, handler) {
        if (typeof handler !== "function")
            throw new TypeError("onListAction(id, handler): the handler must be a function");
        this.#ask.set(`list:${id}`, handler);
        return this;
    }

    /** Get an API client for one install, or null if we don't have a token for it. */
    client(install) {
        if (!install?.token) return null;
        return new VorjoClient({
            token: install.token,
            apiBase: this.apiBase || install.apiBase || undefined,
            site: install.shopSlug || "me",
            ...this.clientOptions,
        });
    }
    /**
     * Get the API client for a site, looked up by its id or its address name.
     * Returns null if your Gear isn't installed there.
     */
    async clientFor(shop) {
        const i = (await this.store.get(shop)) || (await this.store.findBySlug?.(shop));
        return this.client(i);
    }

    /**
     * Handle one incoming webhook request.
     *
     * Pass the raw body and the headers, then answer the request with what this returns
     * ({ status, headers, body }). The adapters in @vorjo/gear-sdk/node, /express and /fetch do all of
     * this for you, so you only need this method if you use another framework.
     */
    async webhook({ body, headers }) {
        // Step 1: make sure the request really came from Vorjo.
        let ev;
        try {
            ev = verifyWebhook({
                body,
                headers,
                secret: this.#secret,
            });
        } catch (e) {
            if (e instanceof TypeError) throw e;
            this.log.warn(`Refused a webhook: ${e.message}`);
            return json(e.status || 401, {
                error: e.code || "invalid",
            });
        }
        // Step 2: make sure it was meant for this Gear and not another one.
        const gearIs = header(headers, "x-vorjo-gear") || ev.gear?.id;
        if (gearIs && gearIs !== this.id) {
            this.log.warn(
                `Refused a webhook for another Gear (${gearIs}). Each Gear has its own signing secret.`,
            );
            return json(401, {
                error: "wrong_gear",
            });
        }
        const name = ev.event,
            delivery = header(headers, "x-vorjo-delivery") || ev.id || "";
        // Step 3: answer the simple checks right away.
        if (name === "ping")
            return json(200, {
                ok: true,
            });
        if (name === "ask.action" || name === "ask.tool") return this.#askCall(ev);
        if (
            name === "settings.action" &&
            (this.#ask.has(`button:${ev.data?.action}`) ||
                !(this.#handlers.has(name) || this.#handlers.has("*")))
        )
            return this.#askCall(ev);
        if (name === "list.action") {
            // Vorjo sends each step of an action once, so a second copy isn't from a person.
            if (!delivery || this.#seen.has(delivery))
                return json(409, {
                    error: "This action was already sent.",
                });
            this.#remember(delivery);
            return this.#askCall(ev);
        }
        // Step 4: webhooks can arrive twice, so skip a delivery we've already handled.
        if (delivery && (this.#seen.has(delivery) || this.#busy.has(delivery)))
            return json(200, {
                ok: true,
                duplicate: true,
            });
        if (delivery) this.#busy.add(delivery);
        try {
            // Step 5: save the token on install, then run your handlers with a ready client.
            const shop = ev.shop || null;
            if (name === "app.installed") await this.#installed(ev);
            const install = shop?.id ? await this.store.get(shop.id) : null;
            const ctx = {
                shop,
                install,
                client: this.client(install),
                deliveryId: delivery,
                gear: this,
            };
            for (const h of [
                ...(this.#handlers.get(name) || []),
                ...(this.#handlers.get("*") || []),
            ])
                await h(ev, ctx);
            // After an uninstall, forget the site's token. It no longer works anyway.
            if (
                name === "app.uninstalled" &&
                shop?.id &&
                install &&
                String(install.installId) === String(ev.data?.installId ?? install.installId)
            ) {
                await this.store.delete(shop.id);
                this.log.info(`Uninstalled from ${shop.slug || shop.id}: its token was deleted.`);
            }
            // Remember this delivery (up to 5000 of them) so a repeat is skipped.
            if (delivery) this.#remember(delivery);
            return json(200, {
                ok: true,
            });
        } catch (e) {
            this.log.error(
                `Handling ${name}${ev.shop?.slug ? ` for ${ev.shop.slug}` : ""} failed: ${e?.message || e}. Vorjo will send it again.`,
            );
            return json(500, {
                error: "handler_failed",
            });
        } finally {
            if (delivery) this.#busy.delete(delivery);
        }
    }
    #remember(delivery) {
        this.#seen.set(delivery, Date.now());
        if (this.#seen.size > 5000) this.#seen.delete(this.#seen.keys().next().value);
    }
    async #installed(ev) {
        const d = ev.data || {},
            shop = ev.shop || {};
        if (!shop.id) return;
        const install = {
            shopId: String(shop.id),
            shopSlug: shop.slug || "",
            shopName: shop.name || "",
            shopUrl: shop.url || "",
            installId: String(d.installId ?? ""),
            scopes: Array.isArray(d.scopes) ? d.scopes : [],
            mode: d.mode || "live",
            apiBase: d.apiBase || "",
            restBase: d.restBase || "",
            installedAt: ev.createdAt || new Date().toISOString(),
            token: null,
        };
        if (typeof d.accessToken === "string" && d.accessToken.startsWith("vgt_"))
            install.token = d.accessToken;
        else if (d.oauth) {
            this.log.info(`Installed on ${shop.slug}: get its token with OAuth (exchangeCode).`);
            const was = await this.store.get(shop.id);
            if (was?.token) install.token = was.token;
        }
        await this.store.set(install.shopId, install);
        this.log.info(
            `Installed on ${shop.slug || shop.id} (install ${install.installId}, ${install.mode}, permissions: ${install.scopes.join(", ") || "none"}).`,
        );
    }
    async #askCall(ev) {
        const kind =
                { "ask.action": "action", "ask.tool": "tool", "list.action": "list" }[ev.event] ||
                "button",
            id = ev.data?.[kind === "tool" ? "tool" : "action"],
            h = this.#ask.get(`${kind}:${id}`);
        if (!h)
            return json(404, {
                error: `This Gear doesn't answer the ${kind} "${id}".`,
            });
        const install = ev.shop?.id ? await this.store.get(ev.shop.id) : null,
            ctx = {
                shop: ev.shop,
                install,
                client: this.client(install),
                requestedBy: ev.data?.requestedBy || "",
                event: ev,
            };
        try {
            if (kind === "list") {
                const { place, ids = [], run, step = 1, last = true } = ev.data || {},
                    did = (await h({ ...ctx, place, ids: ids.map(String), run, step, last })) || {};
                return json(200, { ok: true, ...did });
            }
            const answer = await (kind === "button" ? h(ctx) : h(ev.data?.params || {}, ctx));
            return json(200, answer || {});
        } catch (e) {
            return json(422, {
                error: String(e?.message || e).slice(0, 200),
            });
        }
    }

    /**
     * Save a token you got another way, such as the one the Developer dashboard shows for a
     * private Gear. We ask Vorjo which site it belongs to, so you don't have to say.
     */
    async addInstall({ token, apiBase } = {}) {
        const c = new VorjoClient({
            token,
            apiBase: this.apiBase || apiBase || undefined,
            ...this.clientOptions,
        });
        const r = await c.shop(),
            s = r.shop || {};
        if (r.gear?.id && r.gear.id !== this.id)
            throw new GearError(
                "wrong_gear",
                `That token belongs to the Gear "${r.gear.id}", not "${this.id}".`,
                400,
            );
        const install = {
            shopId: String(s.id),
            shopSlug: s.slug || "",
            shopName: s.name || "",
            shopUrl: s.url || "",
            installId: String(r.gear?.installId ?? ""),
            scopes: r.scopes || [],
            mode: r.gear?.mode || "live",
            apiBase: `${c.apiBase}/v1/admin`,
            restBase: `${c.apiBase}/v1/sites/${s.slug}`,
            installedAt: new Date().toISOString(),
            token,
        };
        await this.store.set(install.shopId, install);
        this.log.info(`Added the token for ${install.shopSlug} (install ${install.installId}).`);
        return install;
    }

    /**
     * Check the session that the Admin Panel adds to your admin page's address (?session=...).
     *
     * If it's good, you get { claims, shop, install, client } for the person and shop that opened
     * the page. If not, this throws a SessionError. In that case answer with a 401 and show
     * nothing.
     */
    async adminSession(token) {
        return this.#session(token, { kind: "page" });
    }
    /**
     * Check the session that the Admin Panel adds to a box's address (?session=...). It names the
     * place and the item, so pass the ones a request is about and a token for another item is
     * refused:
     *
     *   const { claims, client } = await gear.boxSession(token, { place: "product", item: id });
     *
     * claims.item is empty for a product or post that isn't saved yet.
     */
    async boxSession(token, { place, item } = {}) {
        return this.#session(token, { kind: "box", place, item });
    }
    async #session(token, expect) {
        const claims = verifySession(token, {
            secret: this.#secret,
            gearId: this.id,
            ...expect,
        });
        const install = await this.store.get(claims.project);
        if (
            !install ||
            String(install.installId) !== String(claims.install) ||
            (install.shopSlug && claims.site && install.shopSlug !== claims.site)
        )
            throw new SessionError(
                "not_installed",
                "This Gear has no token for that site. Reinstall it there.",
            );
        return {
            claims,
            shop: { id: claims.project, slug: claims.site },
            install,
            client: this.client(install),
        };
    }
    /**
     * Check the signed address of a widget frame.
     * Widgets are public: anyone who opens the site page can see them, so only show information
     * the page already shows.
     */
    widget(url) {
        return this.#link(url, "widget");
    }
    /**
     * Check the signed address of your setup page (the one you gave as install.configUrl).
     * A widget's address is refused here, because widget links are public.
     */
    setup(url) {
        return this.#link(url, "setup");
    }
    async #link(url, kind) {
        const params = verifyLink(url, {
            secret: this.#secret,
            kind,
        });
        const install = await this.store.findBySlug?.(params.shop);
        if (!install || String(install.installId) !== String(params.install))
            throw new LinkError(
                "not_installed",
                "This Gear has no token for that site. Reinstall it there.",
            );
        return {
            params,
            shop: { id: install.shopId, slug: params.shop },
            install,
            client: this.client(install),
        };
    }

    /*
     * Payment Gears
     */

    /**
     * Open the payment session in your payment page's address (?session=...). Throws a
     * PaymentError when it's changed, expired or for another Gear: answer with its status.
     */
    paymentSession(token) {
        return verifyPaymentSession(token, {
            secret: this.#secret,
            gearId: this.id,
        });
    }
    /**
     * Check a verify or refund call from Vorjo and get its parsed body. Throws a WebhookError
     * when it isn't signed by Vorjo for this Gear: answer with its status (401).
     */
    paymentCall({ body, headers }) {
        return verifyPaymentCall({
            body,
            headers,
            secret: this.#secret,
            gearId: this.id,
        });
    }
    /**
     * Tell Vorjo how a payment went. Save the payment first: Vorjo calls your verifyUrl before it
     * answers. See sendPaymentEvent for what you can send and what you get back.
     *
     * @example
     * const answer = await gear.sendPaymentEvent(session, { reference: payment.id });
     */
    sendPaymentEvent(session, event) {
        return sendPaymentEvent(session, event, {
            gearId: this.id,
            secret: this.#secret,
            fetch: this.clientOptions.fetch,
        });
    }

    /**
     * The headers every admin page response needs. They make sure only the Admin Panel can show
     * your page.
     */
    adminPageHeaders() {
        return adminPageHeaders({
            portal: this.portal,
        });
    }
}

/**
 * Create your Gear. This is the first thing most servers do.
 *
 * @example
 * const gear = createGear({
 *     id: process.env.VORJO_GEAR_ID,
 *     secret: process.env.VORJO_SIGNING_SECRET,
 * });
 */
export const createGear = (options) => new Gear(options);
export { WebhookError, LinkError, SessionError };
