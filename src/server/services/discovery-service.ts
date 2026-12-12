import { extractCanonicalHost, isOpenRepositoryHost } from '../../auth/proxy-url.js';
import type { AppConfig } from '../../config.js';
import { resolveDoiViaCrossref } from '../../discovery/crossref.js';
import {
    getDefaultOpenSourcesForDiscipline,
    OPEN_DATABASE_PRESETS,
    resolveOpenDoi,
    searchOpenDatabases,
} from '../../discovery/open-databases.js';
import { PUBLISHER_PRESETS, searchOpenAlex } from '../../discovery/openalex.js';
import { lookupUnpaywall } from '../../discovery/unpaywall.js';
import {
    buildPaperId,
    normalizeDoi,
    SearchQuerySchema,
    type Discipline,
    type PaperMetadata,
    type SearchSort,
} from '../../schemas.js';
import type { AuthStatusService } from './auth-status.js';
import type { LibraryService } from './library-service.js';

export interface RemotePaperCandidate {
    paper: PaperMetadata;
    localStatus: 'downloaded_pdf' | 'downloaded_html' | 'metadata_only' | 'not_downloaded';
    accessStrategy: 'open_access' | 'cuhk_institutional' | 'needs_unpaywall_check';
    canDownloadNow: boolean;
    blockedReason?: 'cuhk_session_expired' | 'cuhk_not_configured';
}

export interface DiscoverParams {
    query: string;
    mode: 'all' | 'open';
    publishers?: string[];
    sources?: string[];
    disciplines?: Discipline[];
    author?: string;
    sort?: SearchSort;
    yearFrom?: number;
    yearTo?: number;
    oaOnly?: boolean;
    limit?: number;
}

export interface DiscoverResponseDTO {
    mode: 'all' | 'open';
    query: string;
    provider: string;
    candidates: RemotePaperCandidate[];
    sourceCounts?: Record<string, number>;
    warnings: string[];
    notices: string[];
}

export interface DiscoveryServiceDeps {
    searchOpenAlexFn?: typeof searchOpenAlex;
    searchOpenDatabasesFn?: typeof searchOpenDatabases;
    resolveOpenDoiFn?: typeof resolveOpenDoi;
    resolveDoiCrossrefFn?: typeof resolveDoiViaCrossref;
    lookupUnpaywallFn?: typeof lookupUnpaywall;
}

export class DiscoveryService {
    private readonly config: AppConfig;
    private readonly library: LibraryService;
    private readonly authStatus: AuthStatusService;
    private readonly searchOpenAlexFn: typeof searchOpenAlex;
    private readonly searchOpenDatabasesFn: typeof searchOpenDatabases;
    private readonly resolveOpenDoiFn: typeof resolveOpenDoi;
    private readonly resolveDoiCrossrefFn: typeof resolveDoiViaCrossref;
    private readonly lookupUnpaywallFn: typeof lookupUnpaywall;

    constructor(
        config: AppConfig,
        library: LibraryService,
        authStatus: AuthStatusService,
        deps?: DiscoveryServiceDeps,
    ) {
        this.config = config;
        this.library = library;
        this.authStatus = authStatus;
        this.searchOpenAlexFn = deps?.searchOpenAlexFn ?? searchOpenAlex;
        this.searchOpenDatabasesFn = deps?.searchOpenDatabasesFn ?? searchOpenDatabases;
        this.resolveOpenDoiFn = deps?.resolveOpenDoiFn ?? resolveOpenDoi;
        this.resolveDoiCrossrefFn = deps?.resolveDoiCrossrefFn ?? resolveDoiViaCrossref;
        this.lookupUnpaywallFn = deps?.lookupUnpaywallFn ?? lookupUnpaywall;
    }

    public getPresets() {
        const seenOpenAlex = new Set<string>();
        const publishers: Array<{ id: string; label: string }> = [];
        for (const [id, preset] of Object.entries(PUBLISHER_PRESETS)) {
            const key = preset.openalexIds.join(',');
            if (seenOpenAlex.has(key)) continue;
            seenOpenAlex.add(key);
            publishers.push({ id, label: preset.label });
        }

        const openSources = Object.entries(OPEN_DATABASE_PRESETS)
            .filter(([id]) => id !== 'philarchive')
            .map(([id, preset]) => ({
                id,
                name: preset.name,
                disciplineFocus: preset.disciplineFocus,
                description: preset.description,
                homepage: preset.homepage,
            }));

        return {
            publishers,
            openSources,
            defaultOpenSourcesByDiscipline: {
                philosophy: getDefaultOpenSourcesForDiscipline('philosophy'),
                archaeology: getDefaultOpenSourcesForDiscipline('archaeology'),
                history: getDefaultOpenSourcesForDiscipline('history'),
                humanities: getDefaultOpenSourcesForDiscipline('humanities'),
            },
        };
    }

    public annotateCandidate(paper: PaperMetadata): RemotePaperCandidate {
        const localStatus = this.library.getLocalStatus(paper.id);
        const authSnap = this.authStatus.getSnapshot();

        let isOpenHost = false;
        try {
            const host = extractCanonicalHost(paper.canonicalUrl);
            isOpenHost = isOpenRepositoryHost(host);
        } catch {
            isOpenHost = false;
        }

        const isOa = Boolean(paper.oaPdfUrl) || isOpenHost;
        const accessStrategy: RemotePaperCandidate['accessStrategy'] = isOa
            ? 'open_access'
            : 'cuhk_institutional';

        let canDownloadNow = true;
        let blockedReason: RemotePaperCandidate['blockedReason'];

        if (localStatus === 'downloaded_pdf') {
            canDownloadNow = true;
        } else if (accessStrategy === 'open_access') {
            canDownloadNow = true;
        } else {
            if (authSnap.ok || (authSnap.authStateExists && authSnap.status === 'unchecked')) {
                canDownloadNow = true;
            } else if (!authSnap.authStateExists) {
                canDownloadNow = false;
                blockedReason = 'cuhk_not_configured';
            } else {
                canDownloadNow = false;
                blockedReason = 'cuhk_session_expired';
            }
        }

        return {
            paper,
            localStatus,
            accessStrategy,
            canDownloadNow,
            blockedReason,
        };
    }

    public async search(params: DiscoverParams): Promise<DiscoverResponseDTO> {
        const limit = Math.min(Math.max(1, params.limit ?? 20), 50);
        const disciplines: Discipline[] =
            params.disciplines && params.disciplines.length > 0
                ? params.disciplines
                : ['humanities'];
        const trimmedQuery = params.query.trim();

        if (params.mode === 'open') {
            const res = await this.searchOpenDatabasesFn({
                query: trimmedQuery,
                author: params.author,
                sources: params.sources && params.sources.length > 0 ? params.sources : undefined,
                discipline: disciplines[0] ?? 'humanities',
                yearFrom: params.yearFrom,
                yearTo: params.yearTo,
                limit,
                enrichUnpaywall: true,
                contactEmail: this.config.contactEmail,
                coreApiKey: this.config.coreApiKey,
                openalexApiKey: this.config.openalexApiKey,
            });

            const sortedPapers = [...res.papers];
            if (params.sort === 'citations') {
                sortedPapers.sort((a, b) => (b.citationCount ?? 0) - (a.citationCount ?? 0));
            }

            return {
                mode: 'open',
                query: trimmedQuery,
                provider: 'open_databases',
                candidates: sortedPapers.map((p) => this.annotateCandidate(p)),
                sourceCounts: res.sourceCounts,
                warnings: res.warnings,
                notices: [],
            };
        }

        const notices: string[] = [];
        const searchQuery = SearchQuerySchema.parse({
            discipline: disciplines[0] ?? 'humanities',
            disciplines: params.disciplines && params.disciplines.length > 0 ? params.disciplines : undefined,
            publishers:
                params.publishers && params.publishers.length > 0 ? params.publishers : undefined,
            author: params.author?.trim() || undefined,
            terms: trimmedQuery ? [trimmedQuery] : [],
            sort: params.sort ?? 'relevance',
            yearFrom: params.yearFrom,
            yearTo: params.yearTo,
            openAccessOnly: params.oaOnly ?? false,
            maxResults: limit,
        });

        const papers = await this.searchOpenAlexFn(searchQuery, {
            contactEmail: this.config.contactEmail,
            apiKey: this.config.openalexApiKey,
            onNotice: (msg) => notices.push(msg),
        });

        const usedCrossrefFallback = papers.some((p) => p.sourceDatabase === 'crossref');

        return {
            mode: 'all',
            query: trimmedQuery,
            provider: usedCrossrefFallback ? 'crossref_fallback' : 'openalex',
            candidates: papers.map((p) => this.annotateCandidate(p)),
            warnings: [],
            notices,
        };
    }

    public async resolveInput(input: {
        doi?: string;
        url?: string;
        discipline?: Discipline;
    }): Promise<RemotePaperCandidate | null> {
        const discipline = input.discipline ?? 'humanities';
        const doi = normalizeDoi(input.doi ?? input.url);

        if (doi) {
            const openResolved = await this.resolveOpenDoiFn(doi, {
                discipline,
                contactEmail: this.config.contactEmail,
            });
            if (openResolved) {
                return this.annotateCandidate(openResolved);
            }

            const crossref = await this.resolveDoiCrossrefFn(doi, {
                contactEmail: this.config.contactEmail,
            });
            const upw = await this.lookupUnpaywallFn(doi, {
                contactEmail: this.config.contactEmail,
            });

            if (crossref) {
                const enriched: PaperMetadata = {
                    ...crossref,
                    discipline,
                    oaPdfUrl: upw?.oaPdfUrl ?? crossref.oaPdfUrl,
                    pdfUrl: crossref.pdfUrl ?? upw?.oaPdfUrl,
                };
                return this.annotateCandidate(enriched);
            }

            const fallbackUrl = upw?.oaLandingUrl ?? `https://doi.org/${doi}`;
            const minimal: PaperMetadata = {
                id: buildPaperId(doi, fallbackUrl),
                doi,
                title: `DOI ${doi}`,
                authors: [],
                discipline,
                canonicalUrl: fallbackUrl,
                sourceDatabase: 'doi-direct',
                oaPdfUrl: upw?.oaPdfUrl,
                pdfUrl: upw?.oaPdfUrl,
                keywords: [],
                referencedDois: [],
                scrapedAt: new Date().toISOString(),
            };
            return this.annotateCandidate(minimal);
        }

        if (input.url) {
            const url = new URL(input.url).toString();
            const minimal: PaperMetadata = {
                id: buildPaperId(undefined, url),
                title: url,
                authors: [],
                discipline,
                canonicalUrl: url,
                sourceDatabase: 'url-direct',
                keywords: [],
                referencedDois: [],
                scrapedAt: new Date().toISOString(),
            };
            return this.annotateCandidate(minimal);
        }

        return null;
    }
}
