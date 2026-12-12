# Test report

Verified on 2026-12-12 with Node.js 24.22.3, Vite 8.4.2, Playwright Core 1.55.0 and headless Chrome on Windows. The Chromium tests used a 393 × 852 mobile viewport and local HTTP, which Chromium treats as a secure context on loopback.

| Check | Result |
| --- | --- |
| Android independent copy | Gradle 8.11.1, JDK 17 and compile SDK 36. `:app:testDebugUnitTest :app:assembleDebug` passed. All 40 JVM tests passed and `Android/app/build/outputs/apk/debug/app-debug.apk` was produced locally. |
| Web logic | All four Node test cases passed. Covered numeric tone input, tone-sensitive Pinyin grading, alternative translations, automatic and preferred Hanzi colors, Study transitions, CSV merging and versioned backup validation. |
| Dictionary and strokes | Verified 121,792 SQLite word previews and 121,792 gzip detail records, 40 groups with 24,141 memberships, and 9,574 locally indexed stroke diagrams. The detail scan checked the shapes of classifier and definition links. |
| Production build | Built version `7b854926fcccdddb`. The offline manifest lists 157 verified files totaling 49,457,864 bytes (47.17 MiB). |
| Mobile browser smoke test | Passed under `/hanzi-trainer/`. Verified relative manifest scope and icons, initial download and SHA-256 integrity, Chinese/Pinyin/English lookup, a new stroke diagram, stroke playback and stepping, Character Breakdown, add to My Group, mnemonic save, persisted preferred reading, light/dark state, correct and skipped Study answers, draft restoration after reload, and the four-option keyboard popup with base vowel on release. |
| Host unavailable | Passed. A local proxy returned HTTP 503 with the browser online. Started a new page under the same installed origin and looked up a previously unopened entry and stroke diagram. Also cold-reloaded with browser network disabled. Observed no runtime requests to external origins. |
| Full backup | Passed. Exported a backup with an active Study draft, then restored it with network offline. The restore recovered the original draft and settings. |
| Install and update recovery | Passed. Interrupted onboarding, retried without re-downloading the dictionary, and interrupted a newer version while retaining the current working cache. Retrying staged the update. An active session blocked the manual reload and retained its draft. Applying after the session ended preserved the chosen theme and removed the old completed cache. |

## Offline resources

| Resource | Size | License or provenance |
| --- | ---: | --- |
| Dictionary index, compressed entries and preset groups | 33,791,700 bytes | CC-CEDICT and adapted material CC BY-SA 4.0. HSK and SUBTLEX-CH redistribution questions are recorded in `PWA/data/lexicon/NOTICES.txt`. |
| Stroke geometry and notices | 14,207,402 bytes | Hanzi Writer notices and MIT text. Geometry under the Arphic Public License. |
| Breakdown and built-in mnemonics | 465,064 bytes | Make Me a Hanzi dictionary LGPL-3.0-or-later and graphics notices. Local notes from the Android snapshot. |
| Supporting notices | 38,321 bytes | License texts from the Android asset bundle. |
| Web runtime, icons and app files | 955,377 bytes | Local sql.js 1.13.0 with its MIT notice and the original Android icon source. |

## Reproduce the web checks

In `PWA/`, run `npm ci`, `npm test`, and `npm run build`. The optional browser tests take `CHROME_BIN` for the installed browser and `PLAYWRIGHT_MODULE` for an installed Playwright module if needed. Start the server with `PWA_BASE=/hanzi-trainer/` before running `node tests/mobile-smoke.mjs`. Set `PWA_URL` if you use a different local port or base path. Run `node tests/offline-update.mjs` after building. The update test starts its own temporary server.

Physical-device installation, Safari, Android instrumentation, IME handling with real keyboards, device restart, low-memory performance, and production HTTPS on GitHub Pages remain unverified. Writing Practice has no equivalent feature in the reference Android build.
