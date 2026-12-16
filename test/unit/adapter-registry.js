'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

describe('Adapter registry', function () {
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
assert.ok(registry.postgres.aliases.includes('postgresql'));
assert.ok(registry.arango.aliases.includes('arangodb'));
`], { cwd: path.resolve(__dirname, '../..'), encoding: 'utf8', timeout: 5000 });
    });
});
