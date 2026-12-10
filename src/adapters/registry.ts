import { extractCanonicalHost } from '../auth/proxy-url.js';
import { BrillDeGruyterAdapter } from './brill-degruyter.js';
import { CambridgeCoreAdapter } from './cambridge.js';
import { GenericAcademicAdapter } from './generic.js';
import { JstorAdapter } from './jstor.js';
import { ProjectMuseAdapter } from './muse.js';
import { OxfordAcademicAdapter } from './oxford.js';
import { PdcNetAdapter } from './pdcnet.js';
import { ProQuestAdapter } from './proquest.js';
import { ScienceDirectAdapter } from './sciencedirect.js';
import type { SiteAdapter } from './types.js';
import { YaleEhrafAdapter } from './yale.js';

export class AdapterRegistry {
    private readonly adapters: SiteAdapter[];
    private readonly fallback: SiteAdapter;

    constructor(adapters?: SiteAdapter[], fallback: SiteAdapter = new GenericAcademicAdapter()) {
        this.adapters = adapters ?? [
            new CambridgeCoreAdapter(),
            new OxfordAcademicAdapter(),
            new ProjectMuseAdapter(),
            new JstorAdapter(),
            new BrillDeGruyterAdapter(),
            new ScienceDirectAdapter(),
            new ProQuestAdapter(),
            new YaleEhrafAdapter(),
            new PdcNetAdapter(),
        ];
        this.fallback = fallback;
    }

    /**
     * Resolves the best SiteAdapter for a URL, automatically unwrapping CUHK Easy Access
     * proxy hostnames before domain matching.
     */
    public resolve(urlInput: string | URL): SiteAdapter {
        const canonicalHost = extractCanonicalHost(urlInput);
        for (const adapter of this.adapters) {
            if (adapter.canHandle(canonicalHost)) {
                return adapter;
            }
        }
        return this.fallback;
    }

    public getById(id: string): SiteAdapter | undefined {
        if (id === this.fallback.id) return this.fallback;
        return this.adapters.find((a) => a.id === id);
    }

    public listAdapters(): SiteAdapter[] {
        return [...this.adapters, this.fallback];
    }
}

export const defaultAdapterRegistry = new AdapterRegistry();
