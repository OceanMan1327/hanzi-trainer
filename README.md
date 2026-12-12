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

Open the app on its HTTPS host while that host is reachable. Keep it open until Settings → Offline resources reports **Ready for offline use**. On Android Chrome, use the browser’s Install app option or Settings → Install. On iPhone, open the site in Safari and select Share → Add to Home Screen. Open the installed app on the working connection once and confirm that it reports offline readiness.

The initial offline bundle is approximately **49.5 MB** before transport compression. It contains both the word previews and full entry details. Personal data is stored per browser and site. Use Settings → Backup & Restore before moving to another browser or host.

## Backups and updates

My Group uses the Android `Chinese,Pinyin,English` CSV format with one line per pronunciation. The PWA’s full JSON backup uses `format: "hanzi-trainer-backup"` and schema version 1. It includes vocabulary, translations, pronunciations, personal mnemonics, preferred pronunciations, settings and the active session. Restore validates the file before replacing data in a single transaction. Built-in resources are covered by the offline bundle.

Settings → Updates checks for a newer verified bundle. Apply a prepared update after finishing the current Study session or closing the editor. Repairs and updates use Cache Storage. Personal data uses IndexedDB separately.

## Deployment

The workflow in `.github/workflows/deploy.yml` builds and tests the PWA on pushes to `main` and publishes only `PWA/dist/`. Enable GitHub Actions as the Pages source in an authorized repository after reviewing the data terms in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). The build uses a relative Vite base and hash routes. The same output can be served at a site root or under a directory. [Vite production base configuration](https://vite.dev/guide/build.html#public-base-path).

The Android SQLite snapshot exceeds GitHub’s regular single-file limit. Keep the independent Android copy outside the web repository or manage that source asset with Git LFS if using one repository for both platforms. The PWA’s derived assets fit as normal files. No publication or new remote repository was created.

[Parity audit](FEATURE_PARITY.md) · [Test report](TEST_REPORT.md) · [Known limitations](KNOWN_LIMITATIONS.md) · [Full requirements](PWA_REQUIREMENTS.md)
