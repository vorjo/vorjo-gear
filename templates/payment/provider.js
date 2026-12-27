// Acme Pay: a pretend payment provider, so this starter runs without an account anywhere.
// Replace the three functions with calls to your real provider. Keep their shape and the rest of
// the Gear works as it is.
//
// Both charge() and refund() take a key. Send it to your provider as its idempotency key: asked
// twice with the same key, the money moves once and you get the same answer.

import crypto from "node:crypto";

const idFor = (prefix, key) =>
    `${prefix}_${crypto.createHash("sha256").update(key).digest("hex").slice(0, 16)}`;

// This file can't take real money, so it must never say that it did.
function onlyTests(test) {
    if (!test) {
        throw new Error("Acme Pay is a pretend provider. Connect a real one in provider.js first.");
    }
}

/** Take a payment. Returns the provider's own payment ID. */
export async function charge({ key, amount, currency, test, account }) {
    onlyTests(test);
    return { reference: idFor("acme", key) };
}

/** Give money back, all of a payment or part of it. */
export async function refund({ key, reference, amount, currency, test, account }) {
    onlyTests(test);
    return { reference: idFor("acme_refund", key) };
}

/** Do these keys work? A real provider has a cheap call for this, like "get my account". */
export async function checkKeys({ merchantId, apiKey }) {
    return Boolean(merchantId && apiKey);
}
