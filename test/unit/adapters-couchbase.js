/**
 * Couchbase adapter unit test
 *
 * The adapter states a condition as SQL++ with every value a parameter. The
 * statements it hands to the cluster are recorded here, the way the security
 * suite records them; no Couchbase server is needed.
 */

if (!process.env.NODE_ENV) {
    process.env.NODE_ENV = 'test';
}

var should = require('should');
var caminte = require('../../');
var CouchBase = require('../../lib/adapters/couchbase').CouchBase;

describe('Couchbase adapter', function () {
    'use strict';

    var adapter;
    var queries;
    var requests;
    var rows = [];

    function refused(promise, message) {
        return promise.then(function () {
            throw new Error('the call succeeded');
        }, function (err) {
            err.should.be.an.Error();
            err.message.should.match(message);
            return err;
        });
    }

    // the queries of the last call, one by one: text and parameters
    function theQueries(count) {
        queries.length.should.equal(count);
        return queries;
    }

    function lastQuery() {
        return theQueries(1)[0];
    }

    /**
     * A cluster and a collection that record every statement and every
     * document request, and answer the rows set for the test.
     */
    function standInDriver() {
        return {
            cluster: {
                query: function (sql, options) {
                    queries.push({ sql: sql, params: options.parameters });
                    return Promise.resolve({ rows: rows.slice() });
                }
            },
            collection: {
                upsert: function (key, doc) {
                    requests.push('upsert ' + key + ' ' + JSON.stringify(doc));
                    return Promise.resolve({});
                },
                get: function (key) {
                    requests.push('get ' + key);
                    return Promise.resolve({ content: { name: 'kept', ts: 1704067200000, active: 1 } });
                },
                exists: function (key) {
                    requests.push('exists ' + key);
                    return Promise.resolve({ exists: true });
                },
                remove: function (key) {
                    requests.push('remove ' + key);
                    return Promise.resolve({});
                }
            }
        };
    }

    before(function () {
        var schema = new caminte.Schema('memory', { database: ':memory:' });
        schema.define('Item', {
            name: { type: String, limit: 20 },
            'odd name': { type: String, limit: 20 },
            n: { type: Number },
            active: { type: Boolean },
            ts: { type: Date },
            doc: { type: caminte.Schema.JSON }
        });
        var driver = standInDriver();
        adapter = new CouchBase(driver.cluster, driver.collection, { database: 'test' });
        adapter.bucketName = 'test';
        Object.keys(schema.definitions).forEach(function (name) {
            adapter.define({
                model: schema.models[name],
                properties: schema.definitions[name].properties,
                settings: schema.definitions[name].settings
            });
        });
    });

    beforeEach(function () {
        queries = [];
        requests = [];
        rows = [];
    });

    var select = 'SELECT META().id AS _docid, t.* FROM `test` t WHERE t._type = $type';

    describe('a condition as SQL++', function () {
        it('binds every value and quotes the field names', function () {
            return adapter.all('Item', { where: { name: 'a', n: { gt: 5 }, active: true } }).then(function () {
                lastQuery().sql.should.equal(select + ' AND `name` = $p0 AND `n` > $p1 AND `active` = $p2');
                lastQuery().params.should.eql({ type: 'item', p0: 'a', p1: 5, p2: true });
            });
        });

        it('quotes a field name that is not a plain identifier', function () {
            return adapter.all('Item', { where: { 'odd name': 'a b' } }).then(function () {
                lastQuery().sql.should.match(/AND `odd name` = \$p0$/);
            });
        });

        it('reads a number given as text as the number', function () {
            return adapter.all('Item', { where: { n: { gte: '4', lte: 9 } } }).then(function () {
                lastQuery().sql.should.match(/`n` >= \$p0 AND `n` <= \$p1$/);
                lastQuery().params.should.have.properties({ p0: 4, p1: 9 });
            });
        });

        it('reads a date as the number of its milliseconds', function () {
            return adapter.all('Item', { where: { ts: { between: ['2024-01-01', new Date('2025-01-01')] } } }).then(function () {
                lastQuery().sql.should.match(/`ts` BETWEEN \$p0 AND \$p1$/);
                lastQuery().params.should.have.properties({ p0: Date.parse('2024-01-01'), p1: Date.parse('2025-01-01') });
            });
        });

        it('reads a boolean given as 1 as the boolean', function () {
            return adapter.all('Item', { where: { active: 0 } }).then(function () {
                lastQuery().params.p0.should.equal(false);
            });
        });

        it('states null as null, or as a field that was never set', function () {
            return adapter.all('Item', { where: { ts: null } }).then(function () {
                lastQuery().sql.should.match(/AND \(`ts` IS NULL OR `ts` IS MISSING\)$/);
            });
        });

        it('states a list, and a value that is not a list as a list of one', function () {
            return adapter.all('Item', { where: { n: { inq: ['1', 2], nin: 3 } } }).then(function () {
                lastQuery().sql.should.match(/`n` IN \$p0 AND `n` NOT IN \$p1$/);
                lastQuery().params.should.have.properties({ p0: [1, 2], p1: [3] });
            });
        });

        it('states an empty list as false, and the outside of it as true', function () {
            return adapter.all('Item', { where: { n: { in: [], nin: [] } } }).then(function () {
                lastQuery().sql.should.match(/AND false AND true$/);
                lastQuery().params.should.eql({ type: 'item' });
            });
        });

        it('states a like pattern as LIKE, a JSON field as the document', function () {
            return adapter.all('Item', { where: { name: { like: 'a%', nlike: 'b%' }, doc: { k: 'v' } } }).then(function () {
                lastQuery().sql.should.match(/`name` LIKE \$p0 AND `name` NOT LIKE \$p1 AND `doc` = \$p2$/);
                lastQuery().params.should.have.properties({ p0: 'a%', p1: 'b%', p2: { k: 'v' } });
            });
        });

        it('states a regular expression as its text, a case-insensitive one with (?i)', function () {
            return Promise.all([
                adapter.all('Item', { where: { name: /^a.b$/i } }),
                adapter.all('Item', { where: { name: { regex: '/^a/' } } })
            ]).then(function () {
                var made = theQueries(2);
                made[0].sql.should.match(/REGEXP_CONTAINS\(`name`, \$p0\)$/);
                made[0].params.p0.should.equal('(?i)^a.b$');
                made[1].params.p0.should.equal('^a');
            });
        });

        it('refuses a regular expression that cannot be built', function () {
            return refused(adapter.all('Item', { where: { name: '/a(/' } }), /Invalid regular expression/);
        });

        it('refuses a field that is not one of the model before a query runs', function () {
            return refused(adapter.all('Item', { where: { 'n` = 1 OR true //': 1 } }), /Invalid field name in query/).then(function () {
                queries.should.have.lengthOf(0);
            });
        });

        it('refuses an operator that is not one before a query runs', function () {
            return refused(adapter.all('Item', { where: { n: { '= 1 OR true': 1 } } }), /Unsupported where operator/).then(function () {
                queries.should.have.lengthOf(0);
            });
        });

        it('refuses a between without two values', function () {
            return refused(adapter.all('Item', { where: { n: { between: [1] } } }), /between needs an array of two values/);
        });

        it('refuses a condition that is not an object', function () {
            return refused(adapter.all('Item', { where: 5 }), /where must be an object/);
        });

        it('reports a refused condition to a callback', function (done) {
            adapter.all('Item', { where: { 'n OR true': 1 } }, function (err) {
                try {
                    should(err).be.an.Error();
                    queries.should.have.lengthOf(0);
                    done();
                } catch (assertion) {
                    done(assertion);
                }
            });
        });
    });

    describe('the parts of an or', function () {
        it('holds the keys of a part together', function () {
            return adapter.all('Item', { where: { or: [{ n: 1, active: true }, { name: 'b' }] } }).then(function () {
                lastQuery().sql.should.equal(select + ' AND ((`n` = $p0 AND `active` = $p1) OR `name` = $p2)');
                lastQuery().params.should.eql({ type: 'item', p0: 1, p1: true, p2: 'b' });
            });
        });

        it('ands them with the other keys, and states the operators of a part', function () {
            return adapter.all('Item', { where: { n: 5, or: [{ name: { like: 'a%' } }, { name: 'b' }] } }).then(function () {
                lastQuery().sql.should.equal(select + ' AND `n` = $p0 AND (`name` LIKE $p1 OR `name` = $p2)');
                lastQuery().params.should.eql({ type: 'item', p0: 5, p1: 'a%', p2: 'b' });
            });
        });

        it('matches nothing for an empty or', function () {
            return adapter.all('Item', { where: { or: [] } }).then(function () {
                lastQuery().sql.should.equal(select + ' AND false');
            });
        });

        it('matches every record for a part without keys', function () {
            return adapter.all('Item', { where: { or: [{}] } }).then(function () {
                lastQuery().sql.should.equal(select + ' AND (true)');
            });
        });

        it('is refused for a part that is not a condition', function () {
            return refused(adapter.all('Item', { where: { or: 'n = 1' } }), /where\.or must be an array of conditions/);
        });
    });

    describe('sorting and cutting', function () {
        it('sorts by the given fields, then limits and skips', function () {
            return adapter.all('Item', { order: 'n ASC, name DESC', limit: '5', offset: '2' }).then(function () {
                lastQuery().sql.should.equal(select + ' ORDER BY t.`n` ASC, t.`name` DESC LIMIT 5 OFFSET 2');
                return adapter.all('Item', { limit: 3, skip: 1 });
            }).then(function () {
                theQueries(2)[1].sql.should.match(/ LIMIT 3 OFFSET 1$/);
            });
        });

        it('takes an order given as an array, and the direction as ASC unless told', function () {
            return adapter.all('Item', { order: ['n', 'name desc'] }).then(function () {
                lastQuery().sql.should.match(/ ORDER BY t\.`n` ASC, t\.`name` DESC$/);
            });
        });

        it('cuts a limit that is not a number down to its number', function () {
            return adapter.all('Item', { limit: '2; DROP' }).then(function () {
                lastQuery().sql.should.match(/ LIMIT 2$/);
            });
        });

        it('refuses an order by a field that is not one of the model', function () {
            return refused(adapter.all('Item', { order: 'n;DROP' }), /Invalid field name in query/).then(function () {
                queries.should.have.lengthOf(0);
            });
        });

        it('refuses a direction that is not ASC or DESC', function () {
            return refused(adapter.all('Item', { order: 'n DESC; DROP' }), /Invalid sort direction/);
        });

        it('refuses a limit or an offset that is not a whole number', function () {
            return refused(adapter.all('Item', { limit: 'x' }), /Invalid LIMIT value/).then(function () {
                return refused(adapter.all('Item', { limit: 2, skip: -1 }), /Invalid OFFSET value/);
            }).then(function () {
                queries.should.have.lengthOf(0);
            });
        });
    });

    describe('counting and removing by a condition', function () {
        it('counts with the condition given as it was written', function () {
            rows = [{ cnt: 3 }];
            return adapter.count('Item', null, { n: { gt: 1 } }).then(function (count) {
                count.should.equal(3);
                lastQuery().sql.should.equal('SELECT COUNT(*) AS cnt FROM `test` WHERE _type = $type AND `n` > $p0');
                lastQuery().params.should.eql({ type: 'item', p0: 1 });
            });
        });

        it('counts nothing when the cluster answers no row', function () {
            return adapter.count('Item').then(function (count) {
                count.should.equal(0);
                lastQuery().sql.should.equal('SELECT COUNT(*) AS cnt FROM `test` WHERE _type = $type');
            });
        });

        it('removes the records a filter names', function () {
            return adapter.remove('Item', { where: { n: 1 } }).then(function () {
                lastQuery().sql.should.equal('DELETE FROM `test` WHERE _type = $type AND `n` = $p0');
            });
        });

        it('refuses a key of a removal that is not a field', function () {
            return refused(adapter.remove('Item', { where: { 'n OR true': 1 } }), /Invalid field name in query/).then(function () {
                queries.should.have.lengthOf(0);
            });
        });
    });

    describe('rows and records', function () {
        it('reads the id from the key of the document, a date as a Date, a boolean as a boolean', function () {
            rows = [{ _docid: 'item_1', _type: 'item', name: 'a', ts: 1704067200000, active: true }];
            return adapter.all('Item').then(function (found) {
                found.should.have.lengthOf(1);
                found[0].id.should.equal('item_1');
                found[0].ts.should.eql(new Date('2024-01-01T00:00:00Z'));
                found[0].active.should.equal(true);
                found[0].should.not.have.property('_type');
                found[0].should.not.have.property('_docid');
            });
        });

        it('gives no records for an empty answer', function () {
            return adapter.all('Item').then(function (found) {
                found.should.eql([]);
            });
        });

        it('creates a document under a generated key, with the type and the date as it is kept', function () {
            var data = { name: 'a', ts: new Date(0), active: true };
            return adapter.create('Item', data).then(function (id) {
                id.should.startWith('item_');
                data.id.should.equal(id);
                requests.should.have.lengthOf(1);
                requests[0].should.match(/^upsert item_/);
                requests[0].should.match(/\{"name":"a","ts":0,"active":true,"id":"[^"]+","_type":"item"\}/);
            });
        });

        it('finds a document by its key and leaves the type out of it', function () {
            return adapter.findById('Item', 'item_1').then(function (row) {
                requests.should.eql(['get item_1']);
                row.id.should.equal('item_1');
                row.name.should.equal('kept');
                row.ts.should.be.an.instanceof(Date);
                row.should.not.have.property('_type');
            });
        });

        it('answers null for no id, and false for the existence of no id', function () {
            return Promise.all([adapter.findById('Item'), adapter.exists('Item')]).then(function (answers) {
                should(answers[0]).equal(null);
                answers[1].should.equal(false);
                requests.should.have.lengthOf(0);
            });
        });

        it('checks a document by its key, and removes it by its key', function () {
            return adapter.exists('Item', 'item_1').then(function (exists) {
                exists.should.equal(true);
                return adapter.destroy('Item', 'item_1');
            }).then(function () {
                requests.should.eql(['exists item_1', 'remove item_1']);
            });
        });

        it('changes the records a filter names, one document at a time', function () {
            rows = [{ _docid: 'item_1', _type: 'item', name: 'a' }];
            return adapter.update('Item', { n: 1 }, { name: 'b' }).then(function (changed) {
                changed.should.equal(1);
                theQueries(1)[0].sql.should.match(/AND `n` = \$p0$/);
                requests.should.have.lengthOf(1);
                requests[0].should.match(/^upsert item_1 .*"name":"b"/);
            });
        });

        it('removes every document of the model', function () {
            return adapter.destroyAll('Item').then(function () {
                lastQuery().sql.should.equal('DELETE FROM `test` WHERE _type = $type');
                lastQuery().params.should.eql({ type: 'item' });
            });
        });
    });
});
