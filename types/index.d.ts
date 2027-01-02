// Type definitions for @vorjo/gear-sdk. The shapes follow the guides at https://vorjo.com/developers
// (webhook events, the commerce API, the REST API and hosted Gears).
import type {
    Scope,
    ScopeAlias,
    ManifestEvent,
    Category,
    GearType,
    Slot,
    FieldType,
    ScriptPages,
    MenuPlace,
    EditorPlace,
    ListPlace,
    ListColumnType,
    ListColor,
    BoxField,
    DisputeStatus,
    DisputeReason,
} from "./rules.generated.js";
export type {
    Scope,
    ScopeAlias,
    ManifestEvent,
    Category,
    GearType,
    Slot,
    FieldType,
    ScriptPages,
    MenuPlace,
    EditorPlace,
    ListPlace,
    ListColumnType,
    ListColor,
    BoxField,
    DisputeStatus,
    DisputeReason,
};
export * as rules from "./rules.generated.js";

type Json = string | number | boolean | null | Json[] | { [k: string]: Json };
export type HeadersLike =
    Record<string, string | string[] | undefined> | Headers | Map<string, string>;
export type RawBody = string | Uint8Array | ArrayBuffer;

/*
 * Errors
 */
export declare class GearError extends Error {
    code: string;
    status: number;
}
export type WebhookErrorCode =
    "missing_header" | "bad_timestamp" | "bad_signature" | "too_old" | "bad_json" | "wrong_gear";
export declare class WebhookError extends GearError {
    code: WebhookErrorCode;
}
export declare class LinkError extends GearError {
    code: "missing" | "wrong_kind" | "bad_signature" | "too_old" | "not_installed" | string;
}
export declare class SessionError extends GearError {
    code: "malformed" | "bad_signature" | "expired" | "wrong_app" | "not_installed" | string;
}
export declare class PaymentError extends GearError {
    code: "malformed" | "bad_signature" | "expired" | "wrong_gear" | string;
}
export declare class VorjoError extends Error {
    status: number;
    code: string;
    body: unknown;
    retryAfter: number | null;
    method: string;
    path: string;
}
export declare class ManifestError extends Error {
    errors: string[];
    missing: string[];
    warnings: string[];
}

/*
 * Site data
 */
export interface Shop {
    id: string;
    slug: string;
    name: string;
    url: string;
    currency?: string;
}
export interface Address {
    name?: string;
    company?: string;
    line1?: string;
    line2?: string;
    city?: string;
    region?: string;
    postcode?: string;
    country?: string;
    phone?: string;
}
export interface OrderLine {
    id: string;
    productId: string;
    variantId: string;
    title: string;
    variantTitle: string;
    sku: string;
    qty: number;
    price: number;
    total: number;
    fulfilled: number;
}
export interface Fulfillment {
    id: string;
    lines: { lineId: string; qty: number }[];
    carrier: string;
    trackingNumber: string;
    trackingUrl: string;
    status: string;
    createdAt: string;
    deliveredAt?: string;
}
export interface Order {
    id: string;
    number: number;
    name: string;
    status: "open" | "cancelled" | "archived" | string;
    paymentStatus: "pending" | "paid" | "partially_refunded" | "refunded" | string;
    fulfillmentStatus: "unfulfilled" | "partial" | "fulfilled" | string;
    currency: string;
    subtotal: number;
    discountTotal: number;
    shippingTotal: number;
    taxTotal: number;
    total: number;
    refunded: number;
    discountCode: string | null;
    payment: { method: string; label: string } | null;
    customer: { name: string; email: string; phone: string };
    shippingAddress: Address | null;
    billingAddress: Address | null;
    shippingMethod: { kind: string; name: string; price: number } | null;
    note: string;
    tags: string[];
    lines: OrderLine[];
    fulfillments: Fulfillment[];
    createdAt: string;
    updatedAt: string;
    test?: boolean;
    [k: string]: unknown;
}
export interface Variant {
    id: string;
    title: string;
    options: string[];
    sku: string;
    barcode: string;
    price: number;
    compareAtPrice: number | null;
    /** What customers pay between the product's sale dates; null without dates. */
    salePrice?: number | null;
    trackInventory: boolean;
    inventory: number;
    allowBackorder: boolean;
    [k: string]: unknown;
}
export interface Product {
    id: string;
    handle: string;
    title: string;
    description: string;
    status: "active" | "draft" | "archived" | string;
    type: string;
    vendor: string;
    tags: string[];
    images: unknown[];
    options: { name: string; values: string[] }[];
    collectionIds: string[];
    /** The product's own sale dates (ISO 8601), for the variants with a salePrice. */
    saleStartsAt?: string | null;
    saleEndsAt?: string | null;
    /** What the shop shows about the sale's end. */
    saleShow?: "" | "date" | "left" | "timer";
    variants: Variant[];
    priceMin: number;
    priceMax: number;
    currency: string;
    createdAt: string;
    updatedAt: string;
    [k: string]: unknown;
}
export interface ProductFile {
    id: string;
    name: string;
    size: number;
    type: string;
    createdAt: string;
}
export interface ProductFiles {
    productId: string;
    digital: { enabled: boolean; downloadLimit: number; expiryDays: number };
    files: ProductFile[];
    maxFileBytes: number;
    maxFiles: number;
}
export interface Customer {
    email: string;
    name: string;
    phone: string;
    orders?: number;
    spent?: number;
    [k: string]: unknown;
}
export interface Booking {
    id: string;
    serviceId: string;
    service: string;
    staffId: string | null;
    staff: string;
    startsAt: string;
    endsAt: string;
    status: string;
    customer: { name: string; email: string; phone: string; note?: string };
    [k: string]: unknown;
}
export interface StockLevel {
    variantId: string;
    productId: string;
    product: string;
    variant: string;
    sku: string;
    inventory: number;
    trackInventory: boolean;
    allowBackorder: boolean;
    low: boolean;
}
export interface LowStock {
    variantId: string;
    productId: string;
    product: string;
    variant: string;
    sku: string;
    inventory: number;
    threshold: number;
}

/*
 * Webhook events
 */
export interface Installed {
    installId: string;
    scopes: Scope[];
    mode: InstallMode;
    apiBase: string;
    restBase?: string;
    accessToken?: string;
    oauth?: true;
}
/** A dispute (chargeback) on an order's payment, whoever took the payment. */
export interface OrderDispute {
    id: string;
    provider: string;
    label: string;
    status: DisputeStatus | string;
    reason: DisputeReason;
    amount: number;
    currency: string;
    fee: number | null;
    feeCurrency: string | null;
    respondBy: string | null;
    lost: number;
    url: string | null;
    handledByProvider: boolean;
    blocksRefund: boolean;
    createdAt: string;
    closedAt: string | null;
}
export type InstallMode = "live" | "dev" | "review";
export interface EventData {
    "order.created": Order;
    "order.paid": Order;
    "order.fulfilled": Order & { fulfillment?: Fulfillment };
    "order.refunded": Order & { refund?: { amount: number; reason?: string } };
    "order.cancelled": Order;
    "order.disputed": Order & { dispute?: OrderDispute };
    "product.updated": Product;
    "customer.created": Customer;
    "booking.created": Booking;
    "booking.cancelled": Booking;
    "inventory.low": LowStock;
    "app.installed": Installed;
    "app.uninstalled": { installId: string };
    "settings.updated": {
        installId: string;
        changed: string[];
        values: Record<string, Json>;
        by: string;
    };
    /** A button on your settings form. Answer it with gear.settingsAction(). */
    "settings.action": { installId: string; action: string; requestedBy: string };
    /** An action on a list of the Admin Panel. Answer it with gear.onListAction(). */
    "list.action": ListActionData;
    ping: { review?: boolean };
}
export type EventName = keyof EventData;
/** The items the owner picked for one of your actions, up to 500 per step. */
export interface ListActionData {
    installId: string;
    place: ListPlace;
    action: string;
    ids: string[];
    /** The same for every step of one press of the button */
    run: string;
    step: number;
    last: boolean;
    requestedBy: string;
}
/** What the owner sees after your action, as plain text. */
export interface ListActionResult {
    ok?: boolean;
    message?: string;
    /** How many you did. Left out: all but the failed ones. */
    done?: number;
    failed?: { id: string | number; why: string }[];
}
/** A value in one of your columns. null removes it. */
export type ListValue = string | number | boolean | null | { url: string; text?: string };
export interface ListColumn {
    id: string;
    label: string;
    type: ListColumnType;
    /** Only for the type "choice", up to 12 */
    options?: { value: string; label: string; color?: ListColor }[];
    /** Offer a filter for it. Default false. */
    filter?: boolean;
    /** Shown from the start. Default true; the owner can change it. */
    show?: boolean;
}
export interface ListAction {
    id: string;
    label: string;
    /** In the bar for selected items, in a row's menu, or both (the default) */
    where?: "selected" | "row" | ("selected" | "row")[];
    /** What the owner reads before anything is sent */
    confirm: string;
    /** Your server's address for it, on one of your origins */
    url: string;
}
/** One delivery: the JSON body that Vorjo signs and sends to your server. */
export interface WebhookEvent<E extends EventName = EventName> {
    id: string;
    event: E;
    createdAt: string;
    gear?: { id: string };
    shop: (E extends "ping" ? null : Shop) | null;
    data: EventData[E];
    /**
     * Webhooks set up from a site's settings (with API keys) say "type" and "site" instead of
     * "event", "gear" and "shop".
     */
    type?: string;
    site?: Shop;
}

/*
 * Signatures
 */
export declare const WEBHOOK_TOLERANCE: number;
export declare const LINK_MAX_AGE: number;
export declare const PORTAL_ORIGIN: string;
export declare const API_BASE: string;
/**
 * Checks the X-Vorjo-Signature over the raw body. Throws a WebhookError (status 401) if it's wrong,
 * or gives you the parsed event.
 */
export declare function verifyWebhook<E extends EventName = EventName>(opts: {
    body: RawBody;
    headers: HeadersLike;
    secret: string | string[];
    tolerance?: number;
    now?: number;
}): WebhookEvent<E>;
export declare function isValidWebhook(opts: {
    body: RawBody;
    headers: HeadersLike;
    secret: string | string[];
    tolerance?: number;
    now?: number;
}): boolean;
/** The two headers Vorjo would send for this body. Useful in tests and in the simulator. */
export declare function signWebhook(
    secret: string,
    body: RawBody,
    timestamp?: number,
): { "x-vorjo-timestamp": string; "x-vorjo-signature": string };
export interface LinkParams {
    kind: "widget" | "setup";
    shop: string;
    install: string;
    ts: string;
    sig?: string;
    slot?: string;
    test?: string;
    product?: string;
    [k: string]: string | undefined;
}
export declare function verifyLink(
    url: string | URL | URLSearchParams | Record<string, string>,
    opts: { secret: string | string[]; kind: "widget" | "setup"; maxAge?: number; now?: number },
): LinkParams;
export declare function signLink(
    secret: string,
    params: Record<string, string>,
    ts?: number,
): string;
export interface SessionClaims {
    iss: string;
    aud: string;
    app: string;
    sub: string;
    project: string;
    site: string;
    install: string;
    /** The admin page's ID. */
    page: string;
    /** What the token opens: an admin page, a box beside an editor, or a Connect button. */
    kind?: "page" | "box" | "connect";
    /** A box: its ID, the editor it sits beside and the item there ("" when it isn't saved yet). */
    box?: string;
    place?: EditorPlace;
    item?: string;
    owner: boolean;
    iat: number;
    exp: number;
    jti: string;
}
export declare function verifySession(
    token: string,
    opts: {
        secret: string | string[];
        gearId: string;
        kind?: "page" | "box" | "connect";
        place?: EditorPlace;
        item?: string;
        now?: number;
    },
): SessionClaims;
export declare function signSession(
    secret: string,
    claims: Partial<SessionClaims>,
    ttl?: number,
    opts?: { issuer?: string },
): { token: string; claims: SessionClaims };
/**
 * The headers an admin page needs: a Content-Security-Policy that lets only the Admin Panel frame
 * the page, plus Referrer-Policy and Cache-Control.
 */
export declare function adminPageHeaders(opts?: { portal?: string }): Record<string, string>;

/*
 * Tokens
 */
export interface Install {
    shopId: string;
    shopSlug: string;
    shopName: string;
    shopUrl: string;
    installId: string;
    scopes: Scope[];
    mode: InstallMode;
    apiBase: string;
    restBase?: string;
    installedAt: string;
    token?: string;
    oauth?: boolean;
}
/** Where your Gear keeps each site's access token. Use your own database in production. */
export interface TokenStore {
    get(shopId: string): Promise<Install | null>;
    set(shopId: string, install: Install): Promise<void>;
    delete(shopId: string): Promise<void>;
    findBySlug?(slug: string): Promise<Install | null>;
    list?(): Promise<Install[]>;
}
export declare class MemoryTokenStore implements TokenStore {
    get(shopId: string): Promise<Install | null>;
    set(shopId: string, install: Install): Promise<void>;
    delete(shopId: string): Promise<void>;
    findBySlug(slug: string): Promise<Install | null>;
    list(): Promise<Install[]>;
}
/**
 * Keeps tokens in a plain JSON file that only you can read. It's for trying things out, and it
 * reminds you once.
 */
export declare class FileTokenStore extends MemoryTokenStore {
    constructor(file?: string, opts?: { quiet?: boolean });
}
/** A copy of an install that's safe to log: the token is cut down to its last 4 characters. */
export declare function safeInstall(install: Install | null): Install | null;

/**
 * API client
 */
export interface ClientOptions {
    token: string;
    apiBase?: string;
    site?: string;
    retries?: number;
    maxRetryWait?: number;
    timeout?: number;
    fetch?: typeof fetch;
    userAgent?: string;
}
export interface RequestOptions {
    query?: Record<string, unknown>;
    body?: unknown;
    idempotencyKey?: string | false;
    retries?: number;
    headers?: Record<string, string>;
    site?: string;
}
export interface Page<T> {
    data: T[];
    hasMore: boolean;
    nextCursor: string | null;
}
export interface ListQuery {
    limit?: number;
    cursor?: string;
    updatedSince?: string | Date;
    status?: string;
    [k: string]: unknown;
}
interface RestList<T> {
    list(q?: ListQuery): Promise<Page<T>>;
    get(id: string): Promise<T>;
    all(q?: ListQuery): AsyncGenerator<T>;
}
type Write = { idempotencyKey?: string | false };
export declare class VorjoClient {
    constructor(options: ClientOptions);
    readonly apiBase: string;
    site: string;
    /**
     * What the last answer said about your rate limit (X-RateLimit headers). The limit is 120 calls
     * a minute per install.
     */
    rateLimit: { limit: number | null; remaining: number | null };
    products: {
        list(q?: Record<string, unknown>): Promise<Product[]>;
        get(id: string): Promise<Product>;
        create(p: Partial<Product>): Promise<Product>;
        update(id: string, p: Partial<Product>): Promise<Product>;
        remove(id: string): Promise<unknown>;
    };
    collections: {
        list(): Promise<unknown[]>;
        create(c: object): Promise<unknown>;
        update(id: string, c: object): Promise<unknown>;
        remove(id: string): Promise<unknown>;
    };
    inventory: {
        list(q?: Record<string, unknown>): Promise<
            {
                variantId: string;
                productId: string;
                productTitle: string;
                variantTitle: string;
                sku: string;
                image: string;
                inventory: number;
                trackInventory: boolean;
                allowBackorder: boolean;
            }[]
        >;
        set(
            variantId: string,
            change: { set?: number; delta?: number; reason?: string },
        ): Promise<unknown>;
    };
    orders: {
        list(q?: { status?: string; q?: string; limit?: number }): Promise<Order[]>;
        get(id: string): Promise<Order>;
        fulfill(
            id: string,
            f?: {
                lines?: { lineId: string; qty: number }[];
                carrier?: string;
                trackingNumber?: string;
                trackingUrl?: string;
                notify?: boolean;
            },
        ): Promise<Order>;
        addNote(id: string, text: string): Promise<Order>;
        markDelivered(id: string, fulfillmentId: string): Promise<Order>;
    };
    customers: {
        list(q?: Record<string, unknown>): Promise<Customer[]>;
        get(email: string): Promise<unknown>;
    };
    sales: {
        list(): Promise<unknown[]>;
        get(id: string): Promise<unknown>;
        create(s: object): Promise<unknown>;
        update(id: string, s: object): Promise<unknown>;
        remove(id: string): Promise<unknown>;
    };
    content: {
        list(collection: string, q?: Record<string, unknown>): Promise<unknown>;
        create(collection: string, item: object): Promise<unknown>;
        update(collection: string, id: string, patch: object): Promise<unknown>;
        remove(collection: string, id: string): Promise<unknown>;
    };
    blog: {
        posts: {
            list(q?: Record<string, unknown>): Promise<unknown[]>;
            get(id: string): Promise<unknown>;
            create(p: object): Promise<unknown>;
            update(id: string, p: object): Promise<unknown>;
            remove(id: string): Promise<unknown>;
        };
        categories: { list(): Promise<unknown[]> };
    };
    /**
     * The REST API (/v1/sites/<site>): lists come in pages, and every POST gets an Idempotency-Key.
     */
    rest: {
        me(): Promise<{
            site: Pick<Shop, "id" | "slug" | "name">;
            key: { id: string; name: string; scopes: string[]; rateLimit: number };
        }>;
        orders: RestList<Order> & { fulfill(id: string, f?: object, o?: Write): Promise<Order> };
        products: RestList<Product> & {
            create(p: object, o?: Write): Promise<Product>;
            files(id: string | number): Promise<ProductFiles>;
            addFile(
                id: string | number,
                file: { url: string; name?: string },
                o?: Write,
            ): Promise<ProductFile>;
            removeFile(id: string | number, fileId: string | number): Promise<unknown>;
            setDigital(
                id: string | number,
                d: { enabled?: boolean; downloadLimit?: number; expiryDays?: number },
            ): Promise<ProductFiles>;
        };
        bookings: RestList<Booking> & {
            create(b: object, o?: Write): Promise<Booking>;
            cancel(id: string, opts?: { notify?: boolean }, o?: Write): Promise<Booking>;
        };
        /** Your own columns in the Admin Panel's lists ("lists" in the manifest) */
        lists: {
            get(
                place: ListPlace,
                q?: { ids?: (string | number)[]; limit?: number; cursor?: string },
            ): Promise<Page<{ id: string; values: Record<string, ListValue>; updatedAt?: string }>>;
            /** Any number of items: sent 500 at a time. A column you leave out keeps its value; null removes it. */
            set(
                place: ListPlace,
                items: { id: string | number; values: Record<string, ListValue> }[],
            ): Promise<{ saved: number; failed: { id: string; column?: string; why: string }[] }>;
            delete(
                place: ListPlace,
                ids: (string | number)[] | "all",
            ): Promise<{ deleted: number }>;
        };
        contacts: RestList<{
            id: string;
            name: string;
            email: string;
            phone: string;
            company: string;
            tags: string[];
            createdAt: string;
        }>;
        inventory: RestList<StockLevel> & {
            adjust(
                variantId: string,
                change: { delta: number; reason: string } | { set: number; reason: string },
                o?: Write,
            ): Promise<StockLevel & { previous: number; delta: number; reason: string }>;
        };
        availability: {
            list(): Promise<{ data: unknown[]; timezone: string }>;
            block(
                b: {
                    date?: string;
                    start?: string;
                    end?: string;
                    reason?: string;
                    staffId?: string;
                },
                o?: Write,
            ): Promise<unknown>;
            unblock(id: string): Promise<unknown>;
        };
        request<T = any>(method: string, route: string, opts?: RequestOptions): Promise<T>;
    };
    /** Which site this token belongs to, which Gear it is, and its permissions. */
    shop(): Promise<{
        shop: Shop;
        gear: { id: string; installId: string; mode: InstallMode };
        scopes: Scope[];
    }>;
    /** The settings the owner saved for your Gear, including secret fields. */
    settings(): Promise<Record<string, Json>>;
    stats(q?: { days?: number }): Promise<any>;
    analytics(q?: Record<string, unknown>): Promise<any>;
    adminRequest<T = any>(method: string, route: string, opts?: RequestOptions): Promise<T>;
    restRequest<T = any>(method: string, route: string, opts?: RequestOptions): Promise<T>;
    paginate<T = any>(resource: string, q?: ListQuery): AsyncGenerator<T>;
    request<T = any>(method: string, path: string, opts?: RequestOptions): Promise<T>;
}

/**
 * The Gear
 */
export interface HandlerContext {
    shop: Shop | null;
    install: Install | null;
    client: VorjoClient | null;
    deliveryId: string;
    gear: Gear;
}
export type Handler<E extends EventName> = (
    event: WebhookEvent<E>,
    ctx: HandlerContext,
) => unknown | Promise<unknown>;
export interface WebhookResult {
    status: number;
    headers: Record<string, string>;
    body: string;
}
export interface GearOptions {
    id: string;
    secret: string | string[];
    store?: TokenStore;
    apiBase?: string | null;
    portal?: string;
    logger?: {
        info(...a: unknown[]): void;
        warn(...a: unknown[]): void;
        error(...a: unknown[]): void;
    } | null;
    fetch?: typeof fetch;
    clientOptions?: Partial<ClientOptions>;
}
export declare class Gear {
    constructor(options: GearOptions);
    readonly id: string;
    store: TokenStore;
    apiBase: string | null;
    portal: string;
    on<E extends EventName>(event: E, handler: Handler<E>): this;
    on(event: "*", handler: Handler<EventName>): this;
    askAction(
        id: string,
        handler: (params: Record<string, Json>, ctx: HandlerContext) => unknown,
    ): this;
    askTool(
        id: string,
        handler: (params: Record<string, Json>, ctx: HandlerContext) => unknown,
    ): this;
    /** Answers a button (an "action" field) on your settings form. The owner sees the message. */
    settingsAction(
        key: string,
        handler: (
            ctx: Omit<HandlerContext, "deliveryId" | "gear"> & { requestedBy: string },
        ) => { message?: string } | void | Promise<{ message?: string } | void>,
    ): this;
    /** Does an action you added to a list ("lists" in the manifest). */
    onListAction(
        id: string,
        handler: (
            call: Omit<HandlerContext, "deliveryId" | "gear"> &
                Omit<ListActionData, "installId" | "action">,
        ) => ListActionResult | void | Promise<ListActionResult | void>,
    ): this;
    /** Payment Gears: opens ?session=... from your payment page, or throws a PaymentError. */
    paymentSession(token: string | null | undefined): PaymentSession;
    /** Payment Gears: checks a verify or refund call, or throws a WebhookError. */
    paymentCall<T extends VerifyCall = RefundCall>(req: { body: RawBody; headers: HeadersLike }): T;
    /** Payment Gears: tells Vorjo how a payment went, signed. */
    sendPaymentEvent(session: PaymentSession, event: PaymentEvent): Promise<PaymentAnswer>;
    client(install: Install | null): VorjoClient | null;
    clientFor(shopIdOrSlug: string): Promise<VorjoClient | null>;
    webhook(req: { body: RawBody; headers: HeadersLike }): Promise<WebhookResult>;
    addInstall(opts: { token: string; apiBase?: string }): Promise<Install>;
    adminSession(token: string): Promise<{
        claims: SessionClaims;
        shop: { id: string; slug: string };
        install: Install;
        client: VorjoClient;
    }>;
    /** Checks a box's ?session=..., for the place and item you expect. */
    boxSession(
        token: string,
        expect?: { place?: EditorPlace; item?: string },
    ): Promise<{
        claims: SessionClaims;
        shop: { id: string; slug: string };
        install: Install;
        client: VorjoClient;
    }>;
    widget(url: string | URL | URLSearchParams): Promise<{
        params: LinkParams;
        shop: { id: string; slug: string };
        install: Install;
        client: VorjoClient;
    }>;
    setup(url: string | URL | URLSearchParams): Promise<{
        params: LinkParams;
        shop: { id: string; slug: string };
        install: Install;
        client: VorjoClient;
    }>;
    adminPageHeaders(): Record<string, string>;
}
export declare function createGear(options: GearOptions): Gear;
/**
 * True for a live install: a paying site, or one in its free trial. False for your own site ("dev")
 * or a reviewer's ("review").
 */
export declare function isPaying(install: Pick<Install, "mode"> | null | undefined): boolean;

/*
 * Payment Gears (public and unlisted ones are invite-only)
 */

/** What Vorjo asks your payment page to take. It comes from the signed ?session=... address. */
export interface PaymentSession {
    v: 1;
    /** One payment per session: use it as your idempotency key. */
    session: string;
    gear: string;
    shop: { id: string; slug: string; name: string };
    order: number;
    orderName: string;
    /** A decimal string in the currency's units, like "99.00" (or "1500" for JPY). */
    amount: string;
    currency: string;
    /** True: no real money may move. */
    test: boolean;
    returnUrl: string;
    cancelUrl: string;
    webhookUrl: string;
    nonce: string;
    iat: number;
    exp: number;
}
/** What Vorjo sends to your verifyUrl. */
export interface VerifyCall {
    session: string;
    order: number;
    reference: string | null;
}
/** What Vorjo sends to your refundUrl. The same `refund` ID can come twice: refund once. */
export interface RefundCall extends VerifyCall {
    refund: string;
    amount: string;
    currency: string;
    reason: string;
}
export interface PaymentDispute {
    id: string;
    status: DisputeStatus;
    amount: string | number;
    currency: string;
    reason?: DisputeReason;
    respondBy?: string;
    fee?: string | number;
    url?: string;
}
export interface PaymentEvent {
    type?: "payment.succeeded" | "payment.failed" | "dispute.updated";
    /** Your own payment ID. Vorjo sends it back on verify and refund. */
    reference?: string;
    /** Unique per event. Send the same ID again when you got no answer. */
    id?: string;
    reason?: string;
    dispute?: PaymentDispute;
    createdAt?: string;
}
export interface PaymentAnswer {
    ok: boolean;
    status: number;
    /** The order is paid only when this is "paid" or "already paid". */
    result:
        | "paid"
        | "already paid"
        | "verify pending"
        | "failed"
        | "mismatch"
        | "flagged"
        | "duplicate"
        | string;
    error: string;
    event: { id: string; type: string; session: string; [k: string]: unknown };
}
export declare const PAYMENT_SESSION_SECONDS: number;
/** Opens the session from your payment page's address, or throws a PaymentError (status 400). */
export declare function verifyPaymentSession(
    token: string | null | undefined,
    opts: { secret: string | string[]; gearId?: string; now?: number },
): PaymentSession;
/** Makes a session the way Vorjo does, for your own tests. */
export declare function signPaymentSession(
    secret: string,
    session: Partial<PaymentSession>,
): string;
/** Checks a verify or refund call from Vorjo, or throws a WebhookError (status 401). */
export declare function verifyPaymentCall<T extends VerifyCall = RefundCall>(opts: {
    body: RawBody;
    headers: HeadersLike;
    secret: string | string[];
    gearId?: string;
    now?: number;
}): T;
/**
 * Tells Vorjo how a payment went. Save the payment first: Vorjo calls your verifyUrl before it
 * answers.
 */
export declare function sendPaymentEvent(
    session: PaymentSession,
    event: PaymentEvent,
    opts: { gearId: string; secret: string; fetch?: typeof fetch; timeout?: number },
): Promise<PaymentAnswer>;
/** "99.00" and "USD" give 9900. Null when it isn't an exact amount in that currency. */
export declare function toMinorUnits(
    amount: string | number | null | undefined,
    currency: string,
): number | null;
/** 9900 and "USD" give "99.00", the way Vorjo writes amounts. */
export declare function fromMinorUnits(minor: number, currency: string): string;

/*
 * OAuth (unlisted and public Gears)
 */
export declare function createPkce(): { verifier: string; challenge: string; method: "S256" };
export declare function createState(): string;
export declare function authorizeUrl(o: {
    gearId: string;
    redirectUri: string;
    challenge: string;
    state: string;
    site?: string;
    link?: string;
    scope?: string;
    portal?: string;
}): string;
export declare function readCallback(
    url: string | URL,
    o?: { expectedState?: string },
): { code: string; state: string; site: string | null };
export interface TokenExchange {
    accessToken: string;
    tokenType: "Bearer";
    scopes: Scope[];
    installId: string;
    site: Shop;
    restBase: string;
    apiBase: string;
}
/** Run this on your server only. It sends your client secret (VORJO_CLIENT_SECRET). */
export declare function exchangeCode(o: {
    gearId: string;
    clientSecret: string;
    code: string;
    redirectUri: string;
    verifier: string;
    apiBase?: string;
    fetch?: typeof fetch;
}): Promise<TokenExchange>;
export declare function installFromExchange(x: TokenExchange): Install;
export declare function revokeToken(o: {
    gearId: string;
    token: string;
    apiBase?: string;
    fetch?: typeof fetch;
}): Promise<{ ok: true }>;
export declare function verifySessionRemote(o: {
    session: string;
    secret: string;
    expectKind?: "page" | "connect" | "box";
    expectPlace?: EditorPlace;
    expectItem?: string;
    apiBase?: string;
    fetch?: typeof fetch;
}): Promise<{ valid: boolean; claims?: SessionClaims; error?: string }>;

/*
 * The manifest
 */
export interface SettingField {
    key: string;
    label: string;
    type?: FieldType;
    /** A line under the field. (`help` is the older name and still works.) */
    description?: string;
    help?: string;
    placeholder?: string;
    required?: boolean;
    default?: Json;
    /** Text fields: a fixed check, like "email" or "slug". */
    format?: string;
    /** connect and action fields: the address on your server. */
    url?: string;
    /** action fields: ask this before it runs. */
    confirm?: string;
    /** status fields: rows (the default) or a table. */
    kind?: "rows" | "table";
    columns?: { key: string; label?: string; pill?: boolean; align?: "start" | "end" }[];
    options?: (string | { value: string; label?: string })[];
    fields?: {
        key: string;
        label?: string;
        placeholder?: string;
        required?: boolean;
        max?: number;
    }[];
    min?: number | string;
    max?: number | string;
    addLabel?: string;
    /** Show this field only when other fields have these values. */
    show_if?: SettingCondition;
    showIf?: Record<string, Json>;
}
export interface SettingTab {
    id: string;
    label: string;
    /** Use fields or sections, not both. */
    fields?: SettingField[];
    sections?: { title?: string; description?: string; fields: SettingField[] }[];
}
export interface Manifest {
    id: string;
    name: string;
    type?: Exclude<GearType, "payments"> | "payments";
    tagline?: string;
    description?: string;
    icon?: string;
    thumbnail?: string;
    category?: Category;
    developer?: {
        name?: string;
        supportEmail?: string;
        website?: string;
        supportUrl?: string;
        privacyUrl?: string;
        termsUrl?: string;
    };
    pricing?:
        | { type: "free" }
        | {
              type: "paid";
              amount: number;
              currency?: "USD";
              interval?: "month";
              trialDays?: number;
          };
    scopes?: (Scope | ScopeAlias)[];
    scopeReasons?: Partial<Record<Scope | ScopeAlias, string>>;
    origins?: string[];
    /** A list of fields, or tabs with fields or sections. */
    settings?: SettingField[] | { tabs: SettingTab[] };
    scripts?: (
        | { src: string; integrity?: string; placement?: "head" | "body"; pages?: ScriptPages }
        | { inline: string; placement?: "head" | "body"; pages?: ScriptPages }
    )[];
    widgets?: (
        | { slot: Slot; type: "iframe"; url: string; height?: number; label?: string }
        | { slot: Slot; type: "html"; html: string; label?: string }
    )[];
    webhooks?: { event: ManifestEvent; url: string }[];
    install?: { webhook?: string; configUrl?: string };
    oauth?: { redirectUrls: string[]; startUrl?: string };
    /**
     * Up to 5 pages in the owner's Admin Panel. `menu` puts a page in the panel's menu too: under one of its sections, or "top"
     * for one item of its own (one page per Gear). The owner can take it out again.
     */
    adminPages?: { id: string; title: string; url: string; menu?: MenuPlace }[];
    /**
     * Up to 4 boxes beside the product, post, order and customer editors (one per place). Each needs that place's read
     * permission. The owner can hide them.
     */
    editorBoxes?: { id: string; title: string; url: string; place: EditorPlace }[];
    /**
     * Columns, filters and actions in the Admin Panel's lists: up to 3 columns and 3 actions per list. Each list needs its
     * read permission.
     */
    lists?: Partial<Record<ListPlace, { columns?: ListColumn[]; actions?: ListAction[] }>>;
    /** Ask Vorjo actions and questions. See the Ask Vorjo guide in the docs. */
    ask?: unknown;
    /**
     * For payment Gears only, which are invite-only. See https://vorjo.com/developers/payment-gears
     */
    payment?: PaymentManifest;
}
/** When your settings have these values: { field: "mode", equals: "test" }, or short, { mode: "test" }. */
export type SettingCondition = Record<string, Json> | { field: string; equals?: Json; in?: Json[] };
/**
 * The "payment" part of a payment Gear's manifest. Payment Gears are invite-only:
 * https://vorjo.com/developers/payment-gears
 */
export interface PaymentManifest {
    label: string;
    hint?: string;
    /**
     * The https:// address of a PNG, JPG or WebP picture, shown beside the label at checkout, or a list
     * of up to 6 (like the cards and wallets you take), shown in that order. Vorjo keeps its own copies
     * when you save the manifest.
     */
    logo?: string | string[];
    methods: string[];
    countries?: string[];
    currencies: string[];
    sessionUrl: string;
    verifyUrl: string;
    refundUrl: string;
    partialRefunds?: boolean;
    /**
     * Which of your settings mean test mode, written like a field's `show_if`:
     * { field: "mode", equals: "test" }. While it matches, only the site's preview offers your method.
     * The setting must be a radio, select, toggle or checkbox. Its default counts until the owner saves.
     */
    testWhen?: SettingCondition;
}
export interface ManifestCheck {
    ok: boolean;
    manifest: Manifest;
    errors: string[];
    missing: string[];
    warnings: string[];
}
export declare function checkManifest(
    manifest: unknown,
    opts?: { id?: string; local?: boolean },
): ManifestCheck;
/**
 * Checks the manifest with Vorjo's rules and gives it back cleaned up. Throws a ManifestError that
 * lists every problem.
 */
export declare function defineGear<M extends Manifest>(
    manifest: M,
    opts?: { id?: string; local?: boolean },
): M;
export declare function formatFindings(r: ManifestCheck, opts?: { submit?: boolean }): string;
