'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const registry = require('../../lib/adapter-registry.json');
const profiles = require('../lib/adapter-profiles');
const config = require('../lib/database');
const helper = require('../lib/helper');

describe('Test adapter profiles', function () {
    const legacy = {
        memory: 'memory', sqlite: 'sqlite3', mysql: 'mysql', mariadb: 'mysql',
        postgres: 'postgres', firebird: 'firebird', redis: 'redis', mongo: 'mongodb',
        tingo: 'tingodb', rethinkdb: 'rethinkdb', neo4j: 'neo4j', arango: 'arango',
        cassandra: 'cassandra', couchdb: 'nano', couchbase: 'couchbase', mongoose: 'mongoose'
    };
    for (const [name, adapter] of Object.entries(legacy)) {
        it('preserves CAMINTE_DRIVER=' + name + ' with canonical configuration', function () {
            assert.equal(profiles.resolve(name), name);
            assert.equal(profiles.resolve(name.toUpperCase()), name);
            assert.equal(config[name].driver, adapter);
            assert.equal(helper.getDbConfig(name).driver, adapter);
        });
    }

    for (const [name, entry] of Object.entries(registry)) {
        for (const alias of [name, ...entry.aliases]) {
            it('resolves registry name ' + alias + ' or explains missing integration coverage', function () {
                if (profiles.excluded[name]) {
                    assert.throws(() => profiles.resolve(alias), /not configured/);
                } else {
                    const selected = profiles.resolve(alias.toUpperCase());
                    assert.equal(config[selected].driver, name);
                }
            });
        }
    }

    it('keeps MariaDB separate from MySQL while sharing the canonical adapter', function () {
        assert.equal(profiles.resolve('mariadb'), 'mariadb');
        assert.equal(profiles.resolve('mysqldb'), 'mysql');
        assert.notStrictEqual(config.mysql, config.mariadb);
        assert.notEqual(profiles.profiles.mysql.service, profiles.profiles.mariadb.service);
    });

    it('defaults suite selection to SQLite and preserves the helper memory default', function () {
        assert.equal(profiles.resolve(undefined), 'sqlite');
        assert.equal(profiles.resolve(''), 'sqlite');
        assert.equal(helper.getDbConfig().driver, 'memory');
    });

    it('rejects typos and prototype names without falling back to memory', function () {
        for (const name of ['postgress', 'constructor', '__proto__', 'toString']) {
            assert.throws(() => profiles.resolve(name), /Unknown CAMINTE_DRIVER/);
            assert.throws(() => helper.getDbConfig(name), /Unknown CAMINTE_DRIVER/);
        }
    });

    it('returns independent configurations to suites', function () {
        const first = helper.getDbConfig('postgresql');
        first.database = 'changed';
        assert.notEqual(helper.getDbConfig('postgres').database, 'changed');
        assert.notEqual(config.postgres.database, 'changed');
    });

    it('rejects invalid CAMINTE_DRIVER before loading integration suites', function () {
        const result = spawnSync(process.execPath, ['node_modules/mocha/bin/mocha.js'], {
            cwd: path.resolve(__dirname, '../..'), encoding: 'utf8', timeout: 10000,
            env: { ...process.env, CAMINTE_DRIVER: 'postgress' }
        });
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /Unknown CAMINTE_DRIVER "postgress"/);
        assert.doesNotMatch(result.stderr, /Cannot read properties|DRIVER_NOT_INSTALLED/);
    });

    it('uses the same alias resolution in readiness checks without importing unused drivers', function () {
        const root = path.resolve(__dirname, '../..');
        execFileSync(process.execPath, ['docker/wait-ready.js', 'sqlite3', 'mongodb', 'tingodb', 'memory'], { cwd: root });
        for (const name of ['postgress', 'http', 'riak']) {
            const result = spawnSync(process.execPath, ['docker/wait-ready.js', name], {
                cwd: root, encoding: 'utf8', timeout: 10000
            });
            assert.notEqual(result.status, 0);
            assert.match(result.stderr, /Unknown CAMINTE_DRIVER|not configured/);
        }
    });

    it('dispatches readiness probes by canonical adapter while keeping profile connection options', function () {
        const env = { ...process.env, DB_HOST: 'test-host', MYSQL_PORT: '16306',
            MARIADB_PORT: '16308', POSTGRES_PORT: '15432', COUCHDB_PORT: '15984' };
        for (const key of Object.keys(env)) {
            if (key.toUpperCase() === 'GITLAB_CI') { delete env[key]; }
        }
        const stdout = execFileSync(process.execPath,
            ['test/lib/check-readiness.js', 'mariadb', 'mysqldb', 'POSTGRESQL', 'couch'], {
                cwd: path.resolve(__dirname, '../..'), encoding: 'utf8', env, timeout: 10000
            });
        const probes = stdout.split(/\r?\n/).filter(line => line.startsWith('probe:'))
            .map(line => JSON.parse(line.slice(6)));
        assert.deepEqual(probes.filter(probe => probe.driver), [
            ...Array(3).fill({ driver: 'mysql2', host: 'test-host', port: 16308, sql: 'SELECT 1' }),
            ...Array(3).fill({ driver: 'mysql2', host: 'test-host', port: 16306, sql: 'SELECT 1' }),
            ...Array(3).fill({ driver: 'pg', host: 'test-host', port: 15432, sql: 'SELECT 1' })
        ]);
        const http = probes.filter(probe => probe.url);
        assert.equal(http.length, 12);
        assert.ok(http.every(probe => probe.url.startsWith('http://test-host:15984/')));
        assert.deepEqual(http.map(probe => probe.method), Array(3).fill(['PUT', 'PUT', 'GET', 'DELETE']).flat());
    });

    it('keeps existing npm scripts selecting available test profiles', function () {
        const scripts = require('../../package.json').scripts;
        for (const command of Object.values(scripts)) {
            const selected = command.match(/CAMINTE_DRIVER=([a-z0-9]+)/);
            if (selected) { assert.ok(profiles.resolve(selected[1])); }
        }
    });

    function configuration(overrides) {
        const env = { ...process.env };
        const names = ['GITLAB_CI', 'CAMINTE_DOCKER', 'DB_HOST', 'MYSQL_PORT', 'MARIADB_PORT',
            'POSTGRES_PORT', 'MONGO_PORT', 'REDIS_PORT', 'NEO4J_PORT', 'ARANGO_PORT',
            'COUCHDB_PORT', 'RETHINKDB_PORT', 'CASSANDRA_PORT', 'FIREBIRD_PORT', 'COUCHBASE_PORT'];
        for (const key of Object.keys(env)) {
            if (names.includes(key.toUpperCase())) { delete env[key]; }
        }
        return JSON.parse(execFileSync(process.execPath,
            ['-e', "process.stdout.write(JSON.stringify(require('./test/lib/database')))"], {
                cwd: path.resolve(__dirname, '../..'), env: { ...env, ...overrides }
            }));
    }

    it('preserves local and Docker ports and embedded database paths', function () {
        const local = configuration({});
        const docker = configuration({ CAMINTE_DOCKER: '1' });
        const ports = {
            mysql: ['3306', '3307'], mariadb: ['3306', '3308'], postgres: ['5432', '5433'],
            mongo: ['27017', '27018'], mongoose: ['27017', '27018'], redis: ['6379', '6380'],
            neo4j: ['7687', '7688'], arango: ['8529', '8530'], couchdb: ['5984', '5985'],
            rethinkdb: ['28015', '28016'], cassandra: ['9042', '9043'], firebird: ['3050', '3051'],
            couchbase: ['8091', '8091']
        };
        for (const [name, expected] of Object.entries(ports)) {
            assert.equal(local[name].port, expected[0], name);
            assert.equal(docker[name].port, expected[1], name);
            assert.equal(local[name].host, '127.0.0.1');
            assert.equal(docker[name].host, '127.0.0.1');
        }
        assert.equal(local.sqlite.database, './db/test.db');
        assert.equal(local.tingo.database, './db/test');
        assert.equal(local.firebird.database, 'test.fdb');
        assert.equal(docker.firebird.database, '/firebird/data/test.fdb');
    });

    it('preserves DB_HOST, port overrides and GitLab service hostnames', function () {
        const ports = { MYSQL_PORT: '16306', MARIADB_PORT: '16308', POSTGRES_PORT: '15432',
            MONGO_PORT: '27099', REDIS_PORT: '16379', NEO4J_PORT: '17687', ARANGO_PORT: '18529',
            COUCHDB_PORT: '15984', RETHINKDB_PORT: '28099', CASSANDRA_PORT: '19042',
            FIREBIRD_PORT: '13050', COUCHBASE_PORT: '18091' };
        const config = configuration({ ...ports, CAMINTE_DOCKER: '1', DB_HOST: 'dedicated.example' });
        const gitlab = configuration({ ...ports, GITLAB_CI: '1', DB_HOST: 'dedicated.example' });
        for (const [name, profile] of Object.entries(profiles.profiles)) {
            if (profile.suite !== 'integration') { continue; }
            assert.equal(config[name].host, 'dedicated.example');
            assert.equal(gitlab[name].host, profile.service);
        }
        assert.equal(config.mysql.port, ports.MYSQL_PORT);
        assert.equal(config.mariadb.port, ports.MARIADB_PORT);
        assert.equal(config.postgres.port, ports.POSTGRES_PORT);
        assert.equal(config.mongo.port, ports.MONGO_PORT);
        assert.equal(config.mongoose.port, ports.MONGO_PORT);
        assert.equal(config.redis.port, ports.REDIS_PORT);
        assert.equal(config.neo4j.port, ports.NEO4J_PORT);
        assert.equal(config.arango.port, ports.ARANGO_PORT);
        assert.equal(config.couchdb.port, ports.COUCHDB_PORT);
        assert.equal(config.rethinkdb.port, ports.RETHINKDB_PORT);
        assert.equal(config.cassandra.port, ports.CASSANDRA_PORT);
        assert.equal(config.firebird.port, ports.FIREBIRD_PORT);
        assert.equal(config.couchbase.port, ports.COUCHBASE_PORT);
    });

    it('accounts for every core adapter without enabling unconfigured backends', function () {
        const covered = new Set();
        for (const [name, profile] of Object.entries(profiles.profiles)) {
            assert.ok(Object.hasOwn(registry, profile.adapter), name);
            assert.equal(registry[profile.adapter].capabilities.runtime, 'node');
            assert.equal(config[name].driver, profile.adapter);
            assert.ok(['unit', 'sqlite', 'integration', 'unavailable'].includes(profile.suite));
            if (profile.suite === 'integration') {
                assert.ok(profile.service);
                assert.ok(Object.hasOwn(require('../../package.json').devDependencies, registry[profile.adapter].driver));
            } else if (profile.suite === 'unavailable') {
                assert.ok(profile.reason);
            }
            covered.add(profile.adapter);
        }
        for (const [name, reason] of Object.entries(profiles.excluded)) {
            assert.ok(Object.hasOwn(registry, name));
            assert.ok(reason);
            assert.ok(!covered.has(name));
            covered.add(name);
        }
        assert.deepEqual([...covered].sort(), Object.keys(registry).sort());
        assert.deepEqual(Object.keys(config).sort(), Object.keys(profiles.profiles).sort());
    });

    it('generates the existing CI legs with separate MariaDB and grouped MongoDB/Mongoose', function () {
        const matrix = profiles.integrationMatrix();
        assert.deepEqual(matrix.include, [
            { name: 'mysql', services: 'mysql', drivers: 'mysql' },
            { name: 'mariadb', services: 'mariadb', drivers: 'mariadb' },
            { name: 'postgres', services: 'postgres', drivers: 'postgres' },
            { name: 'mongo', services: 'mongo', drivers: 'mongo mongoose' },
            { name: 'redis', services: 'redis', drivers: 'redis' },
            { name: 'neo4j', services: 'neo4j', drivers: 'neo4j' },
            { name: 'arangodb', services: 'arangodb', drivers: 'arango' },
            { name: 'couchdb', services: 'couchdb', drivers: 'couchdb' },
            { name: 'rethinkdb', services: 'rethinkdb', drivers: 'rethinkdb' },
            { name: 'cassandra', services: 'cassandra', drivers: 'cassandra' },
            { name: 'firebird', services: 'firebird', drivers: 'firebird' },
            { name: 'couchbase', services: 'couchbase', drivers: 'couchbase', init: 'bash docker/couchbase-init.sh' }
        ]);
        const root = path.resolve(__dirname, '../..');
        assert.deepEqual(JSON.parse(execFileSync(process.execPath, ['scripts/test-matrix.js'], { cwd: root })), matrix);
        const compose = fs.readFileSync(path.join(root, 'docker-compose.yml'), 'utf8');
        const seen = new Set();
        for (const leg of matrix.include) {
            assert.match(compose, new RegExp('^  ' + leg.services + ':', 'm'));
            for (const name of leg.drivers.split(' ')) {
                assert.ok(!seen.has(name));
                seen.add(name);
                assert.equal(profiles.profiles[name].suite, 'integration');
            }
        }
        assert.deepEqual([...seen].sort(), Object.keys(profiles.profiles)
            .filter(name => profiles.profiles[name].suite === 'integration').sort());
        const workflow = fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
        assert.ok(workflow.includes('node scripts/test-matrix.js'));
        assert.ok(workflow.includes('fromJSON(needs.integration-matrix.outputs.matrix)'));
    });
});
