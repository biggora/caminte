/**
 * Security Test Suite: Query Injection Prevention
 *
 * Every statement an adapter hands to its driver is compared with the
 * statement built for a harmless value: the text must be the same, and the
 * value must travel as a bound parameter (or as the key or the body of a
 * document request). A name taken from a query (a `where` key, an operator,
 * `order`, `fields`, `group`) that is not a column of the model is refused
 * before any statement runs.
 *
 * The adapters run against a stand-in driver that only records statements, so
 * no database is needed.
 */

'use strict';

const should = require('should');
const caminte = require('../../');
const Schema = caminte.Schema;

// the names of a query an adapter does not have at all
const NO_FIELD_LIST = 'a field list that is not column names';
const NO_GROUP = 'a group clause that is not a column';
// the calls that give the adapter an id
const BY_ID = ['findById', 'exists', 'destroy', 'updateAttributes'];

const adapters = {
    sqlite3: {
        module: require('../../lib/adapters/sqlite3'),
        create(schema, client) {
            return new this.module.SQLite3(schema, client);
        }
    },
    mysql: {
        module: require('../../lib/adapters/mysql'),
        create(schema, client) {
            const adapter = new this.module.MySQL(client, {});
            adapter.schema = schema;
            return adapter;
        }
    },
    postgres: {
        module: require('../../lib/adapters/postgres'),
        create(schema, client) {
            return new this.module.PG({}, client);
        }
    },
    firebird: {
        module: require('../../lib/adapters/firebird'),
        create(schema, client) {
            const adapter = new this.module.Firebird(schema, {});
            adapter.client = client;
            return adapter;
        }
    },
    cassandra: {
        module: require('../../lib/adapters/cassandra'),
        create(schema, client) {
            return new this.module.Cassandra(schema, client);
        },
        // CQL has no counterpart of these: the adapter evaluates them on the
        // rows it reads, so the value never reaches the driver
        evaluatedHere: [
            'all with gt', 'all with like', 'all with in', 'all with nin', 'all with between', 'all with or',
            'all with an or of two keys'
        ]
    },
    arango: {
        module: require('../../lib/adapters/arango'),
        // made without the constructor: that one talks to the server
        create(schema, client) {
            const adapter = Object.create(this.module.Arango.prototype);
            adapter.name = 'arango';
            adapter._models = {};
            adapter.collections = {};
            adapter.settings = { database: 'test' };
            adapter.client = client;
            adapter.ready = Promise.resolve();
            return adapter;
        },
        // an id goes into the path of a request: one that cannot be a
        // document key is refused
        byId: 'refuses',
        unsupported: [NO_FIELD_LIST, NO_GROUP]
    },
    neo4j: {
        module: require('../../lib/adapters/neo4j'),
        create(schema, client) {
            return new this.module.Neo4j(client, { database: 'neo4j' });
        },
        // a `like` pattern is bound as the regular expression it stands for
        transforms: ['all with like'],
        unsupported: [NO_FIELD_LIST, NO_GROUP]
    },
    couchbase: {
        module: require('../../lib/adapters/couchbase'),
        create(schema, client) {
            const adapter = new this.module.CouchBase(client.cluster, client.collection, { database: 'test' });
            adapter.bucketName = 'test';
            return adapter;
        },
        unsupported: [NO_FIELD_LIST, NO_GROUP]
    }
};

// what a driver answers when a statement succeeded
const answers = {
    sqlite3() {
        return [];
    },
    mysql() {
        return [];
    },
    postgres() {
        return { rows: [], rowCount: 0 };
    },
    firebird() {
        return [];
    },
    cassandra() {
        return { rows: [] };
    }
};

// the values of a record, in the order they are written
function valuesOf(object) {
    return Object.keys(object || {}).map((key) => object[key]);
}

/**
 * A driver that records every statement and answers with an empty result.
 *
 * A statement is recorded as `{ method, sql, params }`: `sql` is the text of
 * the statement, or the operation for a request that carries no statement;
 * `params` are the values given to the driver apart from the statement.
 *
 * @param {string} dialect - Adapter name
 * @returns {{client: Object, statements: Array}} - The stand-in driver
 */
function standInDriver(dialect) {
    const statements = [];
    const client = {};

    function record(method, sql, params, callback, context) {
        statements.push({ method, sql, params });
        if (callback) {
            callback.call(context || client, null, answers[dialect]());
        }
    }

    // a request that carries no statement: a document body, or a key
    function request(method, sql, params) {
        statements.push({ method, sql, params });
        return Promise.resolve({});
    }

    if (dialect === 'sqlite3') {
        ['all', 'get', 'run'].forEach((method) => {
            client[method] = function(sql) {
                const args = Array.prototype.slice.call(arguments, 1);
                const callback = args.pop();
                const context = method === 'run' ? { lastID: 1, changes: 1 } : client;
                record(method, sql, args, callback, context);
            };
        });
    } else if (dialect === 'postgres') {
        client.query = function(sql, params, callback) {
            record('query', sql, params, callback);
        };
    } else if (dialect === 'cassandra') {
        client.execute = function(sql, params, options, callback) {
            record('execute', sql, params || [], callback);
        };
    } else if (dialect === 'arango') {
        client.query = function(spec) {
            const bindVars = spec.bindVars || {};
            record('query', spec.query, Object.keys(bindVars).sort().map((name) => bindVars[name]));
            return { all: () => Promise.resolve([]) };
        };
        client.collection = function(name) {
            const collection = {};
            ['document', 'documentExists', 'remove'].forEach((method) => {
                collection[method] = function(key) {
                    return request(method, name + '.' + method, [key]).then(() => {
                        return method === 'documentExists' ? true : { _key: String(key) };
                    });
                };
            });
            collection.save = function(data) {
                return request('save', name + '.save', valuesOf(data)).then(() => ({ _key: '1' }));
            };
            collection.update = function(key, data) {
                return request('update', name + '.update', [key].concat(valuesOf(data)));
            };
            // defining a model creates its collection and ensures its indexes
            collection.create = function() {
                return Promise.resolve();
            };
            collection.ensureIndex = function() {
                return Promise.resolve();
            };
            return collection;
        };
    } else if (dialect === 'neo4j') {
        const session = {
            run(query, params) {
                record('run', query, valuesOf(params));
                return Promise.resolve({ records: [] });
            },
            close() {
                return Promise.resolve();
            }
        };
        client.session = function() {
            return session;
        };
    } else if (dialect === 'couchbase') {
        client.cluster = {
            query(sql, options) {
                record('query', sql, valuesOf(options.parameters));
                return Promise.resolve({ rows: [] });
            }
        };
        client.collection = {
            exists(key) {
                return request('exists', 'kv.exists', [key]).then(() => ({ exists: true }));
            },
            get(key) {
                return request('get', 'kv.get', [key]).then(() => ({ content: { name: 'kept' } }));
            },
            upsert(key, doc) {
                return request('upsert', 'kv.upsert', [key].concat(valuesOf(doc)));
            },
            remove(key) {
                return request('remove', 'kv.remove', [key]);
            }
        };
    } else {
        ['query', 'execute'].forEach((method) => {
            client[method] = function(sql, params, callback) {
                if (typeof params === 'function') {
                    callback = params;
                    params = [];
                }
                record(method, sql, params || [], callback);
            };
        });
    }

    return { client, statements };
}

/**
 * An adapter of `dialect` that knows one model and runs against a stand-in
 * driver.
 *
 * @param {string} dialect - Adapter name
 * @returns {{adapter: Object, statements: Array}} - The adapter
 */
function buildAdapter(dialect) {
    const schema = new Schema('memory', { database: ':memory:' });
    schema.define('SecUser', {
        name: { type: String, limit: 255 },
        email: { type: String, limit: 255 },
        age: { type: Number },
        active: { type: Boolean }
    });

    const driver = standInDriver(dialect);
    const adapter = adapters[dialect].create(schema, driver.client);
    Object.keys(schema.definitions).forEach((name) => {
        adapter.define({
            model: schema.models[name],
            properties: schema.definitions[name].properties,
            settings: schema.definitions[name].settings
        });
    });

    return { adapter, statements: driver.statements };
}

const payloads = [
    "1 OR 1=1",
    "' OR '1'='1",
    '" OR "1"="1',
    'x" OR "1"="1',
    '1; DROP TABLE users; --',
    '1 UNION SELECT password FROM users --',
    "E' OR true --",
    '` OR 1=1 -- ',
    "1 OR 1=1 RETURNING *"
];

const calls = {
    'findById': (adapter, value) => adapter.findById('SecUser', value),
    'exists': (adapter, value) => adapter.exists('SecUser', value),
    'destroy': (adapter, value) => adapter.destroy('SecUser', value),
    'save': (adapter, value) => adapter.save('SecUser', { id: value, name: value }),
    'updateAttributes': (adapter, value) => adapter.updateAttributes('SecUser', value, { name: value }),
    'create': (adapter, value) => adapter.create('SecUser', { name: value, email: value }),
    'all with an equality condition': (adapter, value) => adapter.all('SecUser', { where: { email: value } }),
    'all with gt': (adapter, value) => adapter.all('SecUser', { where: { age: { gt: value } } }),
    'all with like': (adapter, value) => adapter.all('SecUser', { where: { name: { like: value } } }),
    'all with in': (adapter, value) => adapter.all('SecUser', { where: { age: { in: [value, '7'] } } }),
    'all with nin': (adapter, value) => adapter.all('SecUser', { where: { age: { nin: [value, '7'] } } }),
    'all with between': (adapter, value) => adapter.all('SecUser', { where: { age: { between: [value, value] } } }),
    'all with or': (adapter, value) => adapter.all('SecUser', { where: { or: [{ email: value }, { name: value }] } }),
    'all with an or of two keys': (adapter, value) => adapter.all('SecUser', {
        where: { or: [{ email: value, age: 1 }, { name: value }] }
    }),
    'update': (adapter, value) => adapter.update('SecUser', { where: { id: value } }, { name: value }),
    'remove': (adapter, value) => adapter.remove('SecUser', { where: { id: value } }),
    'count': (adapter, value) => adapter.count('SecUser', null, { where: { id: value } })
};

const refusals = {
    'a where key that is not a column': (adapter) => adapter.all('SecUser', { where: { 'id OR 1=1 -- ': 1 } }),
    'a where key holding an operator': (adapter) => adapter.all('SecUser', { where: { 'id` = 1 OR 1=1 -- ': 1 } }),
    'a where operator that is not one': (adapter) => adapter.all('SecUser', { where: { id: { '= 1 OR 1=1 -- ': 1 } } }),
    'an operator spelled into the condition': (adapter) => adapter.all('SecUser', { where: { id: { '> 0 OR 1=1': 1 } } }),
    '__proto__ as a where key': (adapter) => adapter.all('SecUser', { where: JSON.parse('{"__proto__": {"polluted": 1}}') }),
    'constructor as a where key': (adapter) => adapter.all('SecUser', { where: JSON.parse('{"constructor": "x"}') }),
    'the same key inside an or': (adapter) => adapter.all('SecUser', { where: { or: [{ 'id OR 1=1': 1 }] } }),
    'the same key in a remove': (adapter) => adapter.remove('SecUser', { where: { 'id OR 1=1': 1 } }),
    'the same key in an update': (adapter) => adapter.update('SecUser', { where: { 'id OR 1=1': 1 } }, { name: 'x' }),
    'the same key in a count': (adapter) => adapter.count('SecUser', null, { where: { 'id OR 1=1': 1 } }),
    'an order clause that is not a column': (adapter) => adapter.all('SecUser', { order: 'id; DROP TABLE users' }),
    'an order direction that is not one': (adapter) => adapter.all('SecUser', { order: 'id DESC; DROP TABLE users' }),
    'a field list that is not column names': (adapter) => adapter.all('SecUser', { fields: 'id, name FROM users; DROP TABLE users --' }),
    'a group clause that is not a column': (adapter) => adapter.all('SecUser', { group: 'name; DROP TABLE users' })
};

/**
 * Run `call` once with a harmless value and once with `payload`, and check
 * that both produced the same statements. The value is given to the driver
 * as a parameter, unless the adapter evaluates the condition itself (then no
 * value reaches the driver at all) or turns it into something else first
 * (a `like` pattern into its regular expression).
 *
 * @param {string} dialect - Adapter name
 * @param {Function} call - `(adapter, value)`, returning a promise
 * @param {string} payload - Value a hostile caller would send
 * @param {string[]} evaluatedHere - Calls the adapter evaluates itself
 * @param {string[]} transforms - Calls that give the driver another form of the value
 * @returns {Promise} - Resolves when the statements match
 */
function bindsValue(dialect, call, payload, evaluatedHere, transforms) {
    const harmless = buildAdapter(dialect);
    const hostile = buildAdapter(dialect);

    return Promise.resolve().then(() => call(harmless.adapter, 'harmless value')).then(() => {
        return Promise.resolve().then(() => call(hostile.adapter, payload));
    }).then(() => {
        hostile.statements.length.should.equal(harmless.statements.length,
            'the statement must not change with the value');
        hostile.statements.length.should.be.above(0);
        let bound = false;
        hostile.statements.forEach((statement, i) => {
            statement.sql.should.equal(harmless.statements[i].sql,
                'the value must not be part of the statement');
            statement.sql.indexOf(payload).should.equal(-1);
            if (evaluatedHere) {
                statement.params.should.have.lengthOf(0, 'the value must stay in the process');
            }
            // a value of a list, or of a document, travels inside it
            const carries = (param) => param === payload ||
                (Array.isArray(param) && param.some(carries)) ||
                (!!param && typeof param === 'object' && Object.keys(param).some((key) => carries(param[key])));
            bound = bound || statement.params.some(carries);
        });
        if (!evaluatedHere && !transforms) {
            bound.should.be.true('the value must be bound as a parameter');
        }
    });
}

/**
 * Run `call` and make sure it fails without a statement reaching the driver.
 *
 * @param {string} dialect - Adapter name
 * @param {Function} call - `(adapter)`, returning a promise
 * @returns {Promise<Error>} - The error the call failed with
 */
function refuses(dialect, call) {
    const built = buildAdapter(dialect);
    let failure = null;

    return Promise.resolve().then(() => call(built.adapter)).then(() => {
        failure = new Error('the call succeeded');
    }, (err) => {
        failure = err;
    }).then(() => {
        should(failure).be.an.Error();
        built.statements.should.have.lengthOf(0);
        return failure;
    });
}

describe('Query Injection Prevention', function() {
    'use strict';
    this.timeout(5000);

    Object.keys(adapters).forEach((dialect) => {
        describe(dialect, function() {
            const adapter = adapters[dialect];
            const evaluatedHere = adapter.evaluatedHere || [];
            const transforms = adapter.transforms || [];
            const unsupported = adapter.unsupported || [];

            Object.keys(calls).forEach((name) => {
                payloads.forEach((payload) => {
                    if (adapter.byId === 'refuses' && BY_ID.indexOf(name) !== -1) {
                        it(`refuses the id of ${name} instead of putting it into a request: ${JSON.stringify(payload)}`,
                            function() {
                                return refuses(dialect, (built) => calls[name](built, payload));
                            });
                        return;
                    }
                    it(`binds the value of ${name} instead of writing it into the statement: ${JSON.stringify(payload)}`,
                        function() {
                            return bindsValue(dialect, calls[name], payload,
                                evaluatedHere.indexOf(name) !== -1, transforms.indexOf(name) !== -1);
                        });
                });
            });

            Object.keys(refusals).forEach((name) => {
                if (unsupported.indexOf(name) !== -1) {
                    // the adapter has no such part of a query
                    return;
                }
                it(`refuses ${name} before a statement runs`, function() {
                    return refuses(dialect, refusals[name]);
                });
            });

            it('reports a refused condition to a callback', function(done) {
                const built = buildAdapter(dialect);
                built.adapter.all('SecUser', { where: { 'id OR 1=1': 1 } }, (err) => {
                    try {
                        should(err).be.an.Error();
                        built.statements.should.have.lengthOf(0);
                        done();
                    } catch (assertion) {
                        done(assertion);
                    }
                });
            });

            it('cuts a limit that is not a number down to its number', function() {
                const cut = buildAdapter(dialect);
                const plain = buildAdapter(dialect);

                return cut.adapter.all('SecUser', { limit: '2; DROP TABLE users' }).then(() => {
                    return plain.adapter.all('SecUser', { limit: 2 });
                }).then(() => {
                    cut.statements.length.should.equal(plain.statements.length);
                    cut.statements[0].sql.should.equal(plain.statements[0].sql);
                    cut.statements[0].sql.indexOf('DROP').should.equal(-1);
                });
            });
        });
    });
});
