import type { Gear } from "./index.js";
/**
 * Turns your Gear into a function from Request to Response, for your webhook address. Works with
 * Workers, Deno, Bun, Hono and Next.js.
 */
export declare function fetchWebhook(
    gear: Gear,
    opts?: { limit?: number },
): (request: Request) => Promise<Response>;
export declare function adminPageResponse(
    gear: Gear,
    html: string,
    opts?: { status?: number; headers?: Record<string, string> },
): Response;
