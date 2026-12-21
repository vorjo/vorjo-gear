// Check a Gear's manifest on your own computer. You get the same rules and the same messages as
// the Developer dashboard, so you find problems before you upload anything.
//
// There are three kinds of findings:
//   errors    Vorjo won't save the manifest until you fix these.
//   missing   Things a public or unlisted Gear needs before you can submit it for review.
//             Private Gears never need them.
//   warnings  Friendly hints from the SDK, like an example address you forgot to replace.
import { validate } from "./validate.generated.js";
import { env } from "./validate-env.js";

export class ManifestError extends Error {
    constructor(result) {
        super(
            `The manifest has ${result.errors.length === 1 ? "a problem" : `${result.errors.length} problems`}:\n${result.errors.map((e) => `  - ${e}`).join("\n")}`,
        );
        this.name = "ManifestError";
        this.errors = result.errors;
        this.missing = result.missing;
        this.warnings = result.warnings;
    }
}

const addresses = (m, out = []) => {
    if (typeof m === "string") {
        if (/^https?:\/\//i.test(m)) out.push(m);
    } else if (m && typeof m === "object") for (const v of Object.values(m)) addresses(v, out);
    return out;
};

/**
 * Check a manifest.
 *
 * @param {object} manifest The contents of your vorjo.gear.json.
 * @param {object} [options]
 * @param {string} [options.id] The Gear's ID, if it already exists. An ID can't change later.
 * @param {boolean} [options.local] Allow http://localhost addresses. Only the local simulator
 *   needs this, because Vorjo itself refuses them.
 * @returns {object} { ok, manifest, errors, missing, warnings }
 *   `manifest` is the cleaned-up version, just as Vorjo would save it.
 */
export const checkManifest = (manifest, { id, local = false } = {}) => {
    const was = env.local;
    env.local = !!local;
    let r;
    try {
        r = validate(manifest, id ? { id } : {});
    } finally {
        env.local = was;
    }
    const warnings = [],
        m = manifest && typeof manifest === "object" ? manifest : {},
        list = addresses(m);
    const ex = [
        ...new Set(
            list
                .filter((u) => {
                    try {
                        return /(^|\.)example\.(com|net|org)$/i.test(new URL(u).hostname);
                    } catch {
                        return false;
                    }
                })
                .map((u) => new URL(u).origin),
        ),
    ];
    if (ex.length)
        warnings.push(
            `addresses: ${ex.join(", ")} ${ex.length === 1 ? "is an example address" : "are example addresses"}. Put your server's real https address in before you save the manifest in the Developer dashboard.`,
        );
    if (local && list.some((u) => /^http:\/\//i.test(u)))
        warnings.push(
            "addresses: http://localhost works only with `vorjo-gear dev`. Vorjo accepts only public https:// addresses.",
        );
    if (m.type == null && !r.errors.some((e) => e.startsWith("type")))
        warnings.push(
            'type: no type means a public Gear (listed for every site after a review). Add "type": "private" for a Gear only your own sites use.',
        );
    if (
        r.manifest.type === "private" &&
        !r.manifest.install?.webhook &&
        !(r.manifest.webhooks || []).length
    )
        warnings.push(
            "install: no install address or webhooks. That's fine: you'll copy the access token from the Developer dashboard when you install it (it's shown once).",
        );
    return {
        ok: r.errors.length === 0,
        manifest: r.manifest,
        errors: r.errors,
        missing: r.missing,
        warnings,
    };
};

/**
 * Check a manifest and give it back cleaned up. If anything is wrong, it throws a ManifestError
 * that lists every problem.
 */
export const defineGear = (manifest, opts = {}) => {
    const r = checkManifest(manifest, opts);
    if (!r.ok) throw new ManifestError(r);
    return r.manifest;
};

/** Write the findings as plain text, one per line. This is what `vorjo-gear check` prints. */
export const formatFindings = (r, { submit = false } = {}) => {
    const lines = [];
    if (r.errors.length)
        lines.push(
            `${r.errors.length === 1 ? "1 problem" : `${r.errors.length} problems`} to fix (Vorjo won't save it until they're fixed):`,
            ...r.errors.map((e) => `  ✗ ${e}`),
        );
    const type = r.manifest?.type || "public";
    if (r.missing.length && (submit || (type !== "private" && !r.errors.length)))
        lines.push(
            `${r.missing.length} thing${r.missing.length === 1 ? "" : "s"} to add before you submit it for review:`,
            ...r.missing.map((e) => `  • ${e}`),
        );
    if (r.warnings.length) lines.push("Worth a look:", ...r.warnings.map((e) => `  ! ${e}`));
    if (!lines.length || !r.errors.length)
        lines.unshift(r.errors.length ? "" : `✓ The manifest is valid (${type} Gear).`);
    return lines.filter((l, i) => l !== "" || i > 0).join("\n");
};
