import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyCrx3 } from './crx3.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(fs.readFileSync(path.join(root, 'version.json'), 'utf8')).version;
const zipPath = path.join(root, 'dist', `ImageXpert-Chrome-v${version}.zip`);
const crxPath = path.join(root, 'dist', `ImageXpert-Chrome-v${version}.crx`);
const result = verifyCrx3(fs.readFileSync(crxPath));

assert.equal(result.valid, true, result.reason);
assert.equal(result.payloadBytes, fs.statSync(zipPath).size, 'CRX payload does not match the Chrome ZIP');
process.stdout.write(`ok - CRX3 signature, crx_id, payload, and ZIP paths verify (${result.keyFingerprint})\n`);
