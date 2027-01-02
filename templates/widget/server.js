// __GEAR_NAME__
//
// A line of text under the price on every product page. It says "Only 2 left" when stock is
// low, and otherwise shows a note the owner wrote in the settings.
//
// How it works: Vorjo loads /widget in a small frame, with a signed address that says which site,
// install and product it's for. A widget is public: anyone who opens the product page sees it,
// so it should only show things the product page already shows.

import http from "node:http";
import fs from "node:fs";
import { createGear, FileTokenStore } from "@vorjo/gear-sdk";
import { nodeWebhook } from "@vorjo/gear-sdk/node";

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
});

const webhooks = nodeWebhook(gear);

// The small browser helper from the SDK. We serve it ourselves at /vorjo-browser.js, so the
// widget can resize its own frame.
const browserJs = fs.readFileSync(new URL(import.meta.resolve("@vorjo/gear-sdk/browser")));

/*
 * Step 2: Build the widget page
 */

// Make text safe to put inside HTML.
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// The widget is a tiny HTML page. Its script asks the frame to be exactly as tall as the text.
function widgetPage(text) {
    return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<style>
    body { margin: 0; font: 14px/1.4 system-ui, sans-serif; color: #333; }
    p { margin: 6px 0; }
</style>
</head>
<body>
<p>${escapeHtml(text)}</p>
<script type="module">
    import { connectWidget } from "/vorjo-browser.js";
    connectWidget().autoResize();
</script>
</body>
</html>`;
}

/*
 * Step 3: Decide what the widget says
 */

async function handleWidget(req, res) {
    let text = "";

    try {
        // This checks the signature, that it's a widget link, and that your Gear is installed
        // on that site. If anything is off, it throws and we show nothing.
        const { params, client } = await gear.widget(req.url);

        // Fetch the owner's settings and the product at the same time.
        const [settings, product] = await Promise.all([
            client.settings(),
            params.product ? client.products.get(params.product) : null,
        ]);

        // Add up the stock of every variant that has stock tracking turned on.
        const stock = (product?.variants || [])
            .filter((variant) => variant.trackInventory)
            .reduce((total, variant) => total + variant.inventory, 0);

        // Show "Only N left" when stock is low, and the owner's note the rest of the time.
        const lowStockLimit = Number(settings.lowStock ?? 3);
        const isLow = product && stock > 0 && stock <= lowStockLimit;
        text = isLow ? `Only ${stock} left` : settings.note || "";
    } catch (error) {
        // An unsigned link, or an old one: just show nothing.
        console.warn(`Widget not shown: ${error.message}`);
    }

    res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        // A site can use any domain, so any page may show this widget in a frame.
        "content-security-policy": "frame-ancestors *",
        "cache-control": "no-store",
    });
    res.end(widgetPage(text));
}

/*
 * Step 4: Start the server
 */

const port = Number(process.env.PORT) || 3000;

const server = http.createServer((req, res) => {
    const path = req.url.split("?")[0];

    if (path === "/webhooks") return webhooks(req, res);
    if (path === "/widget") return handleWidget(req, res);

    if (path === "/vorjo-browser.js") {
        res.writeHead(200, {
            "content-type": "text/javascript",
        });
        return res.end(browserJs);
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
