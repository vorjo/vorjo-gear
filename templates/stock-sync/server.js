// __GEAR_NAME__
//
// Keeps a till (point of sale) and the site's stock in sync with each other.
//
//   - The till sells something: it calls POST /pos/sale, and the site's stock goes down.
//     This happens once, even if the till sends the same sale twice.
//   - The site sells something: Vorjo sends order.paid, and we tell the till. Here we only print
//     a line. Put your till's own API call there.
//   - Stock runs low: Vorjo sends inventory.low. Here we print it too. In a real Gear you might
//     send yourself an email or a message instead.

import http from "node:http";
import crypto from "node:crypto";
import { createGear, FileTokenStore } from "@vorjo/gear-sdk";
import { nodeWebhook, readRawBody } from "@vorjo/gear-sdk/node";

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

// The till has to send this key with every sale. Without it, anyone who found your address
// could change your stock.
const POS_KEY = process.env.POS_KEY || (process.env.VORJO_DEV ? "dev-pos-key" : "");

if (!POS_KEY) {
    console.warn(
        "Set POS_KEY in .env: the till must send it, so no one else can change your stock.",
    );
}

/*
 * Step 2: React to what happens in the site
 */

// A web order was paid: tell the till to take the items off its own stock.
gear.on("order.paid", async (event, { shop }) => {
    for (const line of event.data.lines || []) {
        const item = line.sku || line.title;
        console.log(`${shop.slug}: tell the till ${item} −${line.qty} (order ${event.data.name})`);
    }
});

// A product is running low on stock.
gear.on("inventory.low", async (event, { shop }) => {
    const low = event.data;
    const variant = low.variant ? ` (${low.variant})` : "";

    console.log(`${shop.slug}: ${low.product}${variant} is low: ${low.inventory} left.`);
});

/*
 * Step 3: Handle a sale from the till
 */

// Small helper: answer with JSON.
function send(res, status, body) {
    res.writeHead(status, {
        "content-type": "application/json",
    });
    res.end(JSON.stringify(body));
}

// If your Gear is installed on exactly one site, use that one.
async function onlyShop() {
    const installs = await gear.store.list();
    return installs.length === 1 ? gear.client(installs[0]) : null;
}

// Check the till's key without leaking anything through timing.
function isValidKey(key) {
    return (
        POS_KEY !== "" &&
        key.length === POS_KEY.length &&
        crypto.timingSafeEqual(Buffer.from(key), Buffer.from(POS_KEY))
    );
}

// The till sends { saleId, shop, lines: [{ sku, qty }] }. For each line, the stock of that SKU
// goes down by qty.
async function handleSale(req, res) {
    if (!isValidKey(String(req.headers["x-pos-key"] || ""))) {
        return send(res, 401, {
            error: "Wrong or missing x-pos-key.",
        });
    }

    let body;
    try {
        body = JSON.parse(String(await readRawBody(req, 100_000)));
    } catch {
        return send(res, 400, {
            error: "Send JSON.",
        });
    }

    const client = body.shop ? await gear.clientFor(body.shop) : await onlyShop();
    if (!client) {
        return send(res, 404, {
            error: "The Gear isn't installed on that site.",
        });
    }

    const results = [];

    for (const { sku, qty } of body.lines || []) {
        // Find the product variant with this SKU.
        const { data } = await client.rest.inventory.list({
            sku,
        });
        if (!data.length) {
            results.push({
                sku,
                error: "No product with this SKU on the site.",
            });
            continue;
        }

        // Take the stock down. The same sale and SKU always make the same idempotency key, so
        // if the till retries, Vorjo counts it only once.
        const adjusted = await client.rest.inventory.adjust(
            data[0].variantId,
            {
                delta: -Math.abs(Number(qty) || 1),
                reason: `Till sale ${body.saleId}`,
            },
            {
                idempotencyKey: `sale-${body.saleId}-${sku}`,
            },
        );

        results.push({
            sku,
            inventory: adjusted.inventory,
        });
    }

    send(res, 200, {
        ok: true,
        lines: results,
    });
}

/*
 * Step 4: Start the server
 */

const webhooks = nodeWebhook(gear);
const port = Number(process.env.PORT) || 3000;

const server = http.createServer(async (req, res) => {
    try {
        if (req.url === "/webhooks") return await webhooks(req, res);
        if (req.url === "/pos/sale" && req.method === "POST") return await handleSale(req, res);

        // Anything else just says hello, so you can check the server is up.
        res.writeHead(200, {
            "content-type": "text/plain",
        });
        res.end("__GEAR_NAME__ is running.\n");
    } catch (error) {
        console.error(error.message);
        if (!res.headersSent)
            send(res, 502, {
                error: error.message,
            });
    }
});

server.listen(port, () => {
    console.log(`Listening on port ${port}`);
});
