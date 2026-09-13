'use strict';

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

function argument(name, fallback) {
    const index = process.argv.indexOf(`--${name}`);
    return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const root = path.resolve(argument('root', 'C:\\repos\\ImageXpert'));
const output = path.resolve(argument('out', path.join(root, 'assets', 'concepts', '2026-09-13-marketing', 'captures')));
const label = argument('label', 'capture');
const demoRoot = path.resolve(argument('demo', path.join(root, 'assets', 'concepts', '2026-09-13-marketing', 'demo')));
const httpPort = 21800 + (process.pid % 500);
const debugPort = 22400 + (process.pid % 500);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'imagexpert-marketing-'));
const browserCandidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];
const browserPath = browserCandidates.find(fs.existsSync);

if (!browserPath) throw new Error('Chrome or Edge was not found');

const mimeTypes = {
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.png': 'image/png',
    '.webmanifest': 'application/manifest+json'
};

const demoRoutes = {
    '/__demo/bridge.png': path.join(demoRoot, 'bridge-source-original.png'),
    '/__demo/bridge-variant-a.png': path.join(demoRoot, 'bridge-variant-a.png'),
    '/__demo/bridge-variant-b.png': path.join(demoRoot, 'bridge-variant-b.png')
};

const server = http.createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, `http://127.0.0.1:${httpPort}`).pathname);
    const demo = demoRoutes[pathname];
    if (demo) {
        if (!fs.existsSync(demo)) {
            response.writeHead(404).end('Missing demo');
            return;
        }
        response.setHeader('Content-Type', 'image/png');
        fs.createReadStream(demo).pipe(response);
        return;
    }
    const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const target = path.resolve(root, relative);
    if (!target.startsWith(`${root}${path.sep}`) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
        response.writeHead(404).end('Not found');
        return;
    }
    response.setHeader('Content-Type', mimeTypes[path.extname(target)] || 'application/octet-stream');
    fs.createReadStream(target).pipe(response);
});

class CdpClient {
    constructor(url) {
        this.nextId = 1;
        this.pending = new Map();
        this.events = [];
        this.socket = new WebSocket(url);
        this.ready = new Promise((resolve, reject) => {
            this.socket.addEventListener('open', resolve, { once: true });
            this.socket.addEventListener('error', reject, { once: true });
        });
        this.socket.addEventListener('message', (event) => {
            const message = JSON.parse(event.data);
            if (!message.id) {
                this.events.push(message);
                return;
            }
            const pending = this.pending.get(message.id);
            if (!pending) return;
            this.pending.delete(message.id);
            if (message.error) pending.reject(new Error(message.error.message));
            else pending.resolve(message.result);
        });
    }

    async send(method, params = {}) {
        await this.ready;
        const id = this.nextId++;
        const response = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
        this.socket.send(JSON.stringify({ id, method, params }));
        return response;
    }

    async evaluate(expression) {
        const result = await this.send('Runtime.evaluate', {
            expression,
            awaitPromise: true,
            returnByValue: true
        });
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
        return result.result.value;
    }

    close() {
        this.socket.close();
    }
}

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function waitForPage() {
    for (let attempt = 0; attempt < 80; attempt += 1) {
        try {
            const pages = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
            const page = pages.find((entry) => entry.type === 'page');
            if (page) return page;
        } catch {
            // Browser startup is still in progress.
        }
        await wait(100);
    }
    throw new Error('Timed out waiting for the headless browser');
}

async function waitForApp(client) {
    for (let attempt = 0; attempt < 80; attempt += 1) {
        try {
            if (await client.evaluate('Boolean(window.__ImageXpertTest)')) return;
        } catch {
            // Navigation is replacing the runtime context.
        }
        await wait(100);
    }
    throw new Error('Timed out waiting for ImageXpert');
}

async function capture(client, name) {
    const shot = await client.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: false
    });
    const file = path.join(output, `${label}-${name}.png`);
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    return file;
}

async function main() {
    fs.mkdirSync(output, { recursive: true });
    await new Promise((resolve) => server.listen(httpPort, '127.0.0.1', resolve));
    const browser = spawn(browserPath, [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--no-first-run',
        '--no-default-browser-check',
        `--remote-debugging-port=${debugPort}`,
        `--user-data-dir=${profile}`,
        'about:blank'
    ], { stdio: 'ignore', windowsHide: true });

    let client;
    const files = [];
    try {
        const page = await waitForPage();
        client = new CdpClient(page.webSocketDebuggerUrl);
        await client.send('Page.enable');
        await client.send('Runtime.enable');
        await client.send('Log.enable');
        await client.send('Emulation.setDeviceMetricsOverride', {
            width: 1600,
            height: 1000,
            deviceScaleFactor: 1,
            mobile: false
        });
        await client.send('Page.navigate', { url: `http://127.0.0.1:${httpPort}/` });
        await waitForApp(client);
        await wait(500);
        await client.evaluate("document.getElementById('lifecycleBanner').hidden = true");
        files.push(await capture(client, 'workspace'));

        await client.evaluate(`(async () => {
            const hooks = window.__ImageXpertTest;
            hooks.setSettings({ noUpload: true, autoSearch: false, saveHistory: true });
            const blob = await fetch('/__demo/bridge.png').then((response) => response.blob());
            await hooks.loadFromFile(new File([blob], 'bridge-at-blue-hour.png', { type: 'image/png' }), true);
        })()`);
        await wait(1200);
        files.push(await capture(client, 'analysis'));

        await client.evaluate(`(async () => {
            const hooks = window.__ImageXpertTest;
            await hooks.performSearch(hooks.getState().source, true);
            document.getElementById('toast').classList.remove('show', 'error');
            document.getElementById('dispatchPanel').scrollIntoView({ block: 'start' });
        })()`);
        await wait(500);
        files.push(await capture(client, 'dispatch-queue'));
        await client.evaluate('window.scrollTo(0, 0)');

        await client.evaluate(`(async () => {
            const hooks = window.__ImageXpertTest;
            const urls = ['/__demo/bridge.png', '/__demo/bridge-variant-a.png', '/__demo/bridge-variant-b.png'];
            const names = ['bridge-original.png', 'bridge-crop.png', 'bridge-color-study.png'];
            const blobs = await Promise.all(urls.map((url) => fetch(url).then((response) => response.blob())));
            const files = blobs.map((blob, index) => new File([blob], names[index], { type: 'image/png', lastModified: 1720000000000 + index }));
            await hooks.loadFromFiles(files);
        })()`);
        await wait(1800);
        files.push(await capture(client, 'batch-review'));

        await client.evaluate(`(() => {
            const now = Date.now();
            window.__ImageXpertTest.setHistory([
                { id: 'demo-1', url: 'https://images.example/bridge-original.jpg', thumb: '', time: now - 720000, engines: ['google', 'tineye'], sourceType: 'remote', dispatches: [{ engine: 'google', status: 'opened' }] },
                { id: 'demo-2', url: 'https://images.example/bridge-detail.jpg', thumb: '', time: now - 3600000, engines: ['yandex'], sourceType: 'remote', dispatches: [{ engine: 'yandex', status: 'queued' }] },
                { id: 'demo-3', url: 'https://litterbox.example/expired.png', thumb: '', time: now - 7200000, engines: ['bing'], sourceType: 'hosted', hostedAt: now - 7200000, expiresAt: now - 3600000, dispatches: [{ engine: 'bing', status: 'manual-only' }] }
            ]);
            document.getElementById('toast').classList.remove('show', 'error');
            document.getElementById('historyBtn').click();
        })()`);
        await wait(500);
        files.push(await capture(client, 'history-settings'));

        await client.evaluate(`(() => {
            document.getElementById('panelClose').click();
            document.getElementById('helpBtn').click();
        })()`);
        await wait(350);
        files.push(await capture(client, 'workflow-help'));

        await client.send('Emulation.setDeviceMetricsOverride', {
            width: 390,
            height: 844,
            deviceScaleFactor: 1,
            mobile: true
        });
        await client.send('Page.reload', { ignoreCache: true });
        await waitForApp(client);
        await wait(450);
        await client.evaluate("document.getElementById('lifecycleBanner').hidden = true");
        files.push(await capture(client, 'mobile'));

        const evidence = await client.evaluate(`({
            title: document.title,
            heading: document.getElementById('workspaceTitle')?.textContent || '',
            engineCount: document.querySelectorAll('.engine-toggle').length,
            localOnlyVisible: Boolean(document.getElementById('privacyModeLabel')),
            testHooks: Boolean(window.__ImageXpertTest),
            viewport: { width: innerWidth, height: innerHeight }
        })`);
        fs.writeFileSync(path.join(output, `${label}-capture-evidence.json`), `${JSON.stringify({
            capturedAt: new Date().toISOString(),
            browserPath,
            root,
            demoRoot,
            files: files.map((file) => path.basename(file)),
            evidence
        }, null, 2)}\n`);
        process.stdout.write(`${JSON.stringify({ files, evidence })}\n`);
    } finally {
        if (client) client.close();
        browser.kill();
        server.close();
        await wait(250);
        fs.rmSync(profile, { recursive: true, force: true });
    }
}

main().catch((error) => {
    process.stderr.write(`${error.stack}\n`);
    process.exitCode = 1;
});
