import type { FastifyInstance } from 'fastify';
import type { AuthStatusService } from '../services/auth-status.js';
import type { JobManager } from '../services/job-manager.js';
import type { LibraryService } from '../services/library-service.js';

export function registerSystemRoutes(
    app: FastifyInstance,
    deps: {
        library: LibraryService;
        authStatus: AuthStatusService;
        jobManager: JobManager;
    },
): void {
    app.get('/api/system/health', async () => {
        const summary = deps.library.getSummary(true);
        return {
            ok: true,
            totalPapers: summary.totalPapers,
            downloadedPdfs: summary.downloadedPdfs,
            activeJobs: deps.jobManager.getActiveCount(),
            auth: deps.authStatus.getSnapshot(),
        };
    });

    app.get('/api/system/auth-status', async (request) => {
        const q = request.query as Record<string, unknown>;
        const refresh = q.refresh === '1' || q.refresh === 'true';
        if (refresh) {
            return deps.authStatus.getStatus({ refresh: true });
        }
        return deps.authStatus.getSnapshot();
    });

    app.post('/api/system/auth-login', async () => {
        return deps.authStatus.triggerLocalLogin();
    });
}
