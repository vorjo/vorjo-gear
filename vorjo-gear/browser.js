// Browser helpers for your admin page or widget. They let your page talk to the page that
// shows it in a frame (the Admin Panel, or the site's own page).
//
// This file uses no Node modules, so you can bundle it or serve it as it is. The starters serve
// it at /vorjo-browser.js.
//
//   // Inside the Admin Panel:
//   const panel = connectAdminPage();
//   panel.autoResize();
//   panel.toast("Saved");
//   panel.navigate("orders");
//
//   // A fresh session token arrives every 4 minutes, or when you call refreshSession():
//   panel.onSession((session) => { ... });
//
//   // Inside a box beside an editor (product, blog post, order or customer):
//   const box = connectEditorBox();
//   box.autoResize();
//   box.onItem(({ item }) => { ... }); // what the owner has open, unsaved text included
//   const answer = await box.suggest("title", "A better title"); // the owner applies it, or not
//
//   // Inside a widget on the site's pages:
//   const widget = connectWidget();
//   widget.autoResize();
//   widget.hide(); // nothing to show: take no space
//   buyButton.onclick = () => widget.checkout([{ variant: "123", quantity: 1 }]);

export const PORTAL_ORIGIN = "https://portal.vorjo.com";

const post = (msg, origin) => {
    if (typeof window !== "undefined" && window.parent && window.parent !== window)
        window.parent.postMessage(msg, origin);
};
const watchHeight = (send) => {
    let last = 0;
    const measure = () => {
        const h = Math.ceil(document.documentElement.scrollHeight);
        if (h !== last) {
            last = h;
            send(h);
        }
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(document.documentElement);
    return () => ro?.disconnect();
};

/**
 * Connect your admin page to the Admin Panel around it.
 * For safety, we only send messages to the Admin Panel's address and only read messages from it.
 */
export const connectAdminPage = ({ portal = PORTAL_ORIGIN } = {}) => {
    const listeners = new Set();
    const onMessage = (e) => {
        if (e.origin !== portal || e.data?.type !== "vorjo:session") return;
        for (const f of listeners) f(e.data.session, e.data.expiresAt);
    };
    if (typeof window !== "undefined") window.addEventListener("message", onMessage);
    post(
        {
            type: "vorjo:ready",
        },
        portal,
    );
    return {
        /** Set the frame's height in pixels, anywhere from 120 to 8000. */
        resize: (height) =>
            post(
                {
                    type: "vorjo:resize",
                    height: Math.round(height),
                },
                portal,
            ),
        /**
         * Keep the frame exactly as tall as your page. Returns a function that stops doing that.
         */
        autoResize: () =>
            watchHeight((h) =>
                post(
                    {
                        type: "vorjo:resize",
                        height: Math.max(120, Math.min(8000, h)),
                    },
                    portal,
                ),
            ),
        /**
         * Show a short message in the Admin Panel (up to 140 characters). Use tone "error" for a
         * problem.
         */
        toast: (message, tone) =>
            post(
                {
                    type: "vorjo:toast",
                    message: String(message),
                    ...(tone ? { tone } : {}),
                },
                portal,
            ),
        /** Open one of the site's Admin Panel pages, like "orders" or "products". */
        navigate: (path) =>
            post(
                {
                    type: "vorjo:navigate",
                    path: String(path),
                },
                portal,
            ),
        /** Ask for a fresh session token right now. */
        refreshSession: () =>
            post(
                {
                    type: "vorjo:session",
                },
                portal,
            ),
        /**
         * Run your function each time a fresh token arrives, with (session, expiresAt). Returns a
         * function that stops listening.
         */
        onSession: (f) => {
            listeners.add(f);
            return () => listeners.delete(f);
        },
        /** The session token from this page's address (?session=...). */
        initialSession: () =>
            typeof location !== "undefined"
                ? new URLSearchParams(location.search).get("session")
                : null,
        close: () => {
            if (typeof window !== "undefined") window.removeEventListener("message", onMessage);
            listeners.clear();
        },
    };
};

/**
 * Connect your box to the editor around it. You get the item the owner has open and can suggest
 * a value for some of its fields. Vorjo shows the suggestion and the owner decides: a box can't
 * change or save anything itself.
 * For safety, we only send messages to the Admin Panel's address and only read messages from it.
 */
export const connectEditorBox = ({ portal = PORTAL_ORIGIN } = {}) => {
    const itemListeners = new Set(),
        sessionListeners = new Set(),
        waiting = new Map();
    let last = null,
        n = 0;
    const onMessage = (e) => {
        if (e.origin !== portal || e.source !== window.parent) return;
        const m = e.data;
        if (m?.type === "vorjo:hello") {
            // The Admin Panel asks if we're here, for example after this page was reloaded.
            post({ type: "vorjo:ready" }, portal);
        } else if (m?.type === "vorjo:item") {
            last = {
                place: m.place,
                item: m.item,
                leftOut: m.leftOut || [],
                can: m.can || [],
                look: m.look,
            };
            for (const f of itemListeners) f(last);
        } else if (m?.type === "vorjo:session") {
            for (const f of sessionListeners) f(m.session, m.expiresAt);
        } else if (m?.type === "vorjo:suggest" && waiting.has(m.id)) {
            // "shown" means the owner sees it now. The final answer comes when they decide.
            if (m.status === "shown") return;
            waiting.get(m.id)({
                status: m.status,
                ...(m.reason ? { reason: m.reason } : {}),
            });
            waiting.delete(m.id);
        }
    };
    if (typeof window !== "undefined") window.addEventListener("message", onMessage);
    post({ type: "vorjo:ready" }, portal);
    return {
        /** Set the box's height in pixels, up to 420. A taller page scrolls inside the box. */
        resize: (height) => post({ type: "vorjo:resize", height: Math.round(height) }, portal),
        /** Keep the box as tall as your page. Returns a function that stops doing that. */
        autoResize: () =>
            watchHeight((h) =>
                post({ type: "vorjo:resize", height: Math.max(40, Math.min(420, h)) }, portal),
            ),
        /**
         * Run your function with { place, item, leftOut, can, look } now and each time the owner
         * changes something. leftOut names the customer details the owner didn't share, and can
         * lists the fields you may suggest. Returns a function that stops listening.
         */
        onItem: (f) => {
            itemListeners.add(f);
            if (last) f(last);
            return () => itemListeners.delete(f);
        },
        /**
         * Suggest a value for a field in the editor, like "title" or "seo.description". Resolves
         * when the owner answers: { status: "applied" | "dismissed" | "replaced" | "refused",
         * reason }. Plain text or Markdown only: a value with HTML is refused.
         */
        suggest: (field, value) =>
            new Promise((resolve) => {
                const id = `s${++n}`;
                waiting.set(id, resolve);
                post({ type: "vorjo:suggest", id, field: String(field), value }, portal);
            }),
        /** Nothing to show for this item: the box says so in one quiet line. */
        empty: () => post({ type: "vorjo:empty" }, portal),
        /** Ask for a fresh session token right now. One arrives every 4 minutes by itself. */
        refreshSession: () => post({ type: "vorjo:session" }, portal),
        /** Run your function each time a fresh token arrives, with (session, expiresAt). */
        onSession: (f) => {
            sessionListeners.add(f);
            return () => sessionListeners.delete(f);
        },
        /** The session token from this page's address (?session=...). */
        initialSession: () =>
            typeof location !== "undefined"
                ? new URLSearchParams(location.search).get("session")
                : null,
        close: () => {
            if (typeof window !== "undefined") window.removeEventListener("message", onMessage);
            itemListeners.clear();
            sessionListeners.clear();
            waiting.clear();
        },
    };
};

/**
 * Connect your widget to the site page around it.
 * The site can be on any domain, so we can't limit who receives messages. That's why a widget
 * should never send anything private.
 */
export const connectWidget = () => {
    // The browser tells the page whether the shopper just clicked in this frame. The page only
    // acts on checkout() and open() when they did.
    const send = (message) => {
        if (typeof window !== "undefined" && window.parent && window.parent !== window)
            window.parent.postMessage(message, {
                targetOrigin: "*",
                includeUserActivation: true,
            });
    };
    let asked = null;
    // Ask what this page can do. The page may still be loading, so keep asking for 10 seconds.
    const ready = () =>
        (asked ||= new Promise((resolve) => {
            if (typeof window === "undefined" || window.parent === window) return resolve([]);
            let left = 20;
            const done = (can) => {
                clearInterval(timer);
                window.removeEventListener("message", onMessage);
                resolve(can);
            };
            const onMessage = (e) => {
                if (e.source === window.parent && e.data?.type === "vorjo:ready")
                    done(Array.isArray(e.data.can) ? e.data.can : []);
            };
            const ask = () => (left-- > 0 ? send({ type: "vorjo:ready" }) : done([]));
            const timer = setInterval(ask, 500);
            window.addEventListener("message", onMessage);
            ask();
        }));
    const whenReady = (message) => ready().then((can) => void (can.length && send(message)));
    return {
        resize: (height) =>
            post(
                {
                    type: "vorjo:resize",
                    height: Math.round(height),
                },
                "*",
            ),
        autoResize: () =>
            watchHeight((h) =>
                post(
                    {
                        type: "vorjo:resize",
                        height: Math.max(40, Math.min(2000, h)),
                    },
                    "*",
                ),
            ),
        /**
         * What this page lets your widget do: a list with "hide", "show", "checkout" and "open".
         * It's shorter on cart, checkout and account pages, and empty when the page doesn't answer.
         */
        ready,
        /** Take no space on the page, for a widget with nothing to show. */
        hide: () => whenReady({ type: "vorjo:hide" }),
        /** Show the widget again after hide(). */
        show: () => whenReady({ type: "vorjo:show" }),
        /**
         * Go to the shop's checkout with these items: [{ variant: "123", quantity: 1 }].
         * Call it from a click handler. Up to 10 items, 1 to 10 of each.
         */
        checkout: (items) => send({ type: "vorjo:checkout", items }),
        /**
         * Open an information page in a window over the shop. Call it from a click handler.
         * The address must be https and on one of your Gear's origins.
         */
        open: (url) => send({ type: "vorjo:open", url: String(url) }),
    };
};
