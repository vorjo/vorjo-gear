export declare const PORTAL_ORIGIN: string;
export interface AdminPage {
    resize(height: number): void;
    autoResize(): () => void;
    toast(message: string, tone?: "error"): void;
    navigate(path: string): void;
    refreshSession(): void;
    onSession(f: (session: string, expiresAt?: number) => void): () => void;
    initialSession(): string | null;
    close(): void;
}
export declare function connectAdminPage(opts?: { portal?: string }): AdminPage;
export type WidgetAction = "hide" | "show" | "checkout" | "open";
export interface Widget {
    resize(height: number): void;
    autoResize(): () => void;
    ready(): Promise<WidgetAction[]>;
    hide(): Promise<void>;
    show(): Promise<void>;
    checkout(items: { variant: string | number; quantity: number }[]): void;
    open(url: string): void;
}
export declare function connectWidget(): Widget;
