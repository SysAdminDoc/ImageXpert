'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const releaseMetadata = JSON.parse(read('version.json'));
const version = releaseMetadata.version;
const expected = `v${version}`;

function check(name, fn) {
    try {
        fn();
        process.stdout.write(`ok - ${name}\n`);
    } catch (error) {
        process.stderr.write(`not ok - ${name}\n${error.message}\n`);
        process.exitCode = 1;
    }
}

function zipEntries(file) {
    const buffer = fs.readFileSync(file);
    const entries = [];
    for (let offset = 0; offset <= buffer.length - 46; offset += 1) {
        if (buffer.readUInt32LE(offset) !== 0x02014b50) continue;
        const nameLength = buffer.readUInt16LE(offset + 28);
        const extraLength = buffer.readUInt16LE(offset + 30);
        const commentLength = buffer.readUInt16LE(offset + 32);
        entries.push(buffer.subarray(offset + 46, offset + 46 + nameLength).toString('utf8'));
        offset += 45 + nameLength + extraLength + commentLength;
    }
    return entries;
}

function pngDimensions(file) {
    const buffer = fs.readFileSync(path.join(root, file));
    assert.equal(buffer.subarray(1, 4).toString('ascii'), 'PNG', `${file} is not a PNG`);
    return [buffer.readUInt32BE(16), buffer.readUInt32BE(20)];
}

function pngColorType(file) {
    const buffer = fs.readFileSync(path.join(root, file));
    assert.equal(buffer.subarray(1, 4).toString('ascii'), 'PNG', `${file} is not a PNG`);
    return buffer.readUInt8(25);
}

function occurrences(value, needle) {
    return value.split(needle).length - 1;
}

check('version strings are synchronized', () => {
    assert.equal(JSON.parse(read('package.json')).version, version);
    assert.equal(JSON.parse(read('extension/manifest.json')).version, version);
    assert.equal(JSON.parse(read('extension/manifest.firefox.json')).version, version);
    assert.equal(JSON.parse(read('manifest.webmanifest')).version, version);
    assert.match(read('app.js'), new RegExp(`const APP_VERSION = '${version.replaceAll('.', '\\.')}'`));
    const userscript = read('MediaHunter_Lite.user.js');
    assert.match(userscript, new RegExp(`@version\\s+${version.replaceAll('.', '\\.')}`));
    assert.match(userscript, new RegExp(`MEDIAHUNTER_VERSION = '${version.replaceAll('.', '\\.')}'`));
    assert.match(read('sw.js'), new RegExp(`imagexpert-v${version.replaceAll('.', '\\.')}`));
    assert.match(read('README.md'), new RegExp(`version-${expected.replaceAll('-', '--')}-[a-z0-9]+`, 'i'));
    assert.match(read('CHANGELOG.md'), new RegExp(`## \\[${expected.replaceAll('.', '\\.')}\\]`));
});

check('branding and metadata reference shipped assets only', () => {
    const html = read('index.html');
    const pwa = JSON.parse(read('manifest.webmanifest'));
    assert.match(html, /<title>ImageXpert/);
    assert.doesNotMatch(html, /banner\.png|ReverseSearch/);
    assert.equal(pwa.background_color, releaseMetadata.theme.background);
    assert.equal(pwa.theme_color, releaseMetadata.theme.color);
    assert.match(html, new RegExp(`<meta name="theme-color" content="${releaseMetadata.theme.color}">`));
    assert.match(read('app.css'), new RegExp(`--bg: ${releaseMetadata.theme.background}`));
    for (const asset of ['app-core.js', 'app.css', 'app.js', 'i18n.js', 'manifest.webmanifest']) {
        assert.equal(fs.existsSync(path.join(root, asset)), true, `${asset} is missing`);
    }
    for (const size of releaseMetadata.icons.pwa) {
        const file = `icons/icon-${size}.png`;
        assert.deepEqual(pngDimensions(file), [size, size], `${file} dimensions drifted`);
    }
    for (const size of releaseMetadata.icons.extension) {
        const file = `extension/icons/icon-${size}.png`;
        assert.deepEqual(pngDimensions(file), [size, size], `${file} dimensions drifted`);
    }
    for (const file of [
        'assets/marketing/brand-mark.png',
        'icons/icon-32.png',
        'icons/icon-192.png',
        'icons/icon-512.png',
        'extension/icons/icon-16.png',
        'extension/icons/icon-32.png',
        'extension/icons/icon-48.png',
        'extension/icons/icon-128.png'
    ]) {
        assert.equal(pngColorType(file), 6, `${file} must be a true RGBA PNG`);
    }
    assert.equal(read('icons/icon.svg'), read('assets/concepts/2026-09-13-marketing/identity-review/selected-master.svg'));
    assert.equal(read('icons/icon.svg'), read('assets/marketing/brand-mark.svg'));
    assert.match(read('app.css'), /url\('\.\/icons\/icon-32\.png'\)/);
    assert.deepEqual(pwa.icons.map(({ src, sizes }) => [src, sizes]), [
        ['icons/icon-192.png', '192x192'],
        ['icons/icon-512.png', '512x512']
    ]);
    assert.equal(fs.existsSync(path.join(root, 'icon.png')), false, 'legacy root icon should not be shipped');
    assert.equal(fs.existsSync(path.join(root, 'extension/icon.png')), false, 'legacy extension icon should not be shipped');
});

check('README marketing visuals are evergreen and referenced once', () => {
    const readme = read('README.md');
    const hero = 'assets/marketing/hero.png';
    assert.equal(readme.split(/\r?\n/)[0], `![ImageXpert private reverse image search workspace](${hero})`);
    assert.equal(occurrences(readme, hero), 1, 'README must reference the hero exactly once');
    assert.deepEqual(pngDimensions(hero), [1600, 900]);
    for (const screenshot of [
        'assets/screenshots/analysis.png',
        'assets/screenshots/dispatch-queue.png',
        'assets/screenshots/history-settings.png'
    ]) {
        assert.equal(occurrences(readme, screenshot), 1, `${screenshot} must appear once in README`);
        assert.deepEqual(pngDimensions(screenshot), [1600, 1000]);
    }
    const heroSource = read('assets/concepts/2026-09-13-marketing/source/hero.html');
    assert.match(heroSource, /evergreen:no-release-number/);
    assert.doesNotMatch(heroSource, /v\d+\.\d+/i, 'hero source must not contain a release number');
});

check('PWA and extension security contracts are valid', () => {
    const html = read('index.html');
    assert.match(html, /Content-Security-Policy[^>]+script-src 'self'/);
    assert.doesNotMatch(html, /<style\b|<script>(?:.|\n)*?<\/script>|style=|fonts\.googleapis|fonts\.gstatic/);
    assert.match(html, /<script type="module" src="\.\/app\.js"><\/script>/);
    for (const moduleName of [
        'media-controller.js',
        'provenance-controller.mjs',
        'dispatch-controller.js',
        'storage-case-controller.js',
        'settings-portability-controller.js',
        'history-controller.js',
        'duplicate-controller.js',
        'upload-policy-controller.js',
        'engine-controller.mjs',
        'service-worker-controller.js',
        'ui-controller.js'
    ]) {
        assert.equal(fs.existsSync(path.join(root, 'modules', moduleName)), true, `${moduleName} is missing`);
        assert.match(read('app.js'), new RegExp(`modules/${moduleName.replace('.', '\\.')}`));
    }
    const extension = JSON.parse(read('extension/manifest.json'));
    assert.equal(extension.manifest_version, 3);
    assert.equal(extension.default_locale, 'en');
    assert.equal(JSON.parse(read('extension/_locales/en/messages.json')).extensionName.message, 'ImageXpert Companion');
    assert.equal(JSON.parse(read('extension/_locales/es/messages.json')).extensionName.message, 'Complemento ImageXpert');
    assert.deepEqual(extension.permissions, ['contextMenus']);
    const firefox = JSON.parse(read('extension/manifest.firefox.json'));
    assert.deepEqual(firefox.browser_specific_settings.gecko.data_collection_permissions, {
        required: ['none']
    });
    assert.deepEqual(extension.icons, {
        16: 'icons/icon-16.png',
        32: 'icons/icon-32.png',
        48: 'icons/icon-48.png',
        128: 'icons/icon-128.png'
    });
    assert.match(extension.content_security_policy.extension_pages, /script-src 'self'/);
    const sw = read('sw.js');
    assert.match(sw, /url\.origin !== self\.location\.origin/);
    assert.doesNotMatch(sw, /MediaHunter_Lite\.user\.js/);
});

check('userscript privileges match the documented least-privilege boundary', () => {
    const userscript = read('MediaHunter_Lite.user.js');
    const grants = [...userscript.matchAll(/^\/\/ @grant\s+(\S+)$/gm)].map((match) => match[1]);
    assert.deepEqual(grants, [
        'GM_addStyle',
        'GM_openInTab',
        'GM_xmlhttpRequest',
        'GM_download',
        'GM_setValue',
        'GM_getValue',
        'GM_setClipboard',
        'GM_registerMenuCommand'
    ]);
    const connects = [...userscript.matchAll(/^\/\/ @connect\s+(\S+)$/gm)].map((match) => match[1]);
    assert.deepEqual(connects, ['unsplash.com', 'pexels.com', 'pixabay.com', 'mixkit.co', 'youtube.com', 'wikimedia.org']);
    assert.doesNotMatch(userscript, /GM_xmlhttpRequest\(\{/);
    assert.match(userscript, /anonymous: true/);
    assert.match(read('README.md'), /MediaHunter userscript permissions/);
});

check('optional C2PA adapter stays local and rejects affected SDK contracts', () => {
    const provenance = read('modules/provenance-controller.mjs');
    assert.match(provenance, /MINIMUM_C2PA_WEB_VERSION = '0\.8\.3'/);
    assert.match(provenance, /adapter\.execution !== 'worker'/);
    assert.match(provenance, /adapter\.abortable !== true/);
    assert.doesNotMatch(read('index.html'), /<script[^>]+src="https:/);
    assert.match(read('README.md'), /ImageXpertC2PAAdapter/);
});

check('service-worker updates require explicit recoverable activation', () => {
    const worker = read('sw.js');
    assert.doesNotMatch(worker, /\.then\(\(\) => self\.skipWaiting\(\)\)/);
    assert.match(worker, /event\.data\?\.type === 'SKIP_WAITING'/);
    assert.match(worker, /caches\.delete\(CACHE_NAME\)/);
    assert.match(worker, /const cached = await cache\.match\(event\.request\)/);
    const controller = read('modules/service-worker-controller.js');
    assert.match(controller, /beforeActivate/);
    assert.match(controller, /waiting\.postMessage\(\{ type: 'SKIP_WAITING' \}\)/);
    const smoke = read('tests/browser-smoke.js');
    assert.match(smoke, /broken-install/);
    assert.match(smoke, /imagexpert-stale-smoke/);
    assert.match(smoke, /restored remote investigation/);
});

check('engine lifecycle metadata and verifier are shipped', () => {
    const engineModule = read('modules/engine-controller.mjs');
    for (const field of ['dispatchMethod', 'privacyClass', 'lastVerified', "state: 'active'"]) {
        assert.match(engineModule, new RegExp(field));
    }
    assert.match(read('package.json'), /"check:engines": "node scripts\/check-engines\.mjs"/);
    assert.match(read('scripts/check-engines.mjs'), /deterministicValid/);
    assert.match(read('README.md'), /npm run check:engines/);
});

check('accessibility interaction contracts are test-enforced', () => {
    const html = read('index.html');
    assert.match(html, /class="skip-link"/);
    assert.match(html, /id="roiCanvas"[^>]+tabindex="0"/);
    assert.match(html, /role="dialog"[^>]+inert/);
    assert.match(read('app.css'), /prefers-reduced-motion: reduce/);
    const smoke = read('tests/browser-smoke.js');
    assert.match(smoke, /Accessibility\.getFullAXTree/);
    assert.match(smoke, /contrastFailures/);
    assert.match(smoke, /640, 320/);
});

check('laptop-height first-viewport contracts are test-enforced', () => {
    assert.match(read('app.css'), /min-width: 769px\) and \(max-height: 800px/);
    const smoke = read('tests/browser-smoke.js');
    assert.match(smoke, /\[\[1366, 768\], \[1280, 720\]\]/);
    assert.match(smoke, /rotateReachable/);
    assert.match(smoke, /engineCollapsed/);
});

check('help is task-oriented and derived from engine capabilities', () => {
    const html = read('index.html');
    assert.doesNotMatch(html, /Fully Automatic|Always allow popups|\bBest for\b/);
    assert.match(html, /per-engine queue/);
    assert.match(html, /CORS/);
    assert.match(read('modules/engine-controller.mjs'), /engineGuidanceGroups/);
    assert.match(read('tests/browser-smoke.js'), /Biometric intent/);
});

check('local release packaging is deterministic and leaves no hosted workflow', () => {
    const workflowDirectory = path.join(root, '.github', 'workflows');
    const workflows = fs.existsSync(workflowDirectory)
        ? fs.readdirSync(workflowDirectory).filter((name) => !name.startsWith('.'))
        : [];
    assert.deepEqual(workflows, []);
    const browserSmoke = read('tests/browser-smoke.js');
    assert.doesNotMatch(browserSmoke, /litterbox\.catbox\.moe\/resources\/internals/);
    const packaging = read('scripts/package.ps1');
    assert.match(packaging, /System32\\tar\.exe/);
    assert.doesNotMatch(packaging, /Compress-Archive/);
    assert.match(read('package.json'), /scripts\/package-crx\.mjs/);
    assert.match(read('package.json'), /scripts\/write-checksums\.mjs/);
});

check('engine and external URL schemes are HTTPS', () => {
    const combined = `${read('index.html')}\n${read('extension/background.js')}\n${read('MediaHunter_Lite.user.js')}`;
    const urls = combined.match(/https?:\/\/[^\s"'`)]+/g) || [];
    const insecure = urls.filter((url) => url.startsWith('http://') && !url.includes('127.0.0.1'));
    assert.deepEqual(insecure, []);
});

check('release archives match the current version and allowlists', () => {
    const chromeZip = path.join(root, 'dist', `ImageXpert-Chrome-${expected}.zip`);
    const edgeZip = path.join(root, 'dist', `ImageXpert-Edge-${expected}.zip`);
    const firefoxZip = path.join(root, 'dist', `ImageXpert-Firefox-${expected}.zip`);
    const siteZip = path.join(root, 'dist', `ImageXpert-${expected}-site.zip`);
    const crx = path.join(root, 'dist', `ImageXpert-Chrome-${expected}.crx`);
    const userscript = path.join(root, 'dist', `MediaHunter-Lite-${expected}.user.js`);
    const checksums = path.join(root, 'dist', `ImageXpert-${expected}-checksums.txt`);
    assert.equal(fs.existsSync(chromeZip), true, `missing ${path.basename(chromeZip)}`);
    assert.equal(fs.existsSync(edgeZip), true, `missing ${path.basename(edgeZip)}`);
    assert.equal(fs.existsSync(firefoxZip), true, `missing ${path.basename(firefoxZip)}`);
    assert.equal(fs.existsSync(siteZip), true, `missing ${path.basename(siteZip)}`);
    assert.equal(fs.existsSync(crx), true, `missing ${path.basename(crx)}`);
    assert.equal(fs.existsSync(userscript), true, `missing ${path.basename(userscript)}`);
    assert.equal(fs.existsSync(checksums), true, `missing ${path.basename(checksums)}`);
    const filesIn = (archive) => zipEntries(archive).filter((entry) => !entry.endsWith('/'));
    for (const archive of [chromeZip, edgeZip, firefoxZip, siteZip]) {
        assert.deepEqual(zipEntries(archive).filter((entry) => entry.includes('\\')), [], `${path.basename(archive)} has backslash paths`);
    }
    assert.deepEqual(filesIn(chromeZip).sort(), [
        '_locales/en/messages.json',
        '_locales/es/messages.json',
        'background.js',
        'icons/icon-16.png',
        'icons/icon-32.png',
        'icons/icon-48.png',
        'icons/icon-128.png',
        'manifest.json'
    ].sort());
    assert.deepEqual(filesIn(edgeZip).sort(), filesIn(chromeZip).sort());
    assert.deepEqual(filesIn(firefoxZip).sort(), filesIn(chromeZip).sort());
    const firefoxManifestEntry = filesIn(firefoxZip).find((entry) => entry === 'manifest.json');
    assert.equal(firefoxManifestEntry, 'manifest.json');
    assert.deepEqual(filesIn(siteZip).sort(), [
        'CHANGELOG.md',
        'ImageXpert.html',
        'LICENSE',
        'MediaHunter_Lite.user.js',
        'README.md',
        'app-core.js',
        'app.css',
        'app.js',
        'assets/marketing/brand-mark.png',
        'assets/marketing/brand-mark.svg',
        'assets/marketing/hero.png',
        'assets/screenshots/analysis.png',
        'assets/screenshots/dispatch-queue.png',
        'assets/screenshots/history-settings.png',
        'extension/background.js',
        'extension/_locales/en/messages.json',
        'extension/_locales/es/messages.json',
        'extension/icons/icon-16.png',
        'extension/icons/icon-32.png',
        'extension/icons/icon-48.png',
        'extension/icons/icon-128.png',
        'extension/manifest.json',
        'extension/manifest.firefox.json',
        'icons/icon.svg',
        'icons/icon-32.png',
        'icons/icon-192.png',
        'icons/icon-512.png',
        'i18n.js',
        'index.html',
        'manifest.webmanifest',
        'modules/dispatch-controller.js',
        'modules/engine-controller.mjs',
        'modules/media-controller.js',
        'modules/provenance-controller.mjs',
        'modules/service-worker-controller.js',
        'modules/storage-case-controller.js',
        'modules/settings-portability-controller.js',
        'modules/history-controller.js',
        'modules/duplicate-controller.js',
        'modules/ui-controller.js',
        'modules/upload-policy-controller.js',
        'sw.js',
        'version.json'
    ].sort());
    const expectedDist = [
        path.basename(chromeZip),
        path.basename(edgeZip),
        path.basename(firefoxZip),
        path.basename(siteZip),
        path.basename(crx),
        path.basename(userscript),
        path.basename(checksums)
    ].sort();
    assert.deepEqual(fs.readdirSync(path.join(root, 'dist')).sort(), expectedDist, 'dist contains stale or missing files');
    const checksumText = fs.readFileSync(checksums, 'utf8');
    for (const name of expectedDist.filter((item) => item !== path.basename(checksums))) {
        const digest = createHash('sha256').update(fs.readFileSync(path.join(root, 'dist', name))).digest('hex');
        assert.match(checksumText, new RegExp(`^${digest}  ${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'));
    }
});
