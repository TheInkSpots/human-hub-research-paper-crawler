import { RateLimitBlockedError } from '../auth/session-guard.js';

export interface DomainRateLimiterOptions {
    defaultMinDelayMs?: number;
    jitterRatio?: number;
    maxBlocksBeforeTrip?: number;
    sleepImpl?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) =>
    new Promise<void>((resolve) => {
        setTimeout(resolve, ms);
    });

/**
 * Enforces strict per-domain politeness intervals with random jitter, Retry-After
 * backoff, and a per-domain circuit breaker to protect university library access.
 */
export class DomainRateLimiter {
    private readonly nextAllowedAt = new Map<string, number>();
    private readonly blockCounts = new Map<string, number>();
    private readonly trippedDomains = new Set<string>();
    private readonly defaultMinDelayMs: number;
    private readonly jitterRatio: number;
    private readonly maxBlocksBeforeTrip: number;
    private readonly sleep: (ms: number) => Promise<void>;

    constructor(options: DomainRateLimiterOptions = {}) {
        this.defaultMinDelayMs = options.defaultMinDelayMs ?? 10_000;
        this.jitterRatio = options.jitterRatio ?? 0.3;
        this.maxBlocksBeforeTrip = options.maxBlocksBeforeTrip ?? 2;
        this.sleep = options.sleepImpl ?? defaultSleep;
    }

    public isTripped(domain: string): boolean {
        return this.trippedDomains.has(domain.toLowerCase());
    }

    public assertNotTripped(domain: string): void {
        const key = domain.toLowerCase();
        if (this.trippedDomains.has(key)) {
            throw new RateLimitBlockedError(
                key,
                `Circuit breaker tripped for domain "${key}" after repeated rate-limit/CAPTCHA blocks`,
            );
        }
    }

    /**
     * Waits until the politeness window for `domain` opens, then reserves the next slot.
     */
    public async acquire(domain: string, minDelayMs?: number): Promise<number> {
        const key = domain.toLowerCase();
        this.assertNotTripped(key);

        const now = Date.now();
        const allowedAt = this.nextAllowedAt.get(key) ?? now;
        const waitMs = Math.max(0, allowedAt - now);

        const baseDelay = minDelayMs ?? this.defaultMinDelayMs;
        const jitterMultiplier = 1 + (Math.random() * 2 - 1) * this.jitterRatio;
        const actualDelay = Math.max(0, Math.round(baseDelay * jitterMultiplier));

        // Reserve next slot immediately before sleeping so concurrent callers serialize cleanly
        this.nextAllowedAt.set(key, Math.max(now, allowedAt) + actualDelay);

        if (waitMs > 0) {
            await this.sleep(waitMs);
        }
        return waitMs;
    }

    /**
     * Records an HTTP 429/403 or CAPTCHA block, applies exponential/Retry-After backoff,
     * and trips the domain circuit breaker once `maxBlocksBeforeTrip` is reached.
     */
    public recordBlock(domain: string, retryAfterHeader?: string | null): boolean {
        const key = domain.toLowerCase();
        const count = (this.blockCounts.get(key) ?? 0) + 1;
        this.blockCounts.set(key, count);

        const retryAfterMs = parseRetryAfterMs(retryAfterHeader);
        const backoffMs = retryAfterMs ?? Math.min(300_000, this.defaultMinDelayMs * 2 ** count);
        this.nextAllowedAt.set(key, Date.now() + backoffMs);

        if (count >= this.maxBlocksBeforeTrip) {
            this.trippedDomains.add(key);
            return true;
        }
        return false;
    }

    public recordSuccess(domain: string): void {
        this.blockCounts.delete(domain.toLowerCase());
    }
}

export function parseRetryAfterMs(header: string | null | undefined): number | undefined {
    if (!header) return undefined;
    const trimmed = header.trim();
    if (/^\d+$/.test(trimmed)) {
        return Number.parseInt(trimmed, 10) * 1000;
    }
    const dateMs = Date.parse(trimmed);
    if (!Number.isNaN(dateMs)) {
        return Math.max(0, dateMs - Date.now());
    }
    return undefined;
}
