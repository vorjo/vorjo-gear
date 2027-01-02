// Generated from Vorjo's own manifest check (the server's code, copied as source), so the SDK gives the same answers and
// messages as the Developer dashboard. Don't edit by hand: it's regenerated from the server.
import net from "node:net";
import { SCOPES, APP_SCOPES as APP_SCOPE_LIST, EVENTS, CATEGORIES, UNAVAILABLE, PRICE, TYPES, OPEN_TYPES, SLOTS, FIELD_TYPES, SCRIPT_PAGES, MENU_PLACES, EDITOR_PLACES, MAX_BOXES, REST_AREAS } from "./rules.generated.js";
import { env } from "./validate-env.js";
// what only the server knows (its own host names, the throwaway email list, local testing) comes from validate-env.js
const APP_SCOPES = new Set(APP_SCOPE_LIST), PAGES = SCRIPT_PAGES, BRAND = "Vorjo", allowLocal = () => env.local;
const Apps = { TYPES, OPEN_TYPES, ownHost: (h) => env.ownHost(h) }, Gears = { SLOTS }, Guard = { isDisposable: (e) => env.isDisposable(e) };
const TP = { plain: (...a) => plain(...a) }, AP = { validatePayment: (...a) => validatePayment(...a) };
const Form = (() => {
const VALUE_TYPES = ["text", "textarea", "number", "money", "checkbox", "toggle", "radio", "select", "multiselect", "secret", "url", "email", "color", "date", "products", "collections", "list"];
const SPECIAL_TYPES = ["connect", "action", "status"];
const TYPES = [...VALUE_TYPES, "heading", ...SPECIAL_TYPES];
/** parts of the form that hold no value of the owner's */
const NO_VALUE = new Set(["heading", ...SPECIAL_TYPES]);
const OPTION_TYPES = new Set(["select", "radio", "multiselect"]);
const PICK_TYPES = new Set(["products", "collections"]);
const LIMITS = { fields: 60, tabs: 6, sections: 10, options: 50, rows: 50, columns: 6, cell: 200, statusBytes: 16 * 1024 };
const SKEY = /^[a-zA-Z][a-zA-Z0-9]{0,39}$/, TAB_ID = /^[a-z][a-z0-9-]{0,29}$/, COLOR = /^#[0-9a-f]{6}$/i, DAY = /^\d{4}-\d{2}-\d{2}$/;
const PROPS = new Set(["key", "label", "type", "help", "description", "placeholder", "required", "default", "options", "min", "max", "pattern", "format", "show_if", "showIf", "fields", "addLabel", "url", "confirm", "columns", "kind"]);
const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u2028\u2029]/g;
const plain = (v, n) => String(v ?? "").replace(CTRL, "").replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, n);
const emailOk = (v) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(v);
const realDay = (s) => { if (!DAY.test(s)) return false; const d = new Date(`${s}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; };

/** text formats (instead of free patterns, which could be made slow on purpose): each is a fixed check in this file, linear
 *  in the value's length. A manifest picks one with format: "…" (text fields only), plus min/max length. */
const FORMATS = ["email", "url", "phone", "number-text", "letters", "letters-numbers", "slug", "hex-colour", "postcode"];
const FORMAT_SAYS = { email: "use an email address, like name@example.com.", url: "use a full https:// address.", phone: "use a phone number, like +1 555 010 2030.", "number-text": "use digits only.",
  letters: "use letters only.", "letters-numbers": "use letters and numbers only.", slug: "use lowercase letters, numbers and dashes, like summer-sale.", "hex-colour": "use a color like #007b8d.", postcode: "use a postal code, like 90210 or K1A 0B1." };
const formatOk = (format, v) => {
  const s = String(v ?? ""); if (s.length > 2000) return false;
  switch (format) {
    case "email": return s.length <= 254 && emailOk(s);
    case "url": try { const u = new URL(s); return u.protocol === "https:" && !u.username && !u.password && !!u.hostname; } catch { return false; }
    case "phone": { if (!/^\+?[0-9 ().-]{4,30}$/.test(s)) return false; let d = 0; for (const c of s) if (c >= "0" && c <= "9") d++; return d >= 4 && d <= 15; }
    case "number-text": return /^[0-9]+$/.test(s);
    case "letters": return /^[\p{L}\p{M} '-]+$/u.test(s);
    case "letters-numbers": return /^[\p{L}\p{M}\p{N} ]+$/u.test(s);
    case "slug": return /^[a-z0-9-]+$/.test(s) && s[0] !== "-" && s[s.length - 1] !== "-" && !s.includes("--");
    case "hex-colour": return COLOR.test(s);
    case "postcode": return /^[A-Za-z0-9][A-Za-z0-9 -]{1,11}$/.test(s);
    default: return false;
  }
};

/** show_if as written ({ key: value | [values] } or { field, equals | in }) → { key: value | [values] } */
const condOf = (raw) => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  if (typeof raw.field === "string") return { [raw.field]: Array.isArray(raw.in) ? raw.in : raw.equals };
  return raw;
};
const condValue = (v) => (Array.isArray(v) ? v.slice(0, 10).map((x) => (typeof x === "boolean" ? x : plain(x, 100))) : typeof v === "boolean" ? v : plain(v, 100));

/**
 * check the manifest's `settings`. ctx: { err(path, msg), url(path, v, { origins }) (thirdparty's https + origins check), origins }.
 * Returns the cleaned settings in the shape the developer used (a list, or { tabs }).
 */
const validateForm = (raw, ctx) => {
  const { err } = ctx;
  if (raw == null) return [];
  const keys = new Map(), all = []; // key → path; every field, for the show_if checks after
  const field = (f, p, tab) => {
    if (!f || typeof f !== "object" || Array.isArray(f)) { err(p, "must be an object"); return null; }
    const type = String(f.type || "text"); if (!TYPES.includes(type)) { err(`${p}.type`, `"${plain(type, 30)}" isn't a field type (use ${TYPES.join(", ")})`); return null; }
    for (const k of Object.keys(f)) if (!PROPS.has(k) && !(k === "tab" && tab && f.tab === tab)) err(`${p}.${plain(k, 30)}`, "isn't a field property"); // tab: written by this check itself, so a saved manifest passes again
    let key = String(f.key ?? "");
    if (type === "heading" && !key) key = `heading${all.length + 1}`;
    if (!SKEY.test(key)) err(`${p}.key`, "use letters and numbers only, starting with a letter (e.g. apiKey)");
    else if (keys.has(key)) err(`${p}.key`, `"${key}" is used twice`);
    else if (/^place[A-Z]/.test(key)) err(`${p}.key`, "keys starting with place are reserved");
    keys.set(key, p);
    const label = plain(f.label, 200); if (!label) err(`${p}.label`, "is required"); else if (label.length > 80) err(`${p}.label`, "is too long (at most 80 characters)");
    const o = { key, label: label.slice(0, 80), type, ...(tab ? { tab } : {}) };
    const help = f.description ?? f.help; if (help != null && help !== "") { const h = plain(help, 400); if (h.length > 300) err(`${p}.description`, "is too long (at most 300 characters)"); o.help = h.slice(0, 300); }
    if (f.placeholder) o.placeholder = plain(f.placeholder, 120);
    if (f.required && !NO_VALUE.has(type)) o.required = true;
    // options: select, radio and multiselect
    if (OPTION_TYPES.has(type)) {
      const list = Array.isArray(f.options) ? f.options.slice(0, LIMITS.options) : [];
      o.options = list.map((x) => (x && typeof x === "object" ? { value: plain(x.value, 100), label: plain(x.label ?? x.value, 100) } : { value: plain(x, 100), label: plain(x, 100) })).filter((x) => x.value);
      if (!o.options.length) err(`${p}.options`, "add at least one option");
      const seen = new Set(); for (const x of o.options) { if (seen.has(x.value)) err(`${p}.options`, `"${x.value}" is listed twice`); seen.add(x.value); }
    } else if (f.options != null) err(`${p}.options`, `only for ${[...OPTION_TYPES].join(", ")}`);
    // rules
    const numeric = type === "number" || type === "money", sized = ["text", "textarea", "multiselect", "products", "collections", "list"].includes(type);
    for (const b of ["min", "max"]) {
      if (f[b] == null) continue;
      if (type === "date") { if (typeof f[b] !== "string" || !realDay(f[b])) err(`${p}.${b}`, "use a date like 2026-01-31"); else o[b] = f[b]; }
      else if (numeric || sized) { const n = Number(f[b]); if (!Number.isFinite(n) || (sized && (!Number.isInteger(n) || n < 0))) err(`${p}.${b}`, sized ? "use a whole number" : "use a number"); else o[b] = n; }
      else if (type !== "list") err(`${p}.${b}`, `isn't used by ${type} fields`);
    }
    if (o.min != null && o.max != null && o.min > o.max) err(p, "min is more than max");
    if (f.pattern != null) err(`${p}.pattern`, `Use format: ${FORMATS.join(", ")} (free patterns aren't supported)`);
    if (f.format != null) { if (type !== "text") err(`${p}.format`, "only for text fields"); else if (!FORMATS.includes(f.format)) err(`${p}.format`, `use one of ${FORMATS.join(", ")}`); else o.format = f.format; }
    // the special pieces
    if (type === "connect" || type === "action") {
      if (!f.url) err(`${p}.url`, "is required: the address on your server (on one of your origins)");
      else { const u = ctx.url(`${p}.url`, f.url, { origins: ctx.origins }); if (u) o.url = u; }
      if (type === "action" && f.confirm != null) { const c = plain(f.confirm, 300); if (c.length > 200) err(`${p}.confirm`, "is too long (at most 200 characters)"); else if (c) o.confirm = c; }
    } else if (f.url != null) err(`${p}.url`, "only for connect and action fields");
    if (type === "status") {
      const kind = f.kind == null ? "rows" : f.kind; if (!["rows", "table"].includes(kind)) err(`${p}.kind`, 'use "rows" or "table"'); o.kind = kind === "table" ? "table" : "rows";
      if (o.kind === "table") {
        const cols = Array.isArray(f.columns) ? f.columns : []; if (!cols.length) err(`${p}.columns`, "add the table's columns: [{ key, label }]");
        if (cols.length > LIMITS.columns) err(`${p}.columns`, `can have at most ${LIMITS.columns} columns`);
        o.columns = cols.slice(0, LIMITS.columns).map((c, j) => { const k = String(c?.key || ""); if (!SKEY.test(k)) err(`${p}.columns[${j}].key`, "use letters and numbers only"); else if (k === "tone" || k === "reason") err(`${p}.columns[${j}].key`, `"${k}" is kept for each row's own tone and reason`);
          if (c?.align != null && c.align !== "start" && c.align !== "end") err(`${p}.columns[${j}].align`, 'use "start" or "end"');
          return { key: k, label: plain(c?.label ?? k, 40), ...(c?.pill === true ? { pill: true } : {}), ...(c?.align === "end" || c?.align === "start" ? { align: c.align } : {}) }; }); // align: "end" for numbers (also found by itself) // pill: the cell shows as a coloured pill (the row's tone)
      }
    }
    if (type === "list") { // rows of small text fields (as built-in Gears)
      o.fields = (Array.isArray(f.fields) ? f.fields : []).slice(0, 6).map((c, j) => ({ key: SKEY.test(String(c?.key || "")) ? String(c.key) : (err(`${p}.fields[${j}].key`, "use letters and numbers only"), "x"), label: plain(c?.label || c?.key, 60), placeholder: plain(c?.placeholder, 120), required: !!c?.required, max: Math.min(500, Math.max(1, Number(c?.max) || 200)) }));
      if (!o.fields.length) err(`${p}.fields`, "add at least one column"); o.max = Math.min(20, Math.max(1, Number(f.max) || 10)); if (f.addLabel) o.addLabel = plain(f.addLabel, 40);
      delete o.min;
    }
    // the default, checked like an owner's value
    if (f.default !== undefined && !NO_VALUE.has(type) && type !== "secret" && type !== "list") {
      const d = f.default;
      if (type === "toggle" || type === "checkbox") o.default = !!d;
      else if (numeric) { const n = Number(d); if (!Number.isFinite(n)) err(`${p}.default`, "use a number"); else o.default = n; }
      else if (type === "multiselect") { const a = Array.isArray(d) ? d.map((x) => plain(x, 100)) : []; if (a.some((x) => !o.options?.some((y) => y.value === x))) err(`${p}.default`, "isn't one of the options"); else o.default = a; }
      else if (type === "select" || type === "radio") { const v = plain(d, 100); if (!o.options?.some((y) => y.value === v)) err(`${p}.default`, "isn't one of the options"); else o.default = v; }
      else if (type === "color") { if (!COLOR.test(String(d))) err(`${p}.default`, "use a color like #007b8d"); else o.default = String(d).toLowerCase(); }
      else if (type === "date") { if (!realDay(String(d))) err(`${p}.default`, "use a date like 2026-01-31"); else o.default = String(d); }
      else if (PICK_TYPES.has(type)) err(`${p}.default`, "can't have a default (it's the shop's own products)");
      else { o.default = plain(d, 500); if (o.format && o.default && !formatOk(o.format, o.default)) err(`${p}.default`, `doesn't match its format (${o.format})`); }
    }
    const cond = condOf(f.show_if ?? f.showIf); if ((f.show_if ?? f.showIf) != null && !cond) err(`${p}.show_if`, "use { otherKey: value } or { field, equals }");
    if (cond) { const entries = Object.entries(cond); if (entries.length > 3) err(`${p}.show_if`, "can name at most 3 fields"); o.showIf = Object.fromEntries(entries.slice(0, 3).map(([k, v]) => [k, condValue(v)])); }
    all.push({ o, p }); return o;
  };
  const list = (v, p, tab) => { if (v == null) return []; if (!Array.isArray(v)) { err(p, "must be a list"); return []; } return v.map((f, i) => field(f, `${p}[${i}]`, tab)).filter(Boolean); };
  let out;
  if (Array.isArray(raw)) out = list(raw, "settings");
  else if (typeof raw === "object" && Array.isArray(raw.tabs)) {
    if (raw.tabs.length > LIMITS.tabs) err("settings.tabs", `can have at most ${LIMITS.tabs} tabs`);
    for (const k of Object.keys(raw)) if (k !== "tabs") err(`settings.${plain(k, 30)}`, "isn't a settings property (use tabs)");
    const ids = new Set();
    out = { tabs: raw.tabs.slice(0, LIMITS.tabs).map((t, i) => {
      const p = `settings.tabs[${i}]`; if (!t || typeof t !== "object") { err(p, "must be an object"); return null; }
      const id = String(t.id || ""); if (!TAB_ID.test(id)) err(`${p}.id`, "use 1-30 lowercase letters, numbers or dashes"); else if (ids.has(id)) err(`${p}.id`, `"${id}" is used twice`); ids.add(id);
      const label = plain(t.label, 60); if (!label) err(`${p}.label`, "is required"); else if (label.length > 30) err(`${p}.label`, "is too long (at most 30 characters)");
      for (const k of Object.keys(t)) if (!["id", "label", "fields", "sections"].includes(k)) err(`${p}.${plain(k, 30)}`, "isn't a tab property");
      const tab = { id, label: label.slice(0, 30) };
      if (t.sections != null) {
        if (!Array.isArray(t.sections)) { err(`${p}.sections`, "must be a list"); return tab; }
        if (t.sections.length > LIMITS.sections) err(`${p}.sections`, `can have at most ${LIMITS.sections} sections`);
        tab.sections = t.sections.slice(0, LIMITS.sections).map((s, j) => {
          const sp = `${p}.sections[${j}]`; if (!s || typeof s !== "object") { err(sp, "must be an object"); return null; }
          for (const k of Object.keys(s)) if (!["title", "description", "fields"].includes(k)) err(`${sp}.${plain(k, 30)}`, "isn't a section property");
          const sec = { title: plain(s.title, 60), ...(s.description ? { description: plain(s.description, 300) } : {}), fields: list(s.fields, `${sp}.fields`, id) };
          return sec;
        }).filter(Boolean);
        if (t.fields != null) err(`${p}.fields`, "use fields or sections, not both");
      } else tab.fields = list(t.fields, `${p}.fields`, id);
      return tab;
    }).filter(Boolean) };
  } else { err("settings", "use a list of fields or { tabs: […] }"); return []; }
  if (all.length > LIMITS.fields) err("settings", `can have at most ${LIMITS.fields} fields`);
  // show_if: named fields exist, aren't secrets (the browser never has their value), and never go in a circle
  const byKey = new Map(all.map(({ o }) => [o.key, o]));
  for (const { o, p } of all) for (const k of Object.keys(o.showIf || {})) {
    const t = byKey.get(k); if (!t) { if (k !== o.key) err(`${p}.show_if`, `"${k}" isn't a field`); continue; }
    if (t.type === "secret") err(`${p}.show_if`, `"${k}" is a secret: a field can't depend on a secret`);
    else if (NO_VALUE.has(t.type)) err(`${p}.show_if`, `"${k}" has no value to check`);
  }
  const state = new Map(), reported = new Set();
  const visit = (k, trail) => {
    if (state.get(k) === 2) return; if (state.get(k) === 1) { const cyc = [...trail.slice(trail.indexOf(k)), k], id = [...new Set(cyc)].sort().join(); if (!reported.has(id)) { reported.add(id); err("settings", `show_if goes in a circle: ${cyc.join(" → ")}`); } return; }
    state.set(k, 1); for (const d of Object.keys(byKey.get(k)?.showIf || {})) if (byKey.has(d)) visit(d, [...trail, k]); state.set(k, 2);
  };
  for (const k of byKey.keys()) visit(k, []);
  return out;
};

/** the one list of fields, in order (a tab's sections become heading rows; each field knows its tab) */
const flatten = (settings) => {
  if (Array.isArray(settings)) return settings;
  if (!settings || !Array.isArray(settings.tabs)) return [];
  const out = [];
  for (const t of settings.tabs) {
    if (t.sections) t.sections.forEach((s, j) => { if (s.title) out.push({ key: `${t.id.replace(/[^a-z0-9]/g, "")}S${j + 1}`, label: s.title, type: "heading", tab: t.id, ...(s.description ? { help: s.description } : {}) }); out.push(...(s.fields || []).map((f) => ({ ...f, tab: t.id }))); });
    else out.push(...(t.fields || []).map((f) => ({ ...f, tab: t.id })));
  }
  return out;
};
/** the tabs, for the Admin Panel's tab bar ([] for a flat list) */
const tabsOf = (settings) => (settings && Array.isArray(settings.tabs) ? settings.tabs.map(({ id, label }) => ({ id, label })) : []);
/** is the field shown with these values (its show_if)? */
const visible = (f, values = {}) => !f.showIf || Object.entries(f.showIf).every(([k, v]) => [].concat(v).includes(values[k]));
/**
 * a condition on the form's values for another part of the manifest (payment.testWhen in the server), written and kept
 * like a field's show_if and checked with visible(). Stricter than show_if: each setting must have fixed choices, and each value be
 * one of them, so a typing mistake can't make the condition never match. → { key: value | [values] }, or null with the problem said
 */
const validateWhen = (raw, fields, { err, path }) => {
  const cond = condOf(raw), entries = Object.entries(cond || {});
  if (!entries.length) { err(path, 'use { "field": "mode", "equals": "test" }, with one of your settings'); return null; }
  if (entries.length > 3) { err(path, "can name at most 3 settings"); return null; }
  if (typeof raw.field === "string") for (const k of Object.keys(raw)) if (!["field", "equals", "in"].includes(k)) err(path, `"${plain(k, 30)}" isn't part of a condition (use field with equals or in)`);
  const out = {};
  for (const [k, v] of entries) {
    const f = (fields || []).find((x) => x.key === k), name = plain(k, 40); if (!f) { err(path, `"${name}" isn't one of your settings`); continue; }
    const yesNo = f.type === "toggle" || f.type === "checkbox"; if (!yesNo && f.type !== "radio" && f.type !== "select") { err(path, `"${name}" must be a radio, select, toggle or checkbox setting`); continue; }
    if (v === undefined || (Array.isArray(v) && !v.length)) { err(path, `say which value of "${name}" (equals or in)`); continue; }
    const want = condValue(v), bad = [].concat(want).find((x) => (yesNo ? typeof x !== "boolean" : !(f.options || []).some((o) => o.value === x)));
    if (bad !== undefined) err(path, yesNo ? `use true or false for "${name}"` : `"${bad}" isn't one of ${name}'s options (${(f.options || []).map((o) => o.value).join(", ")})`); else out[k] = want;
  }
  return Object.keys(out).length ? out : null;
};
const filled = (v) => (Array.isArray(v) ? v.length > 0 : v !== "" && v != null && v !== false);

return { TYPES, NO_VALUE, FORMATS, formatOk, validateForm, flatten, tabsOf, visible, validateWhen };
})();
const Lists = (() => {
const LIST_PLACES = {
  product: { label: "Products", one: "product", many: "products", need: "read_products",
    taken: ["Product", "Status", "Google", "Microsoft", "Inventory", "Stock", "Type", "Price", "Vendor", "SKU", "Collections", "Tags", "Compare-at price", "Cost per item", "Variants", "Added", "Updated",
      "Set active", "Set draft", "Archive", "Change price", "Change SKUs", "Set stock", "Mark as final sale", "Remove final sale", "Write descriptions", "Add to Google", "Remove from Google"] },
  order: { label: "Orders", one: "order", many: "orders", need: "read_orders",
    taken: ["Order", "Date", "Customer", "Payment", "Payment status", "Fulfillment", "Items", "Total", "Payment method", "Delivery", "Country", "Tags", "Source", "Discount code", "Status", "Paid", "Refunded",
      "Mark as fulfilled", "Mark as paid", "Add tag", "Archive", "Refund", "Cancel"] },
  customer: { label: "Customers", one: "customer", many: "customers", need: "read_customers",
    taken: ["Contact", "Customer", "Customers", "Name", "Source", "Orders", "Spent", "Last seen", "Added", "Email", "Phone", "Company", "Country", "Tags", "Bookings", "Address", "Move to customers", "Add tag"] },
  collection: { label: "Collections", one: "collection", many: "collections", need: "read_products", taken: ["Name", "Collection", "Products", "Products in it", "Image", "Added", "Move", "Address", "Type", "Parent collection", "Description", "Move to…", "Merge", "Export", "Delete", "All", "Empty"] },
  post: { label: "Blog posts", one: "post", many: "posts", need: "read_content", taken: ["Title", "Post", "Status", "Date", "Author", "Category", "Tags", "Reading time", "Updated"] },
};
/** words no Gear may use on any list */
const TAKEN = ["Delete", "Export", "Import", "Select", "Select all", "Clear", "More", "Actions", "Columns", "View", "Preview", "Edit", "Undo", "Vorjo"];
const LIST_TYPES = ["text", "number", "money", "yes_no", "choice", "date", "link"];
/** a choice's tag: our own set, never a free color */
const LIST_COLORS = ["gray", "green", "amber", "red", "teal"];
const LIST_WHERE = ["selected", "row"];
const LIST_LIMITS = { columns: 3, actions: 3, options: 12, label: 24, option: 24, actionLabel: 30, confirm: 200, text: 200, url: 500, linkText: 60, items: 500, message: 300, why: 160 };
// control characters and the ones that turn text around (a value must read the way it was sent); joiners stay: Arabic, Hindi and emoji need them
const ODD = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g;
/** one line of plain text. It's shown as it is: a "<b>" in it stays three letters on the screen */
const line = (v, max) => String(v ?? "").replace(ODD, "").replace(/\s+/g, " ").trim().slice(0, max);
/** two labels are the same word for a reader: case, accents, spaces and dots aside */
const fold = (s) => String(s).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
/** a label of Vorjo's own on that list, or one with Vorjo's name in it */
const isTaken = (place, label) => { const f = fold(label); return !f || f.includes("vorjo") || [...TAKEN, ...LIST_PLACES[place].taken].some((x) => fold(x) === f); };

/** an https address a person may click: no user name or password in it */
const webUrl = (v) => { try { const u = new URL(String(v)); return u.protocol === "https:" && !u.username && !u.password && u.hostname.includes(".") ? u.href : ""; } catch { return ""; } };
const no = (error) => ({ error });
/** one value for a column → { value } as it's stored, or { error }: what's wrong with it, in words for the developer. null and "" are "no value" */
const cleanValue = (col, v) => {
  if (v === null || v === undefined || v === "") return { value: null };
  if (col.type === "number" || col.type === "money") {
    if (typeof v !== "number" || !Number.isFinite(v)) return no("must be a number"); if (Math.abs(v) > 1e12) return no("is too large");
    const d = col.type === "money" ? 100 : 1e6; return { value: Math.round(v * d) / d || 0 };
  }
  if (col.type === "yes_no") return typeof v === "boolean" ? { value: v } : no("must be true or false");
  if (col.type === "choice") return typeof v === "string" && (col.options || []).some((o) => o.value === v) ? { value: v } : no(`must be one of ${(col.options || []).map((o) => o.value).join(", ")}`);
  if (col.type === "date") {
    const s = typeof v === "string" ? v : "", day = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s), t = /^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d(\.\d{1,9})?)?(Z|[+-]\d\d:\d\d))?$/.test(s) ? Date.parse(s) : NaN;
    if (Number.isNaN(t) || (day && new Date(t).getUTCDate() !== Number(day[3]))) return no("must be a date (2026-12-24) or a time with its zone (2026-12-24T09:30:00Z)");
    const iso = new Date(t).toISOString(), y = Number(iso.slice(0, 4)); if (!(y >= 1970 && y <= 2200)) return no("must be between 1970 and 2200"); return { value: day ? s : iso };
  }
  if (col.type === "link") {
    const o = typeof v === "string" ? { url: v } : v; if (!o || typeof o !== "object" || Array.isArray(o) || typeof o.url !== "string") return no("must be an https address, or { url, text }");
    if (o.url.length > LIST_LIMITS.url) return no(`is too long (at most ${LIST_LIMITS.url} characters)`); const url = webUrl(o.url); if (!url || url.length > LIST_LIMITS.url * 2) return no("must be an https address");
    if (o.text != null && typeof o.text !== "string") return no("text must be text"); return { value: { url, text: line(o.text, LIST_LIMITS.linkText) } };
  }
  if (typeof v !== "string" && typeof v !== "number") return no("must be text");
  const s = line(v, 1e5); return s.length > LIST_LIMITS.text ? no(`is too long (at most ${LIST_LIMITS.text} characters)`) : { value: s || null };
};

const ID = /^[a-z][a-z0-9-]{1,29}$/, OPTION = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
/** the manifest's "lists" → cleaned, or undefined when there's nothing in it. io: the manifest check's own helpers (err, url), its origins and can(permission) */
const validateLists = (lists, { err, url, origins = [], can, ownHost = () => false }) => {
  if (lists == null) return undefined; const places = Object.keys(LIST_PLACES), out = {};
  const obj = (v) => v && typeof v === "object" && !Array.isArray(v);
  if (!obj(lists)) { err("lists", `must be an object: a list (${places.join(", ")}) → its columns and actions`); return undefined; }
  const only = (path, o, what, fields) => { for (const k of Object.keys(o)) if (!fields.includes(k)) err(`${path}.${line(k, 40)}`, `isn't ${what} field (use ${fields.join(", ")})`); };
  const arr = (path, v, max) => { if (v == null) return []; if (!Array.isArray(v)) { err(path, "must be a list"); return []; } if (v.length > max) err(path, `can have at most ${max} entries`); return v.slice(0, max); };
  const text = (path, v, max) => { if (typeof v !== "string" || !line(v, 1)) { err(path, "is required"); return ""; } if (/<\s*[a-z!/?]/i.test(v)) { err(path, "must be plain text, without HTML"); return ""; } const s = line(v, 1e4); if (s.length > max) err(path, `is too long (at most ${max} characters)`); return s.slice(0, max); };
  const flag = (path, v, std) => { if (v == null) return std; if (typeof v !== "boolean") err(path, "must be true or false"); return v === true; };
  const named = (path, place, v, max) => { const s = text(path, v, max); if (s && isTaken(place, s)) { err(path, `"${s}" is one of Vorjo's own words on this list. Use another one`); return ""; } return s; };
  for (const [place, entry] of Object.entries(lists)) {
    const p = `lists.${line(place, 40)}`; if (!Object.hasOwn(LIST_PLACES, place)) { err(p, `isn't a list (use ${places.join(", ")})`); continue; } if (!obj(entry)) { err(p, "must be an object with columns and actions"); continue; }
    only(p, entry, "a list", ["columns", "actions"]); const need = LIST_PLACES[place].need, ids = new Set(), names = new Set();
    const once = (q, x) => { const id = typeof x.id === "string" ? x.id : ""; if (!ID.test(id)) { err(`${q}.id`, "use 2-30 lowercase letters, numbers or dashes, starting with a letter"); return ""; } if (ids.has(id)) { err(`${q}.id`, "is used twice on this list"); return ""; } ids.add(id); return id; };
    const apart = (q, s) => { if (s && names.has(fold(s))) { err(`${q}.label`, "is used twice on this list"); return ""; } if (s) names.add(fold(s)); return s; };
    const columns = arr(`${p}.columns`, entry.columns, LIST_LIMITS.columns).map((c, i) => {
      const q = `${p}.columns[${i}]`; if (!obj(c)) { err(q, "must be an object"); return null; } only(q, c, "a column", ["id", "label", "type", "options", "filter", "show"]);
      const id = once(q, c), label = apart(q, named(`${q}.label`, place, c.label, LIST_LIMITS.label)), type = typeof c.type === "string" ? c.type : ""; if (!LIST_TYPES.includes(type)) { err(`${q}.type`, `use ${LIST_TYPES.join(", ")}`); return null; }
      let options; if (type === "choice") {
        const seen = new Set(); options = arr(`${q}.options`, c.options, LIST_LIMITS.options).map((o, k) => {
          const r = `${q}.options[${k}]`; if (!obj(o)) { err(r, "must be { value, label, color }"); return null; } only(r, o, "an option", ["value", "label", "color"]);
          const value = typeof o.value === "string" ? o.value : ""; if (!OPTION.test(value)) { err(`${r}.value`, "use 1-40 letters, numbers, - or _"); return null; } if (seen.has(value)) { err(`${r}.value`, "is used twice"); return null; } seen.add(value);
          const color = o.color == null ? "gray" : o.color; if (!LIST_COLORS.includes(color)) { err(`${r}.color`, `use ${LIST_COLORS.join(", ")}`); return null; } const l = text(`${r}.label`, o.label, LIST_LIMITS.option); return l ? { value, label: l, color } : null;
        }).filter(Boolean); if (!options.length) { err(`${q}.options`, "add at least one: { value, label, color }"); return null; }
      } else if (c.options != null) err(`${q}.options`, 'only for the type "choice"');
      return id && label ? { id, label, type, ...(options ? { options } : {}), filter: flag(`${q}.filter`, c.filter, false), show: flag(`${q}.show`, c.show, true) } : null;
    }).filter(Boolean);
    const actions = arr(`${p}.actions`, entry.actions, LIST_LIMITS.actions).map((a, i) => {
      const q = `${p}.actions[${i}]`; if (!obj(a)) { err(q, "must be an object"); return null; } only(q, a, "an action", ["id", "label", "where", "confirm", "url"]);
      const id = once(q, a), label = apart(q, named(`${q}.label`, place, a.label, LIST_LIMITS.actionLabel)), raw = a.where == null ? LIST_WHERE : [a.where].flat(), where = LIST_WHERE.filter((w) => raw.includes(w));
      if (!where.length || raw.some((w) => !LIST_WHERE.includes(w))) err(`${q}.where`, `use ${LIST_WHERE.join(", ")} or both in a list`);
      const confirm = text(`${q}.confirm`, a.confirm, LIST_LIMITS.confirm), u = a.url ? url(`${q}.url`, a.url, { origins }) : (err(`${q}.url`, "is required: the address on your server that does it, on one of your origins"), "");
      if (u && ownHost(new URL(u).hostname)) { err(`${q}.url`, "can't be on Vorjo's own addresses"); return null; }
      return id && label && confirm && u && where.length ? { id, label, where, confirm, url: u } : null;
    }).filter(Boolean);
    if (!(entry.columns?.length || entry.actions?.length)) { err(p, "add columns, actions or both"); continue; }
    if (!can(need)) err(p, `needs the ${need} permission in scopes`);
    if (columns.length || actions.length) out[place] = { ...(columns.length ? { columns } : {}), ...(actions.length ? { actions } : {}) };
  }
  return Object.keys(out).length ? out : undefined;
};
/** what an action's server answered, for the panel: cut and cleaned, and only about the items it was sent. null: nothing readable */
const cleanAnswer = (j, sent) => {
  if (!j || typeof j !== "object" || Array.isArray(j)) return null; const ids = new Set(sent.map(String)), failed = new Map();
  for (const f of Array.isArray(j.failed) ? j.failed.slice(0, 2000) : []) { const id = typeof f === "object" && f ? String(f.id ?? "") : ""; if (ids.has(id) && !failed.has(id)) failed.set(id, line(typeof f.why === "string" ? f.why : "", LIST_LIMITS.why)); }
  if (typeof j.ok !== "boolean") return null; const most = ids.size - failed.size, n = j.done, ok = j.ok; // ok: false: it did nothing, unless it says how many
  return { ok, message: line(typeof j.message === "string" ? j.message : typeof j.error === "string" ? j.error : "", LIST_LIMITS.message), done: Number.isInteger(n) && n >= 0 ? Math.min(n, most) : ok ? most : 0, failed: [...failed].map(([id, why]) => ({ id, why })) };
};

return { LIST_PLACES, cleanValue, validateLists, cleanAnswer };
})();
const SRI = /^(sha256|sha384|sha512)-[A-Za-z0-9+/]{43,86}={0,2}$/; // a script's integrity hash (Subresource Integrity)

const HANDLE = /^[a-z][a-z0-9-]{2,39}$/;

const SKEY = /^[a-zA-Z][a-zA-Z0-9]{0,39}$/; // setting keys: letters and numbers (the database camel-cases snake_case keys)

const emailOk = (v) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(v);

const IMPLIED = { read_inventory: ["read_products", "write_products"], write_inventory: ["write_products"] };

const hasScope = (scopes, need) => { const list = Array.isArray(scopes) ? scopes : []; return list.includes(need) || (need.startsWith("read_") && list.includes(`write_${need.slice(5)}`)) || !!IMPLIED[need]?.some((s) => list.includes(s) || hasScope(list, s)); };

const scopeName = (s) => { const m = /^([a-z]+):(read|write)$/.exec(String(s)); return m ? `${m[2]}_${m[1]}` : String(s); };

const restAllowed = (scopes, need) => { const [res, lvl] = String(need).split(":"), area = REST_AREAS[res]; return !!area && (lvl === "read" || lvl === "write") && hasScope(scopes, `${lvl}_${area}`); };

const scopeFor = (parts, M) => {
  const [w, x, id, act] = parts;
  if (w === "store") {
    if (["products", "collections", "inventory", "tags"].includes(x)) { if (M === "GET") return "read_products"; if (x === "tags" || id === "samples") return null; return ["POST", "PUT", "DELETE"].includes(M) ? "write_products" : null; }
    if (x === "orders") { if (M === "GET") return act ? null : "read_orders"; if (M === "POST" && id && (act === "fulfill" || act === "note" || (act === "fulfillments" && parts[5] === "delivered" && parts.length === 6))) return "write_orders"; return null; }
    if (x === "customers" && M === "GET") return "read_customers";
    if (x === "stats" && M === "GET") return "read_analytics";
    if (x === "sales") { if (id === "preview") return null; if (M === "GET") return "read_sales"; return ["POST", "PUT", "PATCH", "DELETE"].includes(M) ? "write_sales" : null; } // automatic sales
    return null;
  }
  if (w === "content" && x) return M === "GET" ? "read_content" : ["POST", "PATCH", "DELETE"].includes(M) ? "write_content" : null;
  if (w === "blog") return M === "GET" ? "read_content" : ["POST", "PUT", "PATCH", "DELETE"].includes(M) ? "write_content" : null;
  if (w === "analytics" && M === "GET" && !x) return "read_analytics";
  return null;
};

const BLOCK = new net.BlockList();
for (const [a, n] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]]) BLOCK.addSubnet(a, n, "ipv4");
for (const [a, n] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96], ["100::", 64], ["2001:db8::", 32], ["2001::", 32], ["2002::", 16]]) BLOCK.addSubnet(a, n, "ipv6");
const loopback = (ip) => (net.isIPv4(ip) ? ip.startsWith("127.") : ip === "::1" || /^::ffff:127\./i.test(ip));
/** is this IP address one Gears may never reach (private, loopback, link-local, metadata, reserved)? */
const blockedIp = (ip, local = allowLocal()) => {
  if (local && loopback(ip)) return false;
  const v = String(ip).toLowerCase();
  // An IPv4 carried inside an IPv6 literal — mapped (::ffff:a.b.c.d) or the deprecated compatible form (::a.b.c.d), in any
  // spelling — is judged by the IPv4 rules, so a private/link-local/metadata IPv4 (e.g. ::169.254.169.254) can't bypass the
  // block as an IPv6 literal. A public IPv4 in the standard mapped form keeps its old (allowed) meaning.
  const q = net.isIPv6(v) && v.match(/(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (q && net.isIPv4(q[1])) { if (blockedIp(q[1], local)) return true; if (/ffff:/.test(v)) return false; }
  const fam = net.isIPv4(ip) ? "ipv4" : net.isIPv6(ip) ? "ipv6" : null; if (!fam) return true;
  return BLOCK.check(ip, fam);
};
const localName = (h) => h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || h === "metadata.google.internal";
/** a developer's address: https, no user:password, not a private address. Returns the URL or throws a short reason. */
const checkUrl = (v, { local = allowLocal() } = {}) => {
  let u; try { u = new URL(String(v || "").trim()); } catch { throw new Error("isn't a full web address (https://…)"); }
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase(), isLocal = local && (loopback(host) || host === "localhost");
  if (u.protocol !== "https:" && !(isLocal && u.protocol === "http:")) throw new Error("must start with https://");
  if (u.username || u.password) throw new Error("can't contain a user name or password");
  if (net.isIP(host) && blockedIp(host, local)) throw new Error("points to a private network address");
  if (!net.isIP(host) && localName(host) && !isLocal) throw new Error("points to a private host name");
  if (!net.isIP(host) && !isLocal && !host.includes(".")) throw new Error("needs a public host name");
  return u;
};
/** a redirect URL for OAuth (Create Gear): exactly as it will be used, https, or http on localhost / 127.0.0.1 while developing
 *  (the browser goes there, Vorjo never fetches it); no user name, password or #fragment, never a private network address. */
const redirectUrl = (v) => {
  let u; try { u = new URL(String(v || "").trim()); } catch { throw new Error("isn't a full web address (https://…)"); }
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase(), local = host === "localhost" || host === "127.0.0.1" || host === "::1";
  if (u.protocol !== "https:" && !(local && u.protocol === "http:")) throw new Error("must start with https:// (http:// only for localhost)");
  if (u.hash || String(v).includes("#")) throw new Error("can't have a #fragment");
  if (local) { if (u.username || u.password) throw new Error("can't contain a user name or password"); return u.href; }
  return checkUrl(u.href, { local: false }).href;
};

const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u2028\u2029]/g;
const plain = (v, n) => String(v ?? "").replace(CTRL, "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, n);
/** Markdown for the Gear's page: HTML tags removed (the portal renders it with a safe renderer that escapes everything else) */
const markdown = (v, n = 4000) => String(v ?? "").replace(/\r/g, "").replace(CTRL, "").replace(/<!--[\s\S]*?-->/g, "").replace(/<\/?[a-zA-Z][^>]*>/g, "").trim().slice(0, n);
const escAttr = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escText = (s) => String(s).replace(/</g, "&lt;").replace(/>/g, "&gt;");
const decode = (s) => String(s).replace(/&#x([0-9a-f]+);?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16) || 0xfffd)).replace(/&#(\d+);?/g, (_, d) => String.fromCodePoint(Number(d) || 0xfffd))
  .replace(/&(quot|apos|lt|gt|amp);/g, (_, n) => ({ quot: '"', apos: "'", lt: "<", gt: ">", amp: "&" })[n]);
const TAG = /<!--[\s\S]*?(?:-->|$)|<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ATTR = /([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const attrsOf = (s) => { const out = []; let m; ATTR.lastIndex = 0; while ((m = ATTR.exec(s))) out.push([m[1].toLowerCase(), decode(m[2] ?? m[3] ?? m[4] ?? "")]); return out; };
const urlOk = (v, origins, anyHttps = false) => {
  const s = String(v).replace(/[\u0000- \u007f-\u009f]/g, ""); if (/&[a-z]+;/i.test(s)) return null;
  try { const u = new URL(s); if (u.protocol !== "https:" && !(allowLocal() && u.protocol === "http:" && (loopback(u.hostname) || u.hostname === "localhost"))) return null; if (u.username || u.password) return null;
    return anyHttps || origins.includes(u.origin) ? u.href : null; } catch { return null; }
};
const HTML_TAGS = new Set(["div", "span", "p", "a", "img", "strong", "em", "b", "i", "u", "small", "br", "ul", "ol", "li", "h3", "h4", "h5", "blockquote", "figure", "figcaption", "section", "button"]);
const VOID = new Set(["br", "img"]);
const DROP = new Set(["script", "style", "iframe", "object", "embed", "template", "noscript", "svg", "math", "textarea", "select", "form", "title", "head", "frame", "frameset", "link", "meta", "base", "video", "audio"]);
/** a widget's HTML: a small set of tags, no inline script, no event handlers, links https, pictures and scripts only from the Gear's origins */
const sanitizeHtml = (html, origins = []) => {
  const s = String(html ?? ""); let out = "", last = 0, skip = null, m; TAG.lastIndex = 0;
  while ((m = TAG.exec(s))) {
    if (!skip) out += escText(s.slice(last, m.index)); last = TAG.lastIndex;
    if (m[0].startsWith("<!--")) continue;
    const close = m[1] === "/", tag = m[2].toLowerCase(), raw = m[3] || "";
    if (skip) { if (close && tag === skip) skip = null; continue; }
    if (DROP.has(tag)) {
      if (tag === "script" && !close) { const src = attrsOf(raw).find(([k]) => k === "src")?.[1]; const ok = src && urlOk(src, origins); if (ok) out += `<script src="${escAttr(ok)}" async></script>`; }
      if (!close && !/\/\s*$/.test(raw) && !["link", "meta", "base"].includes(tag)) skip = tag; continue;
    }
    if (!HTML_TAGS.has(tag)) continue;
    if (close) { if (!VOID.has(tag)) out += `</${tag}>`; continue; }
    let a = "", blank = false;
    for (const [k, v] of attrsOf(raw)) {
      if (/^on/.test(k) || k === "style") continue;
      if (k === "href" && tag === "a") { const ok = urlOk(v, origins, true) || (/^mailto:[^\s"'<>]+$/i.test(v) ? v : null); if (ok) a += ` href="${escAttr(ok)}"`; }
      else if (k === "src" && tag === "img") { const ok = urlOk(v, origins); if (ok) a += ` src="${escAttr(ok)}"`; }
      else if (k === "target" && tag === "a") { if (v === "_blank") { a += ' target="_blank"'; blank = true; } }
      else if (["class", "id", "title", "alt", "role", "width", "height", "loading", "type"].includes(k) || /^(aria|data)-[a-z0-9-]+$/.test(k)) a += ` ${k}="${escAttr(v.slice(0, 500))}"`;
    }
    if (blank) a += ' rel="noopener noreferrer"';
    out += `<${tag}${a}>`;
  }
  if (!skip) out += escText(s.slice(last));
  return out;
};

const ORIGIN_OF = (v) => { try { const u = checkUrl(v); return u.origin === String(v).replace(/\/$/, "") ? u.origin : null; } catch { return null; } };
const PLACEHOLDER = /\{\{\s*([a-zA-Z][\w.]{0,60})\s*\}\}/g;
const BUILTIN_VARS = ["shop.id", "shop.slug", "shop.name", "shop.url", "gear.id"];

const validate = (input, { id } = {}) => {
  const errors = [], missing = [], m = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const err = (path, msg) => errors.push(`${path}: ${msg}`), need = (path, msg) => missing.push(`${path}: ${msg}`);
  const str = (path, v, max, { required = false, submit = false } = {}) => { if (v != null && typeof v !== "string") { err(path, "must be text"); return ""; } const s = plain(v, 100000); if (s.length > max) err(path, `is too long (at most ${max} characters)`); if (!s && required) err(path, "is required"); else if (!s && submit) need(path, "is required"); return s.slice(0, max); };
  const url = (path, v, { origins = null, submit = false } = {}) => {
    const s = typeof v === "string" ? v.trim() : ""; if (!s) { if (submit) need(path, "is required"); return ""; }
    try { const u = checkUrl(s); if (origins && !origins.includes(u.origin)) { err(path, `must be on one of your origins (${origins.join(", ") || "add one under origins"})`); return ""; } return u.href; } catch (e) { err(path, `the address ${e.message}`); return ""; }
  };
  const arr = (path, v, max) => { if (v == null) return []; if (!Array.isArray(v)) { err(path, "must be a list"); return []; } if (v.length > max) err(path, `can have at most ${max} entries`); return v.slice(0, max); };
  const out = {};
  out.id = String(m.id ?? id ?? "").trim(); if (id && out.id !== id) err("id", `must stay "${id}" (it can't change after the Gear is created)`); else if (!HANDLE.test(out.id)) err("id", "use 3-40 lowercase letters, numbers or dashes, starting with a letter");
  out.name = str("name", m.name, 40, { required: true }); if (out.name && out.name.length < 2) err("name", "is too short");
  // the Gear type: private Gears install only on the owner's projects and are never reviewed or listed; no type = public
  const type = m.type == null || m.type === "" ? "public" : String(m.type);
  // payment Gears (phase 4, the server): who may make one is checked where it's saved (invited accounts until PAYMENT_GEARS=on)
  if (!Apps.TYPES[type]) err("type", `use ${[...Apps.OPEN_TYPES, "payments"].join(" or ")}`); else if (!Apps.OPEN_TYPES.includes(type) && type !== "payments") err("type", `${Apps.TYPES[type].toLowerCase()} Gears aren't available yet (use private or public)`);
  // taking payments at checkout is a capability: the "payment" part (a private Gear may have it, for its owner's own shop)
  const priv = type === "private", unl = type === "unlisted", pay = type === "payments" || (m.payment != null && typeof m.payment === "object"); if (priv || unl || type === "payments" || (type === "public" && m.type === "public")) out.type = type; // an explicit "public" is a public Gear (phase 3)
  const pubApp = out.type === "public";
  out.tagline = str("tagline", m.tagline, 90, { submit: true });
  if (m.description != null && typeof m.description !== "string") err("description", "must be text");
  out.description = markdown(m.description); if (String(m.description || "").length > 4000) err("description", "is too long (at most 4000 characters)");
  if (out.description.length < 40) need("description", "write at least a couple of sentences (40 characters)");
  out.icon = typeof m.icon === "string" && /^[a-f0-9]{64}\.(png|svg)$/.test(m.icon) ? m.icon : ""; if (m.icon && !out.icon) err("icon", "upload the icon instead of typing it"); if (!out.icon) need("icon", "upload a PNG or SVG icon");
  out.thumbnail = typeof m.thumbnail === "string" && /^[a-f0-9]{64}\.webp$/.test(m.thumbnail) ? m.thumbnail : ""; if (m.thumbnail && !out.thumbnail) err("thumbnail", "upload the thumbnail instead of typing it");
  out.category = pay ? "payments" : String(m.category || (priv || unl ? "productivity" : "")); if (pay) { if (m.category != null && m.category !== "payments") err("category", 'a payment Gear\'s category is "payments"'); } else if (!CATEGORIES[out.category]) err("category", `pick one of ${Object.keys(CATEGORIES).filter((k) => !UNAVAILABLE[k]).join(", ")}`); else if (UNAVAILABLE[out.category]) err("category", UNAVAILABLE[out.category]);
  const d = m.developer && typeof m.developer === "object" ? m.developer : {};
  out.developer = { name: str("developer.name", d.name, 80, { submit: true }), supportEmail: str("developer.supportEmail", d.supportEmail, 200, { submit: true }), website: url("developer.website", d.website), supportUrl: url("developer.supportUrl", d.supportUrl),
    privacyUrl: url("developer.privacyUrl", d.privacyUrl, { submit: true }), termsUrl: url("developer.termsUrl", d.termsUrl, { submit: true }) };
  if (out.developer.supportEmail && !emailOk(out.developer.supportEmail)) err("developer.supportEmail", "doesn't look like an email address");
  else if (out.developer.supportEmail && Guard.isDisposable(out.developer.supportEmail)) err("developer.supportEmail", "use a permanent address (throwaway email domains are blocked)");
  // pricing: free, or a monthly price in USD with an optional free trial; private and unlisted Gears are free
  const pr = m.pricing && typeof m.pricing === "object" && !Array.isArray(m.pricing) ? m.pricing : {};
  out.pricing = { type: "free" };
  if (pr.type === "paid") {
    if (unl) err("pricing.type", "unlisted Gears are free (only public Gears can charge)"); else if (pay) err("pricing.type", "payment Gears are free to install (they take no monthly price)");
    const amount = Math.round(Number(pr.amount) * 100) / 100, trial = pr.trialDays == null || pr.trialDays === "" ? 0 : Number(pr.trialDays);
    if (!Number.isFinite(amount) || amount < PRICE.min || amount > PRICE.max) err("pricing.amount", `use a monthly price from $${PRICE.min} to $${PRICE.max}`);
    if (pr.currency != null && pr.currency !== "USD") err("pricing.currency", 'use "USD"');
    if (pr.interval != null && pr.interval !== "month") err("pricing.interval", 'use "month" (monthly prices only)');
    if (!Number.isInteger(trial) || trial < 0 || trial > PRICE.maxTrialDays) err("pricing.trialDays", `use 0 to ${PRICE.maxTrialDays} days`);
    out.pricing = { type: "paid", amount: Number.isFinite(amount) ? amount : 0, currency: "USD", interval: "month", trialDays: Number.isInteger(trial) && trial > 0 ? trial : 0 };
  } else if (pr.type != null && pr.type !== "free") err("pricing.type", 'use "free" or "paid"');
  const paid = out.pricing.type === "paid";
  out.scopes = [...new Set(arr("scopes", m.scopes, 20).map(scopeName))]; for (const s of out.scopes) if (!SCOPES[s]) err("scopes", `"${s}" isn't a permission (use ${Object.keys(SCOPES).join(", ")})`);
  else if (APP_SCOPES.has(s) && !priv && !unl && !pubApp) err("scopes", `"${s}" is for Gears (add "type": "public", "unlisted" or "private")`);
  out.scopes = out.scopes.filter((s) => SCOPES[s]);
  // why each permission is needed, in a sentence: shown to the reviewers and to owners at install. Public Gears (and paid ones) need one per permission
  if (m.scopeReasons != null) {
    if (!m.scopeReasons || typeof m.scopeReasons !== "object" || Array.isArray(m.scopeReasons)) err("scopeReasons", "must be an object: permission → why");
    else { out.scopeReasons = {}; for (const [k, v] of Object.entries(m.scopeReasons).slice(0, 25)) { const sc = scopeName(k); if (!out.scopes.includes(sc)) { err(`scopeReasons.${k}`, "isn't one of your permissions"); continue; } const t = plain(v, 1000); if (t.length > 300) err(`scopeReasons.${k}`, "is too long (at most 300 characters)"); else if (t) out.scopeReasons[sc] = t; } }
    if (out.scopeReasons && !Object.keys(out.scopeReasons).length) delete out.scopeReasons;
  }
  if (pubApp || paid) for (const sc of out.scopes) if (!out.scopeReasons?.[sc] || out.scopeReasons[sc].length < 10) need(`scopeReasons.${sc}`, "say why the Gear needs this permission (a sentence)");
  out.origins = [...new Set(arr("origins", m.origins, 5).map((o, i) => { const v = ORIGIN_OF(o); if (!v) err(`origins[${i}]`, "use just the https origin, like https://app.example.com"); return v; }).filter(Boolean))];
  // settings: the form owners fill in: fields, tabs and sections, rules, show_if, connect / action / status
  out.settings = Form.validateForm(m.settings, { err, url, origins: out.origins });
  const formFields = Form.flatten(out.settings), keys = new Set(formFields.filter((f) => !Form.NO_VALUE.has(f.type)).map((f) => f.key)), secrets = new Set(formFields.filter((f) => f.type === "secret").map((f) => f.key));
  // a misspelled or unsupported part of an entry is said, never dropped (like an unknown field of the manifest itself)
  const only = (path, o, what, fields) => { for (const k of Object.keys(o)) if (!fields.includes(k)) err(`${path}.${plain(k, 40)}`, `isn't ${what} field (use ${fields.join(", ")})`); };
  const vars = (path, text) => { for (const [, k] of String(text).matchAll(PLACEHOLDER)) { if (BUILTIN_VARS.includes(k)) continue; if (secrets.has(k)) err(path, `{{${k}}} is a secret and can't be put on the page`); else if (!keys.has(k)) err(path, `{{${k}}} isn't one of your settings`); } };
  // site scripts
  out.scripts = arr("scripts", m.scripts, 5).map((s, i) => {
    const p = `scripts[${i}]`; if (!s || typeof s !== "object") { err(p, "must be an object"); return null; }
    only(p, s, "a script", ["src", "inline", "integrity", "placement", "pages"]);
    const placement = s.placement === "body" ? "body" : "head", pages = PAGES.includes(s.pages) ? s.pages : "all";
    if (s.placement && !["head", "body"].includes(s.placement)) err(`${p}.placement`, 'use "head" or "body"');
    if (s.pages === "checkout") err(`${p}.pages`, 'scripts never run on checkout pages. Use "thank-you" to track purchases'); else if (s.pages && !PAGES.includes(s.pages)) err(`${p}.pages`, `use ${PAGES.join(", ")}`);
    if (s.src && s.inline) err(p, "use src or inline, not both");
    if (s.integrity != null && !s.src) err(`${p}.integrity`, "only goes with src");
    if (s.src) {
      const src = url(`${p}.src`, s.src, { origins: out.origins }), integrity = typeof s.integrity === "string" ? s.integrity.trim().split(/\s+/).filter(Boolean) : [];
      const sriOk = integrity.length > 0 && integrity.length <= 3 && integrity.every((h) => SRI.test(h));
      if (s.integrity != null && !sriOk) err(`${p}.integrity`, 'use a hash like "sha384-…" (Subresource Integrity)');
      return src ? { src, placement, pages, ...(sriOk ? { integrity: integrity.join(" ") } : {}) } : null;
    }
    if (typeof s.inline !== "string" || !s.inline.trim()) { err(p, "needs src or inline"); return null; }
    const code = s.inline.replace(/\r/g, "").replace(CTRL, ""); if (code.length > 4000) err(`${p}.inline`, "is too long (at most 4000 characters)");
    if (/<\/?script|<!--/i.test(code)) err(`${p}.inline`, "is JavaScript only (no <script> tags or HTML comments)");
    for (const [h] of code.matchAll(/https?:\/\/[^\s'"`)<>\\]+/g)) { try { if (!out.origins.includes(new URL(h).origin)) err(`${p}.inline`, `${new URL(h).origin} isn't one of your origins`); } catch { err(`${p}.inline`, `"${h.slice(0, 60)}" isn't a valid address`); } }
    vars(`${p}.inline`, code); return { inline: code.slice(0, 4000), placement, pages };
  }).filter(Boolean);
  // widgets in the site's slots
  out.widgets = arr("widgets", m.widgets, 4).map((w, i) => {
    const p = `widgets[${i}]`; if (!w || typeof w !== "object") { err(p, "must be an object"); return null; }
    only(p, w, "a widget", ["slot", "type", "url", "html", "height", "label"]);
    if (!Gears.SLOTS[w.slot]) { err(`${p}.slot`, `use ${Object.keys(Gears.SLOTS).join(", ")}`); return null; }
    const label = plain(w.label, 60);
    if (w.type === "iframe") { const u = url(`${p}.url`, w.url, { origins: out.origins }); return u ? { slot: w.slot, type: "iframe", url: u, height: Math.min(1200, Math.max(40, Math.round(Number(w.height) || 200))), ...(label ? { label } : {}) } : null; }
    if (w.type === "html") { const raw = String(w.html || ""); if (raw.length > 8000) err(`${p}.html`, "is too long (at most 8000 characters)"); vars(`${p}.html`, raw); const html = sanitizeHtml(raw.slice(0, 8000), out.origins); if (!html.trim()) err(`${p}.html`, "is empty after cleaning (no inline scripts or event handlers)"); return { slot: w.slot, type: "html", html, ...(label ? { label } : {}) }; }
    err(`${p}.type`, 'use "iframe" or "html"'); return null;
  }).filter(Boolean);
  // webhooks
  const seen = new Set();
  out.webhooks = arr("webhooks", m.webhooks, 20).map((h, i) => {
    const p = `webhooks[${i}]`; if (!h || typeof h !== "object") { err(p, "must be an object"); return null; }
    only(p, h, "a webhook", ["event", "url"]);
    if (!(h.event in EVENTS)) { err(`${p}.event`, `use ${Object.keys(EVENTS).join(", ")}`); return null; }
    const need = EVENTS[h.event]; if (need && !hasScope(out.scopes, need)) err(`${p}.event`, `${h.event} needs the ${need} permission`);
    const u = url(`${p}.url`, h.url); if (!u) { if (!h.url) err(`${p}.url`, "is required"); return null; }
    if (seen.has(`${h.event} ${u}`)) { err(p, "is listed twice"); return null; } seen.add(`${h.event} ${u}`); return { event: h.event, url: u };
  }).filter(Boolean);
  const ins = m.install && typeof m.install === "object" ? m.install : {};
  out.install = { webhook: url("install.webhook", ins.webhook), configUrl: url("install.configUrl", ins.configUrl, { origins: out.origins }) };
  // OAuth 2 with PKCE, for unlisted and public apps: the exact addresses the owner may be sent back to, and where
  // an install link hands over to the app (it starts the authorization from there)
  if (m.oauth != null) {
    const o = m.oauth && typeof m.oauth === "object" && !Array.isArray(m.oauth) ? m.oauth : (err("oauth", "must be an object"), {});
    const redirectUrls = [...new Set(arr("oauth.redirectUrls", o.redirectUrls, 5).map((u, i) => { try { return redirectUrl(u); } catch (e) { err(`oauth.redirectUrls[${i}]`, e.message); return ""; } }).filter(Boolean))];
    if (redirectUrls.length || o.startUrl) { out.oauth = { redirectUrls, startUrl: url("oauth.startUrl", o.startUrl) }; if (!redirectUrls.length) err("oauth.redirectUrls", "add the address your Gear receives the authorization code on"); }
    for (const k of Object.keys(o)) if (!["redirectUrls", "startUrl"].includes(k)) err(`oauth.${k}`, "isn't an oauth field");
  }
  // admin pages: shown inside the owner's Admin Panel in a sandboxed frame, with a short-lived session token
  const pageIds = new Set();
  out.adminPages = arr("adminPages", m.adminPages, 5).map((pg, i) => {
    const p = `adminPages[${i}]`; if (!pg || typeof pg !== "object") { err(p, "must be an object"); return null; }
    only(p, pg, "an admin page", ["id", "title", "url", "menu"]);
    const pid = String(pg.id || ""); if (!/^[a-z][a-z0-9-]{1,29}$/.test(pid) || pid === "settings") { err(`${p}.id`, "use 2-30 lowercase letters, numbers or dashes (not \"settings\")"); return null; }
    if (pageIds.has(pid)) { err(`${p}.id`, "is used twice"); return null; } pageIds.add(pid);
    const title = str(`${p}.title`, pg.title, 30, { required: true }), u = url(`${p}.url`, pg.url, { origins: out.origins });
    if (u && Apps.ownHost(new URL(u).hostname)) { err(`${p}.url`, `can't be on ${BRAND}'s own addresses`); return null; }
    const menu = typeof pg.menu === "string" ? pg.menu : ""; // also in the Admin Panel's menu; without it, only on the Gear's own page
    if (pg.menu != null && !Object.hasOwn(MENU_PLACES, menu)) err(`${p}.menu`, `use ${Object.keys(MENU_PLACES).join(", ")}`);
    return u && title ? { id: pid, title, url: u, ...(Object.hasOwn(MENU_PLACES, menu) ? { menu } : {}) } : null;
  }).filter(Boolean);
  if (out.adminPages.filter((pg) => pg.menu === "top").length > 1) err("adminPages", 'only one page can use "menu": "top"');
  if (!out.adminPages.length) delete out.adminPages;
  // boxes beside the product, blog post, order and customer editors: a small frame from the Gear, which can suggest text but change nothing
  const boxIds = new Set(), boxPlaces = new Set();
  out.editorBoxes = arr("editorBoxes", m.editorBoxes, MAX_BOXES).map((bx, i) => {
    const p = `editorBoxes[${i}]`; if (!bx || typeof bx !== "object" || Array.isArray(bx)) { err(p, "must be an object"); return null; }
    only(p, bx, "an editor box", ["id", "title", "url", "place"]);
    const bid = String(bx.id || ""); if (!/^[a-z][a-z0-9-]{1,29}$/.test(bid)) { err(`${p}.id`, "use 2-30 lowercase letters, numbers or dashes"); return null; }
    if (boxIds.has(bid)) { err(`${p}.id`, "is used twice"); return null; } boxIds.add(bid);
    const title = str(`${p}.title`, bx.title, 30, { required: true }), u = url(`${p}.url`, bx.url, { origins: out.origins }), place = typeof bx.place === "string" ? bx.place : "";
    if (!bx.url) err(`${p}.url`, "is required: the address of the box, on one of your origins");
    if (u && Apps.ownHost(new URL(u).hostname)) { err(`${p}.url`, `can't be on ${BRAND}'s own addresses`); return null; }
    if (!Object.hasOwn(EDITOR_PLACES, place)) { err(`${p}.place`, `use ${Object.keys(EDITOR_PLACES).join(", ")}`); return null; }
    if (boxPlaces.has(place)) { err(`${p}.place`, `there's already a box beside the ${place} editor (one per place)`); return null; } boxPlaces.add(place);
    if (!hasScope(out.scopes, EDITOR_PLACES[place])) err(`${p}.place`, `needs the ${EDITOR_PLACES[place]} permission in scopes`);
    return u && title ? { id: bid, title, url: u, place } : null;
  }).filter(Boolean);
  if (!out.editorBoxes.length) delete out.editorBoxes;
  // columns, filters and actions in the Admin Panel's lists: values the Gear sends and buttons that call it, never its code
  out.lists = Lists.validateLists(m.lists, { err, url, origins: out.origins, can: (need) => hasScope(out.scopes, need), ownHost: (h) => Apps.ownHost(h) });
  if (!out.lists) delete out.lists;
  // the App URL (Create Gear): where the owner opens the Gear, and where an install hands over to start OAuth
  if (m.appUrl != null && m.appUrl !== "") { const u = url("appUrl", m.appUrl); if (u) out.appUrl = u; }
  if (out.scopes.length && !out.install.webhook && !priv && !out.oauth) err("install.webhook", "is required when the Gear asks for permissions (its access token is sent there), unless it uses oauth");
  // a payment Gear: the "payment" part. It never runs anything in the site's own pages: no scripts and no
  // HTML widgets, only framed ones from its own address
  if (pay) {
    out.payment = AP.validatePayment(m.payment, { err, url, fields: formFields });
    if (out.scripts.length) err("scripts", "payment Gears can't add scripts to the shop. Use a framed widget (type \"iframe\") to show something on its pages");
    if (out.widgets.some((w) => w.type === "html")) err("widgets", "payment Gears can't add html widgets to the shop. Use type \"iframe\"");
  }
  else if (m.payment != null) err("payment", "must be an object (label, methods, currencies, sessionUrl, verifyUrl, refundUrl)");
  if (priv) missing.length = 0; // never reviewed or listed: nothing more is needed than a valid manifest
  else if (pay) missing.splice(0, missing.length, ...missing.filter((x) => x.startsWith("developer."))); // never listed: its go-live review checks the company and policies
  else if (priv) missing.length = 0; // never reviewed or listed: nothing more is needed than a valid manifest
  else if (unl) missing.splice(0, missing.length, ...missing.filter((x) => x.startsWith("developer."))); // unlisted: a light review (support and policies), never listed
  // Ask Vorjo: actions the owner confirms first and read-only questions, each answered by the Gear's own server
  // (a signed POST to its url, on one of its origins), each needing one of the Gear's permissions. the server
  if (m.ask != null) {
    const a = m.ask && typeof m.ask === "object" && !Array.isArray(m.ask) ? m.ask : (err("ask", "must be an object with actions and tools"), {});
    for (const k of Object.keys(a)) if (!["actions", "tools"].includes(k)) err(`ask.${k}`, "isn't an ask field (use actions and tools)");
    const ids = new Set();
    const params = (path, v, types) => {
      if (v == null) return {}; if (typeof v !== "object" || Array.isArray(v)) { err(path, "must be an object: option name → { type, about }"); return {}; }
      const o = {}, list = Object.entries(v); if (list.length > 5) err(path, "can have at most 5 options");
      for (const [k, x] of list.slice(0, 5)) {
        const p = `${path}.${k}`; if (!/^[a-z][a-z0-9_]{0,29}$/.test(k) || k === "pick") { err(p, "option names are lowercase letters, numbers and _ (not pick)"); continue; }
        if (!x || typeof x !== "object" || !types.includes(x.type)) { err(`${p}.type`, `use ${types.join(", ")}`); continue; }
        const q = { type: x.type, about: plain(x.about, 200) }; if (!q.about) err(`${p}.about`, "say what it is, in a few words"); if (x.required) q.required = true;
        if (x.type === "text") q.max = Math.min(200, Math.max(1, Math.round(Number(x.max) || 80)));
        if (x.type === "int" || x.type === "num") { q.min = Number(x.min); q.max = Number(x.max); if (!Number.isFinite(q.min) || !Number.isFinite(q.max) || q.min > q.max || (x.type === "int" && !(Number.isInteger(q.min) && Number.isInteger(q.max)))) err(p, "needs a min and a max"); }
        if (x.type === "enum") { q.values = arr(`${p}.values`, x.values, 20).map((y) => plain(y, 40).toLowerCase()).filter((y) => /^[a-z0-9_]+$/.test(y)); if (!q.values.length) err(`${p}.values`, "add the allowed values (lowercase letters, numbers and _)"); }
        o[k] = q;
      }
      return o;
    };
    const entry = (kind, x, i) => {
      const p = `ask.${kind}[${i}]`; if (!x || typeof x !== "object") { err(p, "must be an object"); return null; }
      const id = String(x.id || ""); if (!/^[a-z][a-z0-9_]{1,29}$/.test(id)) { err(`${p}.id`, "use 2-30 lowercase letters, numbers or _, starting with a letter"); return null; }
      if (ids.has(id)) { err(`${p}.id`, "is used twice"); return null; } ids.add(id);
      const o = { id, label: str(`${p}.label`, x.label, 60, { required: true }), about: str(`${p}.about`, x.about, 200, { required: true }), examples: arr(`${p}.examples`, x.examples, 3).map((e) => plain(e, 80)).filter(Boolean),
        scope: scopeName(String(x.scope || "")), params: params(`${p}.params`, x.params, kind === "actions" ? ["text", "int", "num", "enum", "bool"] : ["text", "int", "enum"]), url: url(`${p}.url`, x.url, { origins: out.origins }) };
      if (!x.url) err(`${p}.url`, "is required: the address on your server that answers it (on one of your origins)");
      if (!SCOPES[o.scope] || !out.scopes.includes(o.scope)) err(`${p}.scope`, `must be one of your Gear's permissions (${out.scopes.join(", ") || "none yet"})`);
      else if (kind === "actions" && !o.scope.startsWith("write_")) err(`${p}.scope`, "an action changes something: use a write_ permission");
      if (kind === "actions") {
        o.confirm = typeof x.confirm === "string" ? plain(x.confirm, 1000) : ""; if (o.confirm.length < 5 || o.confirm.length > 200) err(`${p}.confirm`, 'is required: the sentence the owner confirms (5-200 characters), like "Send order {{order}} to Demo CRM?"');
        for (const [, k] of o.confirm.matchAll(/\{\{\s*([a-zA-Z]\w*)\s*\}\}/g)) if (!(k in o.params)) err(`${p}.confirm`, `{{${k}}} isn't one of its params`);
      } else if (x.confirm != null) err(`${p}.confirm`, "questions are read-only (no confirm); make it an action");
      return o;
    };
    out.ask = { actions: arr("ask.actions", a.actions, 5).map((x, i) => entry("actions", x, i)).filter(Boolean), tools: arr("ask.tools", a.tools, 5).map((x, i) => entry("tools", x, i)).filter(Boolean) };
    if (!out.ask.actions.length && !out.ask.tools.length) delete out.ask;
  }
  for (const k of Object.keys(m)) if (!["id", "type", "name", "tagline", "description", "icon", "thumbnail", "category", "developer", "pricing", "scopes", "origins", "settings", "scripts", "widgets", "webhooks", "install", "oauth", "adminPages", "editorBoxes", "lists", "scopeReasons", "payment", "ask", "appUrl"].includes(k)) err(k, "isn't a manifest field");
  return { manifest: out, errors, missing };
};

const CC = /^[A-Z]{2}$/, CUR = /^[A-Z]{3}$/, METHOD = /^[a-z][a-z0-9_]{1,30}$/;

const validatePayment = (p, { err, url, fields = [] }) => {
  if (!p || typeof p !== "object" || Array.isArray(p)) { err("payment", "is required for a payment Gear (label, methods, currencies, sessionUrl, verifyUrl, refundUrl)"); return null; }
  const text = (k, max, required) => { const v = TP.plain(p[k], 1000); if (!v && required) err(`payment.${k}`, "is required"); else if (v.length > max) err(`payment.${k}`, `is too long (at most ${max} characters)`); return v.slice(0, max); };
  const list = (k, re, what, max) => { const v = p[k] == null ? [] : p[k]; if (!Array.isArray(v)) { err(`payment.${k}`, "must be a list"); return []; } if (v.length > max) err(`payment.${k}`, `can have at most ${max} entries`);
    const out = [...new Set(v.slice(0, max).map((x) => String(x ?? "").trim()))]; for (const x of out) if (!re.test(x)) err(`payment.${k}`, `"${x.slice(0, 20)}" isn't ${what}`); return out.filter((x) => re.test(x)); };
  const out = { label: text("label", 40, true), hint: text("hint", 120, false),
    methods: list("methods", METHOD, "a method name (lowercase, like card or mobile_money)", 10), countries: list("countries", CC, "a two-letter country code (like US)", 250),
    currencies: list("currencies", CUR, "a three-letter currency code (like USD)", 60),
    sessionUrl: url("payment.sessionUrl", p.sessionUrl), verifyUrl: url("payment.verifyUrl", p.verifyUrl), refundUrl: url("payment.refundUrl", p.refundUrl), partialRefunds: p.partialRefunds === true };
  if (!out.methods.length) err("payment.methods", "add at least one (like card)");
  if (!out.currencies.length) err("payment.currencies", "add the currencies it takes (like USD)");
  for (const k of ["sessionUrl", "verifyUrl", "refundUrl"]) if (!p[k]) err(`payment.${k}`, "is required");
  // one logo or a list of up to 6; a list of one is the same as one, an empty list is none
  const picture = (v, k) => { const x = typeof v === "string" ? v.trim() : ""; if (/^[a-f0-9]{64}\.webp$/.test(x)) return x; if (!x) { err(k, "must be the https:// address of a PNG, JPG or WebP picture"); return ""; } return url(k, x); };
  if (Array.isArray(p.logo)) { if (p.logo.length > 6) err("payment.logo", "can have at most 6 pictures"); const all = p.logo.slice(0, 6).map((v, i) => picture(v, `payment.logo[${i}]`)).filter(Boolean); if (all.length) out.logo = all.length > 1 ? all : all[0]; }
  else if (p.logo != null && p.logo !== "") { const one = picture(p.logo, "payment.logo"); if (one) out.logo = one; }
  if (p.testWhen != null) { const when = Form.validateWhen(p.testWhen, fields, { err, path: "payment.testWhen" }); if (when) out.testWhen = when; }
  if (p.partialRefunds != null && typeof p.partialRefunds !== "boolean") err("payment.partialRefunds", "must be true or false");
  for (const k of Object.keys(p)) if (!["label", "hint", "methods", "countries", "currencies", "sessionUrl", "verifyUrl", "refundUrl", "partialRefunds", "logo", "testWhen"].includes(k)) err(`payment.${k}`, "isn't a payment field");
  if (!out.hint) delete out.hint;
  return out;
};

/** the settings form's fields as one list, whether they're written as a list or in tabs */
const fieldsOf = (mf) => Form.flatten(mf?.settings);
export { validate, checkUrl, blockedIp, sanitizeHtml, plain, markdown, hasScope, scopeName, restAllowed, scopeFor, validatePayment, fieldsOf, Lists };
