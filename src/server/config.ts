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
}

function parseBool(raw: string | undefined, fallback: boolean): boolean {
    if (raw === undefined) return fallback;
    const norm = raw.trim().toLowerCase();
    if (['true', '1', 'yes'].includes(norm)) return true;
    if (['false', '0', 'no'].includes(norm)) return false;
    return fallback;
}

function parsePort(raw: string | undefined, fallback: number): number {
    if (!raw) return fallback;
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) && n > 0 && n <= 65535 ? n : fallback;
}

export function loadWebConfig(
    overrides?: Partial<Omit<WebServerConfig, 'app'>> & { app?: Partial<AppConfig> },
): WebServerConfig {
    loadDotEnv();
    const app = loadConfig(overrides?.app);

    return {
        app,
        host: overrides?.host ?? process.env.WEB_HOST ?? '127.0.0.1',
        port: overrides?.port ?? parsePort(process.env.WEB_PORT, 3000),
        authEnabled:
            overrides?.authEnabled ?? parseBool(process.env.WEB_AUTH_ENABLED, true),
        authUser: overrides?.authUser ?? process.env.WEB_AUTH_USER ?? 'admin',
        authPass: overrides?.authPass ?? process.env.WEB_AUTH_PASS ?? 'P@ssW0rd',
        webDistDir: overrides?.webDistDir ?? resolve(app.rootDir, 'web', 'dist'),
        jobsFilePath: overrides?.jobsFilePath ?? resolve(app.dataDir, 'web-jobs.json'),
        allowWebAuthBootstrap:
            overrides?.allowWebAuthBootstrap ??
            parseBool(process.env.ALLOW_WEB_AUTH_BOOTSTRAP, false),
        authCheckTtlMs: overrides?.authCheckTtlMs ?? 5 * 60_000,
    };
}
