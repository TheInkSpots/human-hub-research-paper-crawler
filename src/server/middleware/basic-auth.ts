import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';

function sha256Buf(value: string): Buffer {
    return createHash('sha256').update(value, 'utf8').digest();
}

export function timingSafeStringEqual(a: string, b: string): boolean {
    return timingSafeEqual(sha256Buf(a), sha256Buf(b));
}

export interface BasicAuthOptions {
    expectedUser: string;
    expectedPass: string;
    realm?: string;
    /** Max failed attempts per IP within `windowMs` before returning HTTP 429 (default: 10). */
    maxFailedAttempts?: number;
    /** Brute-force tracking window in milliseconds (default: 15 minutes). */
    windowMs?: number;
    /** Exact paths exempted from Basic Auth (e.g. Docker / Cloudflare liveness probe). */
    publicPaths?: string[];
}

interface FailureRecord {
    count: number;
    resetAt: number;
}

/**
 * Constant-time HTTP Basic Authentication hook with per-IP brute-force protection.
 * Protects API endpoints, PDF byte-range streams, SSE channels, and static assets uniformly.
 */
export function createBasicAuthHook(options: BasicAuthOptions) {
    const realm = options.realm ?? 'Human Hub Research Library';
    const maxFailed = options.maxFailedAttempts ?? 10;
    const windowMs = options.windowMs ?? 15 * 60_000;
    const publicPaths = new Set(options.publicPaths ?? ['/api/health']);
    const failures = new Map<string, FailureRecord>();

    function recordFailure(ip: string, now: number): number {
        const existing = failures.get(ip);
        if (!existing || existing.resetAt <= now) {
            failures.set(ip, { count: 1, resetAt: now + windowMs });
            return 1;
        }
        existing.count += 1;
        return existing.count;
    }

    return async function basicAuthHook(
        request: FastifyRequest,
        reply: FastifyReply,
    ): Promise<void> {
        const pathname = request.url.split('?')[0] ?? request.url;
        if (publicPaths.has(pathname)) {
            return;
        }

        const now = Date.now();
        const ip = request.ip || 'unknown';
        const failRec = failures.get(ip);
        if (failRec && failRec.resetAt > now && failRec.count >= maxFailed) {
            const retryAfterSec = Math.max(1, Math.ceil((failRec.resetAt - now) / 1000));
            reply
                .code(429)
                .header('Retry-After', String(retryAfterSec))
                .send({
                    error: 'Too many failed authentication attempts. Please try again later.',
                });
            return reply;
        }

        const header = request.headers.authorization;
        if (!header || !header.startsWith('Basic ')) {
            reply
                .code(401)
                .header('WWW-Authenticate', `Basic realm="${realm}", charset="UTF-8"`)
                .send({ error: 'Authentication required' });
            return reply;
        }

        let decoded: string;
        try {
            decoded = Buffer.from(header.slice(6).trim(), 'base64').toString('utf8');
        } catch {
            recordFailure(ip, now);
            reply
                .code(401)
                .header('WWW-Authenticate', `Basic realm="${realm}", charset="UTF-8"`)
                .send({ error: 'Malformed Basic credentials' });
            return reply;
        }

        const colonIdx = decoded.indexOf(':');
        if (colonIdx === -1) {
            recordFailure(ip, now);
            reply
                .code(401)
                .header('WWW-Authenticate', `Basic realm="${realm}", charset="UTF-8"`)
                .send({ error: 'Malformed Basic credentials' });
            return reply;
        }

        const user = decoded.slice(0, colonIdx);
        const pass = decoded.slice(colonIdx + 1);

        const userOk = timingSafeStringEqual(user, options.expectedUser);
        const passOk = timingSafeStringEqual(pass, options.expectedPass);

        if (!userOk || !passOk) {
            recordFailure(ip, now);
            reply
                .code(401)
                .header('WWW-Authenticate', `Basic realm="${realm}", charset="UTF-8"`)
                .send({ error: 'Invalid credentials' });
            return reply;
        }

        // Clear prior failure counter on successful authentication
        failures.delete(ip);
    };
}
