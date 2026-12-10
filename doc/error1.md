momo1971@momo1971 human-hub-research-paper % pnpm start discover --query "Late Bronze Age Collapse Mediterranean" --discipline history --limit 5 --enrich-unpaywall --download-oa
$ tsx src/main.ts discover --query 'Late Bronze Age Collapse Mediterranean' --discipline history --limit 5 --enrich-unpaywall --download-oa
Searching OpenAlex [history]: Late Bronze Age Collapse Mediterranean (limit=5)...

Found 5 papers:

1. (2020) Evaluating the influence of climate on the Late Bronze Age collapse in the eastern Mediterranean
   ID: doi:10.5194/egusphere-egu2020-16474 | Venue: N/A | [Paywalled/No OA PDF]
   URL: https://doi.org/10.5194/egusphere-egu2020-16474
2. (2023) Getting closer to the Late Bronze Age collapse in the Aegean and eastern Mediterranean, c. 1200 BC
   ID: doi:10.15184/aqy.2023.187 | Venue: Antiquity | [OA PDF]
   URL: http://dx.doi.org/10.15184/aqy.2023.187
3. (2026) Holocene ocean-atmosphere coupling and Mediterranean sensitivity to Atlantic circulation: Lessons from the Late Bronze Age collapse
   ID: doi:10.1126/sciadv.aed5439 | Venue: Science Advances | [Paywalled/No OA PDF]
   URL: https://doi.org/10.1126/sciadv.aed5439
4. (2014) Post-collapse social trajectories: the late Bronze Age - early Iron Age interface in the Eastern Mediterranean
   ID: url:1c3f7cc95c893d4d | Venue: Minerva Access (University of Melbourne) | [Paywalled/No OA PDF]
   URL: http://hdl.handle.net/11343/41952
5. (2024) Getting closer to the Late Bronze Age Collapse in the Aegean and eastern Mediterranean, c. 1200 BC
   ID: doi:10.25405/ncl.34493715 | Venue: Newcastle University research repository | [Paywalled/No OA PDF]
   URL: https://figshare.com/articles/journal_contribution/Getting_closer_to_the_Late_Bronze_Age_Collapse_in_the_Aegean_and_eastern_Mediterranean_c_1200_BC/34493715

Saved 5 paper records to /Users/momo1971/workspace/human-hub-research-paper/data/catalog.jsonl

Downloading up to 1 Open Access PDFs (Tier 1 HTTP)...
Download summary: {
  processed: 1,
  pdfsDownloaded: 1,
  htmlSaved: 0,
  skippedExisting: 0,
  paywalled: 0,
  errors: 0,
  authExpired: false
}
momo1971@momo1971 human-hub-research-paper % pnpm run auth:login -- --publishers yale,pdcnet,proquest,sciencedirect
$ tsx src/main.ts auth login -- --publishers yale,pdcnet,proquest,sciencedirect

Error: Unexpected argument '--publishers'. This command does not take positional arguments
[ELIFECYCLE] Command failed with exit code 1.
momo1971@momo1971 human-hub-research-paper % pnpm run auth:login --publishers yale,pdcnet,proquest,sciencedirect 
$ tsx src/main.ts auth login --publishers yale,pdcnet,proquest,sciencedirect

=== CUHK Institutional Auth Bootstrap ===
Proxy entry URL : https://easyaccess1.lib.cuhk.edu.hk/login?url=https%3A%2F%2Fwww.cambridge.org%2Fcore
State output    : /Users/momo1971/workspace/human-hub-research-paper/auth/cuhk-state.json
1. Complete your CUHK ID login and 2FA approval in the opened Chromium window.
2. Optionally sign into any extra publisher tabs (e.g., ScienceDirect / ProQuest).
3. Return to this terminal and press ENTER once logged in to save the session.

Press ENTER after completing CUHK login & 2FA in Chromium... 

Saved 69 cookies to /Users/momo1971/workspace/human-hub-research-paper/auth/cuhk-state.json (permissions: 0600).
momo1971@momo1971 human-hub-research-paper % pnpm run auth:check
$ tsx src/main.ts auth check
CUHK Auth Check: {
  ok: true,
  finalUrl: 'https://www.cambridge.org/core',
  status: 'ok',
  reason: undefined
}
momo1971@momo1971 human-hub-research-paper % pnpm start crawl --from-catalog --auth-mode ezproxy --limit 5 --dry-run
$ tsx src/main.ts crawl --from-catalog --auth-mode ezproxy --limit 5 --dry-run

[dry-run] Planned 4 crawl target(s) (AUTH_MODE=ezproxy):

- doi:10.5194/egusphere-egu2020-16474 | adapter=generic | tier=tier3_playwright
  canonical: https://doi.org/10.5194/egusphere-egu2020-16474
  outbound : https://easyaccess1.lib.cuhk.edu.hk/login?url=https%3A%2F%2Fdoi.org%2F10.5194%2Fegusphere-egu2020-16474
- doi:10.1126/sciadv.aed5439 | adapter=generic | tier=tier3_playwright
  canonical: https://doi.org/10.1126/sciadv.aed5439
  outbound : https://easyaccess1.lib.cuhk.edu.hk/login?url=https%3A%2F%2Fdoi.org%2F10.1126%2Fsciadv.aed5439
- url:1c3f7cc95c893d4d | adapter=generic | tier=tier3_playwright
  canonical: http://hdl.handle.net/11343/41952
  outbound : https://easyaccess1.lib.cuhk.edu.hk/login?url=http%3A%2F%2Fhdl.handle.net%2F11343%2F41952
- doi:10.25405/ncl.34493715 | adapter=generic | tier=tier3_playwright
  canonical: https://figshare.com/articles/journal_contribution/Getting_closer_to_the_Late_Bronze_Age_Collapse_in_the_Aegean_and_eastern_Mediterranean_c_1200_BC/34493715
  outbound : https://easyaccess1.lib.cuhk.edu.hk/login?url=https%3A%2F%2Ffigshare.com%2Farticles%2Fjournal_contribution%2FGetting_closer_to_the_Late_Bronze_Age_Collapse_in_the_Aegean_and_eastern_Mediterranean_c_1200_BC%2F34493715
momo1971@momo1971 human-hub-research-paper % pnpm start crawl --from-catalog --auth-mode ezproxy --limit 5

$ tsx src/main.ts crawl --from-catalog --auth-mode ezproxy --limit 5
INFO  PlaywrightCrawler: Starting the crawler.
WARN  PlaywrightCrawler: Reclaiming failed request back to the list or queue. TypeError: Invalid URL
    at new URL (node:internal/url:818:25)
    at fromCuhkEasyAccessUrl (/Users/momo1971/workspace/human-hub-research-paper/src/auth/proxy-url.ts:75:20)
    at extractCanonicalHost (/Users/momo1971/workspace/human-hub-research-paper/src/auth/proxy-url.ts:110:23)
    at AdapterRegistry.resolve (/Users/momo1971/workspace/human-hub-research-paper/src/adapters/registry.ts:38:31)
    at PlaywrightCrawler.preNavigationHooks (/Users/momo1971/workspace/human-hub-research-paper/src/crawler/orchestrator.ts:321:42)
    at async wrap (/Users/momo1971/workspace/human-hub-research-paper/node_modules/.pnpm/@apify+timeout@1.1.0/node_modules/@apify/src/index.ts:105:27) {"id":"dE3PRwxIQce7JFm","url":"https://easyaccess1.lib.cuhk.edu.hk/login?url=https%3A%2F%2Fdoi.org%2F10.5194%2Fegusphere-egu2020-16474","retryCount":1}
WARN  PlaywrightCrawler: Reclaiming failed request back to the list or queue. TypeError: Invalid URL
    at new URL (node:internal/url:818:25)
    at fromCuhkEasyAccessUrl (/Users/momo1971/workspace/human-hub-research-paper/src/auth/proxy-url.ts:75:20)
    at extractCanonicalHost (/Users/momo1971/workspace/human-hub-research-paper/src/auth/proxy-url.ts:110:23)
    at AdapterRegistry.resolve (/Users/momo1971/workspace/human-hub-research-paper/src/adapters/registry.ts:38:31)
    at PlaywrightCrawler.preNavigationHooks (/Users/momo1971/workspace/human-hub-research-paper/src/crawler/orchestrator.ts:321:42)
    at runNextTicks (node:internal/process/task_queues:65:5)
    at process.processImmediate (node:internal/timers:453:9)
    at process.callbackTrampoline (node:internal/async_hooks:130:17) {"id":"33n7axXvtIh29A4","url":"https://easyaccess1.lib.cuhk.edu.hk/login?url=https%3A%2F%2Fdoi.org%2F10.1126%2Fsciadv.aed5439","retryCount":1}
WARN  PlaywrightCrawler: Reclaiming failed request back to the list or queue. TypeError: Invalid URL
    at new URL (node:internal/url:818:25)
    at fromCuhkEasyAccessUrl (/Users/momo1971/workspace/human-hub-research-paper/src/auth/proxy-url.ts:75:20)
    at extractCanonicalHost (/Users/momo1971/workspace/human-hub-research-paper/src/auth/proxy-url.ts:110:23)
    at AdapterRegistry.resolve (/Users/momo1971/workspace/human-hub-research-paper/src/adapters/registry.ts:38:31)
    at PlaywrightCrawler.preNavigationHooks (/Users/momo1971/workspace/human-hub-research-paper/src/crawler/orchestrator.ts:321:42) {"id":"0U9Z16wWS2Xajgz","url":"https://easyaccess1.lib.cuhk.edu.hk/login?url=http%3A%2F%2Fhdl.handle.net%2F11343%2F41952","retryCount":1}
WARN  PlaywrightCrawler: Reclaiming failed request back to the list or queue. TypeError: Invalid URL
    at new URL (node:internal/url:818:25)
    at fromCuhkEasyAccessUrl (/Users/momo1971/workspace/human-hub-research-paper/src/auth/proxy-url.ts:75:20)
    at extractCanonicalHost (/Users/momo1971/workspace/human-hub-research-paper/src/auth/proxy-url.ts:110:23)
    at AdapterRegistry.resolve (/Users/momo1971/workspace/human-hub-research-paper/src/adapters/registry.ts:38:31)
    at PlaywrightCrawler.preNavigationHooks (/Users/momo1971/workspace/human-hub-research-paper/src/crawler/orchestrator.ts:321:42) {"id":"FGX1nB3fb42rYvc","url":"https://easyaccess1.lib.cuhk.edu.hk/login?url=https%3A%2F%2Ffigshare.com%2Farticles%2Fjournal_contribution%2FGetting_closer_to_the_Late_Bronze_Age_Collapse_in_the_Aegean_and_eastern_Mediterranean_c_1200_BC%2F34493715","retryCount":1}
ERROR PlaywrightCrawler: Request failed and reached maximum retries. TypeError: Invalid URL
    at new URL (node:internal/url:818:25)
    at fromCuhkEasyAccessUrl (/Users/momo1971/workspace/human-hub-research-paper/src/auth/proxy-url.ts:75:20)
    at extractCanonicalHost (/Users/momo1971/workspace/human-hub-research-paper/src/auth/proxy-url.ts:110:23)
    at AdapterRegistry.resolve (/Users/momo1971/workspace/human-hub-research-paper/src/adapters/registry.ts:38:31)
    at PlaywrightCrawler.preNavigationHooks (/Users/momo1971/workspace/human-hub-research-paper/src/crawler/orchestrator.ts:321:42) {"id":"dE3PRwxIQce7JFm","url":"https://easyaccess1.lib.cuhk.edu.hk/login?url=https%3A%2F%2Fdoi.org%2F10.5194%2Fegusphere-egu2020-16474","method":"GET","uniqueKey":"doi:10.5194/egusphere-egu2020-16474"}
ERROR PlaywrightCrawler: Request permanently failed (https://easyaccess1.lib.cuhk.edu.hk/login?url=https%3A%2F%2Fdoi.org%2F10.5194%2Fegusphere-egu2020-16474): Invalid URL
ERROR PlaywrightCrawler: Request failed and reached maximum retries. TypeError: Invalid URL
    at new URL (node:internal/url:818:25)
    at fromCuhkEasyAccessUrl (/Users/momo1971/workspace/human-hub-research-paper/src/auth/proxy-url.ts:75:20)
    at extractCanonicalHost (/Users/momo1971/workspace/human-hub-research-paper/src/auth/proxy-url.ts:110:23)
    at AdapterRegistry.resolve (/Users/momo1971/workspace/human-hub-research-paper/src/adapters/registry.ts:38:31)
    at PlaywrightCrawler.preNavigationHooks (/Users/momo1971/workspace/human-hub-research-paper/src/crawler/orchestrator.ts:321:42)
    at runNextTicks (node:internal/process/task_queues:65:5)
    at process.processImmediate (node:internal/timers:453:9)
    at process.callbackTrampoline (node:internal/async_hooks:130:17) {"id":"33n7axXvtIh29A4","url":"https://easyaccess1.lib.cuhk.edu.hk/login?url=https%3A%2F%2Fdoi.org%2F10.1126%2Fsciadv.aed5439","method":"GET","uniqueKey":"doi:10.1126/sciadv.aed5439"}
ERROR PlaywrightCrawler: Request permanently failed (https://easyaccess1.lib.cuhk.edu.hk/login?url=https%3A%2F%2Fdoi.org%2F10.1126%2Fsciadv.aed5439): Invalid URL
ERROR PlaywrightCrawler: Request failed and reached maximum retries. TypeError: Invalid URL
    at new URL (node:internal/url:818:25)
    at fromCuhkEasyAccessUrl (/Users/momo1971/workspace/human-hub-research-paper/src/auth/proxy-url.ts:75:20)
    at extractCanonicalHost (/Users/momo1971/workspace/human-hub-research-paper/src/auth/proxy-url.ts:110:23)
    at AdapterRegistry.resolve (/Users/momo1971/workspace/human-hub-research-paper/src/adapters/registry.ts:38:31)
    at PlaywrightCrawler.preNavigationHooks (/Users/momo1971/workspace/human-hub-research-paper/src/crawler/orchestrator.ts:321:42)
    at runNextTicks (node:internal/process/task_queues:65:5)
    at process.processImmediate (node:internal/timers:453:9)
    at process.callbackTrampoline (node:internal/async_hooks:130:17) {"id":"0U9Z16wWS2Xajgz","url":"https://easyaccess1.lib.cuhk.edu.hk/login?url=http%3A%2F%2Fhdl.handle.net%2F11343%2F41952","method":"GET","uniqueKey":"url:1c3f7cc95c893d4d"}
ERROR PlaywrightCrawler: Request permanently failed (https://easyaccess1.lib.cuhk.edu.hk/login?url=http%3A%2F%2Fhdl.handle.net%2F11343%2F41952): Invalid URL
ERROR PlaywrightCrawler: Request failed and reached maximum retries. TypeError: Invalid URL
    at new URL (node:internal/url:818:25)
    at fromCuhkEasyAccessUrl (/Users/momo1971/workspace/human-hub-research-paper/src/auth/proxy-url.ts:75:20)
    at extractCanonicalHost (/Users/momo1971/workspace/human-hub-research-paper/src/auth/proxy-url.ts:110:23)
    at AdapterRegistry.resolve (/Users/momo1971/workspace/human-hub-research-paper/src/adapters/registry.ts:38:31)
    at PlaywrightCrawler.preNavigationHooks (/Users/momo1971/workspace/human-hub-research-paper/src/crawler/orchestrator.ts:321:42)
    at runNextTicks (node:internal/process/task_queues:65:5)
    at process.processImmediate (node:internal/timers:453:9)
    at process.cal
