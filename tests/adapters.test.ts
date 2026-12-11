import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as cheerio from 'cheerio';
import { parseCuhkLibGuideHtml } from '../src/adapters/cuhk-libguides.js';
import { AdapterRegistry } from '../src/adapters/registry.js';

describe('AdapterRegistry & offline HTML adapter extraction', () => {
    const registry = new AdapterRegistry();

    it('resolves publisher adapters across both canonical and CUHK EZproxy URLs', () => {
        assert.equal(
            registry.resolve('https://www-cambridge-org.easyaccess1.lib.cuhk.edu.hk/core/article/1')
                .id,
            'cambridge',
        );
        assert.equal(
            registry.resolve('https://ehrafarchaeology-yale-edu.easyaccess1.lib.cuhk.edu.hk/').id,
            'yale',
        );
        assert.equal(
            registry.resolve(
                'https://www-pdcnet-org.easyaccess1.lib.cuhk.edu.hk/PDC_Viewentries-ng/index.jsp',
            ).id,
            'pdcnet',
        );
        assert.equal(
            registry.resolve(
                'https://www.proquest.com/philosophersindex/index?accountid=10371',
            ).id,
            'proquest',
        );
        assert.equal(registry.resolve('https://academic.oup.com/past/article/1').id, 'oxford');
        assert.equal(registry.resolve('https://muse.jhu.edu/article/999').id, 'muse');
        assert.equal(registry.resolve('https://www.jstor.org/stable/12345').id, 'jstor');
        assert.equal(
            registry.resolve('https://www.sciencedirect.com/science/article/pii/S030544032400001X')
                .id,
            'sciencedirect',
        );
        assert.equal(registry.resolve('https://brill.com/view/journals/ane/1/1/article.xml').id, 'brill-degruyter');
        assert.equal(registry.resolve('https://some-open-journal.org/paper/42').id, 'generic');
    });

    it('extracts Highwire citation_* metadata and PDF targets via CambridgeCoreAdapter', async () => {
        const html = `
        <!doctype html>
        <html>
          <head>
            <meta name="citation_title" content="Pre-Pottery Neolithic Enclosures in Upper Mesopotamia" />
            <meta name="citation_author" content="Jane Doe" />
            <meta name="citation_author" content="John Smith" />
            <meta name="citation_doi" content="10.1017/S0003598X24000999" />
            <meta name="citation_publication_date" content="2024/06/15" />
            <meta name="citation_journal_title" content="Antiquity" />
            <meta name="citation_volume" content="98" />
            <meta name="citation_issue" content="399" />
            <meta name="citation_firstpage" content="501" />
            <meta name="citation_lastpage" content="520" />
            <meta name="citation_pdf_url" content="/core/services/aop-cambridge-core/content/view/ABC.pdf" />
          </head>
          <body>
            <div class="article-body">
              <h2>Introduction</h2>
              <p>Excavations at Karahantepe reveal monumental subterranean chambers.</p>
            </div>
          </body>
        </html>`;

        const url = 'https://www-cambridge-org.easyaccess1.lib.cuhk.edu.hk/core/journals/antiquity/article/abc';
        const canonicalUrl = 'https://www.cambridge.org/core/journals/antiquity/article/abc';
        const adapter = registry.resolve(url);
        const ctx = { url, canonicalUrl, html, $: cheerio.load(html) };

        const meta = await adapter.extractMetadata(ctx);
        assert.equal(meta.title, 'Pre-Pottery Neolithic Enclosures in Upper Mesopotamia');
        assert.equal(meta.doi, '10.1017/s0003598x24000999');
        assert.equal(meta.year, 2024);
        assert.equal(meta.venue, 'Antiquity');
        assert.equal(meta.pages, '501-520');
        assert.equal(meta.authors?.length, 2);

        const targets = await adapter.findFullTextTargets(ctx);
        assert.equal(
            targets.pdfUrl,
            'https://www-cambridge-org.easyaccess1.lib.cuhk.edu.hk/core/services/aop-cambridge-core/content/view/ABC.pdf',
        );
    });

    it('parses CUHK LibGuides A-Z and subject guide HTML with proxy unwrapping and skips nested icon links', () => {
        const html = `
        <html>
          <body>
            <h1 id="s-lg-guide-name">Western History &amp; Civilization</h1>
            <div class="s-lg-az-result">
              <div class="s-lg-az-result-title">
                <a href="https://ehrafarchaeology-yale-edu.easyaccess1.lib.cuhk.edu.hk/">eHRAF Archaeology</a>
              </div>
              <div class="s-lg-az-result-description">Cross-cultural archaeological traditions database.</div>
            </div>
            <ul class="s-lg-link-list">
              <li>
                <a href="https://www-pdcnet-org.easyaccess1.lib.cuhk.edu.hk/PDC_Viewentries-ng/index.jsp">Philosophy Online</a>
                <div class="s-lg-icons">
                  <ul>
                    <li><a href="https://login.easyaccess1.lib.cuhk.edu.hk/limited/license/_pdc.pdf">License Agreement</a></li>
                  </ul>
                </div>
                <div class="s-lg-database-desc">Philosophy journals and reference works.</div>
              </li>
            </ul>
          </body>
        </html>`;

        const dbs = parseCuhkLibGuideHtml(html, 'https://libguides.lib.cuhk.edu.hk/west_his_civil');
        assert.equal(dbs.length, 2);
        assert.equal(dbs[0]?.name, 'eHRAF Archaeology');
        assert.equal(dbs[0]?.isProxied, true);
        assert.equal(dbs[0]?.canonicalUrl, 'https://ehrafarchaeology.yale.edu/');
        assert.equal(dbs[1]?.name, 'Philosophy Online');
        assert.equal(dbs[1]?.canonicalUrl, 'https://www.pdcnet.org/PDC_Viewentries-ng/index.jsp');
    });
});
