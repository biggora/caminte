/**
 * Neo4j adapter unit test
 *
 * The adapter states a condition as Cypher with every value a parameter. The
 * queries it hands to the driver are recorded here, the way the security
 * suite records them.
 */

if (!process.env.NODE_ENV) {
    process.env.NODE_ENV = 'test';
}

var should = require('should');
var caminte = require('../../');
var Neo4j = require('../../lib/adapters/neo4j').Neo4j;

describe('Neo4j adapter', function () {
    'use strict';

    var adapter;
    var queries;
    var opened;
    var closed;
    var records = [];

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
     * A driver whose sessions record every query and answer the records set
     * for the test.
     */
    function standInDriver() {
        return {
            session: function (options) {
                opened++;
                return {
                    run: function (query, params) {
                        queries.push({ query: query, params: params, mode: options.defaultAccessMode });
                        return Promise.resolve({ records: records.slice() });
                    },
                    close: function () {
                        closed++;
                        return Promise.resolve();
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
        adapter = new Neo4j(standInDriver(), { database: 'neo4j' });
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
        opened = 0;
        closed = 0;
        records = [];
    });

    describe('a condition as Cypher', function () {
        it('binds every value and quotes the property names', function () {
            return adapter.all('Item', { where: { name: 'a', n: 5, active: true } }).then(function () {
                lastQuery().query.should.equal('MATCH (n:`Item`) WHERE n.nodeType = $nodeType AND n.`name` = $wp0 ' +
                    'AND n.`n` = $wp1 AND n.`active` = $wp2 RETURN n');
                lastQuery().params.should.eql({ nodeType: 'Item', wp0: 'a', wp1: 5, wp2: 1 });
            });
        });

        it('quotes a property name that is not a plain identifier', function () {
            return adapter.all('Item', { where: { 'odd name': 'a b' } }).then(function () {
                lastQuery().query.should.match(/n\.`odd name` = \$wp0/);
            });
        });

        it('reads a number given as text as the number', function () {
            return adapter.all('Item', { where: { n: { gte: '4', lt: 9 } } }).then(function () {
                lastQuery().query.should.match(/n\.`n` >= \$wp0 AND n\.`n` < \$wp1/);
                lastQuery().params.should.have.properties({ wp0: 4, wp1: 9 });
            });
        });

        it('reads a date as the number of its milliseconds', function () {
            return adapter.all('Item', { where: { ts: { between: ['2024-01-01', new Date('2025-01-01')] } } }).then(function () {
                lastQuery().query.should.match(/\$wp0 <= n\.`ts` <= \$wp1/);
                lastQuery().params.should.have.properties({ wp0: Date.parse('2024-01-01'), wp1: Date.parse('2025-01-01') });
            });
        });

        it('states null as IS NULL', function () {
            return adapter.all('Item', { where: { ts: null } }).then(function () {
                lastQuery().query.should.match(/n\.`ts` IS NULL RETURN n$/);
            });
        });

        it('states every value of a list the way a single one is read', function () {
            return adapter.all('Item', { where: { n: { inq: ['1', 2], nin: 3 } } }).then(function () {
                lastQuery().query.should.match(/n\.`n` IN \$wp0 AND NOT \(n\.`n` IN \$wp1\)/);
                lastQuery().params.should.have.properties({ wp0: [1, 2], wp1: [3] });
            });
        });

        it('states an empty list as false, and the outside of it as true', function () {
            return adapter.all('Item', { where: { n: { in: [], nin: [] } } }).then(function () {
                lastQuery().query.should.match(/AND false AND true RETURN n$/);
                lastQuery().params.should.eql({ nodeType: 'Item' });
            });
        });

        it('states a like pattern as a case-insensitive regular expression', function () {
            return adapter.all('Item', { where: { name: { like: 'a._%', nlike: 'b%' } } }).then(function () {
                lastQuery().query.should.match(/n\.`name` =~ \$wp0 AND NOT \(n\.`name` =~ \$wp1\)/);
                // a dot of the pattern is a dot, not any character
                lastQuery().params.should.have.properties({ wp0: '(?i)a\\...*', wp1: '(?i)b.*' });
            });
        });

        it('states a regular expression as its text, a case-insensitive one with (?i)', function () {
            return Promise.all([
                adapter.all('Item', { where: { name: /^a.b$/i } }),
                adapter.all('Item', { where: { name: { regex: '/^a/', neq: 'c' } } })
            ]).then(function () {
                var made = theQueries(2);
                made[0].query.should.match(/n\.`name` =~ \$wp0/);
                made[0].params.wp0.should.equal('(?i)^a.b$');
                made[1].params.should.have.properties({ wp0: '^a', wp1: 'c' });
                made[1].query.should.match(/n\.`name` <> \$wp1/);
            });
        });

        it('refuses a regular expression that cannot be built', function () {
            return refused(adapter.all('Item', { where: { name: '/a(/' } }), /Invalid regular expression/);
        });

        it('keeps a JSON attribute as the text it is kept as', function () {
            return adapter.all('Item', { where: { doc: { k: 'v' } } }).then(function () {
                lastQuery().params.wp0.should.equal('{"k":"v"}');
            });
        });

        it('refuses a property that is not one of the model before a query runs', function () {
            return refused(adapter.all('Item', { where: { 'n` = 1 OR true //': 1 } }), /Invalid column name in query/).then(function () {
                queries.should.have.lengthOf(0);
                opened.should.equal(0);
            });
        });

        it('refuses an operator that is not one before a query runs', function () {
            return refused(adapter.all('Item', { where: { n: { '= 1 OR true': 1 } } }), /Unsupported where operator/).then(function () {
                queries.should.have.lengthOf(0);
            });
        });

        it('refuses a between without two values', function () {
            return refused(adapter.all('Item', { where: { n: { between: 1 } } }), /between needs an array of two values/);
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
                lastQuery().query.should.equal('MATCH (n:`Item`) WHERE n.nodeType = $nodeType AND ' +
                    '((n.`n` = $wp0 AND n.`active` = $wp1) OR n.`name` = $wp2) RETURN n');
                lastQuery().params.should.eql({ nodeType: 'Item', wp0: 1, wp1: 1, wp2: 'b' });
            });
        });

        it('ands them with the other keys', function () {
            return adapter.all('Item', { where: { n: 5, or: [{ name: 'a' }, { name: 'b' }] } }).then(function () {
                lastQuery().query.should.equal('MATCH (n:`Item`) WHERE n.nodeType = $nodeType AND ' +
                    '(n.`name` = $wp1 OR n.`name` = $wp2) AND n.`n` = $wp0 RETURN n');
            });
        });

        it('matches nothing for an empty or', function () {
            return adapter.all('Item', { where: { or: [] } }).then(function () {
                lastQuery().query.should.match(/AND \(false\) RETURN n$/);
            });
        });

        it('matches every record for a part without keys', function () {
            return adapter.all('Item', { where: { or: [{}] } }).then(function () {
                lastQuery().query.should.match(/AND \(true\) RETURN n$/);
            });
        });

        it('is refused for a part that is not a condition', function () {
            return refused(adapter.all('Item', { where: { or: [1] } }), /where\.or must be an array of conditions/);
        });
    });

    describe('sorting and cutting', function () {
        it('sorts by the given properties, then skips and limits', function () {
            return adapter.all('Item', { order: 'n ASC, name DESC', skip: '2', limit: '5' }).then(function () {
                lastQuery().query.should.equal('MATCH (n:`Item`) WHERE n.nodeType = $nodeType RETURN n ' +
                    'ORDER BY n.`n` ASC, n.`name` DESC SKIP 2 LIMIT 5');
            });
        });

        it('takes an order given as an array, and the direction as ASC unless told', function () {
            return adapter.all('Item', { order: ['n', 'name desc'] }).then(function () {
                lastQuery().query.should.match(/ORDER BY n\.`n` ASC, n\.`name` DESC$/);
            });
        });

        it('cuts a limit that is not a number down to its number', function () {
            return adapter.all('Item', { limit: '2; DROP' }).then(function () {
                lastQuery().query.should.match(/LIMIT 2$/);
            });
        });

        it('refuses an order by a property that is not one of the model', function () {
            return refused(adapter.all('Item', { order: 'n;DROP' }), /Invalid column name in query/).then(function () {
                queries.should.have.lengthOf(0);
            });
        });

        it('refuses a direction that is not ASC or DESC', function () {
            return refused(adapter.all('Item', { order: 'n DESC; DROP' }), /Invalid sort direction/);
        });

        it('refuses a skip or a limit that is not a whole number', function () {
            return refused(adapter.all('Item', { limit: 'x' }), /Invalid LIMIT value/).then(function () {
                return refused(adapter.all('Item', { skip: -1, limit: 2 }), /Invalid SKIP value/);
            });
        });
    });

    describe('counting, changing and removing by a condition', function () {
        it('counts in a read session, with the condition given as it was written', function () {
            return adapter.count('Item', null, { n: { gt: 1 } }).then(function () {
                lastQuery().query.should.equal('MATCH (n:`Item`) WHERE n.nodeType = $nodeType AND n.`n` > $wp0 ' +
                    'RETURN count(n) AS cnt');
                lastQuery().mode.should.equal('READ');
            });
        });

        it('counts nothing when the driver answers no record', function () {
            return adapter.count('Item').then(function (count) {
                count.should.equal(0);
                lastQuery().query.should.equal('MATCH (n:`Item`) WHERE n.nodeType = $nodeType RETURN count(n) AS cnt');
            });
        });

        it('updates the records a filter names, in a write session', function () {
            return adapter.update('Item', { n: 1 }, { name: 'x', id: 9 }).then(function () {
                lastQuery().query.should.equal('MATCH (n:`Item`) WHERE n.nodeType = $nodeType AND n.`n` = $wp0 ' +
                    'SET n += $props RETURN count(n) AS cnt');
                lastQuery().params.should.eql({ nodeType: 'Item', props: { name: 'x' }, wp0: 1 });
                lastQuery().mode.should.equal('WRITE');
            });
        });

        it('removes the records a filter names', function () {
            return adapter.remove('Item', { where: { n: 1 } }).then(function () {
                lastQuery().query.should.equal('MATCH (n:`Item`) WHERE n.nodeType = $nodeType AND n.`n` = $wp0 DETACH DELETE n');
                lastQuery().mode.should.equal('WRITE');
            });
        });

        it('refuses a key of an update or of a removal that is not a property', function () {
            return refused(adapter.update('Item', { 'n OR true': 1 }, { name: 'x' }), /Invalid column name in query/).then(function () {
                return refused(adapter.remove('Item', { where: { 'n OR true': 1 } }), /Invalid column name in query/);
            }).then(function () {
                queries.should.have.lengthOf(0);
            });
        });

        it('refuses an update called with a callback in place of the filter or the data', function () {
            var callback = function () {};
            return refused(adapter.update('Item', callback), /Get parameters undefined/).then(function () {
                return refused(adapter.update('Item', {}, callback), /Set parameters undefined/);
            });
        });

        it('closes the session of every query', function () {
            return adapter.all('Item').then(function () {
                return adapter.count('Item');
            }).then(function () {
                opened.should.equal(2);
                closed.should.equal(2);
            });
        });
    });

    describe('a record by its id', function () {
        var node = {
            _id: 'u1', nodeType: 'Item', name: 'a', n: 5, active: 1, ts: 1704067200000, doc: '{"k":"v"}'
        };

        it('reads a node as a row: its id, a date as a Date, a boolean as a boolean, JSON as the document', function () {
            records = [{ get: function () { return { properties: node }; } }];
            return adapter.all('Item').then(function (found) {
                found.should.have.lengthOf(1);
                found[0].id.should.equal('u1');
                found[0].n.should.equal(5);
                found[0].active.should.equal(true);
                found[0].ts.should.eql(new Date('2024-01-01T00:00:00Z'));
                found[0].doc.should.eql({ k: 'v' });
                found[0].should.not.have.property('nodeType');
            });
        });

        it('gives no records for an empty answer', function () {
            return adapter.all('Item').then(function (found) {
                found.should.eql([]);
            });
        });

        it('finds, checks and removes a node by its id, as a bound parameter', function () {
            records = [{ get: function () { return { properties: node }; } }];
            return adapter.findById('Item', 'u1').then(function (row) {
                row.id.should.equal('u1');
                theQueries(1)[0].query.should.equal('MATCH (n:`Item` {_id: $id}) RETURN n');
                theQueries(1)[0].params.should.eql({ id: 'u1' });
                return adapter.exists('Item', 'u1');
            }).then(function (exists) {
                exists.should.equal(true);
                return adapter.destroy('Item', 'u1');
            }).then(function () {
                var made = theQueries(3);
                made[2].query.should.equal('MATCH (n:`Item` {_id: $id}) DETACH DELETE n');
                made[2].mode.should.equal('WRITE');
            });
        });

        it('answers null for an id nothing is found by, and for no id', function () {
            return adapter.findById('Item', 'nope').then(function (row) {
                should(row).equal(null);
                return adapter.findById('Item');
            }).then(function (row) {
                should(row).equal(null);
            });
        });

        it('creates a node with a generated id and the values as the adapter keeps them', function () {
            return adapter.create('Item', { id: 1, name: 'a', n: '5', active: true, ts: new Date(0), doc: { k: 'v' } }).then(function (id) {
                id.should.be.a.String();
                id.should.have.lengthOf(36);
                lastQuery().query.should.equal('CREATE (n:`Item` $props) RETURN n');
                lastQuery().params.should.have.properties({
                    props: { nodeType: 'Item', _id: id, name: 'a', n: 5, active: 1, ts: 0, doc: '{"k":"v"}' }
                });
            });
        });

        it('changes the attributes of a node by its id', function () {
            return adapter.updateAttributes('Item', 'u1', { name: 'b', n: 6 }).then(function () {
                lastQuery().query.should.equal('MATCH (n:`Item` {_id: $id}) SET n += $props RETURN n');
                lastQuery().params.should.eql({ id: 'u1', props: { name: 'b', n: 6 } });
            });
        });

        it('removes every node of the model', function () {
            return adapter.destroyAll('Item').then(function () {
                lastQuery().query.should.equal('MATCH (n:`Item`) WHERE n.nodeType = $type DETACH DELETE n');
                lastQuery().params.should.eql({ type: 'Item' });
            });
        });
    });
});
