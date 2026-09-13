import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(fs.readFileSync(path.join(root, 'version.json'), 'utf8')).version;
const dist = path.join(root, 'dist');
const checksumName = `ImageXpert-v${version}-checksums.txt`;
const names = fs.readdirSync(dist)
    .filter((name) => name !== checksumName && fs.statSync(path.join(dist, name)).isFile())
    .sort((left, right) => left.localeCompare(right, 'en'));
const lines = names.map((name) => {
    const hash = createHash('sha256').update(fs.readFileSync(path.join(dist, name))).digest('hex');
    return `${hash}  ${name}`;
});
fs.writeFileSync(path.join(dist, checksumName), `${lines.join('\n')}\n`);
process.stdout.write(`Created ${path.join(dist, checksumName)}\n`);
