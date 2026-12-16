'use strict';

// Run only in a child process: drivers are replaced before adapters are loaded.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const utils = require('../../lib/utils');
const { Schema } = require('../..');
const name = process.argv[2];
const capabilities = process.argv[3] ? JSON.parse(process.argv[3]) :
    require('../../lib/adapter-registry.json')[name].capabilities;
assert.ok(capabilities, name + ' needs capabilities');
const actions = [];
const client = { close(callback) { if (callback) { callback(); } }, use() {} };
const cursor = { next() { return true; }, toArray(callback) { callback(null, []); } };
const rethink = {
    connect(_settings, callback) { callback(null, client); },
    db() {
        return {
            tableList() { return { run(_connection, callback) { actions.push('tableList'); callback(null, cursor); } }; },
            tableCreate() { return { run(_connection, callback) { actions.push('tableCreate'); callback(); } }; }
        };
    }
};
const drivers = {
    mongoose: { connect() { return {}; } },
    tingodb: () => ({ Db: class { open(callback) { callback(null, client); } } }),
    'riak-js': { getClient() { return { registerListener() {} }; } },
    rethinkdb: rethink,
    couchbase: { QueryScanConsistency: { RequestPlus: 'request_plus' } },
    'neo4j-driver': { session: { READ: 'READ', WRITE: 'WRITE' } }
};
utils.safeRequire = driver => drivers[driver] || {};
const implementation = require('../../lib/adapters/' + name);
const constructors = {
    mysql: 'MySQL', postgres: 'PG', sqlite3: 'SQLite3', firebird: 'Firebird',
    mongodb: 'MongoDB', redis: 'BridgeToRedis', nano: 'NanoAdapter',
    couchbase: 'CouchBase', neo4j: 'Neo4j', arango: 'Arango', cassandra: 'Cassandra'
};
const schema = new Schema('memory', { database: os.tmpdir() });
const Model = schema.define('CapabilityItem', { name: String });
schema.name = name;
let adapter;
if (constructors[name]) {
    adapter = Object.create(implementation[constructors[name]].prototype);
} else {
    implementation.initialize(schema, () => {});
    adapter = schema.adapter;
}
schema.adapter = adapter;
Object.assign(adapter, {
    schema, settings: schema.settings,
    _models: { CapabilityItem: { ...schema.definitions.CapabilityItem, model: Model } },
    _queue: [], _busy: false, _foreignKeys: { CapabilityItem: [] }, collections: {}
});

function statement(sql, ...args) {
    actions.push(sql);
    const callback = args[args.length - 1];
    const rows = sql === 'SELECT capability_fixture' ? [{ value: 42 }] : [];
    callback.call({ lastID: 1, changes: 1 }, null,
        name === 'postgres' || name === 'cassandra' ? { rows } : rows);
}
adapter.client = {
    query: statement, execute: statement, all: statement, run: statement,
    startTransaction(callback) {
        callback(null, {
            execute: statement, commit(done) { done(); }, rollback(done) { done(); }
        });
    },
    collection() {
        return {
            create() { actions.push('collection.create'); return Promise.resolve(); },
            drop() { actions.push('collection.drop'); return Promise.resolve(); },
            properties() { return Promise.resolve(); },
            ensureIndex() { actions.push('collection.ensureIndex'); return Promise.resolve(); }
        };
    }
};
adapter.driver = { session() {
    return { run(sql) { actions.push(sql); return Promise.resolve(); }, close() { return Promise.resolve(); } };
} };
adapter.cluster = { query(sql) { actions.push(sql); return Promise.resolve(); } };
adapter.bucketName = 'capability_bucket';
adapter.db = {
    get(_id, callback) { callback({ statusCode: 404 }); },
    insert(_document, id, callback) { actions.push(id); callback(); }
};

async function check() {
    assert.equal(capabilities.runtime, name === 'http' ? 'browser' : 'node');
    if (name === 'http') {
        assert.throws(() => adapter.getBlankReq(), /\$ is not defined/);
    }
    for (const method of ['begin', 'commit', 'rollback']) {
        assert.equal(typeof adapter[method] === 'function', capabilities.transactions, method);
        if (capabilities.transactions) {
            await schema[method]({});
        } else {
            await assert.rejects(schema[method]({}), utils.errors.AdapterError);
        }
    }
    if (capabilities.transactions) {
        assert.deepEqual(actions, ['START TRANSACTION', 'COMMIT', 'ROLLBACK']);
    }
    actions.length = 0;
    assert.equal(typeof adapter.query === 'function', capabilities.rawQuery);
    if (capabilities.rawQuery) {
        assert.deepEqual(await Model.query('SELECT capability_fixture'), [{ value: 42 }]);
        assert.deepEqual(actions, ['SELECT capability_fixture']);
    } else {
        await assert.rejects(Model.query('SELECT capability_fixture'), utils.errors.AdapterError);
        assert.deepEqual(actions, []);
    }

    actions.length = 0;
    // Missing tables must be detected, rather than the Schema fallback's true.
    assert.equal(typeof adapter.isActual === 'function', capabilities.isActual);
    assert.equal(await schema.isActual(), !capabilities.isActual);
    actions.length = 0;
    const exists = fs.existsSync;
    fs.existsSync = filename => {
        if (filename === schema.settings.database) { actions.push('directory-check'); }
        return exists(filename);
    };
    try { await schema.autoupdate(); } finally { fs.existsSync = exists; }
    const updates = {
        tables: /(?:CREATE|RECREATE) TABLE/i,
        'tables-and-indexes': /tableCreate/,
        'collections-and-indexes': /collection.create/,
        constraints: /CREATE CONSTRAINT/,
        'design-documents': /_design\/caminte_CapabilityItem/,
        'primary-index': /CREATE PRIMARY INDEX/,
        'directory-check': /directory-check/
    };
    if (capabilities.autoupdate === 'noop') {
        assert.equal(adapter.autoupdate, undefined);
        assert.deepEqual(actions, []);
    } else {
        assert.match(actions.join('\n'), updates[capabilities.autoupdate]);
    }
    assert.doesNotMatch(actions.join('\n'), /DROP |DELETE FROM|RECREATE TABLE/);

    actions.length = 0;
    await schema.automigrate();
    const migrations = {
        'drop-and-recreate-tables': /DROP TABLE|RECREATE TABLE/,
        'drop-and-recreate-collections': /collection.drop/,
        'delete-all-documents': /DELETE FROM/,
        autoupdate: /tableCreate/
    };
    if (capabilities.automigrate === 'noop') {
        assert.equal(adapter.automigrate, undefined);
        assert.deepEqual(actions, []);
    } else {
        assert.match(actions.join('\n'), migrations[capabilities.automigrate]);
        if (capabilities.automigrate === 'autoupdate') {
            assert.doesNotMatch(actions.join('\n'), /drop|delete/i);
        }
    }
}

check().catch(error => { console.error(error); process.exitCode = 1; });
