// __GEAR_NAME__
//
// A way to pay at checkout. The provider here, Acme Pay, is pretend: put yours in provider.js.
//
// How a payment goes:
//   1. The shopper picks Acme Pay at checkout. Vorjo sends them to /pay with a signed session that
//      says exactly what to charge.
//   2. They pay. We save it in our own ledger, then tell Vorjo with a signed webhook.
//   3. Before it answers, Vorjo calls /verify to hear the same from our ledger. Only then is the
//      order paid.
//   4. When the owner refunds the order, Vorjo calls /refund.
//
// The rules are at https://vorjo.com/developers/payment-gears

import http from "node:http";
import fs from "node:fs";
import { createGear, FileTokenStore, toMinorUnits, fromMinorUnits } from "@vorjo/gear-sdk";
import { nodeWebhook, readRawBody } from "@vorjo/gear-sdk/node";
import { charge, refund, checkKeys } from "./provider.js";
import { findPayment, savePayment } from "./ledger.js";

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

    // Your signing secret, from the Developer dashboard. It signs everything about payments.
    secret: process.env.VORJO_SIGNING_SECRET,

    // Where each site's access token is saved. Use your own database in production.
    store: new FileTokenStore(".vorjo-tokens.json"),

    // Only `npm run dev` sets this, to point at its mock Vorjo API.
    apiBase: process.env.VORJO_API_BASE,
});

const webhooks = nodeWebhook(gear);

// The "Check the keys" button on the settings form. The owner sees the message.
gear.settingsAction("checkKeys", async ({ client }) => {
    const { merchantId, apiKey } = await client.settings();

    if (!merchantId || !apiKey) {
        return { message: "Add your merchant ID and secret key, save, then check again." };
    }

    const works = await checkKeys({
        merchantId,
        apiKey,
    });
    return { message: works ? "Your keys work." : "Acme Pay refused these keys." };
});

/*
 * Step 2: Small helpers for answering
 */

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function sendJson(res, status, body) {
    res.writeHead(status, {
        "content-type": "application/json",
    });
    res.end(JSON.stringify(body));
}

function sendPage(res, status, title, body) {
    res.writeHead(status, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        // The address holds the payment session, so don't pass it on to other sites.
        "referrer-policy": "no-referrer",
        "content-security-policy": "frame-ancestors 'none'",
    });
    res.end(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
    body { margin: 0; padding: 48px 16px; font: 16px/1.5 system-ui, sans-serif; color: #222; }
    main { max-width: 360px; margin: 0 auto; }
    h1 { font-size: 20px; }
    button { width: 100%; margin-top: 12px; padding: 12px; font: inherit; }
</style>
</head>
<body><main><h1>${escapeHtml(title)}</h1>${body}</main></body>
</html>`);
}

function redirect(res, url) {
    res.writeHead(303, {
        location: url,
        "referrer-policy": "no-referrer",
    });
    res.end();
}

/*
 * Step 3: The payment page
 */

// The shopper arrives here from the checkout. Everything we show comes from the signed session.
async function showPayPage(req, res) {
    const token = new URL(req.url, "http://localhost").searchParams.get("session");
    const session = gear.paymentSession(token);

    // This session was paid already: straight back to the shop.
    const paid = findPayment(session.session);
    if (paid) {
        await tellVorjo(session, paid);
        return redirect(res, session.returnUrl);
    }

    const total = `${escapeHtml(session.amount)} ${escapeHtml(session.currency)}`;
    const button = (action, label) => `<button name="action" value="${action}">${label}</button>`;

    sendPage(
        res,
        200,
        `Pay ${session.shop.name}`,
        `<p>Order ${escapeHtml(session.orderName)}</p>
<p><strong>${total}</strong></p>
${session.test ? "<p>Test payment: no real money is taken.</p>" : ""}
<form method="post" action="/pay">
<input type="hidden" name="session" value="${escapeHtml(token)}">
${button("pay", `Pay ${total}`)}
${session.test ? button("decline", "Decline (test)") : ""}
${button("cancel", "Cancel")}
</form>`,
    );
}

// The shopper pressed a button on that page.
async function handlePay(req, res) {
    const form = new URLSearchParams(String(await readRawBody(req)));
    const session = gear.paymentSession(form.get("session"));
    const action = form.get("action");

    // One payment per session. Pressed twice, or came back later? Nothing is charged again.
    const paid = findPayment(session.session);
    if (paid) {
        await tellVorjo(session, paid);
        return redirect(res, session.returnUrl);
    }

    if (action === "decline") {
        // This ends the session for good. If the shopper may still try another card, keep them on
        // your page and don't send it yet.
        await gear.sendPaymentEvent(session, {
            type: "payment.failed",
            reason: "Declined",
        });
        return redirect(res, session.cancelUrl);
    }
    if (action !== "pay") return redirect(res, session.cancelUrl);

    let charged;
    try {
        charged = await charge({
            // The same key can't charge twice, even if two clicks arrive together.
            key: session.session,
            amount: session.amount,
            currency: session.currency,
            test: session.test,
            account: await accountOf(session.shop.id),
        });
    } catch (error) {
        console.error(`Payment for ${session.orderName} failed: ${error.message}`);
        return sendPage(
            res,
            502,
            "This payment didn't go through",
            `<p>You weren't charged. <a href="${escapeHtml(session.cancelUrl)}">Go back to the shop</a></p>`,
        );
    }

    // Save it before telling Vorjo: Vorjo asks /verify before it answers our webhook.
    const payment = {
        session: session.session,
        order: session.order,
        amount: session.amount,
        currency: session.currency,
        test: session.test,
        shop: session.shop.id,
        reference: charged.reference,
        refunds: {},
    };
    if (!findPayment(session.session)) savePayment(payment);

    await tellVorjo(session, payment);
    redirect(res, session.returnUrl);
}

// The merchant's own keys, from this Gear's settings on that site.
async function accountOf(shopId) {
    const client = await gear.clientFor(shopId);
    if (!client) return null;

    const { merchantId, apiKey } = await client.settings();
    return { merchantId, apiKey };
}

// Tell Vorjo about a payment, and try again if it didn't get through.
// In production, keep trying from a queue: the shopper has paid, so the order must hear about it.
async function tellVorjo(session, payment) {
    let id;

    for (let attempt = 1; attempt <= 3; attempt++) {
        const answer = await gear.sendPaymentEvent(session, {
            id,
            reference: payment.reference,
        });
        if (answer.ok && answer.result !== "verify pending") return;

        console.warn(
            `Vorjo hasn't confirmed ${payment.reference}: ${answer.result || answer.error}`,
        );

        // Refused (like a wrong signature)? Sending the same thing again won't help.
        if (answer.status >= 400 && answer.status < 500) return;

        // No answer: send the same event again, and it counts once. "verify pending" means Vorjo has
        // this event but couldn't verify it, so a new event asks it to try again.
        id = answer.ok ? undefined : answer.event.id;
        await new Promise((resolve) => setTimeout(resolve, attempt * 500));
    }
}

/*
 * Step 4: Verify and refund, called by Vorjo's server
 */

// "What do you know about this session?" We answer from our ledger, never from the question.
async function handleVerify(req, res) {
    const call = gear.paymentCall({
        body: await readRawBody(req),
        headers: req.headers,
    });

    const payment = findPayment(call.session);
    if (!payment) {
        return sendJson(res, 404, {
            error: "No payment for this session.",
        });
    }

    sendJson(res, 200, {
        session: payment.session,
        order: payment.order,
        amount: payment.amount,
        currency: payment.currency,
        status: "paid",
        reference: payment.reference,
    });
}

// The owner refunded an order. The same refund ID can arrive twice, and must refund once.
async function handleRefund(req, res) {
    const call = gear.paymentCall({
        body: await readRawBody(req),
        headers: req.headers,
    });
    const refuse = (message) =>
        sendJson(res, 200, {
            refund: call.refund,
            status: "failed",
            message,
        });

    const payment = findPayment(call.session);
    if (!payment) return refuse("There's no payment for this order.");

    if (!Object.hasOwn(payment.refunds, call.refund)) {
        // Count in whole cents, so there are no rounding surprises.
        const wanted = toMinorUnits(call.amount, payment.currency);
        const refunded = Object.values(payment.refunds).reduce((sum, r) => sum + r.minor, 0);
        const left = toMinorUnits(payment.amount, payment.currency) - refunded;

        if (call.currency !== payment.currency || !(wanted > 0)) {
            return refuse("The amount or currency isn't right.");
        }
        if (wanted > left) return refuse("That's more than is left to refund.");

        // Write it down first, so a second refund can't use the same money meanwhile.
        payment.refunds[call.refund] = { minor: wanted, reference: null };
        savePayment(payment);
    }

    const saved = payment.refunds[call.refund];
    if (!saved.reference) {
        // If this throws we answer 500, and Vorjo asks again later with the same refund ID.
        const done = await refund({
            key: call.refund,
            reference: payment.reference,
            amount: fromMinorUnits(saved.minor, payment.currency),
            currency: payment.currency,
            test: payment.test,
            account: await accountOf(payment.shop),
        });

        // Read the payment again: another refund may have been saved while we waited.
        const latest = findPayment(call.session);
        latest.refunds[call.refund].reference = done.reference;
        savePayment(latest);
        saved.reference = done.reference;
    }

    sendJson(res, 200, {
        refund: call.refund,
        status: "succeeded",
        amount: fromMinorUnits(saved.minor, payment.currency),
        currency: payment.currency,
        reference: saved.reference,
    });
}

/*
 * Step 5: The line under the price on product pages
 */

// The small browser helper from the SDK. We serve it ourselves at /vorjo-browser.js.
const browserJs = fs.readFileSync(new URL(import.meta.resolve("@vorjo/gear-sdk/browser")));

async function handleWidget(req, res) {
    let text = "";

    try {
        // Checks the signature, and that this Gear is installed on that site.
        const { params, client } = await gear.widget(req.url);
        const [settings, product] = await Promise.all([
            client.settings(),
            client.products.get(params.product),
        ]);

        const price = toMinorUnits(product.priceMin, product.currency);
        const minimum = toMinorUnits(settings.minimum ?? 0, product.currency);
        if (price > 0 && price >= minimum) {
            const part = fromMinorUnits(Math.ceil(price / 4), product.currency);
            text = `4 payments of ${part} ${product.currency} with Acme Pay`;
        }
    } catch (error) {
        console.warn(`Widget not shown: ${error.message}`);
    }

    res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        // A site can use any domain, so any page may show this widget in a frame.
        "content-security-policy": "frame-ancestors *",
        "cache-control": "no-store",
    });
    res.end(`<!doctype html>
<html lang="en">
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
    const widget = connectWidget();
    if (document.querySelector("p").textContent) widget.autoResize();
    else widget.hide();
</script>
</body>
</html>`);
}

/*
 * Step 6: Start the server
 */

const routes = {
    "POST /webhooks": webhooks,
    "GET /pay": showPayPage,
    "POST /pay": handlePay,
    "POST /verify": handleVerify,
    "POST /refund": handleRefund,
    "GET /widget": handleWidget,
    "GET /vorjo-browser.js": (req, res) => {
        res.writeHead(200, {
            "content-type": "text/javascript",
        });
        res.end(browserJs);
    },
    "GET /": (req, res) => res.end("__GEAR_NAME__ is running.\n"),
};

const server = http.createServer(async (req, res) => {
    const path = req.url.split("?")[0];
    const route = routes[`${req.method} ${path}`];

    if (!route) {
        return sendJson(res, 404, {
            error: "Not found",
        });
    }

    try {
        await route(req, res);
    } catch (error) {
        // The SDK's checks throw an error with the right status: 400 for a payment session that was
        // changed or has expired, 401 for a call that isn't signed by Vorjo.
        const status =
            error.name === "PaymentError" || error.name === "WebhookError" ? error.status : 500;
        console.warn(`${req.method} ${path} → ${status}: ${error.message}`);

        if (path === "/pay") {
            return sendPage(
                res,
                status,
                "This payment can't continue",
                "<p>Nothing was charged. Go back to the shop and check out again.</p>",
            );
        }
        sendJson(res, status, {
            error: status === 500 ? "Something went wrong." : error.message,
        });
    }
});

const port = Number(process.env.PORT) || 3000;

server.listen(port, () => {
    console.log(`Listening on port ${port}`);
});
