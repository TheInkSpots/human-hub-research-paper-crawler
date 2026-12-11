import { chmodSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { chromium, type BrowserContext } from 'playwright';
import type { AppConfig } from '../config.js';
import { readSettledPageContent } from '../crawler/page-utils.js';
import { isCuhkProxyHost, toCuhkEasyAccessUrl } from './proxy-url.js';
import { detectAuthState, isLoginRedirectUrl } from './session-guard.js';

export interface StoredPlaywrightState {
    cookies: Parameters<BrowserContext['addCookies']>[0];
    origins?: Array<{
        origin: string;
        localStorage: Array<{ name: string; value: string }>;
    }>;
}

export interface AuthBootstrapOptions {
    /** Extra publisher URLs to open in tabs so user can complete Shibboleth SSO if needed. */
    extraUrls?: string[];
    /** Wait automatically for redirect away from login URL, or let user press Enter when ready. */
    interactiveConfirm?: boolean;
}

const DEFAULT_CUHK_ENTRY_URL = 'https://www.cambridge.org/core';

/**
 * Interactive headed Playwright session bootstrap for CUHK Login + 2FA.
 * Never handles or stores raw passwords; persists only the post-2FA browser storageState.
 */
export async function runAuthLogin(
    config: AppConfig,
    options: AuthBootstrapOptions = {},
): Promise<{ statePath: string; cookieCount: number }> {
    mkdirSync(dirname(config.authStatePath), { recursive: true });
    mkdirSync(config.authProfileDir, { recursive: true });

    const entryUrl = toCuhkEasyAccessUrl(DEFAULT_CUHK_ENTRY_URL, config.cuhkProxyPrefix);

    console.log('\n=== CUHK Institutional Auth Bootstrap ===');
    console.log(`Proxy entry URL : ${entryUrl}`);
    console.log(`State output    : ${config.authStatePath}`);
    console.log('1. Complete your CUHK ID login and 2FA approval in the opened Chromium window.');
    console.log('2. Optionally sign into any extra publisher tabs (e.g., ScienceDirect / ProQuest).');
    console.log('3. Return to this terminal and press ENTER once logged in to save the session.\n');

    const context = await chromium.launchPersistentContext(config.authProfileDir, {
        headless: false,
        acceptDownloads: true,
        viewport: { width: 1280, height: 860 },
    });

    try {
        const page = context.pages()[0] ?? (await context.newPage());
        await page.goto(entryUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => {
            // Allow user to resolve redirects/2FA manually even if initial load times out
        });

        for (const extraUrl of options.extraUrls ?? []) {
            const tab = await context.newPage();
            await tab.goto(extraUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => {
                // Non-fatal: user can interact with the tab directly
            });
        }

        if (options.interactiveConfirm !== false) {
            const rl = createInterface({ input, output });
            try {
                await rl.question('Press ENTER after completing CUHK login & 2FA in Chromium... ');
            } finally {
                rl.close();
            }
        } else {
            // Auto-wait up to 3 minutes for the main page to leave the SSO/login domain
            const deadline = Date.now() + 180_000;
            while (Date.now() < deadline) {
                if (!isLoginRedirectUrl(page.url())) break;
                await page.waitForTimeout(2_000);
            }
        }

        const state = await context.storageState({ path: config.authStatePath });
        chmodSync(config.authStatePath, 0o600);

        console.log(
            `\nSaved ${state.cookies.length} cookies to ${config.authStatePath} (permissions: 0600).`,
        );
        return {
            statePath: config.authStatePath,
            cookieCount: state.cookies.length,
        };
    } finally {
        await context.close();
    }
}

/**
 * Loads a saved Playwright storageState JSON file if it exists.
 */
export function loadStorageState(statePath: string): StoredPlaywrightState | null {
    if (!existsSync(statePath)) return null;
    const raw = readFileSync(statePath, 'utf8');
    const parsed = JSON.parse(raw) as StoredPlaywrightState;
    if (!Array.isArray(parsed.cookies)) {
        throw new Error(`Invalid Playwright storageState file at ${statePath}: missing cookies array`);
    }
    return parsed;
}

/**
 * Injects persisted cookies into a Playwright BrowserContext (idempotent per context).
 */
const injectedContexts = new WeakSet<BrowserContext>();

export async function applyStorageStateToContext(
    context: BrowserContext,
    state: StoredPlaywrightState,
): Promise<void> {
    if (injectedContexts.has(context)) return;
    if (state.cookies.length > 0) {
        await context.addCookies(state.cookies);
    }
    injectedContexts.add(context);
}

/**
 * Headlessly verifies whether the saved CUHK institutional session is still active.
 */
export async function runAuthCheck(
    config: AppConfig,
    canonicalTestUrl = DEFAULT_CUHK_ENTRY_URL,
): Promise<{ ok: boolean; finalUrl: string; status: string; proxied: boolean; reason?: string }> {
    const state = loadStorageState(config.authStatePath);
    if (!state) {
        return {
            ok: false,
            finalUrl: canonicalTestUrl,
            status: 'missing_state',
            proxied: false,
            reason: `No auth state found at ${config.authStatePath}. Run "pnpm run auth:login" first.`,
        };
    }

    // Default to testing through CUHK Easy Access unless explicitly configured for direct Shibboleth/VPN
    const useProxy = config.authMode === 'ezproxy' || config.authMode === 'open-access-only';
    const targetUrl = useProxy
        ? toCuhkEasyAccessUrl(canonicalTestUrl, config.cuhkProxyPrefix)
        : canonicalTestUrl;

    const browser = await chromium.launch({ headless: true });
    try {
        const context = await browser.newContext({ storageState: config.authStatePath });
        const page = await context.newPage();
        const response = await page.goto(targetUrl, {
            waitUntil: 'domcontentloaded',
            timeout: 30_000,
        });

        const { html, finalUrl } = await readSettledPageContent(page);
        const proxied = isCuhkProxyHost(new URL(finalUrl).hostname);

        if (useProxy && finalUrl.includes('lib.cuhk.edu.hk/en/use/off-campus')) {
            return {
                ok: false,
                finalUrl,
                status: 'proxy_bounced',
                proxied: false,
                reason: 'CUHK Easy Access redirected to the off-campus help page. Verify CUHK_PROXY_PREFIX uses ?qurl=.',
            };
        }

        const detection = detectAuthState({
            finalUrl,
            statusCode: response?.status(),
            html,
            authMode: useProxy ? 'ezproxy' : config.authMode,
        });

        return {
            ok: detection.status === 'ok' && (!useProxy || proxied),
            finalUrl,
            status: detection.status,
            proxied,
            reason:
                detection.reason ??
                (useProxy && !proxied
                    ? `Expected proxied Easy Access host, but landed on ${finalUrl}`
                    : undefined),
        };
    } finally {
        await browser.close();
    }
}
