/**
 * Minimal Cloudflare D1 HTTP Query Client for running the exact same SQLite + FTS5
 * schema against a managed Cloudflare D1 database from a Node.js container.
 */
export interface D1ClientConfig {
    accountId: string;
    databaseId: string;
    apiToken: string;
}

export interface D1QueryResult<T = Record<string, unknown>> {
    results: T[];
    success: boolean;
    meta?: Record<string, unknown>;
}

export class CloudflareD1Client {
    private readonly endpoint: string;
    private readonly apiToken: string;

    constructor(config: D1ClientConfig) {
        this.endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.accountId)}/d1/database/${encodeURIComponent(config.databaseId)}/query`;
        this.apiToken = config.apiToken;
    }

    public async query<T = Record<string, unknown>>(
        sql: string,
        params: Array<string | number | null> = [],
    ): Promise<D1QueryResult<T>> {
        const res = await fetch(this.endpoint, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${this.apiToken}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ sql, params }),
        });

        if (!res.ok) {
            const body = await res.text().catch(() => '');
            throw new Error(`Cloudflare D1 HTTP ${res.status}: ${body.slice(0, 300)}`);
        }

        const payload = (await res.json()) as {
            success: boolean;
            result?: Array<D1QueryResult<T>>;
            errors?: Array<{ message: string }>;
        };

        if (!payload.success || !payload.result?.[0]) {
            const msg = payload.errors?.map((e) => e.message).join('; ') || 'Unknown D1 error';
            throw new Error(`Cloudflare D1 query failed: ${msg}`);
        }

        return payload.result[0];
    }
}
