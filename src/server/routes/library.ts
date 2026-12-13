import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DisciplineSchema } from '../../schemas.js';
import type { LibraryService } from '../services/library-service.js';

function parseBoolParam(raw: unknown, fallback: boolean): boolean {
    if (typeof raw !== 'string') return fallback;
    const norm = raw.trim().toLowerCase();
    if (['true', '1', 'yes'].includes(norm)) return true;
    if (['false', '0', 'no'].includes(norm)) return false;
    return fallback;
}

function parseIntParam(raw: unknown): number | undefined {
    if (typeof raw !== 'string' || !raw.trim()) return undefined;
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) ? n : undefined;
}

function splitCsvParam(raw: unknown): string[] {
    if (typeof raw !== 'string' || !raw.trim()) return [];
    return raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
}

const PatchPaperBodySchema = z.object({
    discipline: DisciplineSchema.optional(),
    keywords: z.array(z.string().trim().min(1)).optional(),
    title: z.string().trim().min(1).optional(),
    publisher: z.string().trim().optional(),
    venue: z.string().trim().optional(),
    year: z.number().int().min(1000).max(2100).optional(),
    abstract: z.string().trim().optional(),
});

export function registerLibraryRoutes(
    app: FastifyInstance,
    library: LibraryService,
): void {
    app.get('/api/library', async (request) => {
        const q = request.query as Record<string, unknown>;
        const format =
            q.format === 'pdf' || q.format === 'html' ? q.format : undefined;
        const sort =
            q.sort === 'recent' ||
            q.sort === 'year_desc' ||
            q.sort === 'year_asc' ||
            q.sort === 'citations_desc' ||
            q.sort === 'title_asc'
                ? q.sort
                : 'recent';

        const disciplines = splitCsvParam(q.disciplines ?? q.discipline);
        const publishers = splitCsvParam(q.publishers ?? q.publisher);

        return library.listPapers({
            query: typeof q.q === 'string' && q.q.trim() ? q.q.trim() : undefined,
            disciplines: disciplines.length > 0 ? disciplines : undefined,
            publishers: publishers.length > 0 ? publishers : undefined,
            author: typeof q.author === 'string' && q.author.trim() ? q.author.trim() : undefined,
            keywords: splitCsvParam(q.keywords),
            yearFrom: parseIntParam(q.yearFrom),
            yearTo: parseIntParam(q.yearTo),
            format,
            downloadedOnly: parseBoolParam(q.downloadedOnly, true),
            uploadedOnly: parseBoolParam(q.uploadedOnly, false),
            sort,
            page: parseIntParam(q.page) ?? 1,
            pageSize: parseIntParam(q.pageSize) ?? 50,
        });
    });

    app.get('/api/library/search', async (request) => {
        const q = request.query as Record<string, unknown>;
        const format =
            q.format === 'pdf' || q.format === 'html' ? q.format : undefined;

        const items = library.searchPapers({
            query: typeof q.q === 'string' ? q.q : undefined,
            keywords: splitCsvParam(q.keywords),
            subjects: splitCsvParam(q.subjects ?? q.disciplines ?? q.discipline),
            publishers: splitCsvParam(q.publishers ?? q.publisher),
            author: typeof q.author === 'string' ? q.author : undefined,
            yearFrom: parseIntParam(q.yearFrom),
            yearTo: parseIntParam(q.yearTo),
            downloadedOnly: parseBoolParam(q.downloadedOnly, true),
            uploadedOnly: parseBoolParam(q.uploadedOnly, false),
            format,
            includeFullText: parseBoolParam(q.includeFullText, true),
            matchAny: parseBoolParam(q.matchAny, false),
            limit: parseIntParam(q.limit) ?? 40,
        });

        return {
            query: typeof q.q === 'string' ? q.q : '',
            total: items.length,
            items,
        };
    });

    app.get('/api/library/summary', async (request) => {
        const q = request.query as Record<string, unknown>;
        const downloadedOnly = parseBoolParam(q.downloadedOnly, true);
        return library.getSummary(downloadedOnly);
    });

    app.get<{ Params: { id: string } }>('/api/papers/:id', async (request, reply) => {
        const paperId = decodeURIComponent(request.params.id);
        const detail = library.getPaperDetail(paperId);
        if (!detail) {
            return reply.code(404).send({ error: `Paper not found: ${paperId}` });
        }
        return detail;
    });

    app.patch<{ Params: { id: string } }>('/api/papers/:id', async (request, reply) => {
        const paperId = decodeURIComponent(request.params.id);
        const parsed = PatchPaperBodySchema.safeParse(request.body);
        if (!parsed.success) {
            return reply.code(400).send({
                error: 'Invalid update payload',
                details: parsed.error.flatten(),
            });
        }
        const updated = library.updatePaper(paperId, parsed.data);
        if (!updated) {
            return reply.code(404).send({ error: `Paper not found: ${paperId}` });
        }
        return updated;
    });

    app.post<{ Params: { id: string } }>(
        '/api/papers/:id/extract',
        async (request, reply) => {
            const paperId = decodeURIComponent(request.params.id);
            const updated = await library.extractPaperText(paperId);
            if (!updated) {
                return reply.code(404).send({ error: `PDF artifact not found for: ${paperId}` });
            }
            return updated;
        },
    );

    app.delete<{ Params: { id: string } }>('/api/papers/:id', async (request, reply) => {
        const q = request.query as Record<string, unknown>;
        if (!parseBoolParam(q.confirm, false)) {
            return reply
                .code(400)
                .send({ error: 'Deletion requires ?confirm=true query parameter.' });
        }
        const paperId = decodeURIComponent(request.params.id);
        const deleted = library.deletePaper(paperId);
        if (!deleted) {
            return reply.code(404).send({ error: `Paper not found: ${paperId}` });
        }
        return { deleted: true, id: paperId };
    });
}
