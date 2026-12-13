import { existsSync } from 'node:fs';
import { getCuhkLoginEntryUrl, runAuthCheck, runAuthLogin } from '../../auth/bootstrap.js';
import type { WebServerConfig } from '../config.js';

export interface AuthStatusDTO {
    ok: boolean;
    proxied: boolean;
    status: string;
    reason?: string;
    authStateExists: boolean;
    checkedAt: string | null;
    checking: boolean;
    loggingIn: boolean;
    canTriggerLocalLogin: boolean;
    loginUrl: string;
}

export interface TriggerLocalLoginResult {
    started: boolean;
    alreadyRunning?: boolean;
    loginUrl: string;
    message: string;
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
    private loginInFlight: Promise<void> | null = null;

    constructor(
        webConfig: WebServerConfig,
        deps?: { checkFn?: AuthCheckFn; loginFn?: AuthLoginFn },
    ) {
        this.webConfig = webConfig;
        this.checkFn = deps?.checkFn ?? runAuthCheck;
        this.loginFn = deps?.loginFn ?? runAuthLogin;
    }

    private isLocalhost(): boolean {
        return (
            this.webConfig.host === '127.0.0.1' ||
            this.webConfig.host === 'localhost' ||
            this.webConfig.host === '::1'
        );
    }

    private canTriggerLocalLogin(): boolean {
        return (
            this.webConfig.allowWebAuthBootstrap &&
            this.webConfig.playwrightEnabled &&
            this.isLocalhost()
        );
    }

    private getLoginUrl(): string {
        return getCuhkLoginEntryUrl(this.webConfig.app.cuhkProxyPrefix);
    }

    private withLiveFlags(dto: AuthStatusDTO): AuthStatusDTO {
        return {
            ...dto,
            authStateExists: existsSync(this.webConfig.app.authStatePath),
            checking: Boolean(this.inFlight),
            loggingIn: Boolean(this.loginInFlight),
            canTriggerLocalLogin: this.canTriggerLocalLogin(),
            loginUrl: this.getLoginUrl(),
        };
    }

    public getSnapshot(): AuthStatusDTO {
        const authStateExists = existsSync(this.webConfig.app.authStatePath);
        if (this.cached) {
            return this.withLiveFlags(this.cached);
        }
        return {
            ok: false,
            proxied: false,
            status: authStateExists ? 'unchecked' : 'missing_state',
            reason: authStateExists
                ? 'Click refresh to verify CUHK session or log in via CUHK EZproxy.'
                : 'No CUHK auth session found. Log in via CUHK EZproxy to enable paywalled downloads.',
            authStateExists,
            checkedAt: null,
            checking: Boolean(this.inFlight),
            loggingIn: Boolean(this.loginInFlight),
            canTriggerLocalLogin: this.canTriggerLocalLogin(),
            loginUrl: this.getLoginUrl(),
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
                reason: 'No CUHK auth state found. Free Open-Access downloads still work without login; log in via CUHK EZproxy for institutional access.',
                authStateExists: false,
                checkedAt: new Date(now).toISOString(),
                checking: false,
                loggingIn: Boolean(this.loginInFlight),
                canTriggerLocalLogin: this.canTriggerLocalLogin(),
                loginUrl: this.getLoginUrl(),
            };
            this.cached = missing;
            this.cachedAtMs = now;
            return this.withLiveFlags(missing);
        }

        if (
            !forceRefresh &&
            this.cached &&
            now - this.cachedAtMs < this.webConfig.authCheckTtlMs
        ) {
            return this.withLiveFlags(this.cached);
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
                    loggingIn: Boolean(this.loginInFlight),
                    canTriggerLocalLogin: this.canTriggerLocalLogin(),
                    loginUrl: this.getLoginUrl(),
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
                    loggingIn: Boolean(this.loginInFlight),
                    canTriggerLocalLogin: this.canTriggerLocalLogin(),
                    loginUrl: this.getLoginUrl(),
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
                'CUHK institutional session expired. Log in via CUHK EZproxy to reconnect.',
            authStateExists: existsSync(this.webConfig.app.authStatePath),
            checkedAt: new Date().toISOString(),
            checking: false,
            loggingIn: Boolean(this.loginInFlight),
            canTriggerLocalLogin: this.canTriggerLocalLogin(),
            loginUrl: this.getLoginUrl(),
        };
        this.cachedAtMs = Date.now();
    }

    public async triggerLocalLogin(): Promise<TriggerLocalLoginResult> {
        const loginUrl = this.getLoginUrl();

        if (!this.canTriggerLocalLogin()) {
            return {
                started: false,
                loginUrl,
                message:
                    'Local Playwright login window is unavailable on this host. Open the CUHK EZproxy login URL or run "pnpm run auth:login" locally, then refresh status.',
            };
        }

        if (this.loginInFlight) {
            return {
                started: true,
                alreadyRunning: true,
                loginUrl,
                message:
                    'CUHK EZproxy login browser window is already open. Complete login + 2FA in Chromium to connect automatically.',
            };
        }

        // Launch non-blocking so the HTTP request returns immediately while headed Chromium opens
        this.loginInFlight = (async () => {
            try {
                await this.loginFn(this.webConfig.app, { interactiveConfirm: false });
            } catch {
                // Ignore if user closed the login browser early or timed out
            } finally {
                try {
                    await this.getStatus({ refresh: true });
                } catch {
                    // Keep last known status
                }
                this.loginInFlight = null;
            }
        })();

        return {
            started: true,
            loginUrl,
            message:
                'Opened CUHK EZproxy login window. Complete CUHK login + 2FA in Chromium — status will update automatically.',
        };
    }
}
