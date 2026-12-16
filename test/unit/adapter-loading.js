'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

// Every resolver/cache change and fixture package lives in a separate process.
function isolated(source) {
    return execFileSync(process.execPath, ['-e', `
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const utils = require('./lib/utils');
const { Schema } = require('./');
const base = fs.realpathSync(os.tmpdir());
const temporary = fs.mkdtempSync(path.join(base, 'caminte-loader-'));
const modules = path.join(temporary, 'node_modules');
require.cache[require.resolve('./lib/schema')].paths.unshift(modules);
require.cache[require.resolve('./lib/utils')].paths.unshift(modules);
const adapterSource = 'exports.initialize = function (schema, callback) { schema.adapter = {}; callback(); };';
function fixture(name, source, manifest = {}) {
    const directory = path.join(modules, name);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'package.json'), JSON.stringify({ name, main: 'index.js', ...manifest }));
    fs.writeFileSync(path.join(directory, 'index.js'), source);
    return path.join(directory, 'index.js');
}
try {
${source}
} finally {
    assert.equal(path.dirname(fs.realpathSync(temporary)), base);
    assert.ok(path.basename(temporary).startsWith('caminte-loader-'));
    fs.rmSync(temporary, { recursive: true, force: true });
}
`], {
        cwd: path.resolve(__dirname, '../..'), encoding: 'utf8', timeout: 10000,
        env: { ...process.env, NODE_PATH: '' }
    });
}

describe('Adapter loading', function () {
    this.timeout(15000);

    it('normalizes old and new aliases to the same built-in module, ignoring case', function () {
        isolated(`
const aliases = {
    sqlite: 'sqlite3', mysqldb: 'mysql', mariadb: 'mysql', mongo: 'mongodb',
    couchdb: 'nano', couch: 'nano', rethink: 'rethinkdb',
    postgresql: 'postgres', arangodb: 'arango'
};
for (const name of new Set(Object.values(aliases))) {
    const filename = require.resolve('./lib/adapters/' + name);
    require.cache[filename] = { id: filename, filename, loaded: true,
        exports: { initialize(schema, callback) { schema.adapter = {}; callback(); } } };
}
for (const [alias, name] of Object.entries(aliases)) {
    for (const input of [alias, alias.toUpperCase(), name]) {
        const settings = {};
        const schema = new Schema(input, settings);
        assert.equal(schema.name, name);
        assert.equal(schema.settings, settings);
        assert.equal(schema.connected, true);
    }
}
`);
    });

    it('keeps adapter objects and legacy relative built-in names working', function () {
        isolated(`
const object = { name: 'CustomName', initialize(schema, callback) {
    schema.adapter = {}; callback();
} };
const schema = new Schema(object, {});
assert.equal(schema.name, 'CustomName');
assert.equal(schema.connected, true);
assert.equal(new Schema('./memory').adapter.name, 'memory');
`);
    });

    it('loads absolute adapter paths without lowercasing them', function () {
        isolated(`
const filename = path.join(temporary, 'MixedCaseAdapter.js');
fs.writeFileSync(filename, adapterSource);
const schema = new Schema(filename, {});
assert.equal(schema.name, filename);
assert.equal(schema.connected, true);
`);
    });

    it('keeps external caminte-<name> adapters and case-insensitive names working', function () {
        isolated(`
fixture('caminte-fixture', adapterSource);
const schema = new Schema('FiXtUrE', {});
assert.equal(schema.name, 'fixture');
assert.equal(schema.connected, true);
`);
    });

    it('reports an unknown adapter without recommending a package from a typo', function () {
        isolated(`
assert.throws(() => new Schema('postgress'), error => {
    assert.ok(error instanceof utils.errors.AdapterError);
    assert.equal(error.code, 'UNKNOWN_ADAPTER');
    assert.equal(error.adapter, 'postgress');
    assert.equal(error.cause.code, 'MODULE_NOT_FOUND');
    assert.match(error.message, /Built-in adapters:/);
    assert.match(error.message, /postgres/);
    assert.doesNotMatch(error.message, /npm install/);
    return true;
});
`);
    });

    it('reports only an actually missing driver and preserves its module and cause', function () {
        const output = isolated(`
assert.throws(() => utils.safeRequire('fixture-missing-driver'), error => {
    assert.ok(error instanceof utils.errors.AdapterError);
    assert.equal(error.code, 'DRIVER_NOT_INSTALLED');
    assert.equal(error.module, 'fixture-missing-driver');
    assert.equal(error.cause.code, 'MODULE_NOT_FOUND');
    assert.match(error.message, /npm install fixture-missing-driver/);
    return true;
});
`);
        assert.equal(output, '', 'Loading errors must not also print to stdout');
    });

    for (const entry of ['driver', 'external adapter']) {
        it('preserves a missing transitive dependency in an installed ' + entry, function () {
            isolated(`
const name = ${JSON.stringify(entry === 'driver' ? 'fixture-driver' : 'caminte-fixture')};
fixture(name, "require('./missing-dependency');");
assert.throws(() => ${entry === 'driver' ? "utils.safeRequire(name)" : "new Schema('fixture', {})"}, error => {
    assert.equal(error.code, 'MODULE_NOT_FOUND');
    assert.match(error.message, /missing-dependency/);
    assert.equal(error.cause, undefined);
    assert.doesNotMatch(error.message, /npm install/);
    return true;
});
`);
        });

        it('preserves a native/runtime error in an installed ' + entry, function () {
            isolated(`
const name = ${JSON.stringify(entry === 'driver' ? 'fixture-driver' : 'caminte-fixture')};
global.fixtureError = Object.assign(new Error('GLIBC_2.38 not found'), { code: 'ERR_DLOPEN_FAILED' });
fixture(name, 'throw global.fixtureError;');
assert.throws(() => ${entry === 'driver' ? "utils.safeRequire(name)" : "new Schema('fixture', {})"}, error => {
    assert.equal(error, global.fixtureError);
    return true;
});
`);
        });

        it('preserves syntax errors in an installed ' + entry, function () {
            isolated(`
const name = ${JSON.stringify(entry === 'driver' ? 'fixture-driver' : 'caminte-fixture')};
fixture(name, 'module.exports = ;');
assert.throws(() => ${entry === 'driver' ? "utils.safeRequire(name)" : "new Schema('fixture', {})"}, SyntaxError);
`);
        });

        it('does not call an installed ' + entry + ' with a broken entry point missing', function () {
            isolated(`
const name = ${JSON.stringify(entry === 'driver' ? 'fixture-driver' : 'caminte-fixture')};
const filename = fixture(name, '', { main: 'missing-entry.js' });
fs.unlinkSync(filename); // Otherwise Node legitimately falls back to index.js.
assert.throws(() => ${entry === 'driver' ? "utils.safeRequire(name)" : "new Schema('fixture', {})"}, error => {
    assert.equal(error.code, 'MODULE_NOT_FOUND');
    assert.match(error.message, /missing-entry/);
    assert.doesNotMatch(error.message, /npm install/);
    return true;
});
`);
        });
    }

    it('matches each registry driver to the actual adapter load without starting a database', function () {
        const registry = require('../../lib/adapter-registry.json');
        for (const [name, definition] of Object.entries(registry)) {
            if (definition.driver === null) {
                continue;
            }
            isolated(`
const Module = require('node:module');
const original = Module._resolveFilename;
const driver = ${JSON.stringify(definition.driver)};
const missing = Object.assign(new Error("Cannot find module '" + driver + "'"), { code: 'MODULE_NOT_FOUND' });
Module._resolveFilename = function (request) {
    if (request === driver) { throw missing; }
    if (!request.startsWith('.') && !path.isAbsolute(request) && !Module.isBuiltin(request)) {
        assert.fail('Unexpected driver: ' + request);
    }
    return original.apply(this, arguments);
};
assert.throws(() => new Schema(${JSON.stringify(name)}, {}), error => {
    assert.ok(error instanceof utils.errors.AdapterError);
    assert.equal(error.code, 'DRIVER_NOT_INSTALLED');
    assert.equal(error.module, driver);
    assert.equal(error.adapter, ${JSON.stringify(name)});
    assert.equal(error.cause, missing);
    assert.ok(error.message.includes('npm install ' + driver));
    return true;
});
`);
        }
    });
});
