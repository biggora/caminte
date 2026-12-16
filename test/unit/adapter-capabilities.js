'use strict';

const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const registry = require('../../lib/adapter-registry.json');

describe('Adapter capabilities match behavior', function () {
    this.timeout(15000);
    for (const name of Object.keys(registry)) {
        it(name + ': checks migration effects, raw queries and transaction dispatch', function () {
            // A separate process keeps stub drivers out of other suites' module caches.
            execFileSync(process.execPath, ['test/lib/check-adapter-capabilities.js', name], {
                cwd: path.resolve(__dirname, '../..'), encoding: 'utf8', timeout: 10000
            });
        });
    }
    for (const [name, incorrect] of [
        ['mongodb', { autoupdate: 'primary-index' }],
        ['tingodb', { autoupdate: 'noop' }],
        ['cassandra', { automigrate: 'noop' }],
        ['postgres', { transactions: true }],
        ['http', { runtime: 'node' }]
    ]) {
        it('rejects an incorrect declaration for ' + name, function () {
            const capabilities = { ...registry[name].capabilities, ...incorrect };
            assert.throws(() => execFileSync(process.execPath,
                ['test/lib/check-adapter-capabilities.js', name, JSON.stringify(capabilities)], {
                    cwd: path.resolve(__dirname, '../..'), encoding: 'utf8', timeout: 10000, stdio: 'pipe'
                }), error => error.status !== 0 && /AssertionError/.test(error.stderr));
        });
    }
});
