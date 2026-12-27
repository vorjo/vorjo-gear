// Your own record of every payment. Verify and refund answer from here, never from what a request
// says. It's a plain file, which is fine for trying things out: use your database in production.

import fs from "node:fs";

const FILE = ".payments.json";

function readAll() {
    try {
        return JSON.parse(fs.readFileSync(FILE, "utf8"));
    } catch (error) {
        if (error.code === "ENOENT") return {};
        throw error;
    }
}

/** The payment for a session, or undefined. */
export function findPayment(sessionId) {
    const all = readAll();
    return Object.hasOwn(all, sessionId) ? all[sessionId] : undefined;
}

/** Save a payment. It's on disk before this returns. */
export function savePayment(payment) {
    const all = readAll();
    all[payment.session] = payment;

    fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(all, null, 4), {
        mode: 0o600,
    });
    fs.renameSync(`${FILE}.tmp`, FILE);
}
