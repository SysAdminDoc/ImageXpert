import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packCrx3File } from './crx3.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(fs.readFileSync(path.join(root, 'version.json'), 'utf8')).version;
const input = path.join(root, 'dist', `ImageXpert-Chrome-v${version}.zip`);
const output = path.join(root, 'dist', `ImageXpert-Chrome-v${version}.crx`);
const key = path.join(root, '.signing', 'ImageXpert-selfhost.pem');

if (!fs.existsSync(input)) throw new Error(`Missing Chrome package: ${input}`);
const result = await packCrx3File(input, key, output);
process.stdout.write(`${JSON.stringify({ output, ...result })}\n`);
