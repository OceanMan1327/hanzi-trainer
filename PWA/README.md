# Web project

See the [workspace README](../README.md) for Node setup, the production build, local launch, installation and Pages deployment.

- `src/`: browser UI, Study logic, worker-backed dictionary, settings and offline installer.
- `data/`, `icons/`, `vendor/`: all static runtime resources and data notices.
- `tests/`: Node regression tests and an optional headless Chromium smoke test. See the [test report](../TEST_REPORT.md) for setup.

`npm run build` uses Vite and then writes the versioned Service Worker manifest with the size and SHA-256 of each offline resource. `dist/` is the complete standalone output. A static HTTPS host or localhost is required for Service Worker support.
