import type {
    PaymentManifest,
    PaymentSession,
    HeadersLike,
    Manifest,
    Scope,
    Shop,
    Order,
    Product,
    Booking,
    EventName,
} from "./index.js";
import type { EditorPlace } from "./rules.generated.js";
import type { BoxContext } from "./browser.js";
/** What a box gets from the editor around it. customer: the owner shared customer details. */
export declare function boxItem(place: EditorPlace, opts?: { customer?: boolean }): BoxContext;
export { signWebhook, signLink, signSession, signPaymentSession } from "./index.js";
export interface MockVorjo {
    url: string;
    apiBase: string;
    token: string;
    installId: string;
    shop: Shop;
    state: {
        products: Product[];
        orders: Order[];
        bookings: Booking[];
        settings: Record<string, unknown>;
        [k: string]: unknown;
    };
    calls: { method: string; path: string; status: number }[];
    /** Takes your payment webhooks. createSimulator sets it for a Payment Gear. */
    payments: PaymentSimulator | null;
    stop(): Promise<void>;
}
export declare function createMockVorjo(opts?: {
    gearId?: string;
    scopes?: (Scope | string)[];
    settings?: Record<string, unknown>;
    /** Your manifest's "lists" part, so column values are checked */
    lists?: Manifest["lists"];
    port?: number;
    host?: string;
    onCall?: (c: { method: string; path: string; status: number }) => void;
    onStockLow?: (d: unknown) => void;
}): Promise<MockVorjo>;
export interface Delivery {
    url: string;
    event: string;
    status: number;
    ok: boolean;
    ms: number;
    text: string;
}
export interface Simulator {
    manifest: Manifest;
    ping(): Promise<Delivery[]>;
    install(): Promise<Delivery[]>;
    uninstall(): Promise<Delivery[]>;
    send(event: EventName, data?: unknown): Promise<Delivery[]>;
    post(url: string, event: string, data: unknown): Promise<Delivery>;
    events(): string[];
    /** Press an Action button on the settings form (all of them without a key). */
    action(key?: string): Promise<Delivery[]>;
    actions(): string[];
    /** Press one of your actions on a list. Null when the manifest has none. */
    listAction(
        actionId?: string,
        opts?: { ids?: (string | number)[]; requestedBy?: string },
    ): Promise<Delivery | null>;
    /** Vorjo's side of the payments. Null when the manifest has no payment part. */
    payments: PaymentSimulator | null;
    widgetUrl(slot?: string, opts?: { product?: string }): string | null;
    setupUrl(): string | null;
    adminPageUrl(pageId?: string): string | null;
    editorBoxUrl(boxId?: string, opts?: { item?: string }): string | null;
    settings(): Record<string, unknown>;
}
export declare function createSimulator(opts: {
    manifest: Manifest;
    local: string;
    secret: string;
    api?: MockVorjo;
    fetch?: typeof fetch;
}): Simulator;
/** One order waiting for its payment, as Vorjo keeps it. */
export interface TestPayment {
    id: string;
    order: number;
    amount: string;
    currency: string;
    token: string;
    /** The signed address the shopper opens. */
    url: string;
    payload: PaymentSession;
    status: "open" | "paid" | "failed" | "mismatch";
    reference: string | null;
    webhookIn: boolean;
    verifyError: string;
    flag: {
        stage: "webhook" | "verify";
        differences: { field: string; expected: unknown; got: unknown }[];
    } | null;
    events: { type: string; id: string; reference: string | null; result: string }[];
}
export interface TestRefund {
    outcome: "succeeded" | "failed" | "unknown";
    id: string;
    status: number;
    answer: Record<string, unknown> | null;
    message: string;
}
export interface PaymentSimulator {
    payment: PaymentManifest;
    sessions: Map<string, TestPayment>;
    refused: { code: number; error: string }[];
    start(opts?: { amount?: string; currency?: string; expired?: boolean }): TestPayment;
    webhook(
        gearId: string,
        headers: HeadersLike,
        raw: string,
    ): Promise<{ code: number; body: { ok?: true; result?: string; error?: string } }>;
    settle(payment: TestPayment): Promise<string>;
    comeBack(order: number | string, token: string): Promise<TestPayment | null>;
    refund(
        payment: TestPayment,
        opts?: { amount?: string; id?: string; reason?: string },
    ): Promise<TestRefund>;
}
export declare function createPaymentSimulator(opts: {
    manifest: Manifest;
    secret: string;
    origin?: string;
    shop?: Shop;
    fetch?: typeof fetch;
}): PaymentSimulator;
export interface PaymentCheck {
    group: string;
    label: string;
    ok: boolean;
    detail: string;
}
/** Runs the whole payment test, the same one as `vorjo-gear dev --send payment`. */
export declare function runPaymentTest(opts: {
    payments: PaymentSimulator;
    manifest?: Manifest;
    /** Finishes one payment like a shopper. Leave it out when a person pays in a browser. */
    pay?: (o: {
        url: string;
        session: PaymentSession;
        again: boolean;
    }) => Promise<{ ok: boolean; detail?: string } | void>;
    onOpen?: (o: { url: string; session: PaymentSession }) => void | Promise<void>;
    onResult?: (r: PaymentCheck) => void;
    wait?: number;
    grace?: number;
}): Promise<{
    ok: boolean;
    failed: number;
    results: PaymentCheck[];
    review: { id: string; label: string; state: "pass" | "fail" | "todo"; detail: string }[];
    notChecked: string[];
}>;
export declare const NOT_CHECKED: string[];
export declare function localize(url: string, localOrigin: string): string;
export declare function localizeManifest<M extends Manifest>(manifest: M, localOrigin: string): M;
export declare const SHOP: Shop;
export declare function products(): Product[];
export declare function order(over?: Partial<Order>): Order;
export declare function booking(over?: Partial<Booking>): Booking;
export declare function dataFor(event: string, state: { products: Product[] }): unknown;
