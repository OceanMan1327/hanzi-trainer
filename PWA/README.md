# Web project

See the [workspace README](../README.md) for Node setup, the production build, local launch, installation and Pages deployment.

- `src/`: browser UI, Study logic, worker-backed dictionary, settings and offline installer.
- `data/`, `icons/`, `vendor/`: all static runtime resources and data notices.
- `tests/`: Node regression tests and an optional headless Chromium smoke test. See the [test report](../TEST_REPORT.md) for setup.

`npm run build` uses Vite and then writes the versioned Service Worker manifest with the size and SHA-256 of each offline resource. `dist/` is the complete standalone output. The service worker prepares the app shell first. New installations automatically verify the complete offline bundle on the initial setup screen. Subsequent launches, upgrades and repairs use the existing on-demand cache and Settings controls. The build packs the Dictionary index, each preset and stroke geometry separately. A static HTTPS host or localhost is required for Service Worker support. Stroke Order uses the bundled Hanzi Writer 3.7.3 engine and local geometry. [Animation implementation and measurements](STROKE_ANIMATION_REPORT.md).
