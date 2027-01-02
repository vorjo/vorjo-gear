// __GEAR_NAME__
//
// A page inside the site owner's Admin Panel. It lists the orders that are waiting to be packed,
// and lets the owner mark one as packed, which adds a note to the order.
//
// How it works: the Admin Panel shows your /admin page in a frame, and adds a "session" to the
// address (/admin?session=...). The session is a short-lived signed token that says which site
// and which person opened the page. Check it on every request, and show nothing without it.

import http from "node:http";
import fs from "node:fs";
import { createGear, FileTokenStore } from "@vorjo/gear-sdk";
import { nodeWebhook, readRawBody, setAdminPageHeaders } from "@vorjo/gear-sdk/node";

/*
 * Step 1: Load your settings and create your Gear
 */

// Read the .env file if there is one. It never overrides values that `npm run dev` has set.
try {
    process.loadEnvFile();
} catch {
    // No .env file yet. That's fine.
}

const gear = createGear({
    // Your Gear's client ID, from the .env file. `npm run dev` sets it for you.
    id: process.env.VORJO_GEAR_ID || "__GEAR_ID__",

    // Your signing secret, from the Developer dashboard.
    secret: process.env.VORJO_SIGNING_SECRET,

    // Where each site's access token is saved. A file is fine for trying things out.
    // In production, use your own database instead.
    store: new FileTokenStore(".vorjo-tokens.json"),

    // Only `npm run dev` sets this, to point at its mock Vorjo API.
    apiBase: process.env.VORJO_API_BASE,

    // The Admin Panel's address. Leave it unset (it defaults to the real one) unless you're
    // testing locally.
    portal: process.env.VORJO_PORTAL || undefined,
});

const webhooks = nodeWebhook(gear);

// The small browser helper from the SDK. We serve it ourselves at /vorjo-browser.js.
const browserJs = fs.readFileSync(new URL(import.meta.resolve("@vorjo/gear-sdk/browser")));

/*
 * Step 2: Build the page
 */

// Make text safe to put inside HTML.
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// One table row for one order, with a "Packed" button.
function orderRow(order) {
    const itemCount = (order.lines || []).reduce((total, line) => total + line.qty, 0);

    return `<tr>
    <td>${escapeHtml(order.name)}</td>
    <td>${escapeHtml(order.customer?.name)}</td>
    <td>${itemCount}</td>
    <td><button data-id="${escapeHtml(order.id)}">Packed</button></td>
</tr>`;
}

// The whole page: a table of orders, or a friendly note if there's nothing to pack.
function adminPage(orders) {
    const content = orders.length
        ? `<table>
<tr><th>Order</th><th>Customer</th><th>Items</th><th></th></tr>
${orders.map(orderRow).join("\n")}
</table>`
        : "<p>Nothing to pack.</p>";

    return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<style>
    body { margin: 0; padding: 16px; font: 14px/1.5 system-ui, sans-serif; color: #1f2933; }
    table { width: 100%; border-collapse: collapse; }
    td, th { padding: 8px; border-bottom: 1px solid #e5e7eb; text-align: left; }
    button {
        font: inherit;
        padding: 4px 10px;
        border: 1px solid #007b8d;
        background: #fff;
        color: #007b8d;
        border-radius: 6px;
        cursor: pointer;
    }
</style>
</head>
<body>
<h1 style="font-size: 18px; margin: 0 0 12px">To pack</h1>
${content}
<script type="module">
    import { connectAdminPage } from "/vorjo-browser.js";

    // Talk to the Admin Panel around us, and keep the frame as tall as the page.
    const panel = connectAdminPage();
    panel.autoResize();

    // The session proves who we are when we call our own server. The Admin Panel sends a fresh
    // one before the current one runs out.
    let session = panel.initialSession();
    panel.onSession((fresh) => {
        session = fresh;
    });

    // When someone presses "Packed", tell our server and remove the row.
    document.addEventListener("click", async (event) => {
        const id = event.target.dataset?.id;
        if (!id) return;

        const response = await fetch("/api/packed", {
            method: "POST",
            headers: {
                authorization: "Bearer " + session,
                "content-type": "application/json",
            },
            body: JSON.stringify({ id }),
        });

        if (response.ok) {
            event.target.closest("tr").remove();
            panel.toast("Marked as packed");
        } else {
            panel.toast("Couldn't save that", "error");
        }
    });
</script>
</body>
</html>`;
}

/*
 * Step 3: Check who is asking
 */

// Find the session in the address (?session=...) or in an Authorization header, and check it.
// You get back { install, client, claims }, or null if the session isn't good.
async function sessionOf(req) {
    const fromAddress = new URL(req.url, "http://x").searchParams.get("session");
    const fromHeader = /^Bearer (.+)$/.exec(req.headers.authorization || "")?.[1];
    const token = fromAddress || fromHeader;

    try {
        return token ? await gear.adminSession(token) : null;
    } catch (error) {
        console.warn(`Admin page refused: ${error.message}`);
        return null;
    }
}

/*
 * Step 4: Start the server
 */

const port = Number(process.env.PORT) || 3000;

const server = http.createServer(async (req, res) => {
    const path = req.url.split("?")[0];

    if (path === "/webhooks") return webhooks(req, res);

    if (path === "/vorjo-browser.js") {
        res.writeHead(200, {
            "content-type": "text/javascript",
        });
        return res.end(browserJs);
    }

    if (path === "/admin" || path === "/api/packed") {
        // Make sure only the Admin Panel can show these pages in a frame.
        setAdminPageHeaders(gear, res);

        const session = await sessionOf(req);
        if (!session) {
            res.writeHead(401, {
                "content-type": "text/plain",
            });
            return res.end("Open this page from your Vorjo Admin Panel.");
        }

        try {
            if (path === "/admin") {
                // Show the orders that are paid but not sent yet.
                const openOrders = await session.client.orders.list({
                    status: "open",
                });
                const toPack = openOrders.filter(
                    (order) =>
                        order.paymentStatus === "paid" && order.fulfillmentStatus !== "fulfilled",
                );

                res.writeHead(200, {
                    "content-type": "text/html; charset=utf-8",
                });
                return res.end(adminPage(toPack));
            }

            // Otherwise this is the "Packed" button: add a note to the order.
            if (req.method !== "POST") {
                res.writeHead(405);
                return res.end();
            }

            const { id } = JSON.parse(String(await readRawBody(req, 10_000)) || "{}");
            const who = session.claims.owner ? "the owner" : "a team member";
            await session.client.orders.addNote(String(id), `Packed (marked by ${who})`);

            res.writeHead(200, {
                "content-type": "application/json",
            });
            return res.end('{"ok":true}');
        } catch (error) {
            console.error(`Admin page error: ${error.message}`);
            res.writeHead(502, {
                "content-type": "text/plain",
            });
            return res.end("Something went wrong talking to Vorjo.");
        }
    }

    // Anything else just says hello, so you can check the server is up.
    res.writeHead(200, {
        "content-type": "text/plain",
    });
    res.end("__GEAR_NAME__ is running.\n");
});

server.listen(port, () => {
    console.log(`Listening on port ${port}`);
});
