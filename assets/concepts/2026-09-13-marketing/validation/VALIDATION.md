# Release validation

The release was rebuilt from a clean `dist/` directory before these checks.

- The exact website ZIP was unpacked and exercised in a fresh headless browser profile. The capture set covers the empty workspace, local image analysis, the dispatch queue, batch review, history, help, and the 390 by 844 mobile layout.
- The exact Chrome ZIP was loaded into a fresh headless Chromium profile. Its active service worker reported ImageXpert Companion 1.3.1 with only the `contextMenus` permission.
- The exact Firefox ZIP passed `web-ext lint` with no errors, notices, or warnings. Firefox then loaded it into a temporary headless profile under the declared `imagexpert@sysadmindoc` ID.
- The CRX3 signature and embedded ZIP payload passed local verification. The self-host signing-key fingerprint is `sha256:b3499c31107a12d60adbf08b74564d9f314978dc1de94c8ea0d6e4502a308dd9`.
- `npm test` passed the module, security, package, accessibility, responsive-layout, service-worker, and browser smoke checks.
- `npm run check:engines` confirmed deterministic contracts for all 12 built-in engines.

There is no extension popup or options page to photograph. The companion adds one native context-menu command, so install and manifest evidence is preserved instead of presenting a misleading mock screen.
