import { createReadStream, readFileSync, statSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { sanitizeSlug } from '../../schemas.js';
import type { LibraryService } from '../services/library-service.js';

export function registerFileRoutes(
    app: FastifyInstance,
    library: LibraryService,
): void {
    /**
     * Streams a paper PDF with full HTTP 206 Partial Content byte-range support & ETag caching.
     */
    app.get<{ Params: { id: string } }>(
        '/api/papers/:id/pdf',
        async (request, reply) => {
            const paperId = decodeURIComponent(request.params.id);
            const resolved = library.resolveArtifactFile(paperId, 'pdf');
            if (!resolved) {
                return reply.code(404).send({ error: `PDF not found for paper: ${paperId}` });
            }

            const stat = statSync(resolved.absPath);
            const totalSize = stat.size;
            const etag = resolved.sha256 ? `"${resolved.sha256}"` : `"${stat.size}-${stat.mtimeMs}"`;

            if (request.headers['if-none-match'] === etag) {
                return reply.code(304).send();
            }

            const q = request.query as Record<string, unknown>;
            const asDownload = q.download === '1' || q.download === 'true';
            const filename = `${sanitizeSlug(paperId)}.pdf`;
            const disposition = asDownload
                ? `attachment; filename="${filename}"`
                : `inline; filename="${filename}"`;

            reply
                .header('Content-Type', 'application/pdf')
                .header('Accept-Ranges', 'bytes')
                .header('ETag', etag)
                .header('Cache-Control', 'private, max-age=86400')
                .header('Content-Disposition', disposition);

            const rangeHeader = request.headers.range;
            if (rangeHeader && rangeHeader.startsWith('bytes=')) {
                const [rawStart, rawEnd] = rangeHeader.replace(/^bytes=/, '').split('-', 2);
                const start = rawStart ? Number.parseInt(rawStart, 10) : 0;
                const end = rawEnd ? Number.parseInt(rawEnd, 10) : totalSize - 1;

                if (
                    !Number.isFinite(start) ||
                    !Number.isFinite(end) ||
                    start < 0 ||
                    end >= totalSize ||
                    start > end
                ) {
                    return reply
                        .code(416)
                        .header('Content-Range', `bytes */${totalSize}`)
                        .send({ error: 'Requested range not satisfiable' });
                }

                const chunkSize = end - start + 1;
                reply
                    .code(206)
                    .header('Content-Range', `bytes ${start}-${end}/${totalSize}`)
                    .header('Content-Length', String(chunkSize));

                return reply.send(createReadStream(resolved.absPath, { start, end }));
            }

            reply.header('Content-Length', String(totalSize));
            return reply.send(createReadStream(resolved.absPath));
        },
    );

    app.get<{ Params: { id: string } }>(
        '/api/papers/:id/text',
        async (request, reply) => {
            const paperId = decodeURIComponent(request.params.id);
            const resolved = library.resolveArtifactFile(paperId, 'text');
            if (!resolved) {
                return reply.code(404).send({ error: `Extracted text not found for paper: ${paperId}` });
            }
            const content = readFileSync(resolved.absPath, 'utf8');
            return reply
                .header('Content-Type', 'text/plain; charset=utf-8')
                .send(content);
        },
    );

    app.get<{ Params: { id: string } }>(
        '/api/papers/:id/markdown',
        async (request, reply) => {
            const paperId = decodeURIComponent(request.params.id);
            const resolved = library.resolveArtifactFile(paperId, 'markdown');
            if (!resolved) {
                return reply.code(404).send({ error: `Markdown fulltext not found for paper: ${paperId}` });
            }
            const content = readFileSync(resolved.absPath, 'utf8');
            return reply
                .header('Content-Type', 'text/markdown; charset=utf-8')
                .send(content);
        },
    );

    app.get('/api/export/bibtex', async (request, reply) => {
        const q = request.query as Record<string, unknown>;
        const ids =
            typeof q.ids === 'string'
                ? q.ids
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean)
                : undefined;
        const discipline = typeof q.discipline === 'string' ? q.discipline : undefined;
        const { bibtex } = library.exportEntries({ ids, discipline });

        return reply
            .header('Content-Type', 'application/x-bibtex; charset=utf-8')
            .header('Content-Disposition', 'attachment; filename="human-hub-library.bib"')
            .send(bibtex);
    });

    app.get('/api/export/csl-json', async (request, reply) => {
        const q = request.query as Record<string, unknown>;
        const ids =
            typeof q.ids === 'string'
                ? q.ids
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean)
                : undefined;
        const discipline = typeof q.discipline === 'string' ? q.discipline : undefined;
        const { cslJson } = library.exportEntries({ ids, discipline });

        return reply
            .header('Content-Type', 'application/json; charset=utf-8')
            .header('Content-Disposition', 'attachment; filename="human-hub-library.csl.json"')
            .send(cslJson);
    });
}
