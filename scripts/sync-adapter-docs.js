'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const registry = require('../lib/adapter-registry.json');

assert.ok(process.argv.length === 2 ||
    (process.argv.length === 3 && process.argv[2] === '--check'),
    'Usage: node scripts/sync-adapter-docs.js [--check]');
const filename = path.resolve(__dirname, '../docs/adapters.md');
const source = fs.readFileSync(filename, 'utf8');
const begin = '<!-- adapter-capabilities:start -->';
const end = '<!-- adapter-capabilities:end -->';
const start = source.indexOf(begin);
const finish = source.indexOf(end);
assert.ok(start !== -1 && finish > start, 'Capability table markers are missing');
const rows = [
    '| Adapter | Runtime | `autoupdate()` | `automigrate()` | `isActual()` check | Transactions | Raw `Model.query()` |',
    '|---|---|---|---|---|---|---|'
];
for (const [name, entry] of Object.entries(registry)) {
    const c = entry.capabilities;
    rows.push('| `' + name + '` | ' + c.runtime + ' | `' + c.autoupdate + '` | `' + c.automigrate +
        '` | ' + (c.isActual ? 'yes' : 'no') + ' | ' + (c.transactions ? 'yes' : 'no') +
        ' | ' + (c.rawQuery ? 'yes' : 'no') + ' |');
}
const eol = source.includes('\r\n') ? '\r\n' : '\n';
const updated = source.slice(0, start) + [begin, ...rows, end].join(eol) + source.slice(finish + end.length);
if (process.argv[2] === '--check') {
    assert.equal(source, updated, 'Run node scripts/sync-adapter-docs.js to update the capability table');
} else {
    fs.writeFileSync(filename, updated);
}
console.log('Adapter capability documentation is synchronized.');
