import type { IncomingMessage, ServerResponse } from "node:http";
import type { Gear } from "./index.js";
/**
 * Read the request body as raw bytes. Rejects with code 413 if it's bigger than `limit` (1 MB by
 * default).
 */
export declare function readRawBody(req: IncomingMessage, limit?: number): Promise<Buffer>;
/** Make a (req, res) handler for your webhook address. */
export declare function nodeWebhook(
    gear: Gear,
    opts?: { limit?: number },
): (req: IncomingMessage, res: ServerResponse) => Promise<void>;
/** Add the admin page headers, so only the Admin Panel can show your page. */
export declare function setAdminPageHeaders(gear: Gear, res: ServerResponse): void;
