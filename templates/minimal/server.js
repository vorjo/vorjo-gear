// __GEAR_NAME__
//
// A small private Gear. It listens for paid orders, and when it starts it looks at the site's
// newest orders. Read it from top to bottom: each step is explained as it comes up.

import http from "node:http";
import { createGear, FileTokenStore } from "@vorjo/gear-sdk";
import { nodeWebhook } from "@vorjo/gear-sdk/node";

/*
 * Step 1: Load your settings
 */

// Read the .env file if there is one. It never overrides values that `npm run dev` has set.
try {
    process.loadEnvFile();
} catch {
    // No .env file yet. That's fine.
}

/*
 * Step 2: Create your Gear
 */

const gear = createGear({
    // Your Gear's client ID. You find it in the .env file (use "Download .env" in the Developer
    // dashboard). `npm run dev` sets it for you.
    id: process.env.VORJO_GEAR_ID || "__GEAR_ID__",

    // Your signing secret, from the Developer dashboard. `npm run dev` makes its own.
    secret: process.env.VORJO_SIGNING_SECRET,

    // Where each site's access token is saved. A file is fine for trying things out.
    // In production, use your own database instead.
    store: new FileTokenStore(".vorjo-tokens.json"),

    // Only `npm run dev` sets this, to point at its mock Vorjo API.
    apiBase: process.env.VORJO_API_BASE,
});

/*
 * Step 3: React to what happens in the site
 */

// Vorjo calls this when an order is paid. The order itself is in event.data.
gear.on("order.paid", async (event, { shop }) => {
    const order = event.data;
    const customer = order.customer?.name || "a customer";

    console.log(
        `${shop.name}: order ${order.name} was paid, ${order.total} ${order.currency}, by ${customer}.`,
    );
});

// Vorjo calls this when someone installs your Gear. The SDK has already saved the site's access
// token, so the client is ready to use right away.
gear.on("app.installed", async (event, { client }) => {
    const orders = await client.orders.list({
        status: "open",
    });
    const plural = orders.length === 1 ? "" : "s";

    console.log(`Installed on ${event.shop.name}. It has ${orders.length} open order${plural}.`);
});

/*
 * Step 4 (optional): Connect a site manually
 */

// If your private Gear has no install address, Vorjo can't send you the token.
// Paste the token from the Developer dashboard into .env as VORJO_TOKEN, and we connect here.
if (process.env.VORJO_TOKEN) {
    gear.addInstall({
        token: process.env.VORJO_TOKEN,
    })
        .then(async (install) => {
            const orders = await gear.client(install).orders.list();
            const newest = orders[0]?.name || "none yet";

            console.log(`Connected to ${install.shopName}. Newest order: ${newest}.`);
        })
        .catch((error) => console.error(`That token didn't work: ${error.message}`));
}

/*
 * Step 5: Start the server
 */

// nodeWebhook() checks every request's signature and runs the handlers above.
const webhooks = nodeWebhook(gear);
const port = Number(process.env.PORT) || 3000;

const server = http.createServer((req, res) => {
    // Vorjo sends events to /webhooks.
    if (req.url === "/webhooks") return webhooks(req, res);

    // Everything else just says hello, so you can check the server is up.
    res.writeHead(200, {
        "content-type": "text/plain",
    });
    res.end("__GEAR_NAME__ is running.\n");
});

server.listen(port, () => {
    console.log(`Listening on port ${port}`);
});
