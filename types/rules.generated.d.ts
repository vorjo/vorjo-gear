// Generated from Vorjo's own server code. Don't edit by hand: it's regenerated from the server.
/** a permission a Gear can ask for */
export type Scope = "read_products" | "write_products" | "read_orders" | "write_orders" | "read_customers" | "read_content" | "write_content" | "read_analytics" | "read_sales" | "write_sales" | "read_inventory" | "write_inventory" | "read_bookings" | "write_bookings" | "write_availability";
/** the same permission written "area:level", as REST API keys do; saved as the Scope */
export type ScopeAlias = "products:read" | "products:write" | "orders:read" | "orders:write" | "customers:read" | "content:read" | "content:write" | "analytics:read" | "sales:read" | "sales:write" | "inventory:read" | "inventory:write" | "bookings:read" | "bookings:write" | "availability:write";
/** an event a Gear can subscribe to in its manifest */
export type ManifestEvent = "settings.updated" | "order.created" | "order.paid" | "order.fulfilled" | "order.refunded" | "product.updated" | "customer.created" | "app.installed" | "app.uninstalled" | "order.cancelled" | "order.disputed" | "booking.created" | "booking.cancelled" | "inventory.low";
/** a Gear Shop category */
export type Category = "marketing" | "reviews" | "shipping" | "analytics" | "widgets" | "productivity" | "customers" | "content" | "sales" | "payments";
/** a Gear type ("type" in the manifest; none means public) */
export type GearType = "private" | "unlisted" | "public" | "payments";
/** a place on the site's pages a widget can go */
export type Slot = "home" | "product" | "footer" | "checkout" | "product.price.after" | "product.stock.after" | "product.cart.before" | "product.cart.after";
/** a settings field type */
export type FieldType = "text" | "textarea" | "number" | "money" | "checkbox" | "toggle" | "radio" | "select" | "multiselect" | "secret" | "url" | "email" | "color" | "date" | "products" | "collections" | "list" | "heading" | "connect" | "action" | "status";
/** which pages a site script runs on */
export type ScriptPages = "all" | "thank-you";
/** where an admin page may also sit in the Admin Panel's menu */
export type MenuPlace = "orders" | "products" | "reviews" | "discounts" | "bookings" | "messages" | "contacts" | "invoices" | "blog" | "faq" | "policies" | "media" | "seo" | "analytics" | "reports" | "top";
/** an editor a box can sit beside */
export type EditorPlace = "product" | "post" | "order" | "customer";
/** the fields a box can suggest a value for */
export type BoxField = "title" | "description" | "type" | "vendor" | "tags" | "seo.title" | "seo.description" | "excerpt" | "body" | "note" | "notes";
/** a list of the Admin Panel a Gear can add columns and actions to */
export type ListPlace = "product" | "order" | "customer" | "collection" | "post";
/** what a column holds */
export type ListColumnType = "text" | "number" | "money" | "yes_no" | "choice" | "date" | "link";
/** the color of a choice's tag */
export type ListColor = "gray" | "green" | "amber" | "red" | "teal";
export declare const SCOPES: Record<Scope, string>;
export declare const SCOPE_ROWS: Record<Scope, { area: string; level: string; label: string }>;
export declare const APP_SCOPES: Scope[];
export declare const EVENTS: Record<ManifestEvent, Scope | null>;
export declare const CATEGORIES: Record<Category, string>;
export declare const UNAVAILABLE: Partial<Record<Category, string>>;
export declare const PRICE: { min: number; max: number; maxTrialDays: number };
export declare const TYPES: Record<GearType, string>;
export declare const OPEN_TYPES: GearType[];
export declare const SLOTS: Record<Slot, string>;
export declare const PRODUCT_PLACES: Slot[];
export declare const SENSITIVE_PAGES: string[];
export declare const FIELD_TYPES: FieldType[];
export declare const SCRIPT_PAGES: ScriptPages[];
export declare const MENU_PLACES: Record<MenuPlace, string>;
export declare const EDITOR_PLACES: Record<EditorPlace, Scope>;
export declare const MAX_BOXES: number;
export declare const BOX_FIELDS: Record<EditorPlace, Partial<Record<BoxField, { kind: "line" | "text" | "markdown" | "tags"; max: number; each?: number }>>>;
export declare const BOX_LEFT_OUT: Record<EditorPlace, string[]>;
/** a box's tallest height in pixels, its suggestions a minute, and how many can wait for an answer */
export declare const BOX_LIMITS: { height: number; suggestPerMinute: number; open: number };
/** each list and the permission it needs */
export declare const LIST_PLACES: Record<ListPlace, Scope>;
export declare const LIST_TYPES: ListColumnType[];
export declare const LIST_COLORS: ListColor[];
/** columns and actions per list, items per call, and the longest labels and texts */
export declare const LIST_LIMITS: Record<"columns" | "actions" | "options" | "label" | "option" | "actionLabel" | "confirm" | "text" | "url" | "linkText" | "items" | "message" | "why", number>;
export declare const REST_AREAS: Record<string, string>;
export declare const SESSION: { ttl: number; max: number };
export declare const FRAME_SANDBOX: string;
export declare const FRAME_MESSAGES: string[];
/** how a payment dispute stands */
export type DisputeStatus = "needs_response" | "under_review" | "won" | "lost" | "closed";
/** why a payment was disputed */
export type DisputeReason = "fraud" | "not_received" | "not_as_described" | "duplicate" | "refund_missing" | "subscription" | "unrecognized" | "wrong_amount" | "paid_other_way" | "other";
/** payment Gears: how long a session lasts, how old a signed call may be (seconds), and what the review checks */
export declare const PAYMENT: { sessionMinutes: number; window: number; testsNeeded: number; checks: Record<"https" | "signature" | "verify" | "refund" | "policies" | "company" | "tests", string>; zeroDecimal: string[]; disputeStatuses: DisputeStatus[]; disputeReasons: DisputeReason[] };
