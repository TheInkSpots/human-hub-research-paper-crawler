import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DisciplineSchema, SearchSortSchema } from '../../schemas.js';
import type { DiscoveryService } from '../services/discovery-service.js';

function splitCsv(raw: unknown): string[] {
    if (typeof raw !== 'string' || !raw.trim()) return [];
    return raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
}

function parseIntOpt(raw: unknown): number | undefined {
    if (typeof raw !== 'string' || !raw.trim()) return undefined;
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) ? n : undefined;
}

const ResolveRequestSchema = z.object({
    doi: z.string().trim().optional(),
    url: z.string().trim().optional(),
    discipline: DisciplineSchema.optional(),
});

export function registerDiscoverRoutes(
    app: FastifyInstance,
    discovery: DiscoveryService,
): void {
    app.get('/api/discover/presets', async () => {
        return discovery.getPresets();
    });

    app.get('/api/discover', async (request, reply) => {
        const q = request.query as Record<string, unknown>;
        const queryText = typeof q.q === 'string' ? q.q.trim() : '';
        if (!queryText) {
            return reply.code(400).send({ error: 'Missing required query parameter: q' });
        }

        const mode = q.mode === 'open' ? 'open' : 'all';
        const rawDisciplines = splitCsv(q.disciplines ?? q.discipline);
        const disciplines = rawDisciplines
            .map((d) => DisciplineSchema.safeParse(d.toLowerCase()))
            .filter((r) => r.success)
            .map((r) => r.data);

        const sortParsed = SearchSortSchema.safeParse(
            typeof q.sort === 'string' ? q.sort.toLowerCase() : 'relevance',
        );
        const sort = sortParsed.success ? sortParsed.data : 'relevance';

        const oaOnly = q.oaOnly === 'true' || q.oaOnly === '1';

        try {
            return await discovery.search({
                query: queryText,
                mode,
                publishers: splitCsv(q.publishers),
                sources: splitCsv(q.sources),
                disciplines: disciplines.length > 0 ? disciplines : undefined,
                sort,
                yearFrom: parseIntOpt(q.yearFrom),
                yearTo: parseIntOpt(q.yearTo),
                oaOnly,
                limit: parseIntOpt(q.limit) ?? 20,
            });
        } catch (err) {
            return reply.code(502).send({
                error: err instanceof Error ? err.message : 'Remote discovery lookup failed',
            });
        }
    });

    app.post('/api/discover/resolve', async (request, reply) => {
        const parsed = ResolveRequestSchema.safeParse(request.body);
        if (!parsed.success || (!parsed.data.doi && !parsed.data.url)) {
            return reply
                .code(400)
                .send({ error: 'Provide a valid "doi" or "url" to resolve.' });
        }

        try {
            const candidate = await discovery.resolveInput(parsed.data);
            if (!candidate) {
                return reply.code(404).send({ error: 'Could not resolve the provided DOI or URL.' });
            }
            return { candidate };
        } catch (err) {
            return reply.code(400).send({
                error: err instanceof Error ? err.message : 'Failed to resolve target',
            });
        }
    });
}
