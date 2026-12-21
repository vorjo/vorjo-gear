// Browser helpers for your admin page or widget. They let your page talk to the page that
// shows it in a frame (the Admin Panel, or the shop's own page).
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
//   // Inside a widget on the shop's pages:
//   const widget = connectWidget();
//   widget.autoResize();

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
        /** Open one of the shop's Admin Panel pages, like "orders" or "products". */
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
 * Connect your widget to the shop page around it.
 * The shop can be on any domain, so we can't limit who receives messages. That's why a widget
 * should never send anything private.
 */
export const connectWidget = () => ({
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
});
