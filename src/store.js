// Where your Gear keeps each site's access token.
//
// A token store is any object with these four methods (each may be async):
//   get(shopId)       gives back the install, or null
//   set(shopId, install)
//   delete(shopId)
//   findBySlug(slug)  gives back the install, or null
//
// An install looks like this:
//   {
//     shopId, shopSlug, shopName, shopUrl, installId, token,
//     scopes, mode, apiBase, restBase, installedAt,
//   }
//
// MemoryTokenStore forgets everything when your server restarts, and FileTokenStore keeps a JSON
// file. Both are fine for trying things out. In production, keep tokens in a real database,
// encrypted, and never put them in your code or your logs.
import fs from "node:fs";
import path from "node:path";
import { inspect } from "node:util";
import { hint } from "./util.js";

/** Copy an install so it's safe to print: the token is cut down to its last 4 characters. */
export const safeInstall = (i) => (i ? { ...i, token: hint(i.token) } : i);
const hide = (i) => {
    if (i && typeof i === "object")
        Object.defineProperty(i, inspect.custom, {
            value: () => safeInstall(i),
            enumerable: false,
        });
    return i;
};

export class MemoryTokenStore {
    #m = new Map();
    async get(shopId) {
        const i = this.#m.get(String(shopId));
        return i
            ? hide({
                  ...i,
              })
            : null;
    }
    async set(shopId, install) {
        this.#m.set(String(shopId), {
            ...install,
        });
    }
    async delete(shopId) {
        this.#m.delete(String(shopId));
    }
    async findBySlug(slug) {
        for (const i of this.#m.values())
            if (i.shopSlug === slug)
                return hide({
                    ...i,
                });
        return null;
    }
    async list() {
        return [...this.#m.values()].map((i) =>
            hide({
                ...i,
            }),
        );
    }
    [inspect.custom]() {
        return `MemoryTokenStore(${this.#m.size} shops)`;
    }
}

let warned = false;
export class FileTokenStore {
    #file;
    /**
     * @param {object} [options]
     * @param {string} [options.file] Where to keep the tokens. Defaults to ".vorjo-tokens.json".
     * @param {boolean} [options.quiet] Set to true to skip the "use a real database" reminder.
     */
    constructor(file = ".vorjo-tokens.json", { quiet = false } = {}) {
        this.#file = path.resolve(file);
        if (!quiet && !warned && process.env.NODE_ENV !== "test") {
            warned = true;
            console.warn(
                `[vorjo-gear] FileTokenStore keeps access tokens in ${path.basename(this.#file)}, a plain file. Fine for trying things out; in production use a real database. Keep the file out of git.`,
            );
        }
    }
    #read() {
        try {
            return JSON.parse(fs.readFileSync(this.#file, "utf8")) || {};
        } catch (e) {
            if (e.code === "ENOENT") return {};
            throw new Error(`Can't read ${this.#file}: ${e.message}`);
        }
    }
    #write(all) {
        const tmp = `${this.#file}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(all, null, 2), {
            mode: 0o600,
        });
        fs.renameSync(tmp, this.#file);
    }
    async get(shopId) {
        const i = this.#read()[String(shopId)];
        return i ? hide(i) : null;
    }
    async set(shopId, install) {
        const all = this.#read();
        all[String(shopId)] = { ...install };
        this.#write(all);
    }
    async delete(shopId) {
        const all = this.#read();
        delete all[String(shopId)];
        this.#write(all);
    }
    async findBySlug(slug) {
        return hide(Object.values(this.#read()).find((i) => i.shopSlug === slug) || null);
    }
    async list() {
        return Object.values(this.#read()).map(hide);
    }
    [inspect.custom]() {
        return `FileTokenStore(${path.basename(this.#file)})`;
    }
}
