import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DisciplineSchema, PaperMetadataSchema } from '../../schemas.js';
import type { JobManager } from '../services/job-manager.js';
import type { LibraryService } from '../services/library-service.js';

const DownloadJobRequestSchema = z.object({
    targets: z
        .array(
            z.object({
                paper: PaperMetadataSchema.optional(),
                url: z.string().url().optional(),
                doi: z.string().optional(),
                discipline: DisciplineSchema.optional(),
            }),
        )
        .min(1)
        .max(25),
    authPreference: z
        .enum(['auto', 'open-access-only', 'ezproxy', 'shibboleth'])
        .default('auto'),
    intervalMinutes: z.number().min(0).max(30).default(1),
    jitter: z.boolean().default(true),
    metadataOnly: z.boolean().default(false),
});

export function registerJobRoutes(
    app: FastifyInstance,
    jobManager: JobManager,
    library: LibraryService,
): void {
    app.get('/api/jobs', async () => {
        return {
            activeCount: jobManager.getActiveCount(),
            jobs: jobManager.listJobs(),
        };
    });

    app.get<{ Params: { jobId: string } }>('/api/jobs/:jobId', async (request, reply) => {
        const job = jobManager.getJob(request.params.jobId);
        if (!job) {
            return reply.code(404).send({ error: `Job not found: ${request.params.jobId}` });
        }
        return job;
    });

    app.post('/api/jobs/download', async (request, reply) => {
        const parsed = DownloadJobRequestSchema.safeParse(request.body);
        if (!parsed.success) {
            return reply.code(400).send({
                error: 'Invalid download job request',
                details: parsed.error.flatten(),
            });
        }

        try {
            const job = jobManager.enqueue(parsed.data);
            return reply.code(202).send({ job });
        } catch (err) {
            return reply.code(400).send({
                error: err instanceof Error ? err.message : 'Failed to enqueue download job',
            });
        }
    });

    app.post<{ Params: { jobId: string } }>(
        '/api/jobs/:jobId/cancel',
        async (request, reply) => {
            const job = jobManager.cancelJob(request.params.jobId);
            if (!job) {
                return reply.code(404).send({ error: `Job not found: ${request.params.jobId}` });
            }
            return { job };
        },
    );

    /**
     * Server-Sent Events stream pushing real-time job progress, pacing waits, and library updates.
     */
    app.get('/api/jobs/stream', async (request, reply) => {
        reply.hijack();
        const res = reply.raw;
        res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
        });

        const send = (event: string, data: unknown) => {
            if (res.writableEnded) return;
            res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        };

        // Initial snapshot upon connect
        send('snapshot', {
            activeCount: jobManager.getActiveCount(),
            jobs: jobManager.listJobs().slice(0, 20),
        });

        const onSse = (payload: { event: string; data: unknown }) => {
            send(payload.event, payload.data);
        };
        const onLibraryUpdated = () => {
            send('library:updated', { ts: Date.now() });
        };

        jobManager.on('sse', onSse);
        library.on('updated', onLibraryUpdated);

        const heartbeat = setInterval(() => {
            if (!res.writableEnded) {
                res.write(`: heartbeat ${Date.now()}\n\n`);
            }
        }, 25_000);

        request.raw.on('close', () => {
            clearInterval(heartbeat);
            jobManager.off('sse', onSse);
            library.off('updated', onLibraryUpdated);
        });
    });
}
