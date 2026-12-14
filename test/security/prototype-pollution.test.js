/**
 * Security Test Suite: Prototype Pollution Prevention
 *
 * Data that names `__proto__`, `constructor` or `prototype`, as it can come
 * out of JSON, must not change any prototype wherever caminte copies it:
 * into another object, into a model instance, into a query. A model and its
 * attributes cannot have one of these names.
 */

'use strict';

// taken before anything else is loaded by this file
const PROTOTYPES = [Object.prototype, Array.prototype, Function.prototype, String.prototype, Number.prototype, Date.prototype];
const OWN_NAMES = PROTOTYPES.map((proto) => Object.getOwnPropertyNames(proto).sort());

const should = require('should');
const caminte = require('../../');
const Schema = caminte.Schema;
const utils = require('../../lib/utils');
// every module of the library (riak and tingodb refuse to load without their
// driver installed)
require('../../lib/abstract-class');
require('../../lib/hookable');
require('../../lib/list');
require('../../lib/query');
require('../../lib/sql');
require('../../lib/validatable');
require('../../lib/adapters/arango');
require('../../lib/adapters/cassandra');
require('../../lib/adapters/couchbase');
require('../../lib/adapters/firebird');
require('../../lib/adapters/http');
require('../../lib/adapters/memory');
require('../../lib/adapters/mongodb');
require('../../lib/adapters/mongoose');
require('../../lib/adapters/mysql');
require('../../lib/adapters/nano');
require('../../lib/adapters/neo4j');
require('../../lib/adapters/postgres');
require('../../lib/adapters/redis');
require('../../lib/adapters/rethinkdb');
require('../../lib/adapters/sqlite3');

const UNWANTED = 'polluted';
const UNWANTED_KEYS = ['__proto__', 'constructor', 'prototype'];

/**
 * Data as a hostile client sends it: the three names every object answers
 * to, set to an object, plus the given fields.
 *
 * @param {Object} [fields] - Fields to add
 * @returns {Object} - The data
 */
function hostile(fields) {
    const data = JSON.parse('{"__proto__": {"polluted": "yes"}, ' +
        '"constructor": {"prototype": {"polluted": "yes"}}, ' +
        '"prototype": {"polluted": "yes"}}');
    return Object.keys(fields || {}).reduce((all, key) => {
        all[key] = fields[key];
        return all;
    }, data);
}

/**
 * Where the unwanted property shows up on the prototypes.
 *
 * @returns {Array<boolean>} - One flag per prototype
 */
function pollution() {
    return PROTOTYPES.map((proto) => Object.prototype.hasOwnProperty.call(proto, UNWANTED));
}

const CLEAN = PROTOTYPES.map(() => false);

describe('Prototype Pollution Prevention', function() {
    'use strict';
    this.timeout(5000);

    afterEach(function() {
        // a leaked property must not fail the tests that follow
        PROTOTYPES.forEach((proto) => {
            delete proto[UNWANTED];
        });
    });

    describe('data copied by the utilities', function() {
        it('is copied by extend() without its unsafe names', function() {
            const target = utils.extend({ name: 'a' }, hostile());

            pollution().should.eql(CLEAN);
            Object.keys(target).should.eql(['name']);
            should(target[UNWANTED]).equal(undefined);
        });

        it('is copied by merge() without its unsafe names', function() {
            const target = utils.helpers.merge({ name: 'a' }, hostile());

            pollution().should.eql(CLEAN);
            Object.keys(target).should.eql(['name']);
            should(target[UNWANTED]).equal(undefined);
        });
    });

    describe('data given to a model', function() {
        let schema;
        let User;

        before(function() {
            schema = new Schema('memory', { database: ':memory:' });
            User = schema.define('PollutionUser', {
                name: { type: String, limit: 50 },
                age: { type: Number }
            });
        });

        function instanceIsClean(instance) {
            pollution().should.eql(CLEAN);
            should(instance[UNWANTED]).equal(undefined);
            instance.name.should.equal('a');
            UNWANTED_KEYS.forEach((key) => {
                Object.keys(instance.toObject()).should.not.containEql(key);
            });
        }

        it('does not change anything when an instance is built from it', function() {
            instanceIsClean(new User(hostile({ name: 'a' })));
        });

        it('does not change anything when a record is created from it', function() {
            return User.create(hostile({ name: 'a' })).then(instanceIsClean);
        });

        it('does not change anything when attributes are updated with it', function() {
            return User.create({ name: 'b' }).then((instance) => {
                return instance.updateAttributes(hostile({ name: 'a' })).then(() => {
                    instanceIsClean(instance);
                });
            });
        });

        ['find', 'findOne', 'count'].forEach((method) => {
            it(`does not change anything when it is the condition of ${method}()`, function() {
                return User[method](hostile()).then(() => {
                    pollution().should.eql(CLEAN);
                });
            });
        });

        it('does not change anything when it is the condition of update()', function() {
            // the memory adapter has no `update`: the call fails then, with an error
            return User.update(hostile(), { name: 'c' }).then(() => {
                pollution().should.eql(CLEAN);
            }, (err) => {
                should(err).be.an.Error();
                pollution().should.eql(CLEAN);
            });
        });

        it('does not change anything when it is the condition of remove()', function() {
            return User.remove(hostile()).then(() => {
                pollution().should.eql(CLEAN);
            });
        });

        it('does not change anything when it is the condition of a Query', function() {
            return User.find(hostile()).then(() => {
                pollution().should.eql(CLEAN);
            });
        });
    });

    describe('a name every object has', function() {
        let schema;

        beforeEach(function() {
            schema = new Schema('memory', { database: ':memory:' });
        });

        UNWANTED_KEYS.forEach((name) => {
            it(`is refused as a model name: ${name}`, function() {
                (function() {
                    schema.define(name, { name: { type: String, limit: 50 } });
                }).should.throw(/Invalid model name/);

                Object.keys(schema.models).should.eql([]);
                Object.getPrototypeOf(schema.models).should.equal(Object.prototype);
                pollution().should.eql(CLEAN);
            });

            it(`is refused as an attribute name: ${name}`, function() {
                const properties = JSON.parse(`{"name": {"type": "String"}, "${name}": {"type": "String"}}`);

                (function() {
                    schema.define('PollutionModel', properties);
                }).should.throw(new RegExp('Property name "' + name + '" cannot be used in a model'));

                Object.keys(schema.models).should.eql([]);
                pollution().should.eql(CLEAN);
            });
        });
    });

    it('leaves the prototypes as they were', function() {
        // the Firebird driver adds `padLeft` to String.prototype when it is
        // loaded; the others are compared in full
        const kept = [0, 1, 2, 4, 5];
        const names = kept.map((i) => Object.getOwnPropertyNames(PROTOTYPES[i]).sort());
        names.should.eql(kept.map((i) => OWN_NAMES[i]));
        pollution().should.eql(CLEAN);
    });
});
