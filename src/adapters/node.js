// For plain Node, using the built-in http module. Give nodeWebhook(gear) to createServer, or, if
// you have your own routing, call it only for your webhook path:
//
//   import http from "node:http";
//   import { nodeWebhook } from "@vorjo/gear-sdk/node";
//
//   const hooks = nodeWebhook(gear);
//   http.createServer((req, res) => {
//       if (req.url === "/webhooks") return hooks(req, res);
//       // ...your other routes
//   }).listen(3000);

/**
 * Read the request body as raw bytes, up to `limit`. If it's bigger, this rejects with a 413 code.
 */
export const readRawBody = (req, limit = 1024 * 1024) =>
    new Promise((resolve, reject) => {
        const chunks = [];
        let n = 0;
        req.on("data", (c) => {
            n += c.length;
            if (n > limit) {
                reject(
                    Object.assign(new Error("The body is too large."), {
                        code: 413,
                    }),
                );
                req.destroy();
            } else chunks.push(c);
        });
        req.on("end", () => resolve(Buffer.concat(chunks)));
        req.on("error", reject);
    });

/**
 * Make a (req, res) handler for your webhook address. It checks the signature and runs your
 * gear.on() handlers.
 */
export const nodeWebhook =
    (gear, { limit } = {}) =>
    async (req, res) => {
        if (req.method !== "POST") {
            res.writeHead(405, {
                allow: "POST",
            });
            return res.end();
        }
        let body;
        try {
            body = await readRawBody(req, limit);
        } catch (e) {
            res.writeHead(e.code === 413 ? 413 : 400);
            return res.end();
        }
        const r = await gear.webhook({
            body,
            headers: req.headers,
        });
        res.writeHead(r.status, r.headers);
        res.end(r.body);
    };

/** Add the admin page headers to a Node response, so only the Admin Panel can show your page. */
export const setAdminPageHeaders = (gear, res) => {
    for (const [k, v] of Object.entries(gear.adminPageHeaders())) res.setHeader(k, v);
    res.removeHeader?.("x-frame-options");
};
