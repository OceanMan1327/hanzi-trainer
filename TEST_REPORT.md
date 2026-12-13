# Hanzi Trainer PWA test report

## Native Stroke Order playback

Production build `989ad27d242de3c8` was verified on the GitHub Pages-style subpath in mobile Chromium.

- Reproduced the pre-patch production SVG mask for 谢. At a sampled 2% time point its round cap painted 99.9% of the shortest stroke. The supplied original Replay and Native GIF reference each covered 11.1%.
- Compared sampled masks for 谢, 必, 永, 我, 你, 好, 星, 期, 一 and 小 with the supplied reference. Ran the production player for all ten characters at 0.5x, 1.0x, 1.5x and 2.0x. Actual SVG frames showed gradual reveal and the completed-stroke counter advanced through every stroke. 谢’s shortest stroke took 235 ms in the 1.0x Chromium run.
- Verified compound-word playback for 谢谢, 你好 and 星期, including changing selection during playback, pressing Play again and leaving the page. The matrix ran with browser networking turned off and a test host configured to return 503. It reported no requests to external origins.
- All nine unit tests passed. Existing navigation, playback, slow resource transfer, first setup and staged update browser regressions passed. Physical Android Chrome, iOS Safari and installed standalone mode were outside these runs.

[Implementation and reference measurements](PWA/STROKE_ANIMATION_REPORT.md). To reproduce the browser suite, build with `npm run build` and run `node tests/stroke-animation.mjs` with the Chromium and Playwright variables described below. An optional `PWA_STROKE_BASELINE` can point at the previous production build for the live baseline check.

## First Launch Offline Initialization

Production build `6a224daf8d6a38ec` contains 235 verified offline resources totaling 39,475,859 bytes. Compared the supplied HTML reference and the production screen in Chromium at 393 CSS pixels. The implementation uses the existing launcher icon, follows the system theme during setup, and honors reduced motion. The resource stages, byte count, percentage and throughput come from worker state.

- **Clean installation.** Verified that a direct Dictionary route remained behind setup. Downloading began automatically. The three stage indicators followed the resources, and 100% transferred kept the app gated through a delayed final integrity check. Completion opened the original route automatically.
- **Interruption and retry.** Closed a page during the download, reopened at the saved progress, and observed the dictionary stage fail under repeated HTTP 503. Retry fetched the missing file without repeating successful data requests. After completion the app reopened with the host blocked and browser offline, and a missing resource remained repairable in Settings.
- **Migration.** The version-independent `initialSetup` IndexedDB record uses pending and complete states. A seeded prior installation with a personal word, mnemonic, selected theme and active draft opened immediately and preserved its data. Also tested upgrading the actual published pre-patch worker `4871cf5509df274a`. The update retained a personal word and reused its verified entry shard.
- **Updates after setup.** Two consecutive updates in Chromium used the existing Settings flow. A shell update retained full offline readiness, and an update with a new data file counted only the missing file. Update preparation failure, retry, the active Study guard and resource repair passed. Setup remained outside those update paths.
- Nine unit tests passed. Browser regressions covered hybrid behavior for existing installs, Hanzi rendering, navigation, stroke playback, slow resource transfers, and backup restore under the Pages subpath. Physical Android, iOS, installed mode and access from China were not verified in this round.

Run `node tests/initial-setup.mjs` after building, with the Chromium and Playwright environment variables below.

## UI polish and update management

Production build `fbd1fdcd5942041a` contains 235 resources and was tested under `/hanzi-trainer/`.

- **Search.** The 2 px outline plus its 2 px offset extended beyond the sticky container’s top padding and into the result counter. Shared spacing now keeps the full focus ring inside the scrollable area and leaves a gap before the counter. Chromium checked all 42 search screens, including all 40 preset groups, at 320 CSS pixels in both themes. Representative searches also passed while scrolling and with a reduced viewport. Focus caused no layout shift, and clearing the field still worked.
- **Offline resources.** Settings now exposes Download resources and Check offline resources. The former verifies the active cache before requesting missing files. The latter checks local data while offline. Tests covered initial and partial readiness, download in progress, full readiness, interrupted download and retry, and detection and targeted repair of a corrupted file. Developer diagnostics remain available through `await hanziTrainerDiagnostics()` in the console.
- **Updates.** A single button shows check, checking, preparation, apply, and applying states. The preparation bar is indeterminate. The Chromium suite passed no-update, check failure, preparation failure, activation failure and retry, navigation during preparation, reload with a staged update, and the active Study guard.
- **Synchronization.** Previously, the activated worker counted only its shell cache until compatible data was requested or downloaded into it. The active worker now verifies and reuses compatible files from earlier caches before reporting readiness. The current cache calculation excludes later staging caches and discards late answers from a superseded controller. Tests confirmed that a shell-only update kept full readiness, a data update counted only its missing asset, and neither case re-fetched the verified Dictionary index. Manual verification agreed with the automatic calculation.
- **Stroke Order.** The selected character now uses a rounded accent border and background. Chromium checked one-, two-, three- and repeated-character selectors in both themes. The highlight stayed on one position without moving the selector layout.
- All nine unit tests passed. Browser suites also passed for hybrid startup and reconnection, Study and personal data, backup restoration, Hanzi rendering, and slow resource transfer. Physical Android, iOS, installed standalone, and native keyboard behavior were outside the browser runs.

## Hanzi rendering fix

Production build `82e1bf71a932f887` was verified on 2026-12-13. Before the fix, the shared tone formatter returned a nested array for each colored span. The initial renderer flattened those arrays. Word Details and the Study pronunciation redraw passed each inner array directly to `replaceChildren`, which converted it to text. A Chromium reproduction produced the reported `,[object HTMLSpanElement]` for both 爱 and 愛.

The formatter now builds a DOM fragment, and both initial rendering and redraw insert nodes directly. Uncolored content uses text nodes. The same renderer supplies Dictionary and group previews, Word Details, Study and Settings. Character Breakdown, mnemonic dialogs and the editor were checked for visible technical values and width regressions.

- The Chromium regression passed with Vite development modules online and with the production bundle under `/hanzi-trainer/` both online and offline.
- It verified 爱 / 愛 / ài, 学习 / 學習 / xué xí, 汉语 / 漢語 / Hàn yǔ, 谢谢 / 謝謝 / xiè xie, 好 with two different tones, and 行 with three source readings that share tone 2. It checked neutral tone color, preferred pronunciation persistence, automatic reset and Study redraw.
- Light and dark themes passed at 320 CSS pixels. A long personal headword, unbroken English definition and mnemonic wrapped within the screen. The mnemonic’s HTML-looking text rendered literally.
- All nine unit tests passed.

From `PWA/`, build with `npm run build` and run `node tests/hanzi-rendering.mjs` with the Chromium and Playwright environment variables below. Android, dictionary assets, storage schema and tone rules were outside the patch.

## Navigation, Stroke Order and resource loading patch

Production release `d3fd7ab610bed379` contains 235 verified offline resources totaling 39,467,944 bytes. The separately generated public `resource-manifest.json` is available for troubleshooting.

- Nine unit tests passed, including response timeout, body inactivity, interrupted streams, bounded HTTP retries, permanent errors, checksum errors and manual cancel.
- Mobile Chromium verified the original visible Back path in both themes on preset groups, word details, the editor, and Settings license screens. Dictionary search and scroll position survived a Back round trip.
- The same browser verified the simplified Play and speed controls, live stroke progress, replay and character switching. The former seek, previous and next controls are absent.
- The 11,979,400-byte Dictionary index completed a paced 15.99-second transfer on the Pages-style subpath. The browser test checked temporary 503 recovery, a single 404 attempt, unexpected HTML rejection, copyable diagnostics, the direct URL bypass and partial offline use.
- The normal browser regressions for hybrid startup, full downloads, interrupted updates, offline Study, and backup restoration passed.
- An isolated upgrade from the actual published worker and app shell `464f1667fb6c100d` preserved a personal word and reused its verified Dictionary detail shard without a repeat network request. A preset compressed on different build hosts had a different checksum, so the fixture served its exact published bytes before upgrading.
- A direct audit of the published site checked all 234 entries against the live manifest. The detailed analysis, direct test URLs and comparison of one, two and three download workers are in the [resource loading report](PWA/RESOURCE_LOADING_REPORT.md).

Reproduce with `npm test`, `npm run build`, and `node tests/navigation-resources.mjs` using the browser environment variables below. Physical Android, iOS and installed standalone behavior remain unverified. The patch was not published.

## Earlier hybrid online/offline patch

Production release `de5169e5626a8c09` contains 234 verified resources totaling 39,461,294 bytes (37.63 MiB). The full dictionary still contains 121,792 entries. Packaging validates the membership count for all 40 preset groups and byte-level validation confirmed all 9,574 stroke blocks across the 38 generated geometry packs. The expanded Dictionary index matched the source SQLite file byte for byte.

Verified with Node 24, Vite 8.4.2 and headless Chrome with a touch-enabled 393 × 852 mobile viewport. The production files were served under `/hanzi-trainer/`.

| Check | Result |
| --- | --- |
| First launch and recommendation | The main screen opened before any Dictionary, preset or stroke transfer. Dismissed the recommendation and confirmed that it stayed dismissed after reload. |
| Online use | Study opened HSK 1 with its own index and without the full Dictionary index. Study also opened a group in each of the Topic Vocabulary, Language Essentials and Most Common Words categories. Chinese, Pinyin and English searches, word details, lazy stroke packs and stroke controls passed. |
| Partial offline | Closed the page and reopened with the host returning 503. The saved HSK draft reopened from the partial cache. Dictionary showed a local retry affordance. Added and edited a personal word with the host unavailable. |
| Full offline | Started opt-in download in Settings, paused, resumed, cancelled, navigated to Study during transfer, interrupted a file, reopened and finished. Verified that the HSK index and Dictionary index each had one successful network transfer across the scenario. Opened an unfamiliar entry with the host blocked after full setup, played its strokes, then cold-reloaded with browser networking disabled. |
| Existing behavior | Four PWA unit tests passed. Browser checks also passed for backup restore while offline, mnemonic saving, preferred pronunciation persistence, grading and skipping, draft recovery, the four-option custom keyboard, theme persistence and SHA-256 integrity checking. |
| UI | Verified local SVG paths on preset icons, active tab indicator, no stray footer text or technical values and no horizontal overflow in the emulated viewport. The Chinese nav glyphs are the original text labels from Android. |
| Update | A failed shell update kept the existing release usable. A retry staged the update. Active Study prevented manual reload and kept the draft. The new shell preserved settings and the offline download reused unchanged resources. |
| Deployment | Updated the existing local workflow to the latest stable checked releases. The upload action delegates to its Node 24-compatible artifact dependency. [Checkout](https://github.com/actions/checkout/releases/tag/v7.0.1) · [Setup Node](https://github.com/actions/setup-node/releases/tag/v7.2.0) · [Configure Pages](https://github.com/actions/configure-pages/releases/tag/v6.0.0) · [Upload Pages artifact](https://github.com/actions/upload-pages-artifact/releases/tag/v5.0.0) · [Deploy Pages](https://github.com/actions/deploy-pages/releases/tag/v5.0.1). Triggers, tests, build and the `PWA/dist` upload path remain in place. The workflow was not executed remotely. |

## Download profile

One representative headless run used a loopback server with a fixed 35 ms response delay. The before column replays the former sequential fetch, SHA-256 check and cache-write loop using the old uncompressed Dictionary index and unsplit stroke archive. It is a reconstruction of the former download behavior, not a measurement of a deployed site. The replay uses the current shell assets plus a minimal screen to mark when the blocking loop finishes. The actual preceding production manifest contained 157 resources and 49,457,864 bytes.

| Metric | Blocking replay | Hybrid |
| --- | ---: | ---: |
| App usable | 6.899 s | 0.138 s |
| Requests through first use, including shell requests | 160 | 15 |
| Transfer through first use | 49,499,999 B | 380,900 B |
| All resources available | 6.917 s | 4.210 s |
| Total requests through full readiness | 160 | 240 |
| Bytes served through full readiness | 49,499,999 B | 39,584,659 B |
| Summed service-worker network duration | 6.170 s | 10.493 s |
| Summed time in verification | 32.2 ms | 249.6 ms |
| Summed Cache Storage writes | 174.8 ms | 221.7 ms |
| IndexedDB write for a representative word/draft fixture | 0.4 ms | 0.4 ms |
| Browser index read / read plus gzip expansion | 17.1 ms | 79.0 ms |
| Open search database | 4.5 ms | 6.3 ms |
| Sample SQLite search, three results | 22.9 ms | 19.0 ms |
| Repeated request paths through full readiness | 2 | 5 |

The serial loader spent most of its time waiting for responses and withheld the entire interface. The patch stages only the shell, puts three bulk requests in flight, gives foreground fetches high priority, and deduplicates overlapping foreground and bulk requests. Gzip reduces bytes at the cost of a one-time expansion. Preset and stroke packs increase the number of full-download requests in exchange for much smaller individual fetches. Indexes are built at build time and opened in a worker. Verification timers bracket different amounts of response reading in the two implementations, and parallel timings overlap. The repeated-path totals include shell bootstrap and service-worker requests. The browser test separately asserts that the reused data files are not fetched again.

## Reproduce

From `PWA/`, run `npm ci`, `npm test` and `npm run build`. The browser tests accept `CHROME_BIN` and `PLAYWRIGHT_MODULE` for the installed Chromium browser and Playwright module.

- `node tests/hybrid.mjs` benchmarks and tests the hybrid flow with a local server. An optional `BASELINE_DIR` can point at an intact pre-patch build.
- `node tests/offline-update.mjs` exercises failed and successful updates using its own local server.
- `node tests/mobile-smoke.mjs` runs the full offline and Study regressions. Serve the production output locally under `/hanzi-trainer/` first and set `PWA_URL` if needed.

Physical Android Chrome, iOS Safari, installed standalone mode, actual system IMEs, and access from China were not tested. No Android files were changed in this patch.

