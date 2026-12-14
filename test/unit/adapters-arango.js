/**
 * ArangoDB adapter unit test
 *
 * The adapter states a condition as AQL with every value a bind variable. The
 * queries it hands to the driver are recorded here, the way the security
 * suite records them.
 */

if (!process.env.NODE_ENV) {
    process.env.NODE_ENV = 'test';
}

var should = require('should');
var caminte = require('../../');
var Arango = require('../../lib/adapters/arango').Arango;

describe('ArangoDB adapter', function () {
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

    // the queries of the last call, one by one
    function theQueries(count) {
        queries.length.should.equal(count);
        return queries.map(function (spec) {
            return { query: spec.query, vars: spec.bindVars };
        });
    }

    // the one query of the last call: its text and its bind variables
    function lastQuery() {
        return theQueries(1)[0];
    }

    /**
     * A driver that records every query and document request and answers the
     * rows set for the test.
     */
    function standInDriver() {
        return {
            collection: function (name) {
                var collection = {};
                ['create'].forEach(function (method) {
                    collection[method] = function () {
                        return Promise.resolve({});
                    };
                });
                ['ensureIndex'].forEach(function (method) {
                    collection[method] = function () {
                        return Promise.resolve({});
                    };
                });
                ['document', 'documentExists', 'remove'].forEach(function (method) {
                    collection[method] = function (key) {
                        requests.push(method + ' ' + name + ' ' + key);
                        return Promise.resolve(method === 'documentExists' ? true : { _key: String(key) });
                    };
                });
                collection.save = function (data) {
                    requests.push('save ' + name + ' ' + data.name);
                    return Promise.resolve({ _key: '7' });
                };
                collection.update = function (key, data) {
                    requests.push('update ' + name + ' ' + key + ' ' + JSON.stringify(data));
                    return Promise.resolve({});
                };
                return collection;
            },
            query: function (spec) {
                queries.push(spec);
                return {
                    all: function () {
                        return Promise.resolve(rows.slice());
                    }
                };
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
        // made without the constructor: that one talks to the server
        adapter = Object.create(Arango.prototype);
        adapter.name = 'arango';
        adapter._models = {};
        adapter.collections = {};
        adapter.settings = {};
        adapter.ready = Promise.resolve();
        adapter.client = standInDriver();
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

    describe('a condition as AQL', function () {
        it('binds every value and quotes the attribute names', function () {
            return adapter.all('Item', { where: { name: 'a', n: 5, active: true } }).then(function () {
                var last = lastQuery();
                last.query.should.equal('FOR x IN @@collection FILTER x.`name` == @where0 AND x.`n` == @where1 ' +
                    'AND x.`active` == @where2 RETURN x');
                last.vars.should.eql({ '@collection': 'Item', where0: 'a', where1: 5, where2: true });
            });
        });

        it('quotes an attribute name that is not a plain identifier', function () {
            return adapter.all('Item', { where: { 'odd name': 'a b' } }).then(function () {
                lastQuery().query.should.equal('FOR x IN @@collection FILTER x.`odd name` == @where0 RETURN x');
            });
        });

        it('reads a number given as text as the number', function () {
            return adapter.all('Item', { where: { n: { gt: '4', between: ['1', 2] } } }).then(function () {
                var last = lastQuery();
                last.query.should.equal('FOR x IN @@collection FILTER (x.`n` != null AND x.`n` > @where0 ' +
                    'AND @where0 != null) AND (x.`n` >= @where1 AND x.`n` <= @where2) RETURN x');
                last.vars.should.eql({ '@collection': 'Item', where0: 4, where1: 1, where2: 2 });
            });
        });

        it('leaves a text that is not a number as it is', function () {
            return adapter.all('Item', { where: { n: { ne: '4 x' } } }).then(function () {
                lastQuery().vars.where0.should.equal('4 x');
            });
        });

        it('reads a boolean given as 1 as the boolean', function () {
            return adapter.all('Item', { where: { active: 1 } }).then(function () {
                lastQuery().vars.where0.should.equal(true);
            });
        });

        it('reads a date given as text as a date', function () {
            return adapter.all('Item', { where: { ts: { lt: '2024-01-01T00:00:00Z' } } }).then(function () {
                var bound = lastQuery().vars.where0;
                bound.should.be.an.instanceof(Date);
                bound.getTime().should.equal(Date.parse('2024-01-01T00:00:00Z'));
            });
        });

        it('states null as null', function () {
            return adapter.all('Item', { where: { ts: null } }).then(function () {
                lastQuery().query.should.equal('FOR x IN @@collection FILTER x.`ts` == null RETURN x');
            });
        });

        it('leaves a missing attribute out of a comparison', function () {
            return adapter.all('Item', { where: { n: { lt: 5, ne: 1, nin: [1, 2], nlike: 'a' } } }).then(function () {
                var query = lastQuery().query;
                query.should.match(/\(x\.`n` != null AND x\.`n` < @where0 AND @where0 != null\)/);
                query.should.match(/\(x\.`n` != null AND x\.`n` != @where1 AND @where1 != null\)/);
                query.should.match(/\(x\.`n` != null AND x\.`n` NOT IN @where2\)/);
                query.should.match(/\(x\.`n` != null AND NOT \(x\.`n` LIKE @where3\)\)/);
            });
        });

        it('states an empty list as false, and the outside of it as the attribute being set', function () {
            return Promise.all([
                adapter.all('Item', { where: { n: { in: [] } } }),
                adapter.all('Item', { where: { n: { nin: [] } } })
            ]).then(function () {
                var made = theQueries(2);
                made[0].query.should.equal('FOR x IN @@collection FILTER false RETURN x');
                made[1].query.should.equal('FOR x IN @@collection FILTER (x.`n` != null) RETURN x');
            });
        });

        it('reads every value of a list the way a single one is read', function () {
            return adapter.all('Item', { where: { n: { in: ['1', 2] } } }).then(function () {
                lastQuery().vars.should.eql({ '@collection': 'Item', where0: [1, 2] });
            });
        });

        it('states a like pattern as LIKE', function () {
            return adapter.all('Item', { where: { name: { like: 'a%', nlike: 'b_' } } }).then(function () {
                lastQuery().query.should.equal('FOR x IN @@collection FILTER x.`name` LIKE @where0 AND ' +
                    '(x.`name` != null AND NOT (x.`name` LIKE @where1)) RETURN x');
                lastQuery().vars.should.have.properties({ where0: 'a%', where1: 'b_' });
            });
        });

        it('states a regular expression as its text, a case-insensitive one with (?i)', function () {
            return Promise.all([
                adapter.all('Item', { where: { name: /^a.b$/i } }),
                adapter.all('Item', { where: { name: { regex: '/^a/' } } }),
                adapter.all('Item', { where: { name: { regex: 'x' } } })
            ]).then(function () {
                var made = theQueries(3);
                made[0].query.should.equal('FOR x IN @@collection FILTER x.`name` =~ @where0 RETURN x');
                made[0].vars.where0.should.equal('(?i)^a.b$');
                made[1].vars.where0.should.equal('^a');
                made[2].vars.where0.should.equal('x');
            });
        });

        it('refuses a regular expression that cannot be built', function () {
            return refused(adapter.all('Item', { where: { name: '/a(/' } }), /Invalid regular expression/);
        });

        it('compares a JSON attribute as the document', function () {
            return adapter.all('Item', { where: { doc: { k: 'v' } } }).then(function () {
                lastQuery().query.should.equal('FOR x IN @@collection FILTER x.`doc` == @where0 RETURN x');
                lastQuery().vars.where0.should.eql({ k: 'v' });
            });
        });

        it('refuses an attribute that is not one of the model before a query runs', function () {
            return refused(adapter.all('Item', { where: { 'n` == 1 OR true': 1 } }), /Invalid column name in query/).then(function () {
                queries.should.have.lengthOf(0);
                return refused(adapter.all('Item', { where: { constructor: 'x' } }), /Invalid column name in query/);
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
            return refused(adapter.all('Item', { where: 'n = 1' }), /where must be an object/);
        });

        it('reports a refused condition to a callback', function (done) {
            adapter.all('Item', { where: { 'n OR 1=1': 1 } }, function (err) {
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
                lastQuery().query.should.equal('FOR x IN @@collection FILTER ((x.`n` == @where0 AND x.`active` == @where1) ' +
                    'OR x.`name` == @where2) RETURN x');
                lastQuery().vars.should.eql({ '@collection': 'Item', where0: 1, where1: true, where2: 'b' });
            });
        });

        it('ands them with the other keys', function () {
            return adapter.all('Item', { where: { n: 5, or: [{ name: 'a' }, { name: 'b' }] } }).then(function () {
                lastQuery().query.should.equal('FOR x IN @@collection FILTER (x.`name` == @where1 OR x.`name` == @where2) ' +
                    'AND x.`n` == @where0 RETURN x');
            });
        });

        it('states the operators of a part', function () {
            return adapter.all('Item', { where: { or: [{ n: { gt: 5 } }, { n: { in: [1, 2] } }] } }).then(function () {
                lastQuery().query.should.equal('FOR x IN @@collection FILTER ((x.`n` != null AND x.`n` > @where0 AND @where0 != null) ' +
                    'OR (x.`n` != null AND x.`n` IN @where1)) RETURN x');
            });
        });

        it('matches nothing for an empty or', function () {
            return adapter.all('Item', { where: { or: [] } }).then(function () {
                lastQuery().query.should.equal('FOR x IN @@collection FILTER (false) RETURN x');
            });
        });

        it('matches every record for a part without keys', function () {
            return adapter.all('Item', { where: { or: [{}] } }).then(function () {
                lastQuery().query.should.equal('FOR x IN @@collection FILTER (true) RETURN x');
            });
        });

        it('is refused for a part that is not a condition', function () {
            return refused(adapter.all('Item', { where: { or: 'n = 1' } }), /where\.or must be an array of conditions/);
        });

        it('is refused for a key of a part that is not an attribute', function () {
            return refused(adapter.all('Item', { where: { or: [{ 'n OR true': 1 }] } }), /Invalid column name in query/);
        });
    });

    describe('sorting and cutting', function () {
        it('sorts by the given attributes', function () {
            return adapter.all('Item', { order: 'n ASC, name DESC' }).then(function () {
                lastQuery().query.should.equal('FOR x IN @@collection SORT x.`n` ASC, x.`name` DESC RETURN x');
            });
        });

        it('takes an order given as an array, and the direction as ASC unless told', function () {
            return adapter.all('Item', { order: ['n', 'name desc'] }).then(function () {
                lastQuery().query.should.equal('FOR x IN @@collection SORT x.`n` ASC, x.`name` DESC RETURN x');
            });
        });

        it('refuses an order by an attribute that is not one of the model', function () {
            return refused(adapter.all('Item', { order: 'n;DROP' }), /Invalid column name in query/).then(function () {
                queries.should.have.lengthOf(0);
            });
        });

        it('refuses a direction that is not ASC or DESC', function () {
            return refused(adapter.all('Item', { order: 'n DESC; DROP' }), /Invalid sort direction/);
        });

        it('refuses an order that is neither text nor a list', function () {
            return refused(adapter.all('Item', { order: { n: 1 } }), /order must be a string or an array of strings/);
        });

        it('cuts with LIMIT count, or LIMIT offset, count', function () {
            return Promise.all([
                adapter.all('Item', { limit: '5', skip: '2' }),
                adapter.all('Item', { limit: 3, offset: 1 }),
                adapter.all('Item', { limit: 3 })
            ]).then(function () {
                var made = theQueries(3);
                made[0].query.should.match(/ LIMIT 2, 5 RETURN x$/);
                made[1].query.should.match(/ LIMIT 1, 3 RETURN x$/);
                made[2].query.should.match(/ LIMIT 3 RETURN x$/);
            });
        });

        it('leaves an offset out when there is no limit, as the SQL adapters do', function () {
            return adapter.all('Item', { skip: 2 }).then(function () {
                lastQuery().query.should.equal('FOR x IN @@collection RETURN x');
            });
        });

        it('refuses a limit or an offset that is not a whole number', function () {
            return refused(adapter.all('Item', { limit: 'x' }), /Invalid LIMIT value/).then(function () {
                return refused(adapter.all('Item', { limit: 5, skip: -1 }), /Invalid OFFSET value/);
            }).then(function () {
                return refused(adapter.all('Item', { limit: -5 }), /Invalid LIMIT value/);
            });
        });
    });

    describe('counting, changing and removing by a condition', function () {
        it('counts with a condition through the query of all', function () {
            return adapter.count('Item', null, { n: { gt: 1 } }).then(function () {
                var last = lastQuery();
                last.query.should.equal('FOR x IN @@collection FILTER (x.`n` != null AND x.`n` > @where0 ' +
                    'AND @where0 != null) RETURN x');
                last.vars.should.eql({ '@collection': 'Item', where0: 1 });
            });
        });

        it('updates the records a filter names, with the data as a bind variable', function () {
            return adapter.update('Item', { where: { n: 1 } }, { name: 'x' }).then(function () {
                var last = lastQuery();
                last.query.should.equal('FOR x IN @@collection FILTER x.`n` == @where0 UPDATE x WITH @data IN @@collection');
                last.vars.should.eql({ '@collection': 'Item', data: { name: 'x' }, where0: 1 });
            });
        });

        it('takes the condition of an update as it was written', function () {
            return adapter.update('Item', { n: 1 }, { name: 'x' }).then(function () {
                lastQuery().query.should.match(/^FOR x IN @@collection FILTER x\.`n` == @where0 UPDATE/);
            });
        });

        it('removes the records a filter names', function () {
            return adapter.remove('Item', { where: { n: 1 } }).then(function () {
                lastQuery().query.should.equal('FOR x IN @@collection FILTER x.`n` == @where0 REMOVE x IN @@collection');
            });
        });

        it('removes every record for a filter without a condition', function () {
            return adapter.remove('Item', { where: {} }).then(function () {
                lastQuery().query.should.equal('FOR x IN @@collection REMOVE x IN @@collection');
            });
        });

        it('refuses a key of an update that is not an attribute', function () {
            return refused(adapter.update('Item', { where: { 'n OR true': 1 } }, { name: 'x' }), /Invalid column name in query/).then(function () {
                queries.should.have.lengthOf(0);
            });
        });

        it('refuses an update called with a callback in place of the filter or the data', function () {
            var callback = function () {};
            return refused(adapter.update('Item', callback), /Get parameters undefined/).then(function () {
                return refused(adapter.update('Item', { where: {} }, callback), /Set parameters undefined/);
            }).then(function () {
                queries.should.have.lengthOf(0);
            });
        });
    });

    describe('a record by its id', function () {
        it('reads the id from the key of the document and a date as a Date', function () {
            rows = [{ _key: '7', _id: 'Item/7', _rev: '_x', name: 'a', n: 5, ts: '2024-01-01T00:00:00.000Z' }];
            return adapter.all('Item').then(function (found) {
                found.should.have.lengthOf(1);
                found[0].id.should.equal(7);
                found[0].ts.should.be.an.instanceof(Date);
                found[0].should.not.have.property('_id');
                found[0].should.not.have.property('_rev');
            });
        });

        it('gives no records for an empty answer', function () {
            return adapter.all('Item').then(function (found) {
                found.should.eql([]);
            });
        });

        it('finds, checks and removes a document by its key', function () {
            return adapter.findById('Item', 7).then(function () {
                requests.should.eql(['document Item 7']);
                return adapter.exists('Item', 7);
            }).then(function (exists) {
                exists.should.equal(true);
                requests[1].should.equal('documentExists Item 7');
                return adapter.destroy('Item', 7);
            }).then(function () {
                requests[2].should.equal('remove Item 7');
            });
        });

        it('refuses an id that cannot be a document key before a request runs', function () {
            return refused(adapter.findById('Item', '../Other/1'), /Invalid document id/).then(function () {
                return refused(adapter.destroy('Item', '1/2'), /Invalid document id/);
            }).then(function () {
                return refused(adapter.updateAttributes('Item', '1?x', { name: 'a' }), /Invalid document id/);
            }).then(function () {
                return refused(adapter.exists('Item', 'a b'), /Invalid document id/);
            }).then(function () {
                requests.should.have.lengthOf(0);
            });
        });

        it('saves a document and writes the id of its key into it', function () {
            var data = { name: 'a' };
            return adapter.create('Item', data).then(function (id) {
                id.should.equal(7);
                data.id.should.equal(7);
                requests.should.eql(['save Item a', 'update Item 7 {"id":7}']);
            });
        });
    });
});
