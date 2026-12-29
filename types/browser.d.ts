import type { BoxField, EditorPlace } from "./rules.generated.js";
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
/** What the owner has open in the editor, as your box gets it. */
export interface BoxContext {
    place: EditorPlace;
    /** The item with its unsaved text. The fields depend on the place: see the docs. */
    item: Record<string, unknown> & { id: string };
    /** The customer details the owner didn't share with your boxes. */
    leftOut: string[];
    /** The fields you may suggest a value for here. */
    can: BoxField[];
    look: "light" | "dark";
}
export interface SuggestAnswer {
    status: "applied" | "dismissed" | "replaced" | "refused";
    /** Why a suggestion was refused. */
    reason?: "field" | "value" | "too_long" | "html" | "link" | "same" | "dismissed" | "too_many";
}
export interface EditorBox {
    resize(height: number): void;
    autoResize(): () => void;
    onItem(f: (context: BoxContext) => void): () => void;
    suggest(field: BoxField, value: string | string[]): Promise<SuggestAnswer>;
    empty(): void;
    refreshSession(): void;
    onSession(f: (session: string, expiresAt?: number) => void): () => void;
    initialSession(): string | null;
    close(): void;
}
export declare function connectEditorBox(opts?: { portal?: string }): EditorBox;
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
