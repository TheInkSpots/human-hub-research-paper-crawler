import { existsSync } from 'node:fs';
import { join } from 'node:path';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { PaperRepository } from '../storage/repository.js';
import { loadWebConfig, type WebServerConfig } from './config.js';
import { createBasicAuthHook } from './middleware/basic-auth.js';
import { registerDiscoverRoutes } from './routes/discover.js';
import { registerFileRoutes } from './routes/files.js';
import { registerJobRoutes } from './routes/jobs.js';
import { registerLibraryRoutes } from './routes/library.js';
import { registerSystemRoutes } from './routes/system.js';
import { registerUploadRoutes } from './routes/upload.js';
import {
    AuthStatusService,
    type AuthCheckFn,
    type AuthLoginFn,
} from './services/auth-status.js';
import {
    DiscoveryService,
    type DiscoveryServiceDeps,
} from './services/discovery-service.js';
import { JobManager, type JobManagerDeps } from './services/job-manager.js';
import { LibraryService, type LibraryServiceOptions } from './services/library-service.js';

export interface CreateWebServerOptions {
    config?: WebServerConfig;
    repository?: PaperRepository;
    libraryOptions?: LibraryServiceOptions;
    watchCatalog?: boolean;
    logger?: boolean;
    authDeps?: { checkFn?: AuthCheckFn; loginFn?: AuthLoginFn };
    discoveryDeps?: DiscoveryServiceDeps;
    jobDeps?: JobManagerDeps;
    authRateLimitMax?: number;
}

export interface WebServerHandle {
    app: FastifyInstance;
    config: WebServerConfig;
    library: LibraryService;
    authStatus: AuthStatusService;
    discovery: DiscoveryService;
    jobManager: JobManager;
}

export async function createWebServer(
    options: CreateWebServerOptions = {},
): Promise<WebServerHandle> {
    const config = options.config ?? loadWebConfig();
    const maxUploadBytes = config.maxUploadMb * 1024 * 1024;

    const app = Fastify({
        logger: options.logger ?? false,
        bodyLimit: 2 * 1024 * 1024, // 2 MiB JSON payloads
    });

    // Multipart upload support (PDF uploads up to WEB_MAX_UPLOAD_MB)
    await app.register(multipart, {
        limits: {
            fileSize: maxUploadBytes,
            files: 1,
            fields: 20,
        },
    });

    // Security headers tailored for same-origin inline PDF iframe streaming
    await app.register(helmet, {
        frameguard: { action: 'sameorigin' },
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                scriptSrc: ["'self'"],
                styleSrc: ["'self'", "'unsafe-inline'"],
                imgSrc: ["'self'", 'data:', 'blob:'],
                frameSrc: ["'self'", 'blob:'],
                objectSrc: ["'self'", 'blob:'],
                connectSrc: ["'self'"],
            },
        },
        crossOriginEmbedderPolicy: false,
    });

    // Generous authenticated rate limit (Basic Auth hook handles strict 401 brute-force limiting)
    await app.register(rateLimit, {
        max: 600,
        timeWindow: '1 minute',
    });

    // Enforce HTTP Basic Auth uniformly across all routes except unauthenticated `/api/health`
    if (config.authEnabled) {
        app.addHook(
            'onRequest',
            createBasicAuthHook({
                expectedUser: config.authUser,
                expectedPass: config.authPass,
                maxFailedAttempts: options.authRateLimitMax ?? 10,
                publicPaths: ['/api/health'],
            }),
        );
    }

    const library = new LibraryService(config.app, options.repository, {
        sqliteDbPath: config.sqliteDbPath,
        storageObjectDriver: config.storageObjectDriver,
        r2Config: config.r2,
        ...options.libraryOptions,
    });
    if (options.watchCatalog !== false) {
        library.startWatching();
    }

    const authStatus = new AuthStatusService(config, options.authDeps);
    const discovery = new DiscoveryService(
        config.app,
        library,
        authStatus,
        options.discoveryDeps,
    );
    const jobManager = new JobManager(config, library, authStatus, options.jobDeps);

    registerLibraryRoutes(app, library);
    registerFileRoutes(app, library);
    registerUploadRoutes(app, { library, discovery, maxUploadBytes });
    registerDiscoverRoutes(app, discovery);
    registerJobRoutes(app, jobManager, library);
    registerSystemRoutes(app, { config, library, authStatus, jobManager });

    // Serve compiled React SPA in production mode if web/dist exists
    const indexHtml = join(config.webDistDir, 'index.html');
    if (existsSync(indexHtml)) {
        await app.register(fastifyStatic, {
            root: config.webDistDir,
            prefix: '/',
            wildcard: false,
        });

        app.setNotFoundHandler((request, reply) => {
            if (request.url.startsWith('/api/')) {
                return reply.code(404).send({ error: `API route not found: ${request.url}` });
            }
            return reply.sendFile('index.html');
        });
    } else {
        app.get('/', async () => ({
            name: 'human-hub-research-paper-api',
            status: 'running',
            hint: 'Frontend bundle not built yet. Run "pnpm run dev:web" for dev or "pnpm run build:web" for production.',
        }));
    }

    app.addHook('onClose', async () => {
        library.close();
        jobManager.cancelAll();
    });

    return {
        app,
        config,
        library,
        authStatus,
        discovery,
        jobManager,
    };
}
