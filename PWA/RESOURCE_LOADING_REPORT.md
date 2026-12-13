# Navigation, Stroke Order and resource loading

## What was fixed

Android Vector Drawable stores colors as `#AARRGGBB`. The conversion emitted the Back stroke as `#FF000000`, which CSS treats as transparent red in `#RRGGBBAA` order. The button and hit target still worked. Back now uses the original Android path with `currentColor` in the shared top bar and word editor. The same color conversion affected other vector paths, so the correction also restores their intended tint. The browser test checked actual stroke color, geometry and sizing in both themes. The supported local serve command uses the production Vite output, and this fix uses inline SVG throughout.

Back retains the query and list position when returning from a details page. Word details now offer character selection, the diagram, informational stroke progress, visible **Play**, and the existing 0.5x, 1.0x, 1.5x and 2.0x speeds. Play starts from the first stroke, ignores presses while running, and replays after completion. Selecting a different character cancels the previous animation.

## What the network investigation found

The previous blocking loader cleared its 20-second timer once it had response headers. The published hybrid worker `464f1667fb6c100d` runs a 15-second timer through the entire response body. It also replaced sequential fetches with three parallel background lanes, compressed the Dictionary index, and split presets and stroke data into individual packs. The complete package dropped from about 49.5 MB to 39.5 MB. Voluntary downloads were already scope-relative and cache-first. The former blocking worker was available from earlier source readouts. Its original deployed build was unavailable for this investigation.

The live Dictionary index is 11,979,400 bytes. A 15-second deadline for that one file needs roughly 0.8 MB/s before allowing for connection setup or waiting for the server. A mobile Chromium test completed the same transfer in 15.99 seconds without a stall. The old deadline would abort it after 15 seconds. This establishes a reproducible loader failure on slow continuous transfers. It does not establish that the timeout was the only failure on the user’s network.

The patch allows 60 seconds to receive response headers, then 45 seconds with no body progress. Every received chunk resets the inactivity timer. There is no total-duration limit for an active transfer. Browser fetch cannot reliably distinguish DNS, TCP and TLS delays within the wait for headers. The downloader makes up to three attempts for transient failures with increasing delays. HTTP 404, unexpected HTML, redirects to a different resource path, and manifest integrity failures stop immediately. Cancel aborts bulk-only transfers, and Pause stops scheduling new ones. Bulk download starts with two workers and drops to one after an exhausted temporary failure. Interactive fetches use high priority and can share an existing transfer. Verified prior cache entries can be reused. Cache write errors are recorded while verified online content remains usable.

On a loopback comparison with 100 ms of added response delay, all three cases verified the same 18 files and 1,315,686 bytes. One lane took 1.84 s, two took 0.92 s, and three took 0.61 s. Two is a conservative starting point with room for interactive requests. The comparison does not measure throughput or failure rates from China.

## Live Pages audit

On 2026-12-13, direct requests from the test connection returned HTTP 200 for all 234 entries in the live Pages worker’s manifest. All matched the published byte counts and SHA-256 values after normal HTTP decoding. None redirected or resolved outside `/hanzi-trainer/`. The visible page loaded its script, stylesheet and manifest under that path. The sampled SQLite and detail packs contained actual gzip bytes. Pages used HTTP gzip transport for some other file types, and those decoded bytes also matched their manifests. The web app has no mandatory CDN or other external runtime dependencies.

## Direct tests with and without VPN

Open the following links in a fresh private browser window before opening Hanzi Trainer, or enable **Bypass for network** under Service Workers in Chromium DevTools. In the patched version, the `direct-resource=1` parameter also bypasses the app’s service worker. The published pre-patch worker intercepts address-bar navigations, so use a separate browser context or explicit bypass when testing it.

| Resource | Direct URL |
| --- | --- |
| Resource manifest, embedded in the current production worker | [sw.js](https://oceanman1327.github.io/hanzi-trainer/sw.js) |
| Standalone manifest after this patch is deployed | [resource-manifest.json](https://oceanman1327.github.io/hanzi-trainer/resource-manifest.json?direct-resource=1) |
| Small HSK 1 index, 47,214 bytes | [hsk_1.sqlite.gz](https://oceanman1327.github.io/hanzi-trainer/data/lexicon/groups/hsk_1.sqlite.gz?direct-resource=1) |
| Dictionary details, 75,761 bytes | [0.json.gz](https://oceanman1327.github.io/hanzi-trainer/data/lexicon/details/0.json.gz?direct-resource=1) |
| Medium HSK 7–9 index | [hsk_7_9.sqlite.gz](https://oceanman1327.github.io/hanzi-trainer/data/lexicon/groups/hsk_7_9.sqlite.gz?direct-resource=1) |
| Full Dictionary index, 11,979,400 bytes | [index.sqlite.gz](https://oceanman1327.github.io/hanzi-trainer/data/lexicon/index.sqlite.gz?direct-resource=1) |
| Stroke geometry, 214,983 bytes | [0.hanzi](https://oceanman1327.github.io/hanzi-trainer/data/stroke-order/packs/0.hanzi?direct-resource=1) |

Save elapsed time, HTTP status, and whether each file completes. Some will download instead of opening as a webpage. If direct requests work but the app fails, run `await hanziTrainerDiagnostics()` in the browser developer console immediately after a failure. The report includes worker and manifest versions, resource URL and type, expected and received sizes, HTTP status, elapsed time, attempts, abort reasons, integrity and cache status. It also records reported decode errors. It excludes vocabulary, mnemonics and Study answers. The report covers recent attempts in the current worker session.

Real Android Chrome, iOS Safari and installed standalone behavior were not verified in this round. Final access without VPN must be checked on the actual connection in China.

