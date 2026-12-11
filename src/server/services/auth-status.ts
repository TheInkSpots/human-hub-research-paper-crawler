import { existsSync } from 'node:fs';
import { runAuthCheck, runAuthLogin } from '../../auth/bootstrap.js';
import type { WebServerConfig } from '../config.js';

export interface AuthStatusDTO {
    ok: boolean;
    proxied: boolean;
    status: string;
    reason?: string;
    authStateExists: boolean;
    checkedAt: string | null;
    checking: boolean;
    canTriggerLocalLogin: boolean;
}

export type AuthCheckFn = typeof runAuthCheck;
export type AuthLoginFn = typeof runAuthLogin;

export class AuthStatusService {
    private readonly webConfig: WebServerConfig;
    private readonly checkFn: AuthCheckFn;
    private readonly loginFn: AuthLoginFn;
    private cached: AuthStatusDTO | null = null;
    private cachedAtMs = 0;
    private inFlight: Promise<AuthStatusDTO> | null = null;

    constructor(
        webConfig: WebServerConfig,
        deps?: { checkFn?: AuthCheckFn; loginFn?: AuthLoginFn },
    ) {
        this.webConfig = webConfig;
        this.checkFn = deps?.checkFn ?? runAuthCheck;
        this.loginFn = deps?.loginFn ?? runAuthLogin;
    }

    private isLocalhost(): boolean {
        return this.webConfig.host === '127.0.0.1' || this.webConfig.host === 'localhost';
    }

    public getSnapshot(): AuthStatusDTO {
        const authStateExists = existsSync(this.webConfig.app.authStatePath);
        if (this.cached) {
            return {
                ...this.cached,
                authStateExists,
                checking: Boolean(this.inFlight),
                canTriggerLocalLogin:
                    this.webConfig.allowWebAuthBootstrap && this.isLocalhost(),
            };
        }
        return {
            ok: false,
            proxied: false,
            status: authStateExists ? 'unchecked' : 'missing_state',
            reason: authStateExists
                ? 'Click refresh to verify CUHK institutional session.'
                : 'No CUHK auth session found. Run "pnpm run auth:login" to enable paywalled downloads.',
            authStateExists,
            checkedAt: null,
            checking: Boolean(this.inFlight),
            canTriggerLocalLogin:
                this.webConfig.allowWebAuthBootstrap && this.isLocalhost(),
        };
    }

    public async getStatus(options?: { refresh?: boolean }): Promise<AuthStatusDTO> {
        const forceRefresh = options?.refresh ?? false;
        const now = Date.now();
        const authStateExists = existsSync(this.webConfig.app.authStatePath);

        if (!authStateExists) {
            const missing: AuthStatusDTO = {
                ok: false,
                proxied: false,
                status: 'missing_state',
                reason: 'No CUHK auth state found. Free Open-Access downloads still work without login; run "pnpm run auth:login" for CUHK institutional access.',
                authStateExists: false,
                checkedAt: new Date(now).toISOString(),
                checking: false,
                canTriggerLocalLogin:
                    this.webConfig.allowWebAuthBootstrap && this.isLocalhost(),
            };
            this.cached = missing;
            this.cachedAtMs = now;
            return missing;
        }

        if (
            !forceRefresh &&
            this.cached &&
            now - this.cachedAtMs < this.webConfig.authCheckTtlMs
        ) {
            return {
                ...this.cached,
                authStateExists,
                checking: Boolean(this.inFlight),
            };
        }

        if (this.inFlight) {
            return this.inFlight;
        }

        this.inFlight = (async () => {
            try {
                const res = await this.checkFn({
                    ...this.webConfig.app,
                    authMode: 'ezproxy',
                });
                const dto: AuthStatusDTO = {
                    ok: res.ok,
                    proxied: res.proxied,
                    status: res.status,
                    reason: res.reason,
                    authStateExists: true,
                    checkedAt: new Date().toISOString(),
                    checking: false,
                    canTriggerLocalLogin:
                        this.webConfig.allowWebAuthBootstrap && this.isLocalhost(),
                };
                this.cached = dto;
                this.cachedAtMs = Date.now();
                return dto;
            } catch (err) {
                const dto: AuthStatusDTO = {
                    ok: false,
                    proxied: false,
                    status: 'check_error',
                    reason: err instanceof Error ? err.message : String(err),
                    authStateExists: existsSync(this.webConfig.app.authStatePath),
                    checkedAt: new Date().toISOString(),
                    checking: false,
                    canTriggerLocalLogin:
                        this.webConfig.allowWebAuthBootstrap && this.isLocalhost(),
                };
                this.cached = dto;
                this.cachedAtMs = Date.now();
                return dto;
            } finally {
                this.inFlight = null;
            }
        })();

        return this.inFlight;
    }

    public markExpired(reason?: string): void {
        this.cached = {
            ok: false,
            proxied: false,
            status: 'expired',
            reason:
                reason ??
                'CUHK institutional session expired. Refresh via "pnpm run auth:login".',
            authStateExists: existsSync(this.webConfig.app.authStatePath),
            checkedAt: new Date().toISOString(),
            checking: false,
            canTriggerLocalLogin:
                this.webConfig.allowWebAuthBootstrap && this.isLocalhost(),
        };
        this.cachedAtMs = Date.now();
    }

    public async triggerLocalLogin(): Promise<{ started: boolean; message: string }> {
        if (!this.isLocalhost() || !this.webConfig.allowWebAuthBootstrap) {
            return {
                started: false,
                message:
                    'Interactive web login bootstrap is disabled. Run "pnpm run auth:login" in your terminal, then click Refresh Status.',
            };
        }

        // Launch non-blocking so HTTP request returns immediately while Playwright opens locally
        void this.loginFn(this.webConfig.app, { interactiveConfirm: false })
            .then(() => this.getStatus({ refresh: true }))
            .catch(() => {
                // Ignore if user closed browser early
            });

        return {
            started: true,
            message:
                'Opened local CUHK login browser window. Complete login + 2FA, close the window, then click Refresh Status.',
        };
    }
}
