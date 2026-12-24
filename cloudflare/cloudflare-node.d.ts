/**
 * 最小類型聲明：只供根目錄 `npm run lint`（tsc --noEmit）識別 Workers 運行時內建模塊與 D1 綁定，
 * 避免為此新增 @cloudflare/workers-types 依賴。實際實現由 Cloudflare Workers 運行時提供。
 */
declare module "cloudflare:node" {
    export function handleAsNodeRequest(port: number, request: Request): Promise<Response>;
}

interface D1Meta {
    duration?: number;
    size_after?: number;
    rows_read?: number;
    rows_written?: number;
    last_row_id?: number;
    changed_db?: boolean;
    changes?: number;
}

interface D1Result<T = Record<string, unknown>> {
    results: T[];
    success: boolean;
    meta: D1Meta;
    error?: string;
}

interface D1ExecResult {
    count: number;
    duration: number;
}

interface D1PreparedStatement {
    bind(...values: unknown[]): D1PreparedStatement;
    first<T = unknown>(colName: string): Promise<T | null>;
    first<T = Record<string, unknown>>(): Promise<T | null>;
    run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
    all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
    raw<T = unknown[]>(options: { columnNames: true }): Promise<[string[], ...T[]]>;
    raw<T = unknown[]>(options?: { columnNames?: false }): Promise<T[]>;
}

interface D1Database {
    prepare(query: string): D1PreparedStatement;
    batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
    exec(query: string): Promise<D1ExecResult>;
}
