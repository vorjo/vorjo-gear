#!/usr/bin/env node
// vorjo-gear: the command line for making, checking and trying out Gears.
//
//   vorjo-gear create [folder]       Start a new Gear from a starter.
//       --name "Stock Sync"            What to call it.
//       --type private|unlisted|public Who can install it.
//       --starter minimal|widget|stock-sync|admin-page|payment
//       --yes                          Don't ask questions, use the suggestions.
//       --install                      Run npm install afterwards.
//
//   vorjo-gear check [vorjo.gear.json]  Check your manifest with Vorjo's own rules.
//       --submit                       Also list what a review needs.
//       --json                         Print the result as JSON, for tools.
//
//   vorjo-gear dev                   Run your Gear against a local test store.
//       --port 3000                    The port your server listens on.
//       --cmd "node server.js"         How to start your server.
//       --no-start                     Don't start it, it's already running.
//       --send ping,install,order.paid Which events to send, or "all".
//       --exit                         Quit after sending them (handy in tests).
//       --send payment                 Payment Gears: run the whole payment test.
//       --pay-cmd "node pay.js"        Finish each test payment with this command.
//       --pay-wait 300                 How long to wait for each payment, in seconds.
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import crypto from "node:crypto";
import readline from "node:readline/promises";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkManifest, formatFindings } from "../src/manifest.js";

const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
    PKG = JSON.parse(fs.readFileSync(path.join(PKG_DIR, "package.json"), "utf8"));
const STARTERS = {
    minimal: "A private Gear that hears about paid orders and reads them",
    widget: "A line under the price on product pages (a widget)",
    "stock-sync": "Keep a till or POS and the site's stock in sync",
    "admin-page": "A page inside the owner's Admin Panel",
    payment: "A way to pay at checkout (public and unlisted ones are invite-only)",
};
const TYPES = {
    private: "only your own sites; no review",
    unlisted: "shops you give an install link; a light review",
    public: "listed for every site after a review",
};
const RESERVED = new Set([
    "vorjo",
    "admin",
    "api",
    "app",
    "gear",
    "gears",
    "test",
    "new",
    "shop",
    "store",
    "official",
    "support",
    "builtin",
]);
const say = (...a) => console.log(...a),
    tag = (s) => `vorjo › ${s}`;
const bold = (s) => (process.stdout.isTTY ? `\x1b[1m${s}\x1b[0m` : s),
    dim = (s) => (process.stdout.isTTY ? `\x1b[2m${s}\x1b[0m` : s);

/**
 * Read the command line. Understands "--flag value", "--flag=value", "--no-flag" and plain
 * arguments.
 */
export const parseArgs = (argv) => {
    const out = { _: [] };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (!a.startsWith("--")) {
            out._.push(a);
            continue;
        }
        const [k, v] = a.slice(2).split(/=(.*)/s);
        const key = k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        if (k.startsWith("no-"))
            out[k.slice(3).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = false;
        else if (v !== undefined) out[key] = v;
        else if (argv[i + 1] && !argv[i + 1].startsWith("--")) out[key] = argv[++i];
        else out[key] = true;
    }
    return out;
};
const idFrom = (name) =>
    String(name)
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[^\w\s-]/g, "")
        .trim()
        .replace(/[\s_]+/g, "-")
        .replace(/-+/g, "-")
        .replace(/^[^a-z]+/, "")
        .slice(0, 40)
        .replace(/-$/, "");

/*
 * Create
 */
const ask = async (rl, q, def) => {
    const a = (await rl.question(`${q}${def ? dim(` (${def})`) : ""}: `)).trim();
    return a || def;
};
export const create = async (args) => {
    const interactive = process.stdin.isTTY && process.stdout.isTTY && !args.yes;
    let { name, type = args.type, starter = args.starter || args.template } = args,
        folder = args._[0];
    if (interactive && (!name || !type || !starter)) {
        const rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout,
        });
        try {
            say(bold("Make a Gear for Vorjo"));
            say(dim("Press Enter to take the suggestion in brackets.\n"));
            name ||= await ask(
                rl,
                "Name",
                folder
                    ? folder.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
                    : "My Gear",
            );
            if (!type) {
                say(
                    Object.entries(TYPES)
                        .map(([k, v]) => `  ${k.padEnd(9)} ${dim(v)}`)
                        .join("\n"),
                );
                type = await ask(rl, "Type", "private");
            }
            if (!starter) {
                say(
                    Object.entries(STARTERS)
                        .map(([k, v]) => `  ${k.padEnd(11)} ${dim(v)}`)
                        .join("\n"),
                );
                starter = await ask(rl, "Starter", "minimal");
            }
        } finally {
            rl.close();
        }
    }
    name = String(name || (folder ? folder.replace(/[-_]+/g, " ") : "My Gear"))
        .trim()
        .slice(0, 40);
    type = String(type || "private").toLowerCase();
    starter = String(starter || "minimal").toLowerCase();
    const id = String(args.id || idFrom(name));
    folder ||= id;
    const problems = [];
    if (!TYPES[type])
        problems.push(
            `--type: use ${Object.keys(TYPES).join(", ")} (payment Gears are invite-only: see vorjo.com/developers/payment-gears).`,
        );
    if (!STARTERS[starter]) problems.push(`--starter: use ${Object.keys(STARTERS).join(", ")}.`);
    if (!/^[a-z][a-z0-9-]{2,39}$/.test(id) || RESERVED.has(id))
        problems.push(
            `The Gear's ID "${id}" must be 3-40 lowercase letters, numbers or dashes, starting with a letter, and not a reserved word. Pass --id my-gear.`,
        );
    if (name.length < 2) problems.push("--name: give it a name of at least 2 characters.");
    const dir = path.resolve(folder);
    if (fs.existsSync(dir) && fs.readdirSync(dir).length)
        problems.push(`The folder ${folder} already exists and isn't empty. Pick another folder.`);
    if (problems.length) {
        for (const p of problems) console.error(`✗ ${p}`);
        process.exitCode = 1;
        return null;
    }
    // Copy the starter's files into the new folder, filling in this Gear's ID, name and type.
    const from = path.join(PKG_DIR, "templates", starter);
    const copy = (src, dst) => {
        for (const ent of fs.readdirSync(src, {
            withFileTypes: true,
        })) {
            const s = path.join(src, ent.name),
                d = path.join(dst, ent.name.replace(/^_(gitignore|env\.example)$/, ".$1"));
            if (ent.isDirectory()) {
                fs.mkdirSync(d, {
                    recursive: true,
                });
                copy(s, d);
                continue;
            }
            let text = fs
                .readFileSync(s, "utf8")
                .replaceAll("__GEAR_ID__", id)
                .replaceAll("__GEAR_NAME__", name.replace(/"/g, "'"))
                .replaceAll("__GEAR_TYPE__", type);
            fs.writeFileSync(d, text);
        }
    };
    fs.mkdirSync(dir, {
        recursive: true,
    });
    copy(from, dir);
    // Add the SDK itself as a dependency, from npm. A copy of the SDK that isn't on npm (while it's
    // being worked on) puts itself in the vendor/ folder, so `npm install` works there too.
    const pj = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    let spec = args.sdk;
    if (!spec && PKG.vorjo?.published) spec = `^${PKG.version}`;
    if (!spec) {
        const v = path.join(dir, "vendor", PKG.name);
        copyPackage(v);
        spec = `file:./vendor/${PKG.name}`;
    }
    pj.dependencies = { ...(pj.dependencies || {}), [PKG.name]: spec };
    fs.writeFileSync(path.join(dir, "package.json"), `${JSON.stringify(pj, null, 2)}\n`);
    // A public or unlisted Gear needs a few more fields before it can go to review.
    // We add them empty, so you can see exactly what to fill in.
    if (type !== "private") {
        const mf = JSON.parse(fs.readFileSync(path.join(dir, "vorjo.gear.json"), "utf8"));
        Object.assign(mf, {
            tagline: mf.tagline || "",
            description: mf.description || "",
            developer: {
                name: "",
                supportEmail: "",
                website: "",
                supportUrl: "",
                privacyUrl: "",
                termsUrl: "",
            },
        });
        if (type === "public")
            mf.scopeReasons = Object.fromEntries((mf.scopes || []).map((s) => [s, ""]));
        fs.writeFileSync(path.join(dir, "vorjo.gear.json"), `${JSON.stringify(mf, null, 2)}\n`);
    }
    if (args.install) {
        const r = spawnSync("npm", ["install", "--no-audit", "--no-fund", "--prefer-offline"], {
            cwd: dir,
            stdio: "inherit",
            shell: process.platform === "win32",
        });
        if (r.status !== 0) {
            console.error("✗ npm install failed: run it yourself in the folder.");
            process.exitCode = 1;
        }
    }
    const rel = path.relative(process.cwd(), dir) || ".";
    say(`\n${bold(`✓ Made ${rel}/`)}: "${name}", a ${type} Gear (${starter} starter), ID ${id}.`);
    say(
        `\nNext:\n  cd ${rel}${args.install ? "" : "\n  npm install"}\n  npm run dev        ${dim("try it on a local test store: signed test events, no Vorjo account needed")}`,
    );
    say(`\nThen read ${rel}/README.md to put it on your real site.`);
    return { dir, id, name, type, starter };
};
/** Copy this package (without the starters) into a project's vendor folder. */
const copyPackage = (to) => {
    fs.mkdirSync(to, {
        recursive: true,
    });
    for (const f of ["package.json", "README.md", "LICENSE", "src", "types", "bin"]) {
        const s = path.join(PKG_DIR, f);
        if (fs.existsSync(s))
            fs.cpSync(s, path.join(to, f), {
                recursive: true,
            });
    }
};

/*
 * Check
 */
const readManifest = (file) => {
    const f = path.resolve(file || "vorjo.gear.json");
    if (!fs.existsSync(f))
        throw new Error(
            `There's no ${path.relative(process.cwd(), f) || f} here. Run this in your Gear's folder, or give the file: vorjo-gear check path/to/vorjo.gear.json`,
        );
    try {
        return { file: f, manifest: JSON.parse(fs.readFileSync(f, "utf8")) };
    } catch (e) {
        throw new Error(`${path.basename(f)} isn't valid JSON: ${e.message}`);
    }
};
export const check = (args) => {
    const { file, manifest } = readManifest(args._[0]),
        r = checkManifest(manifest, {
            local: !!args.local,
        });
    if (args.json)
        say(
            JSON.stringify(
                {
                    file,
                    ok: r.ok,
                    errors: r.errors,
                    missing: r.missing,
                    warnings: r.warnings,
                },
                null,
                2,
            ),
        );
    else {
        say(`Checking ${path.relative(process.cwd(), file)} with Vorjo's rules\n`);
        say(
            formatFindings(r, {
                submit: !!args.submit,
            }),
        );
        if (r.ok)
            say(
                dim(
                    `\nPaste it in the Developer dashboard (vorjo.com/app/developers › your Gear › Manifest) or keep it in sync manually.`,
                ),
            );
    }
    process.exitCode = r.ok && !(args.submit && r.missing.length) ? 0 : 1;
    return r;
};

/*
 * Dev
 */
const portOpen = (port, host = "127.0.0.1") =>
    new Promise((r) => {
        const s = net.connect(port, host);
        s.once("connect", () => {
            s.destroy();
            r(true);
        });
        s.once("error", () => r(false));
    });
const freePort = () =>
    new Promise((r) => {
        const s = net.createServer();
        s.listen(0, "127.0.0.1", () => {
            const p = s.address().port;
            s.close(() => r(p));
        });
    });
/** What the owner reads after pressing a button on the settings form. */
const ownerSees = (text) => {
    try {
        return JSON.parse(text).message || "Done.";
    } catch {
        return "Done.";
    }
};
const line = (r) =>
    `${r.ok ? "✓" : "✗"} ${r.event.padEnd(16)} → ${new URL(r.url).pathname.padEnd(16)} ${r.status || "no answer"}${r.ok ? "" : `  ${dim(String(r.text).replace(/\s+/g, " ").slice(0, 160))}`}`;
export const dev = async (args) => {
    const { Simulator, Mock } = {
        Simulator: await import("../src/dev/simulator.js"),
        Mock: await import("../src/dev/mock-api.js"),
    };
    const { manifest } = readManifest(args.manifest);
    const r = checkManifest(manifest, {
        local: true,
    });
    if (!r.ok) {
        say(formatFindings(r));
        say("\nFix these first: dev uses the same rules as Vorjo.");
        process.exitCode = 1;
        return;
    }
    const port = Number(args.port || process.env.PORT || 3000),
        local = `http://127.0.0.1:${port}`,
        start = args.start !== false;
    const secret = start
        ? `vgs_dev_${crypto.randomBytes(18).toString("base64url")}`
        : process.env.VORJO_SIGNING_SECRET || args.secret;
    if (!secret) {
        console.error(
            "✗ With --no-start, start your server with VORJO_SIGNING_SECRET set and run dev with the same value in VORJO_SIGNING_SECRET (or --secret).",
        );
        process.exitCode = 1;
        return;
    }
    let sim = null,
        child = null,
        bad = 0,
        stopping = false;
    const api = await Mock.createMockVorjo({
        gearId: r.manifest.id,
        scopes: r.manifest.scopes,
        port: Number(args.apiPort) || 0,
        settings: {},
        lists: r.manifest.lists,
        onCall: (c) => say(dim(`  ↳ your Gear called ${c.method} ${c.path} → ${c.status}`)),
        onStockLow: async (d) => {
            if (sim && (r.manifest.webhooks || []).some((w) => w.event === "inventory.low"))
                for (const x of await sim.send("inventory.low", d)) say(line(x));
        },
    });
    sim = Simulator.createSimulator({
        manifest,
        local,
        secret,
        api,
    });
    Object.assign(api.state.settings, sim.settings());
    const env = {
        PORT: String(port),
        VORJO_GEAR_ID: r.manifest.id,
        VORJO_SIGNING_SECRET: secret,
        VORJO_API_BASE: api.url,
        VORJO_DEV: "1",
        ...(r.manifest.install?.webhook ? {} : { VORJO_TOKEN: api.token }),
    };
    say(
        bold(
            `Trying ${r.manifest.name} (${r.manifest.type || "public"} Gear) on a test store, "${api.shop.name}"`,
        ),
    );
    say(dim(`Mock Vorjo API: ${api.url}   Your Gear: ${local}`));
    const stop = async (code = process.exitCode || 0) => {
        stopping = true;
        if (child && child.exitCode === null) {
            try {
                process.platform === "win32"
                    ? spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"])
                    : process.kill(-child.pid, "SIGTERM");
            } catch {
                child.kill("SIGTERM");
            }
        }
        await api.stop();
        process.exit(code);
    };
    process.once("SIGINT", () => stop(0));
    process.once("SIGTERM", () => stop(0));
    if (start) {
        const cmd = args.cmd || (fs.existsSync("server.js") ? "node server.js" : "npm start");
        say(dim(`Starting: ${cmd}\n`));
        child = spawn(cmd, {
            shell: true,
            detached: process.platform !== "win32",
            stdio: ["ignore", "inherit", "inherit"],
            env: { ...process.env, ...env },
        });
        child.on("exit", (c) => {
            if (!stopping) {
                say(tag(`your server stopped (exit ${c}).`));
                stop(c || 1);
            }
        });
    } else
        say(
            `Start your server with:\n${Object.entries(env)
                .map(([k, v]) => `  ${k}=${v}`)
                .join("\n")}\n`,
        );
    for (let i = 0; !(await portOpen(port)); i++) {
        if (i > 150) {
            say(
                tag(
                    `nothing answers on port ${port} after 30 seconds. Does your server listen on process.env.PORT?`,
                ),
            );
            return stop(1);
        }
        await new Promise((x) => setTimeout(x, 200));
    }
    /*
     * The payment test. A shopper has to finish each payment. With --pay-cmd your command does it
     * (that's how tests and AI tools run this). Without it we print the address and wait for you.
     */
    const payStep = ({ url, session, again }) =>
        new Promise((resolve) => {
            const c = spawn(args.payCmd, {
                shell: true,
                detached: process.platform !== "win32",
                stdio: ["ignore", "pipe", "pipe"],
                env: {
                    ...process.env,
                    VORJO_PAY_URL: url,
                    VORJO_PAY_SESSION: session.session,
                    VORJO_PAY_AMOUNT: session.amount,
                    VORJO_PAY_CURRENCY: session.currency,
                    VORJO_PAY_AGAIN: again ? "1" : "",
                },
            });
            let out = "";
            c.stdout.on("data", (d) => (out += d));
            c.stderr.on("data", (d) => (out += d));
            const late = setTimeout(() => {
                try {
                    process.platform === "win32" ? c.kill() : process.kill(-c.pid, "SIGKILL");
                } catch {}
                resolve({
                    ok: false,
                    detail: "--pay-cmd took longer than 60 seconds",
                });
            }, 60e3);
            c.on("exit", (code) => {
                clearTimeout(late);
                resolve({
                    ok: code === 0,
                    detail: `--pay-cmd ended with exit code ${code}. ${out.trim().slice(-200)}`,
                });
            });
        });
    const paymentTest = async () => {
        const { runPaymentTest } = await import("../src/dev/payments.js");
        const wait = Number(args.payWait) || 300;
        let group = "";
        say(bold("\nPayment test: this plays Vorjo's side. No real money moves."));
        const t = await runPaymentTest({
            payments: sim.payments,
            manifest,
            wait,
            // After --pay-cmd, your webhook gets 10 more seconds to arrive (or less, if you say so).
            grace: Math.min(10, wait),
            pay: args.payCmd ? payStep : undefined,
            onOpen: ({ url, session }) =>
                say(
                    `\n  Pay ${session.amount} ${session.currency} for order ${session.orderName}: open this address and finish the payment (waiting ${wait} seconds)\n  ${url}\n`,
                ),
            onResult: (r) => {
                if (r.group !== group) say(`\n${bold((group = r.group))}`);
                say(`${r.ok ? "✓" : "✗"} ${r.label}${r.ok ? "" : `\n    ${r.detail}`}`);
            },
        });
        bad += t.failed;
        const mark = { pass: "✓", fail: "✗", todo: "•" };
        say(`\n${bold("The review's checks")}`);
        for (const r of t.review)
            say(`${mark[r.state]} ${r.label}${r.detail ? `: ${r.detail}` : ""}`);
        if (t.review.some((r) => r.state === "todo"))
            say(dim("  • is something to do before the review. It doesn't fail this test."));
        say(`\n${bold("Not checked here")}`);
        for (const x of t.notChecked) say(`- ${x}`);
        say(
            t.ok
                ? `\n✓ Payment test passed: ${t.results.length} checks.`
                : `\n✗ Payment test failed: ${t.failed} of ${t.results.length} checks.`,
        );
    };
    const report = (list) => {
        for (const x of list) {
            say(line(x));
            if (!x.ok) bad++;
        }
    };
    const page = async (label, url, wantFrame) => {
        if (!url) return;
        try {
            const res = await fetch(url, {
                    signal: AbortSignal.timeout(10e3),
                }),
                csp = res.headers.get("content-security-policy") || "";
            const ok = res.ok && (!wantFrame || /frame-ancestors/i.test(csp));
            if (!ok) bad++;
            say(
                `${ok ? "✓" : "✗"} ${label.padEnd(16)} → ${new URL(url).pathname.padEnd(16)} ${res.status}${wantFrame && !/frame-ancestors/i.test(csp) ? "  missing Content-Security-Policy: frame-ancestors https://portal.vorjo.com" : ""}`,
            );
        } catch (e) {
            bad++;
            say(`✗ ${label.padEnd(16)} → ${e?.cause?.code || e.message}`);
        }
    };
    const actions = {
        ping: async () => report(await sim.ping()),
        install: async () => {
            const x = await sim.install();
            if (!x.length)
                say(
                    dim(
                        "  (no install address: your server got the token as VORJO_TOKEN, like the one the Developer dashboard shows)",
                    ),
                );
            report(x);
        },
        uninstall: async () => report(await sim.uninstall()),
        widget: () => page("widget", sim.widgetUrl()),
        setup: () => page("setup page", sim.setupUrl()),
        admin: () => page("admin page", sim.adminPageUrl(), true),
        box: async () => {
            for (const b of sim.manifest.editorBoxes || [])
                await page(`${b.place} box`, sim.editorBoxUrl(b.id), true);
        },
        ...(sim.actions().length
            ? {
                  action: async () => {
                      for (const k of sim.actions())
                          for (const x of await sim.action(k)) {
                              report([x]);
                              if (x.ok) say(dim(`  the owner sees: ${ownerSees(x.text)}`));
                          }
                  },
              }
            : {}),
        ...(sim.manifest.lists
            ? {
                  list: async () => {
                      const ids = Object.values(sim.manifest.lists).flatMap((l) =>
                          (l.actions || []).map((a) => a.id),
                      );
                      for (const a of new Set(ids)) {
                          const x = await sim.listAction(a);
                          report([x]);
                          if (x.ok) say(dim(`  the owner sees: ${ownerSees(x.text)}`));
                      }
                  },
              }
            : {}),
        ...(sim.payments ? { payment: paymentTest } : {}),
    };
    for (const e of sim.events()) actions[e] = async () => report(await sim.send(e));
    const settle = () => new Promise((x) => setTimeout(x, 400));
    if (args.send) {
        const want =
            String(args.send) === "all" || args.send === true
                ? [
                      "ping",
                      "install",
                      ...sim.events(),
                      "widget",
                      "setup",
                      "admin",
                      "box",
                      ...(sim.actions().length ? ["action"] : []),
                      // Without --pay-cmd a payment needs a person, so "all" leaves it out.
                      ...(sim.payments && args.payCmd ? ["payment"] : []),
                      "uninstall",
                  ]
                : String(args.send)
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean);
        if (sim.payments && !want.includes("payment"))
            say(
                dim(
                    'Payments aren\'t tested in this run. Add --send payment (and --pay-cmd "node pay.js" to run it without a browser).',
                ),
            );
        for (const w of want) {
            if (!actions[w]) {
                say(
                    `✗ ${w}: not something dev can send for this Gear. Try: ${Object.keys(actions).join(", ")}`,
                );
                bad++;
                continue;
            }
            await actions[w]();
            await settle();
        }
        if (args.exit) {
            await settle();
            say(bad ? `\n✗ ${bad} didn't work.` : "\n✓ Everything answered.");
            stopping = true;
            return stop(bad ? 1 : 0);
        }
    } else {
        await actions.ping();
        await actions.install();
    }
    if (!process.stdin.isTTY) {
        say(dim("\nRunning. Stop with Ctrl+C."));
        return;
    }
    const menu = () =>
        say(
            `\n${bold("Send")}: p ping · i install · u uninstall${sim
                .events()
                .map((e, i) => ` · ${i + 1} ${e}`)
                .join(
                    "",
                )}\n${bold("Open")}: w widget · s setup page · a admin page · x editor box (prints a link for your browser)${sim.payments ? " · m payment test" : ""}${sim.actions().length ? " · b settings buttons" : ""}${sim.manifest.lists ? " · l list actions" : ""} · q quit`,
        );
    menu();
    const rl = readline.createInterface({
        input: process.stdin,
    });
    rl.on("line", async (l) => {
        const k = l.trim(),
            evs = sim.events();
        if (k === "q") {
            stopping = true;
            rl.close();
            return stop(0);
        }
        if (k === "p") await actions.ping();
        else if (k === "i") await actions.install();
        else if (k === "u") await actions.uninstall();
        else if (/^\d+$/.test(k) && evs[Number(k) - 1]) await actions[evs[Number(k) - 1]]();
        else if (k === "w") say(sim.widgetUrl() || "This Gear has no widget frame.");
        else if (k === "s")
            say(sim.setupUrl() || "This Gear has no setup page (install.configUrl).");
        else if (k === "m" && actions.payment) await actions.payment();
        else if (k === "b" && actions.action) await actions.action();
        else if (k === "l" && actions.list) await actions.list();
        else if (k === "a") say(sim.adminPageUrl() || "This Gear has no admin pages.");
        else if (k === "x") say(sim.editorBoxUrl() || "This Gear has no box beside an editor.");
        else menu();
    });
};

/*
 * The command
 */
const HELP = `vorjo-gear ${PKG.version}: create, check and test Gears for Vorjo sites

  vorjo-gear create [folder]   create a new Gear from a starter
      --name "Stock Sync"  --type private|unlisted|public (default private)
      --starter minimal|widget|stock-sync|admin-page|payment (default minimal)  --yes (no questions)  --install (run npm install)
  vorjo-gear check [file]      check vorjo.gear.json with Vorjo's own rules  (--submit: also what a review needs, --json)
  vorjo-gear dev               run your Gear against a local test store and send it signed test events
      --port 3000  --cmd "node server.js"  --no-start  --send all|ping,install,order.paid,widget,admin,box,list,uninstall  --exit
      --send payment (Payment Gears: the whole payment test)  --pay-cmd "node pay.js" (finishes each payment)  --pay-wait 300

Docs: https://vorjo.com/developers/build-your-first-gear`;
export const main = async (argv = process.argv.slice(2)) => {
    const [cmd, ...rest] = argv,
        args = parseArgs(rest);
    const FLAGS = {
        create: ["name", "type", "starter", "template", "id", "yes", "install", "sdk"],
        check: ["submit", "json", "local"],
        dev: [
            "port",
            "cmd",
            "start",
            "send",
            "exit",
            "manifest",
            "secret",
            "apiPort",
            "payCmd",
            "payWait",
        ],
    };
    const known = FLAGS[cmd === "new" || cmd === "init" ? "create" : cmd];
    if (known && (args.help || args.h)) return say(HELP);
    const unknown = known ? Object.keys(args).filter((k) => k !== "_" && !known.includes(k)) : [];
    if (unknown.length) {
        console.error(
            `✗ ${unknown.map((k) => `--${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`).join(", ")}: not an option of ${cmd}. See vorjo-gear --help.`,
        );
        process.exitCode = 1;
        return;
    }
    try {
        if (cmd === "create" || cmd === "new" || cmd === "init") return await create(args);
        if (cmd === "check") return check(args);
        if (cmd === "dev") return await dev(args);
        if (cmd === "--version" || cmd === "-v") return say(PKG.version);
        say(HELP);
        if (cmd && cmd !== "help" && cmd !== "--help" && cmd !== "-h") process.exitCode = 1;
    } catch (e) {
        console.error(`✗ ${e.message}`);
        process.exitCode = 1;
    }
};
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
