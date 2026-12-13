import { resolve } from 'node:path';
import { loadConfig, loadDotEnv, type AppConfig } from '../config.js';

export interface WebServerConfig {
    app: AppConfig;
    host: string;
    port: number;
    authEnabled: boolean;
    authUser: string;
    authPass: string;
    webDistDir: string;
    jobsFilePath: string;
    allowWebAuthBootstrap: boolean;
    authCheckTtlMs: number;
    // V2 Database, Upload & Cloud Storage settings
    storageDbDriver: 'sqlite' | 'd1';
    sqliteDbPath: string;
    storageObjectDriver: 'local' | 'r2';
    maxUploadMb: number;
    playwrightEnabled: boolean;
    r2?: {
        endpoint: string;
        bucket: string;
        accessKeyId: string;
        secretAccessKey: string;
    };
    d1?: {
        accountId: string;
        databaseId: string;
        apiToken: string;
    };
}

function parseBool(raw: string | undefined, fallback: boolean): boolean {
    if (raw === undefined) return fallback;
    const norm = raw.trim().toLowerCase();
    if (['true', '1', 'yes'].includes(norm)) return true;
    if (['false', '0', 'no'].includes(norm)) return false;
    return fallback;
}

function parseIntRange(raw: string | undefined, fallback: number, min: number, max: number): number {
    if (!raw) return fallback;
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

export function loadWebConfig(
    overrides?: Partial<Omit<WebServerConfig, 'app'>> & { app?: Partial<AppConfig> },
): WebServerConfig {
    loadDotEnv();
    const app = loadConfig(overrides?.app);

    const dbDriverRaw = (overrides?.storageDbDriver ?? process.env.STORAGE_DB_DRIVER ?? 'sqlite')
        .trim()
        .toLowerCase();
    const storageDbDriver: 'sqlite' | 'd1' = dbDriverRaw === 'd1' ? 'd1' : 'sqlite';

    const objDriverRaw = (
        overrides?.storageObjectDriver ??
        process.env.STORAGE_OBJECT_DRIVER ??
        'local'
    )
        .trim()
        .toLowerCase();
    const storageObjectDriver: 'local' | 'r2' = objDriverRaw === 'r2' ? 'r2' : 'local';

    const r2Endpoint = process.env.R2_ENDPOINT?.trim();
    const r2Bucket = process.env.R2_BUCKET_NAME?.trim();
    const r2AccessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
    const r2SecretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();

    const cfAccountId = process.env.CF_ACCOUNT_ID?.trim();
    const cfD1Id = process.env.CF_D1_DATABASE_ID?.trim();
    const cfApiToken = process.env.CF_API_TOKEN?.trim();

    const host = overrides?.host ?? process.env.WEB_HOST ?? '127.0.0.1';
    const playwrightEnabled =
        overrides?.playwrightEnabled ?? parseBool(process.env.WEB_PLAYWRIGHT_ENABLED, true);
    const isLocalhost = host === '127.0.0.1' || host === 'localhost' || host === '::1';

    return {
        app,
        host,
        port: overrides?.port ?? parseIntRange(process.env.WEB_PORT, 3000, 1, 65535),
        authEnabled:
            overrides?.authEnabled ?? parseBool(process.env.WEB_AUTH_ENABLED, true),
        authUser: overrides?.authUser ?? process.env.WEB_AUTH_USER ?? 'admin',
        authPass: overrides?.authPass ?? process.env.WEB_AUTH_PASS ?? 'P@ssW0rd',
        webDistDir: overrides?.webDistDir ?? resolve(app.rootDir, 'web', 'dist'),
        jobsFilePath: overrides?.jobsFilePath ?? resolve(app.dataDir, 'web-jobs.json'),
        allowWebAuthBootstrap:
            overrides?.allowWebAuthBootstrap ??
            parseBool(process.env.ALLOW_WEB_AUTH_BOOTSTRAP, isLocalhost && playwrightEnabled),
        authCheckTtlMs: overrides?.authCheckTtlMs ?? 5 * 60_000,
        storageDbDriver,
        sqliteDbPath:
            overrides?.sqliteDbPath ??
            (process.env.SQLITE_DB_PATH
                ? resolve(app.rootDir, process.env.SQLITE_DB_PATH)
                : resolve(app.dataDir, 'library.db')),
        storageObjectDriver,
        maxUploadMb:
            overrides?.maxUploadMb ?? parseIntRange(process.env.WEB_MAX_UPLOAD_MB, 100, 1, 500),
        playwrightEnabled,
        r2:
            overrides?.r2 ??
            (r2Endpoint && r2Bucket && r2AccessKeyId && r2SecretAccessKey
                ? {
                      endpoint: r2Endpoint,
                      bucket: r2Bucket,
                      accessKeyId: r2AccessKeyId,
                      secretAccessKey: r2SecretAccessKey,
                  }
                : undefined),
        d1:
            overrides?.d1 ??
            (cfAccountId && cfD1Id && cfApiToken
                ? {
                      accountId: cfAccountId,
                      databaseId: cfD1Id,
                      apiToken: cfApiToken,
                  }
                : undefined),
    };
}
