import type { Manifest, Scope, Shop, Order, Product, Booking, EventName } from "./index.js";
export { signWebhook, signLink, signSession } from "./index.js";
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
    stop(): Promise<void>;
}
export declare function createMockVorjo(opts?: {
    gearId?: string;
    scopes?: (Scope | string)[];
    settings?: Record<string, unknown>;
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
    widgetUrl(slot?: string, opts?: { product?: string }): string | null;
    setupUrl(): string | null;
    adminPageUrl(pageId?: string): string | null;
    settings(): Record<string, unknown>;
}
export declare function createSimulator(opts: {
    manifest: Manifest;
    local: string;
    secret: string;
    api?: MockVorjo;
    fetch?: typeof fetch;
}): Simulator;
export declare function localize(url: string, localOrigin: string): string;
export declare function localizeManifest<M extends Manifest>(manifest: M, localOrigin: string): M;
export declare const SHOP: Shop;
export declare function products(): Product[];
export declare function order(over?: Partial<Order>): Order;
export declare function booking(over?: Partial<Booking>): Booking;
export declare function dataFor(event: string, state: { products: Product[] }): unknown;
