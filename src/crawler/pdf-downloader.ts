import { readFile } from 'node:fs/promises';
import type { Page, Response } from 'playwright';
import type { DownloadResult } from '../adapters/types.js';
import { computeSha256, writeFileAtomic } from '../storage/repository.js';

const PDF_MAGIC = Buffer.from('%PDF-', 'ascii');
export const MIN_PDF_BYTES = 1024;

/**
 * Verifies that a downloaded buffer actually begins with the `%PDF-` magic header
 * and exceeds minimum sanity size, rejecting HTML login/paywall pages disguised as PDFs.
 */
export function isValidPdfBuffer(buffer: Buffer | Uint8Array, minBytes = MIN_PDF_BYTES): boolean {
    if (buffer.byteLength < minBytes) return false;
    const header = Buffer.from(buffer.subarray(0, 5));
    return header.equals(PDF_MAGIC);
}

/**
 * Tier 1: Downloads an open-access PDF directly via HTTP fetch without launching a browser.
 */
export async function downloadPdfDirectHttp(
    pdfUrl: string,
    outputPath: string,
    options: {
        headers?: Record<string, string>;
        fetchImpl?: typeof fetch;
        minBytes?: number;
    } = {},
): Promise<DownloadResult> {
    const fetchFn = options.fetchImpl ?? fetch;
    const res = await fetchFn(pdfUrl, {
        redirect: 'follow',
        headers: {
            Accept: 'application/pdf,application/octet-stream;q=0.9,*/*;q=0.8',
            'User-Agent': 'human-hub-research-paper/1.0 (academic personal research)',
            ...options.headers,
        },
    });

    if (!res.ok) {
        throw new Error(`Direct HTTP PDF download failed (${res.status} ${res.statusText}): ${pdfUrl}`);
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    if (!isValidPdfBuffer(buffer, options.minBytes)) {
        const preview = buffer.subarray(0, 120).toString('utf8').replace(/\s+/g, ' ');
        throw new Error(
            `Downloaded payload from ${pdfUrl} is not a valid PDF (size=${buffer.byteLength}, head="${preview}")`,
        );
    }

    writeFileAtomic(outputPath, buffer);
    return {
        filePath: outputPath,
        byteSize: buffer.byteLength,
        sha256: computeSha256(buffer),
        method: 'direct_http',
    };
}

export interface PlaywrightPdfDownloadOptions {
    pdfUrl?: string;
    clickSelector?: string;
    preferBrowserClick?: boolean;
    timeoutMs?: number;
    prepareDownload?: (page: Page) => Promise<void>;
}

/**
 * Tier 2 & 3: Acquires an institutional/authenticated PDF using all three web patterns:
 * 1. Playwright `context.request.get` (inherits EZproxy/Shibboleth cookies cleanly)
 * 2. Browser download event (`page.waitForEvent('download')`) on click-triggered buttons
 * 3. Network response interception (`page.on('response')` for PDF / octet-stream payloads)
 */
export async function downloadPdfViaPlaywright(
    page: Page,
    options: PlaywrightPdfDownloadOptions,
    outputPath: string,
): Promise<DownloadResult> {
    const timeoutMs = options.timeoutMs ?? 30_000;

    // Strategy 1: Direct authenticated fetch via Playwright's APIRequestContext
    if (options.pdfUrl && !options.preferBrowserClick) {
        try {
            const apiResponse = await page.context().request.get(options.pdfUrl, {
                headers: {
                    Accept: 'application/pdf,application/octet-stream;q=0.9,*/*;q=0.8',
                    Referer: page.url(),
                },
                timeout: timeoutMs,
            });

            if (apiResponse.ok()) {
                const body = await apiResponse.body();
                if (isValidPdfBuffer(body)) {
                    writeFileAtomic(outputPath, body);
                    return {
                        filePath: outputPath,
                        byteSize: body.byteLength,
                        sha256: computeSha256(body),
                        method: 'context_request',
                    };
                }
            }
        } catch {
            // Fall through to browser download / interception strategies
        }
    }

    // Strategy 2: Click-triggered browser download (`Content-Disposition: attachment`)
    if (options.clickSelector) {
        const locator = page.locator(options.clickSelector).first();
        if (await locator.isVisible({ timeout: 3_000 }).catch(() => false)) {
            if (options.prepareDownload) {
                await options.prepareDownload(page);
            }
            try {
                const [download] = await Promise.all([
                    page.waitForEvent('download', { timeout: timeoutMs }),
                    locator.click(),
                ]);
                await download.saveAs(outputPath);
                const savedBuf = await readFile(outputPath);
                if (isValidPdfBuffer(savedBuf)) {
                    return {
                        filePath: outputPath,
                        byteSize: savedBuf.byteLength,
                        sha256: computeSha256(savedBuf),
                        method: 'browser_download',
                    };
                }
            } catch {
                // Fall through to Strategy 3
            }
        }
    }

    // Strategy 3: Network response interception for signed CDN redirects / embedded PDF viewers
    if (options.pdfUrl) {
        const captured: { pdf: Buffer | null } = { pdf: null };
        const onResponse = async (res: Response) => {
            if (captured.pdf || !res.ok()) return;
            const contentType = (res.headers()['content-type'] ?? '').toLowerCase();
            const isBinaryCandidate =
                contentType.includes('application/pdf') ||
                contentType.includes('application/octet-stream');
            if (isBinaryCandidate) {
                try {
                    const body = await res.body();
                    if (isValidPdfBuffer(body)) {
                        captured.pdf = body;
                    }
                } catch {
                    // Ignore unreadable responses
                }
            }
        };

        page.on('response', onResponse);
        try {
            await page.goto(options.pdfUrl, {
                waitUntil: 'domcontentloaded',
                timeout: timeoutMs,
            }).catch(() => {
                // Navigation may abort when Chromium hands off a PDF stream; handled via listener
            });
            // Poll briefly for async viewer PDF streams (e.g. PDF.js / DBpia viewers)
            const deadline = Date.now() + 3_500;
            while (!captured.pdf && Date.now() < deadline) {
                await page.waitForTimeout(250);
            }
        } finally {
            page.off('response', onResponse);
        }

        if (captured.pdf) {
            writeFileAtomic(outputPath, captured.pdf);
            return {
                filePath: outputPath,
                byteSize: captured.pdf.byteLength,
                sha256: computeSha256(captured.pdf),
                method: 'response_intercept',
            };
        }
    }

    throw new Error(
        `Unable to download a valid PDF from ${options.pdfUrl ?? page.url()} via any Playwright strategy`,
    );
}
