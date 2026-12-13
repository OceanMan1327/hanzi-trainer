# Hanzi Trainer

This workspace contains two independent versions of Hanzi Trainer 2.6.2.

- `Android/` is the Android reference project and includes its Gradle wrapper, source, resource snapshots and licenses. Open this directory in Android Studio with JDK 17 and Android SDK 36. See [PROJECT_SOURCE.md](PROJECT_SOURCE.md).
- `PWA/` is the mobile web app. Its build and runtime use the assets already in that directory.

## Run locally

From the workspace root, with Node.js 24 and npm installed:

```sh
cd PWA
npm ci
npm test
npm run build
npm start
```

Open [the local app](http://127.0.0.1:4173/). To rehearse a project site, set `PWA_BASE=/hanzi-trainer/` before starting and open [the local project subpath](http://127.0.0.1:4173/hanzi-trainer/). The deployable files are in `PWA/dist/`. The resource import script is for refreshing the bundled data from a separately supplied Android SQLite file. The production build does not use it.

## Install on a phone

Open the app on its HTTPS host. A new installation automatically downloads and verifies its offline bundle before opening Study, My Words and Dictionary. The setup screen shows the application, dictionary and character stages. If a download is interrupted, Retry and subsequent launches reuse verified files. On Android Chrome, use the browser’s Install app option or Settings → Install. On iPhone, open the site in Safari and select Share → Add to Home Screen.

The initial bundle is about **39.5 MB**. The completion record is stored separately from vocabulary and from the versioned resource cache. Existing installations are migrated using saved application data or a previous offline-readiness record. Later launches and updates open the app directly. Use **Settings → Offline resources → Download resources** to repair missing files, or **Check offline resources** for a local integrity check. Personal data is stored per browser and site. Use Settings → Backup & Restore before moving to another browser or host.

## Backups and updates

My Group uses the Android `Chinese,Pinyin,English` CSV format with one line per pronunciation. The PWA’s full JSON backup uses `format: "hanzi-trainer-backup"` and schema version 1. It includes vocabulary, translations, pronunciations, personal mnemonics, preferred pronunciations, settings and the active session. Restore validates the file before replacing data in a single transaction. Built-in resources are covered by the offline bundle.

Settings → Updates uses one button. It switches from **Check for updates** to **Apply update** once the new shell is ready. Apply it after finishing the current Study session or closing the editor. Offline readiness is recalculated from verified compatible files after activation. Resource downloads use Cache Storage. Personal data uses IndexedDB separately.

If a resource fails, use the browser developer console to run `await hanziTrainerDiagnostics()`. The report contains transfer and cache information and excludes personal data. [Troubleshooting and direct Pages test links](PWA/RESOURCE_LOADING_REPORT.md)

## Deployment

The workflow in `.github/workflows/deploy.yml` builds and tests the PWA on pushes to `main` and publishes only `PWA/dist/`. Enable GitHub Actions as the Pages source in an authorized repository after reviewing the data terms in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). The build uses a relative Vite base and hash routes. The same output can be served at a site root or under a directory. [Vite production base configuration](https://vite.dev/guide/build.html#public-base-path).

The Android SQLite snapshot exceeds GitHub’s regular single-file limit. Keep the independent Android copy outside the web repository or manage that source asset with Git LFS if using one repository for both platforms. The PWA’s derived assets fit as normal files. No publication or new remote repository was created.

[Parity audit](FEATURE_PARITY.md) · [Test report](TEST_REPORT.md) · [Known limitations](KNOWN_LIMITATIONS.md) · [Full requirements](PWA_REQUIREMENTS.md)
