'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const archiveRoot = path.resolve(__dirname, '..');
const output = path.join(archiveRoot, 'asset-manifest.json');

function collect(directory) {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const absolute = path.join(directory, entry.name);
        if (entry.isDirectory()) return collect(absolute);
        if (absolute === output) return [];
        const buffer = fs.readFileSync(absolute);
        return [{
            path: path.relative(archiveRoot, absolute).split(path.sep).join('/'),
            bytes: buffer.length,
            sha256: crypto.createHash('sha256').update(buffer).digest('hex')
        }];
    });
}

const files = collect(archiveRoot).sort((left, right) => left.path.localeCompare(right.path));
fs.writeFileSync(output, `${JSON.stringify({
    archive: '2026-09-13-marketing',
    fileCount: files.length,
    files
}, null, 2)}\n`);
process.stdout.write(`${files.length} files recorded in ${output}\n`);
