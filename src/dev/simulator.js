// Sends your Gear what Vorjo would send, signed with a secret your local server also knows:
// the review's ping, the install notice (with a token for the mock API), shop events and the
// uninstall notice. It also makes signed links for widgets, setup pages and admin pages.
//
// The addresses in your manifest (like https://gear.example.com/webhooks) are swapped for your
// local server (like http://127.0.0.1:3000/webhooks), so you can try everything on your laptop.
import crypto from "node:crypto";
import { signWebhook } from "../webhooks.js";
import { signLink } from "../links.js";
import { signSession } from "../session.js";
import { checkManifest } from "../manifest.js";
import { fieldsOf } from "../validate.generated.js";
import { createPaymentSimulator } from "./payments.js";
import { SHOP, boxItem, dataFor } from "./samples.js";

/**
 * Take an address and point it at your local server. The path and query stay, and only the domain
 * part changes.
 */
export const localize = (url, localOrigin) => {
    const u = new URL(url),
        l = new URL(localOrigin);
    u.protocol = l.protocol;
    u.host = l.host;
    return u.href;
};
/**
 * Copy the manifest with all of its addresses (pages, webhook and install) pointed at your local
 * server.
 */
export const localizeManifest = (manifest, localOrigin) => {
    const origins = new Set([
        ...(manifest.origins || []),
        ...[
            manifest.install?.webhook,
            manifest.install?.configUrl,
            manifest.payment?.sessionUrl,
            manifest.payment?.verifyUrl,
            manifest.payment?.refundUrl,
            ...(manifest.webhooks || []).map((w) => w.url),
        ]
            .filter(Boolean)
            .map((u) => {
                try {
                    return new URL(u).origin;
                } catch {
                    return "";
                }
            }),
    ]);
    const walk = (v) => {
        if (typeof v === "string") {
            try {
                const u = new URL(v);
                if (origins.has(u.origin))
                    return u.pathname === "/" && !v.endsWith("/")
                        ? new URL(localOrigin).origin
                        : localize(v, localOrigin);
            } catch {}
            return v;
        }
        if (Array.isArray(v)) return v.map(walk);
        if (v && typeof v === "object")
            return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
        return v;
    };
    return walk(manifest);
};
// Fields with no value of their own, secrets (your Gear sees them only once the owner saves one),
// and fields whose value is a list.
const NO_DEFAULT = new Set(["heading", "secret", "connect", "action", "status"]),
    LISTS = new Set(["list", "multiselect", "products", "collections"]);
const defaults = (mf) =>
    Object.fromEntries(
        fieldsOf(mf)
            .filter((f) => !NO_DEFAULT.has(f.type))
            .map((f) => [
                f.key,
                f.default ??
                    (f.type === "toggle" || f.type === "checkbox"
                        ? false
                        : f.type === "number"
                          ? 0
                          : LISTS.has(f.type)
                            ? []
                            : ""),
            ]),
    );

/**
 * Create a simulator that sends your Gear signed events.
 *
 * @param {object} options
 * @param {object} options.manifest Your vorjo.gear.json, with its real addresses.
 * @param {string} options.local Your local server's address, like http://127.0.0.1:3000.
 * @param {string} options.secret The signing secret your local server was started with.
 * @param {object} options.api The mock API from createMockVorjo(). It provides the token and its
 * address.
 */
export const createSimulator = ({ manifest, local, secret, api, fetch: f = globalThis.fetch }) => {
    const mf = checkManifest(localizeManifest(manifest, local), {
            local: true,
        }).manifest,
        id = mf.id,
        shop = api?.shop || SHOP,
        installId = api?.installId || "1",
        buttons = fieldsOf(mf).filter((x) => x.type === "action");
    const payments = mf.payment
        ? createPaymentSimulator({
              manifest: mf,
              secret,
              shop,
              origin: api?.url,
              fetch: f,
          })
        : null;
    // The mock API hands your payment webhooks to it.
    if (payments && api) api.payments = payments;
    const deliver = async (url, event, data) => {
        const body = JSON.stringify({
            id: crypto.randomUUID(),
            event,
            createdAt: new Date().toISOString(),
            gear: { id },
            shop:
                event === "ping"
                    ? null
                    : { id: shop.id, slug: shop.slug, name: shop.name, url: shop.url },
            data,
        });
        const h = {
            "content-type": "application/json",
            "user-agent": "Vorjo-Gears/1 (local simulator)",
            "x-vorjo-event": event,
            "x-vorjo-delivery": JSON.parse(body).id,
            "x-vorjo-gear": id,
            ...(event === "ping" ? {} : { "x-vorjo-shop": shop.slug }),
            ...signWebhook(secret, body),
        };
        const t0 = Date.now();
        try {
            const r = await f(url, {
                method: "POST",
                headers: h,
                body,
                redirect: "manual",
                signal: AbortSignal.timeout(10e3),
            });
            const text = (await r.text()).slice(0, 300);
            return {
                url,
                event,
                status: r.status,
                ok: r.status >= 200 && r.status < 300,
                ms: Date.now() - t0,
                text,
            };
        } catch (e) {
            return {
                url,
                event,
                status: 0,
                ok: false,
                ms: Date.now() - t0,
                text: e?.cause?.code || e?.message || String(e),
            };
        }
    };
    const hooksFor = (event) => [
        ...new Set((mf.webhooks || []).filter((w) => w.event === event).map((w) => w.url)),
    ];
    return {
        manifest: mf,
        /** Send the signed "ping" that a review sends, to every webhook and install address. */
        ping: () =>
            Promise.all(
                [
                    ...new Set(
                        [mf.install?.webhook, ...(mf.webhooks || []).map((w) => w.url)].filter(
                            Boolean,
                        ),
                    ),
                ].map((u) =>
                    deliver(u, "ping", {
                        review: true,
                    }),
                ),
            ),
        /**
         * Send app.installed with the mock API's token to your install address, just like a real
         * install.
         */
        install: async () => {
            const data = {
                installId,
                scopes: mf.scopes || [],
                mode: "dev",
                apiBase: api ? api.apiBase : "https://api.vorjo.com/v1/admin",
                restBase: api ? `${api.url}/v1/sites/${shop.slug}` : "",
                accessToken: api?.token || `vgt_dev_${"x".repeat(30)}`,
            };
            const out = [];
            if (mf.install?.webhook)
                out.push(await deliver(mf.install.webhook, "app.installed", data));
            for (const u of hooksFor("app.installed").filter((u) => u !== mf.install?.webhook))
                out.push(
                    await deliver(u, "app.installed", {
                        ...data,
                        accessToken: "[sent once]",
                    }),
                );
            return out;
        },
        uninstall: async () => {
            const out = [],
                urls = new Set();
            if (mf.install?.webhook) {
                urls.add(mf.install.webhook);
                out.push(
                    await deliver(mf.install.webhook, "app.uninstalled", {
                        installId,
                    }),
                );
            }
            for (const u of hooksFor("app.uninstalled").filter((x) => !urls.has(x)))
                out.push(
                    await deliver(u, "app.uninstalled", {
                        installId,
                    }),
                );
            return out;
        },
        /**
         * Send one site event to every address that subscribed to it. Without your own data, we use
         * a sample.
         */
        send: async (event, data) =>
            Promise.all(
                hooksFor(event).map((u) =>
                    deliver(u, event, data ?? dataFor(event, api?.state || { products: [] })),
                ),
            ),
        /**
         * Send a signed POST to any address. This is how Ask Vorjo calls (ask.action and ask.tool)
         * are tried out.
         */
        post: deliver,
        /** Press an Action button on the settings form, or all of them. */
        action: (key) =>
            Promise.all(
                buttons
                    .filter((b) => !key || b.key === key)
                    .map((b) =>
                        deliver(b.url, "settings.action", {
                            installId,
                            action: b.key,
                            requestedBy: "Owner",
                        }),
                    ),
            ),
        /**
         * Press an action that you added to a list ("lists" in the manifest). Without ids, the
         * sample store's own products or orders are picked.
         */
        listAction: async (actionId, { ids, requestedBy = "Owner" } = {}) => {
            for (const [place, l] of Object.entries(mf.lists || {})) {
                const a = (l.actions || []).find((x) => !actionId || x.id === actionId);
                if (!a) continue;
                const some = { product: api?.state?.products, order: api?.state?.orders }[place];
                return deliver(a.url, "list.action", {
                    installId,
                    place,
                    action: a.id,
                    ids: (ids || (some || [{ id: "1" }]).map((x) => x.id)).map(String),
                    run: crypto.randomUUID(),
                    step: 1,
                    last: true,
                    requestedBy,
                });
            }
            return null;
        },
        /** The keys of the Action buttons on your settings form. */
        actions: () => buttons.map((b) => b.key),
        /** Vorjo's side of the payments, for a Payment Gear. See createPaymentSimulator. */
        payments,
        /** The list of events your manifest subscribes to. */
        events: () =>
            [...new Set((mf.webhooks || []).map((w) => w.event))].filter(
                (e) => !e.startsWith("app."),
            ),
        /** A widget's signed address, the way a site page would load it. */
        widgetUrl: (slot, { product } = {}) => {
            const w = (mf.widgets || []).find(
                (x) => x.type === "iframe" && (!slot || x.slot === slot),
            );
            if (!w) return null;
            return `${w.url}${w.url.includes("?") ? "&" : "?"}${signLink(secret, {
                kind: "widget",
                shop: shop.slug,
                install: installId,
                slot: w.slot,
                test: "1",
                ...(product || w.slot.startsWith("product.") || w.slot === "product"
                    ? { product: product || api?.state?.products?.[0]?.id || "903" }
                    : {}),
            })}`;
        },
        /** Your setup page's signed address. */
        setupUrl: () =>
            mf.install?.configUrl
                ? `${mf.install.configUrl}${mf.install.configUrl.includes("?") ? "&" : "?"}${signLink(
                      secret,
                      {
                          kind: "setup",
                          shop: shop.slug,
                          install: installId,
                      },
                  )}`
                : null,
        /** An admin page's address with a fresh session, the way the Admin Panel would open it. */
        adminPageUrl: (pageId) => {
            const pg = (mf.adminPages || []).find((p) => !pageId || p.id === pageId);
            if (!pg) return null;
            const { token } = signSession(secret, {
                aud: id,
                sub: "dev-owner",
                app: id,
                project: shop.id,
                site: shop.slug,
                install: installId,
                page: pg.id,
                owner: true,
                kind: "page",
            });
            return `${pg.url}${pg.url.includes("?") ? "&" : "?"}${new URLSearchParams({
                session: token,
                site: shop.slug,
            })}`;
        },
        /** A box's address with a fresh session, the way an editor would open it. */
        editorBoxUrl: (boxId, { item } = {}) => {
            const box = (mf.editorBoxes || []).find((b) => !boxId || b.id === boxId);
            if (!box) return null;
            const { token } = signSession(secret, {
                aud: id,
                sub: "dev-owner",
                app: id,
                project: shop.id,
                site: shop.slug,
                install: installId,
                box: box.id,
                place: box.place,
                item: String(item ?? boxItem(box.place, { customer: true }).item.id),
                owner: true,
                kind: "box",
            });
            return `${box.url}${box.url.includes("?") ? "&" : "?"}${new URLSearchParams({
                session: token,
                site: shop.slug,
            })}`;
        },
        settings: () => defaults(mf),
    };
};
