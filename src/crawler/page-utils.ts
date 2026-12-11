import type { Page } from 'playwright';

export interface SettledPageResult {
    html: string;
    finalUrl: string;
}

const TRANSIENT_NAVIGATION_ERROR =
    /navigating|execution context was destroyed|cannot find context|frame was detached/i;

const INTERMEDIATE_REDIRECT_HTML =
    /<meta[^>]+http-equiv=["']?refresh["']?|document\.forms\[0\]\.submit\(\)|please wait while we redirect/i;

/**
 * Waits for client-side JS / meta-refresh / SAML / EZproxy redirect chains to settle
 * before reading `page.content()`, retrying cleanly if Chromium is mid-navigation.
 */
export async function readSettledPageContent(
    page: Page,
    options: { maxAttempts?: number; settleWaitMs?: number; networkIdleTimeoutMs?: number } = {},
): Promise<SettledPageResult> {
    const maxAttempts = options.maxAttempts ?? 8;
    const settleWaitMs = options.settleWaitMs ?? 800;
    const networkIdleTimeoutMs = options.networkIdleTimeoutMs ?? 4_000;

    // Give initial JS/meta redirects a chance to complete before first read
    await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: networkIdleTimeoutMs }).catch(() => {});

    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
            const html = await page.content();
            const finalUrl = page.url();

            // If we caught an intermediate meta-refresh or SAML auto-POST page, wait for the next hop
            if (attempt < maxAttempts && INTERMEDIATE_REDIRECT_HTML.test(html.slice(0, 8_000))) {
                await page
                    .waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 5_000 })
                    .catch(() => {});
                await page.waitForTimeout(settleWaitMs);
                continue;
            }

            return { html, finalUrl };
        } catch (err) {
            lastError = err;
            const message = err instanceof Error ? err.message : String(err);
            if (!TRANSIENT_NAVIGATION_ERROR.test(message) || attempt === maxAttempts) {
                throw err;
            }
            await page.waitForLoadState('domcontentloaded', { timeout: 10_000 }).catch(() => {});
            await page.waitForTimeout(settleWaitMs);
        }
    }

    throw lastError instanceof Error
        ? lastError
        : new Error('Failed to read settled page content after redirects');
}
