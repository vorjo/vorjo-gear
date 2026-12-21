// For anything that uses the standard Request and Response: Cloudflare Workers, Deno, Bun, Hono
// and Next.js route handlers.
//
//   // Next.js (app/webhooks/route.js)
//   export const POST = fetchWebhook(gear);
//
//   // Hono
//   app.post("/webhooks", (c) => fetchWebhook(gear)(c.req.raw));
//
//   // Cloudflare Workers
//   export default { fetch: (req) => fetchWebhook(gear)(req) };
//
// Signatures are checked with Node's crypto module, so on Cloudflare Workers turn on the
// "nodejs_compat" flag.

/**
 * Turns your Gear into a function that takes a Request and gives back a Response. Use it for your
 * webhook address.
 */
export const fetchWebhook =
    (gear, { limit = 1024 * 1024 } = {}) =>
    async (request) => {
        if (request.method !== "POST")
            return new Response(null, {
                status: 405,
                headers: { allow: "POST" },
            });
        const buf = new Uint8Array(await request.arrayBuffer());
        if (buf.byteLength > limit)
            return new Response(null, {
                status: 413,
            });
        const r = await gear.webhook({
            body: buf,
            headers: request.headers,
        });
        return new Response(r.body, {
            status: r.status,
            headers: r.headers,
        });
    };

/**
 * Build a Response for an admin page, with the headers it needs so only the Admin Panel can show
 * it.
 */
export const adminPageResponse = (gear, html, { status = 200, headers = {} } = {}) =>
    new Response(html, {
        status,
        headers: {
            "content-type": "text/html; charset=utf-8",
            ...headers,
            ...gear.adminPageHeaders(),
        },
    });
