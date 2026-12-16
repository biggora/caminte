'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync, spawnSync } = require('node:child_process');

describe('Adapter registry', function () {
    it('describes runtime and adapter operations with explicit migration effects', function () {
        const registry = require('../../lib/adapter-registry.json');
        for (const [name, entry] of Object.entries(registry)) {
            const capabilities = entry.capabilities;
            assert.ok(capabilities, name + ' needs capabilities');
            assert.deepEqual(Object.keys(capabilities).sort(),
                ['runtime', 'transactions', 'rawQuery', 'autoupdate', 'automigrate', 'isActual'].sort());
            assert.ok(['node', 'browser'].includes(capabilities.runtime));
            for (const field of ['transactions', 'rawQuery', 'isActual']) {
                assert.equal(typeof capabilities[field], 'boolean', name + '.' + field);
            }
            assert.ok(['noop', 'directory-check', 'tables', 'tables-and-indexes',
                'collections-and-indexes', 'constraints', 'design-documents', 'primary-index'].includes(capabilities.autoupdate));
            assert.ok(['noop', 'drop-and-recreate-tables', 'drop-and-recreate-collections',
                'delete-all-documents', 'autoupdate'].includes(capabilities.automigrate));
        }
    });

    it('keeps the adapter capability table generated from the registry', function () {
        execFileSync(process.execPath, ['scripts/sync-adapter-docs.js', '--check'], {
            cwd: path.resolve(__dirname, '../..'), encoding: 'utf8'
        });
    });

    it('detects documentation drift and regenerates only the marked table', function () {
        const base = fs.realpathSync(os.tmpdir());
        const temporary = fs.mkdtempSync(path.join(base, 'caminte-capability-docs-'));
        try {
            for (const dir of ['scripts', 'lib', 'docs']) {
                fs.mkdirSync(path.join(temporary, dir));
            }
            for (const file of ['scripts/sync-adapter-docs.js', 'lib/adapter-registry.json', 'docs/adapters.md']) {
                fs.copyFileSync(path.resolve(__dirname, '../..', file), path.join(temporary, file));
            }
            const docPath = path.join(temporary, 'docs/adapters.md');
            const original = fs.readFileSync(docPath, 'utf8') + '\nHandwritten note.\n';
            fs.writeFileSync(docPath, original.replace('`memory` | node', '`memory` | browser'));
            const script = path.join(temporary, 'scripts/sync-adapter-docs.js');
            assert.notEqual(spawnSync(process.execPath, [script, '--check']).status, 0);
            execFileSync(process.execPath, [script]);
            assert.equal(fs.readFileSync(docPath, 'utf8'), original);
            execFileSync(process.execPath, [script, '--check']);
        } finally {
            assert.equal(path.dirname(fs.realpathSync(temporary)), base);
            assert.ok(path.basename(temporary).startsWith('caminte-capability-docs-'));
            fs.rmSync(temporary, { recursive: true, force: true });
        }
    });

    it('covers every built-in adapter and has unambiguous aliases and driver names', function () {
        const registry = require('../../lib/adapter-registry.json');
        const adapters = fs.readdirSync(path.resolve(__dirname, '../../lib/adapters'))
            .filter(name => name.endsWith('.js')).map(name => name.slice(0, -3));
        assert.deepEqual(Object.keys(registry).sort(), adapters.sort());
        const names = new Set(adapters);
        for (const [name, definition] of Object.entries(registry)) {
            assert.match(name, /^[a-z][a-z0-9]*$/);
            assert.ok(Array.isArray(definition.aliases));
            for (const alias of definition.aliases) {
                assert.equal(alias, alias.toLowerCase());
                assert.ok(!names.has(alias), 'Duplicate adapter name or alias: ' + alias);
                names.add(alias);
            }
            if (name === 'memory' || name === 'http') {
                assert.equal(definition.driver, null);
            } else {
                assert.equal(typeof definition.driver, 'string');
                assert.ok(definition.driver.length > 0);
            }
        }
    });

    it('can be read without loading any adapter or database driver', function () {
        execFileSync(process.execPath, ['-e', `
const assert = require('node:assert/strict');
const Module = require('node:module');
const original = Module._load;
Module._load = function (request) {
    assert.equal(request, './lib/adapter-registry.json');
    return original.apply(this, arguments);
};
const registry = require('./lib/adapter-registry.json');
assert.equal(registry.memory.capabilities.autoupdate, 'noop');
assert.equal(registry.http.capabilities.runtime, 'browser');
assert.ok(registry.postgres.aliases.includes('postgresql'));
assert.ok(registry.arango.aliases.includes('arangodb'));
`], { cwd: path.resolve(__dirname, '../..'), encoding: 'utf8', timeout: 5000 });
    });
});
