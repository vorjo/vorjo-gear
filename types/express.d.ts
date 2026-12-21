import type { Gear } from "./index.js";
type Middleware = (req: any, res: any, next: (err?: unknown) => void) => void | Promise<void>;
/**
 * Add this route before express.json(), or after express.raw({ type: "application/json" }) on that
 * route.
 */
export declare function expressWebhook(gear: Gear, opts?: { limit?: number }): Middleware;
export declare function adminPageHeaders(gear: Gear): Middleware;
