/**
 * Cloudflare Worker Gateway for Human Hub Research Paper Library (Cloudflare Containers).
 *
 * Prerequisites to deploy on Cloudflare Containers:
 *   1. Install `@cloudflare/containers` and `wrangler` in your Cloudflare deployment setup
 *   2. Create R2 bucket (`wrangler r2 bucket create human-hub-papers`) and D1 DB
 *      (`wrangler d1 create human-hub-library-db`), then update `wrangler.jsonc`
 *   3. Set secrets via `wrangler secret put`:
 *        WEB_AUTH_USER, WEB_AUTH_PASS, R2_ENDPOINT, R2_BUCKET,
 *        R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY
 *   4. Run `wrangler deploy`
 */

// @ts-ignore — `@cloudflare/containers` is installed when deploying via Wrangler
import { Container, getContainer } from '@cloudflare/containers';

export interface Env {
    HUMAN_HUB_CONTAINER: unknown;
    WEB_AUTH_USER?: string;
    WEB_AUTH_PASS?: string;
    STORAGE_DB_DRIVER?: string;
    STORAGE_OBJECT_DRIVER?: string;
    R2_ENDPOINT?: string;
    R2_BUCKET?: string;
    R2_ACCESS_KEY_ID?: string;
    R2_SECRET_ACCESS_KEY?: string;
    CLOUDFLARE_ACCOUNT_ID?: string;
    CLOUDFLARE_D1_DATABASE_ID?: string;
    CLOUDFLARE_API_TOKEN?: string;
    OPENALEX_MAILTO?: string;
    UNPAYWALL_EMAIL?: string;
}

export class HumanHubContainer extends Container {
    defaultPort = 8080;
    sleepAfter = '15m';

    constructor(ctx: unknown, env: Env) {
        super(ctx, env);
        this.envVars = {
            NODE_ENV: 'production',
            WEB_HOST: '0.0.0.0',
            WEB_PORT: '8080',
            WEB_TRUST_PROXY: 'true',
            WEB_PLAYWRIGHT_ENABLED: 'false',
            WEB_AUTH_USER: env.WEB_AUTH_USER ?? 'admin',
            WEB_AUTH_PASS: env.WEB_AUTH_PASS ?? '',
            STORAGE_DB_DRIVER: env.STORAGE_DB_DRIVER ?? 'sqlite',
            STORAGE_OBJECT_DRIVER: env.STORAGE_OBJECT_DRIVER ?? 'r2',
            R2_ENDPOINT: env.R2_ENDPOINT ?? '',
            R2_BUCKET: env.R2_BUCKET ?? '',
            R2_ACCESS_KEY_ID: env.R2_ACCESS_KEY_ID ?? '',
            R2_SECRET_ACCESS_KEY: env.R2_SECRET_ACCESS_KEY ?? '',
            CLOUDFLARE_ACCOUNT_ID: env.CLOUDFLARE_ACCOUNT_ID ?? '',
            CLOUDFLARE_D1_DATABASE_ID: env.CLOUDFLARE_D1_DATABASE_ID ?? '',
            CLOUDFLARE_API_TOKEN: env.CLOUDFLARE_API_TOKEN ?? '',
            OPENALEX_MAILTO: env.OPENALEX_MAILTO ?? '',
            UNPAYWALL_EMAIL: env.UNPAYWALL_EMAIL ?? '',
        };
    }
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const container = getContainer(env.HUMAN_HUB_CONTAINER, 'primary');
        return container.fetch(request);
    },
};
