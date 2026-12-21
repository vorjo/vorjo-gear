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
export declare function connectWidget(): { resize(height: number): void; autoResize(): () => void };
