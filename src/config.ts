import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AuthModeSchema, type AuthMode } from './schemas.js';

export interface AppConfig {
    rootDir: string;
    authMode: AuthMode;
    cuhkProxyPrefix: string;
    proquestAccountId: string;
    authDir: string;
    authStatePath: string;
    authProfileDir: string;
    storageDir: string;
    dataDir: string;
    papersDir: string;
    catalogPath: string;
    exportsDir: string;
    contactEmail: string;
    elsevierApiKey?: string;
    coreApiKey?: string;
    openalexApiKey?: string;
    defaultLimit: number;
    maxConcurrency: number;
    minDomainDelayMs: number;
    headless: boolean;
}

/**
 * Lightweight zero-dependency .env loader (does not overwrite existing process.env vars).
 */
export function loadDotEnv(envPath = resolve(process.cwd(), '.env')): void {
    if (!existsSync(envPath)) return;
    const raw = readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx === -1) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        let value = trimmed.slice(eqIdx + 1).trim();
        if (
            (value.startsWith('"') && value.endsWith('"')) ||
            (value.startsWith("'") && value.endsWith("'"))
        ) {
            value = value.slice(1, -1);
        }
        if (key && !(key in process.env)) {
            process.env[key] = value;
        }
    }
}

function parseIntEnv(value: string | undefined, fallback: number): number {
    if (!value) return fallback;
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseBoolEnv(value: string | undefined, fallback: boolean): boolean {
    if (!value) return fallback;
    const normalized = value.trim().toLowerCase();
    if (['true', '1', 'yes'].includes(normalized)) return true;
    if (['false', '0', 'no'].includes(normalized)) return false;
    return fallback;
}

export function loadConfig(overrides?: Partial<AppConfig>): AppConfig {
    loadDotEnv();

    const rootDir = overrides?.rootDir ?? process.cwd();
    const rawAuthMode = overrides?.authMode ?? process.env.AUTH_MODE ?? 'open-access-only';
    const authModeParsed = AuthModeSchema.safeParse(rawAuthMode);
    const authMode: AuthMode = authModeParsed.success ? authModeParsed.data : 'open-access-only';

    const authDir = overrides?.authDir ?? resolve(rootDir, 'auth');
    const dataDir = overrides?.dataDir ?? resolve(rootDir, 'data');

    return {
        rootDir,
        authMode,
        cuhkProxyPrefix:
            overrides?.cuhkProxyPrefix ??
            process.env.CUHK_PROXY_PREFIX ??
            'https://easyaccess1.lib.cuhk.edu.hk/login?qurl=',
        proquestAccountId:
            overrides?.proquestAccountId ?? process.env.PROQUEST_ACCOUNT_ID ?? '10371',
        authDir,
        authStatePath:
            overrides?.authStatePath ??
            resolve(rootDir, process.env.AUTH_STATE_PATH ?? 'auth/cuhk-state.json'),
        authProfileDir: overrides?.authProfileDir ?? resolve(authDir, 'browser-profile'),
        storageDir: overrides?.storageDir ?? resolve(rootDir, 'storage'),
        dataDir,
        papersDir: overrides?.papersDir ?? resolve(dataDir, 'papers'),
        catalogPath: overrides?.catalogPath ?? resolve(dataDir, 'catalog.jsonl'),
        exportsDir: overrides?.exportsDir ?? resolve(dataDir, 'exports'),
        contactEmail:
            overrides?.contactEmail ?? process.env.CONTACT_EMAIL ?? 'researcher@example.edu',
        elsevierApiKey: overrides?.elsevierApiKey ?? (process.env.ELSEVIER_API_KEY || undefined),
        coreApiKey: overrides?.coreApiKey ?? (process.env.CORE_API_KEY || undefined),
        openalexApiKey: overrides?.openalexApiKey ?? (process.env.OPENALEX_API_KEY || undefined),
        defaultLimit:
            overrides?.defaultLimit ?? parseIntEnv(process.env.DEFAULT_LIMIT, 10),
        maxConcurrency:
            overrides?.maxConcurrency ?? parseIntEnv(process.env.MAX_CONCURRENCY, 1),
        minDomainDelayMs:
            overrides?.minDomainDelayMs ?? parseIntEnv(process.env.MIN_DOMAIN_DELAY_MS, 10_000),
        headless: overrides?.headless ?? parseBoolEnv(process.env.HEADLESS, true),
    };
}
