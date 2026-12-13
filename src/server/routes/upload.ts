import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { extractPdfTextFromBuffer } from '../../extractors/pdf-text.js';
import { AuthorSchema, DisciplineSchema, normalizeDoi } from '../../schemas.js';
import type { DiscoveryService } from '../services/discovery-service.js';
import type { LibraryService } from '../services/library-service.js';

const UploadPaperMetadataSchema = z.object({
    title: z.string().trim().min(1).max(600),
    authors: z.array(AuthorSchema).default([]),
    year: z.number().int().min(1000).max(2100).optional(),
    discipline: DisciplineSchema.default('humanities'),
    publisher: z.string().trim().max(300).optional(),
    venue: z.string().trim().max(300).optional(),
    volume: z.string().trim().max(40).optional(),
    issue: z.string().trim().max(40).optional(),
    pages: z.string().trim().max(60).optional(),
    doi: z.string().trim().optional(),
    canonicalUrl: z.string().url().optional(),
    abstract: z.string().trim().max(20_000).optional(),
    keywords: z.array(z.string().trim().min(1)).default([]),
    overwriteDuplicate: z.boolean().default(false),
});

/**
 * Verifies a buffer contains a valid PDF header (`%PDF-`) within its leading 1 KiB
 * and is not an HTML error/paywall document disguised with a `.pdf` filename.
 */
export function verifyUploadedPdfBuffer(buf: Buffer): { ok: boolean; reason?: string } {
    if (!buf || buf.byteLength < 8) {
        return { ok: false, reason: 'Uploaded file is empty or too small to be a PDF.' };
    }
    const head = buf.subarray(0, Math.min(buf.byteLength, 1024)).toString('latin1');
    const trimmedHead = head.trimStart().toLowerCase();
    if (trimmedHead.startsWith('<!doctype html') || trimmedHead.startsWith('<html')) {
        return { ok: false, reason: 'Uploaded file appears to be HTML, not a PDF.' };
    }
    if (!head.includes('%PDF-')) {
        return { ok: false, reason: 'Invalid PDF header (%PDF- magic bytes missing).' };
    }
    return { ok: true };
}

/**
 * Extracts a likely DOI from the leading text of a PDF article (title page / header / footer).
 */
export function extractDoiFromPdfText(text: string): string | undefined {
    const sample = text.slice(0, 6000);
    const match = sample.match(/\b(10\.\d{4,9}\/[^\s"'<>)\]]+)/i);
    if (!match?.[1]) return undefined;
    return normalizeDoi(match[1]);
}

function cleanFilenameToTitle(filename: string | undefined): string {
    if (!filename) return 'Untitled Research Paper';
    const base = filename
        .replace(/\.pdf$/i, '')
        .replace(/[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return base.length > 0 ? base : 'Untitled Research Paper';
}

function inferYearFromText(text: string): number | undefined {
    const sample = text.slice(0, 2500);
    const matches = sample.match(/\b(19\d{2}|20[0-3]\d)\b/g);
    if (!matches || matches.length === 0) return undefined;
    const year = Number.parseInt(matches[0]!, 10);
    return year >= 1900 && year <= new Date().getFullYear() + 1 ? year : undefined;
}

export function registerUploadRoutes(
    app: FastifyInstance,
    deps: {
        library: LibraryService;
        discovery: DiscoveryService;
        maxUploadBytes: number;
    },
): void {
    /**
     * Inspects an uploaded PDF without saving it:
     * - Validates `%PDF-` magic bytes
     * - Checks SHA-256 duplicate status in SQLite
     * - Extracts page count & leading text via `unpdf`
     * - Detects DOI and auto-fetches bibliographic metadata via Crossref/OpenAlex if found
     */
    app.post('/api/papers/upload/inspect', async (request, reply) => {
        if (!request.isMultipart()) {
            return reply
                .code(400)
                .send({ error: 'Expected multipart/form-data containing a PDF file.' });
        }

        const filePart = await request.file({
            limits: { fileSize: deps.maxUploadBytes, files: 1 },
        });
        if (!filePart) {
            return reply.code(400).send({ error: 'Missing uploaded PDF file field.' });
        }

        const pdfBuffer = await filePart.toBuffer();
        const check = verifyUploadedPdfBuffer(pdfBuffer);
        if (!check.ok) {
            return reply.code(400).send({ error: check.reason });
        }

        const sha256 = createHash('sha256').update(pdfBuffer).digest('hex');
        const duplicate = deps.library.findBySha256(sha256);

        let extractedText = '';
        let pageCount: number | undefined;
        let needsOcr = false;
        try {
            const res = await extractPdfTextFromBuffer(pdfBuffer);
            extractedText = res.text;
            pageCount = res.pageCount;
            needsOcr = res.needsOcr;
        } catch {
            needsOcr = true;
        }

        const detectedDoi = extractDoiFromPdfText(extractedText);
        let suggested: Record<string, unknown> = {
            title: cleanFilenameToTitle(filePart.filename),
            authors: [],
            year: inferYearFromText(extractedText),
            discipline: 'humanities',
            keywords: [],
        };

        if (detectedDoi) {
            try {
                const resolved = await deps.discovery.resolveInput({ doi: detectedDoi });
                if (resolved?.paper) {
                    const p = resolved.paper;
                    suggested = {
                        title: p.title,
                        authors: p.authors,
                        year: p.year,
                        venue: p.venue,
                        publisher: p.publisher,
                        volume: p.volume,
                        issue: p.issue,
                        pages: p.pages,
                        doi: p.doi ?? detectedDoi,
                        canonicalUrl: p.canonicalUrl,
                        discipline: p.discipline ?? 'humanities',
                        abstract: p.abstract,
                        keywords: p.keywords,
                    };
                }
            } catch {
                suggested.doi = detectedDoi;
            }
        }

        return {
            sha256,
            byteSize: pdfBuffer.byteLength,
            pageCount,
            needsOcr,
            duplicateOf: duplicate,
            detectedDoi: detectedDoi ?? null,
            suggested,
        };
    });

    /**
     * Commits a user-uploaded PDF and structured metadata to storage + SQLite + FTS5.
     */
    app.post('/api/papers/upload', async (request, reply) => {
        if (!request.isMultipart()) {
            return reply
                .code(400)
                .send({ error: 'Expected multipart/form-data with "file" and "metadata" parts.' });
        }

        let pdfBuffer: Buffer | null = null;
        let filename: string | undefined;
        let rawMetadata: string | undefined;

        try {
            const parts = request.parts({
                limits: { fileSize: deps.maxUploadBytes, files: 1, fields: 15 },
            });
            for await (const part of parts) {
                if (part.type === 'file') {
                    filename = part.filename;
                    pdfBuffer = await part.toBuffer();
                } else if (part.fieldname === 'metadata') {
                    rawMetadata = String(part.value ?? '');
                }
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Upload stream error';
            const status = msg.toLowerCase().includes('file too large') ? 413 : 400;
            return reply.code(status).send({ error: msg });
        }

        if (!pdfBuffer) {
            return reply.code(400).send({ error: 'Missing PDF file in multipart payload.' });
        }

        const check = verifyUploadedPdfBuffer(pdfBuffer);
        if (!check.ok) {
            return reply.code(400).send({ error: check.reason });
        }

        let parsedJson: unknown;
        try {
            parsedJson = rawMetadata ? JSON.parse(rawMetadata) : { title: cleanFilenameToTitle(filename) };
        } catch {
            return reply.code(400).send({ error: 'Invalid JSON in "metadata" field.' });
        }

        const validated = UploadPaperMetadataSchema.safeParse(parsedJson);
        if (!validated.success) {
            return reply.code(400).send({
                error: 'Invalid paper metadata payload.',
                details: validated.error.flatten(),
            });
        }

        try {
            const saved = await deps.library.saveUploadedPaper({
                pdfBuffer,
                ...validated.data,
            });
            return reply.code(201).send(saved);
        } catch (err) {
            const e = err as Error & { statusCode?: number; existingPaperId?: string };
            if (e.statusCode === 409) {
                return reply.code(409).send({
                    error: e.message,
                    existingPaperId: e.existingPaperId,
                });
            }
            return reply.code(500).send({
                error: e.message || 'Failed to save uploaded paper.',
            });
        }
    });
}
