import { z } from 'zod';
import { normalizeDoi } from '../schemas.js';

const UnpaywallResponseSchema = z.object({
    doi: z.string(),
    is_oa: z.boolean().default(false),
    best_oa_location: z
        .object({
            url_for_pdf: z.string().url().nullable().optional(),
            url_for_landing_page: z.string().url().nullable().optional(),
            license: z.string().nullable().optional(),
        })
        .nullable()
        .optional(),
});

export interface UnpaywallResult {
    doi: string;
    isOa: boolean;
    oaPdfUrl?: string;
    oaLandingUrl?: string;
    license?: string;
}

export interface UnpaywallClientOptions {
    contactEmail: string;
    fetchImpl?: typeof fetch;
}

/**
 * Looks up legal Open Access PDF URLs for a DOI via the Unpaywall API.
 */
export async function lookupUnpaywall(
    rawDoi: string,
    options: UnpaywallClientOptions,
): Promise<UnpaywallResult | null> {
    const doi = normalizeDoi(rawDoi);
    if (!doi) return null;

    const fetchFn = options.fetchImpl ?? fetch;
    const url = `https://api.unpaywall.org/v2/${encodeURIComponent(doi)}?email=${encodeURIComponent(options.contactEmail)}`;

    const res = await fetchFn(url, {
        headers: { Accept: 'application/json' },
    });

    if (!res.ok) return null;

    const parsed = UnpaywallResponseSchema.safeParse(await res.json());
    if (!parsed.success) return null;

    return {
        doi,
        isOa: parsed.data.is_oa,
        oaPdfUrl: parsed.data.best_oa_location?.url_for_pdf ?? undefined,
        oaLandingUrl: parsed.data.best_oa_location?.url_for_landing_page ?? undefined,
        license: parsed.data.best_oa_location?.license ?? undefined,
    };
}
