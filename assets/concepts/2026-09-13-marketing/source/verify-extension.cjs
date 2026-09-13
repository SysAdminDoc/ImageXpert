'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const extensionRoot = path.resolve(process.argv[2] || '');
const evidenceFile = path.resolve(process.argv[3] || 'extension-evidence.json');
const debugPort = 23100 + (process.pid % 400);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'imagexpert-extension-'));
const browserCandidates = [
    'C:\\Users\\--\\AppData\\Local\\ms-playwright\\chromium-1243\\chrome-win64\\chrome.exe',
    'C:\\Users\\--\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe',
    'C:\\Users\\--\\AppData\\Local\\ms-playwright\\chromium-1228\\chrome-win64\\chrome.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];
const browserPath = browserCandidates.find(fs.existsSync);

if (!fs.existsSync(path.join(extensionRoot, 'manifest.json'))) {
    throw new Error(`Packaged extension manifest was not found in ${extensionRoot}`);
}
if (!browserPath) throw new Error('Chrome or Edge was not found');

class CdpClient {
    constructor(url) {
        this.nextId = 1;
        this.pending = new Map();
        this.socket = new WebSocket(url);
        this.ready = new Promise((resolve, reject) => {
            this.socket.addEventListener('open', resolve, { once: true });
            this.socket.addEventListener('error', reject, { once: true });
        });
        this.socket.addEventListener('message', (event) => {
            const message = JSON.parse(event.data);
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

async function findWorker() {
    for (let attempt = 0; attempt < 120; attempt += 1) {
        try {
            const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
            const workers = targets.filter((target) => target.type === 'service_worker' && target.url.startsWith('chrome-extension://'));
            for (const worker of workers) {
                const probe = new CdpClient(worker.webSocketDebuggerUrl);
                try {
                    await probe.send('Runtime.enable');
                    const manifest = await probe.evaluate('chrome.runtime.getManifest()');
                    if (manifest.name === 'ImageXpert Companion' || manifest.permissions?.includes('contextMenus')) {
                        probe.close();
                        return worker;
                    }
                } finally {
                    probe.close();
                }
            }
        } catch {
            // The browser may still be starting.
        }
        await wait(100);
    }
    throw new Error('The packaged extension did not register a service worker in headless Chrome');
}

async function main() {
    const browser = spawn(browserPath, [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        `--remote-debugging-port=${debugPort}`,
        `--user-data-dir=${profile}`,
        `--disable-extensions-except=${extensionRoot}`,
        `--load-extension=${extensionRoot}`,
        'about:blank'
    ], { stdio: 'ignore', windowsHide: true });

    let client;
    try {
        const worker = await findWorker();
        client = new CdpClient(worker.webSocketDebuggerUrl);
        await client.send('Runtime.enable');
        const manifest = await client.evaluate(`(() => {
            const manifest = chrome.runtime.getManifest();
            return {
                name: manifest.name,
                version: manifest.version,
                manifestVersion: manifest.manifest_version,
                permissions: manifest.permissions,
                defaultLocale: manifest.default_locale,
                serviceWorker: manifest.background?.service_worker,
                runtimeId: chrome.runtime.id
            };
        })()`);
        const evidence = {
            verifiedAt: new Date().toISOString(),
            browser: path.basename(browserPath),
            mode: 'headless private profile',
            packageRoot: extensionRoot,
            targetType: worker.type,
            targetUrl: worker.url,
            manifest
        };
        fs.writeFileSync(evidenceFile, `${JSON.stringify(evidence, null, 2)}\n`);
        process.stdout.write(`${JSON.stringify(evidence)}\n`);
    } finally {
        if (client) client.close();
        const exited = new Promise((resolve) => browser.once('exit', resolve));
        browser.kill();
        await Promise.race([exited, wait(2000)]);
        try {
            fs.rmSync(profile, { recursive: true, force: true });
        } catch (error) {
            process.stderr.write(`warning: temporary profile cleanup deferred: ${error.message}\n`);
        }
    }
}

main().catch((error) => {
    process.stderr.write(`${error.stack || error.message}\n`);
    process.exitCode = 1;
});
