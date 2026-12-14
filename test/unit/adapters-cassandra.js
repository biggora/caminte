/**
 * Cassandra adapter unit test
 *
 * CQL has no counterpart of half of a query — `ne`, `nin`, `between`, `or`,
 * an order by any column but the key — so the adapter evaluates a condition
 * on the rows it reads. The statements it hands to the driver are recorded
 * here, the way the security suite records them.
 */

if (!process.env.NODE_ENV) {
    process.env.NODE_ENV = 'test';
}

var should = require('should');
var caminte = require('../../');
var Cassandra = require('../../lib/adapters/cassandra').Cassandra;
var driverTypes = require('cassandra-driver').types;

describe('Cassandra adapter', function () {
    'use strict';

    var adapter;
    var statements;
    var ids = ['3b737e50-f738-11f1-befe-fe85bd543fca', '3b737e51-f738-11f1-befe-fe85bd543fcb', '3b737e52-f738-11f1-befe-fe85bd543fcc'];

    // the rows the driver hands over: UUID and counter objects, a JSON text,
    // a column spelled in lower case
    var rows = function () {
        return [
            {
                id: driverTypes.TimeUuid.fromString(ids[0]), name: 'alpha', language: 'en', n: 1,
                big: driverTypes.Long.fromNumber(5), active: true, ts: new Date('2020-01-01T00:00:00Z'),
                doc: '{"a":1}', price: 0.5, sortorder: 7
            },
            {
                id: driverTypes.TimeUuid.fromString(ids[1]), name: 'beta', language: 'ru', n: 2,
                big: driverTypes.Long.fromString('9007199254740993'), active: false, ts: new Date('2021-06-15T00:00:00Z'),
                doc: '[1,2]', price: 1.5, sortorder: 2
            },
            {
                id: driverTypes.TimeUuid.fromString(ids[2]), name: 'Gamma', language: 'lv', n: 3,
                big: null, active: null, ts: null, doc: null, price: 2.5, sortorder: 5
            }
        ];
    };

    /**
     * A driver that selects the rows by the key alone (the way CQL does without
     * `ALLOW FILTERING`) and records every statement.
     */
    function standInDriver() {
        statements = [];
        return {
            execute: function (sql, params, options, callback) {
                statements.push({ sql: sql, params: params || [], prepared: !!(options && options.prepare) });
                if (/^SELECT count\(\*\)/.test(sql)) {
                    return callback(null, { rows: [{ count: 3 }] });
                }
                var selected = rows();
                var byId = sql.match(/WHERE id = \?/);
                var inIds = sql.match(/WHERE id IN \?/);
                if (byId) {
                    selected = selected.filter(function (row) {
                        return String(row.id) === String(params[0]);
                    });
                } else if (inIds) {
                    selected = selected.filter(function (row) {
                        return params[params.length - 1].indexOf(String(row.id)) !== -1;
                    });
                }
                callback(null, { rows: selected });
            },
            shutdown: function (callback) {
                callback();
            }
        };
    }

    before(function () {
        var schema = new caminte.Schema('memory', { database: ':memory:' });
        schema.define('Item', {
            name: { type: String, limit: 20 },
            language: { type: String, limit: 5 },
            n: { type: Number },
            big: { type: Number, limit: 20 },
            active: { type: Boolean },
            ts: { type: Date },
            doc: { type: caminte.Schema.JSON },
            price: { type: schema.Double },
            sortOrder: { type: Number }
        });
        adapter = new Cassandra(schema, standInDriver());
        adapter.schema = { settings: { database: 'test' } };
        Object.keys(schema.definitions).forEach(function (name) {
            adapter.define({
                model: schema.models[name],
                properties: schema.definitions[name].properties,
                settings: schema.definitions[name].settings
            });
        });
    });

    afterEach(function () {
        statements = [];
    });

    describe('reading a row', function () {
        it('gives the id as text and a counter as a number', function () {
            return adapter.findById('Item', ids[0]).then(function (row) {
                row.id.should.equal(ids[0]);
                row.n.should.equal(1);
                row.big.should.equal(5);
            });
        });

        it('gives a counter JavaScript could not write exactly as text', function () {
            return adapter.findById('Item', ids[1]).then(function (row) {
                row.big.should.equal('9007199254740993');
            });
        });

        it('parses a JSON document and keeps a date', function () {
            return adapter.findById('Item', ids[1]).then(function (row) {
                row.doc.should.eql([1, 2]);
                row.ts.should.be.an.instanceof(Date);
                row.ts.toISOString().should.equal('2021-06-15T00:00:00.000Z');
            });
        });

        it('spells a column by the name the model gives it', function () {
            return adapter.findById('Item', ids[0]).then(function (row) {
                row.sortOrder.should.equal(7);
                should.not.exist(row.sortorder);
            });
        });
    });

    describe('writing a row', function () {
        it('binds every value and makes a JSON document the text it serializes to', function () {
            return adapter.create('Item', {
                name: 42, n: '7', active: 1, ts: '2022-03-04T05:06:07Z', doc: { b: [2] }
            }).then(function (id) {
                id.should.match(/^[0-9a-f-]{36}$/);
                statements.should.have.lengthOf(1);
                statements[0].prepared.should.be.true();
                statements[0].sql.should.equal('INSERT INTO item (name, n, active, ts, doc, id) VALUES (?, ?, ?, ?, ?, ?)');
                statements[0].params.should.eql(['42', 7, true, new Date('2022-03-04T05:06:07Z'), '{"b":[2]}', id]);
            });
        });

        it('refuses a number it cannot read before a statement runs', function () {
            return adapter.create('Item', { n: 'abc' }).then(function () {
                throw new Error('the row was created');
            }, function (err) {
                err.message.should.equal('Invalid number value: abc');
                statements.should.have.lengthOf(0);
            });
        });

        it('reads a time UUID given as the id of a condition', function () {
            return adapter.exists('Item', driverTypes.TimeUuid.fromString(ids[2])).then(function (exists) {
                exists.should.be.true();
                statements[0].params.should.eql([ids[2]]);
            });
        });
    });

    describe('a condition', function () {
        var names = function (filter) {
            return adapter.all('Item', filter).then(function (found) {
                return found.map(function (row) {
                    return row.name;
                });
            });
        };

        it('is equal to a value', function () {
            return names({ where: { language: 'ru' } }).then(function (found) {
                found.should.eql(['beta']);
                statements[0].sql.should.equal('SELECT * FROM item WHERE language = ? ALLOW FILTERING');
                statements[0].params.should.eql(['ru']);
            });
        });

        it('is not equal to a value, an operator CQL does not have', function () {
            return names({ where: { language: { ne: 'en' } } }).then(function (found) {
                found.should.eql(['beta', 'Gamma']);
                statements[0].sql.should.equal('SELECT * FROM item');
            });
        });

        it('is a value not in a list', function () {
            return names({ where: { n: { nin: [1, 2] } } }).then(function (found) {
                found.should.eql(['Gamma']);
            });
        });

        it('is in a range, an operator CQL does not have', function () {
            return names({ where: { n: { between: [1, 2] } } }).then(function (found) {
                found.should.eql(['alpha', 'beta']);
            });
        });

        it('is one of several, an `or` CQL does not have', function () {
            return names({ where: { or: [{ n: 1 }, { language: 'lv' }] } }).then(function (found) {
                found.should.eql(['alpha', 'Gamma']);
                statements[0].sql.should.equal('SELECT * FROM item');
                statements[0].params.should.have.lengthOf(0);
            });
        });

        it('is a text pattern', function () {
            return names({ where: { name: { like: '%amm%' } } }).then(function (found) {
                found.should.eql(['Gamma']);
            });
        });

        it('is a regular expression', function () {
            return names({ where: { name: /^(alpha|beta)$/ } }).then(function (found) {
                found.should.eql(['alpha', 'beta']);
            });
        });

        it('is a JSON document', function () {
            return names({ where: { doc: { a: 1 } } }).then(function (found) {
                found.should.eql(['alpha']);
            });
        });

        it('is null', function () {
            return names({ where: { ts: null } }).then(function (found) {
                found.should.eql(['Gamma']);
            });
        });

        it('holds for nothing when it is an empty `in` or `or`', function () {
            return names({ where: { n: { in: [] } } }).then(function (found) {
                found.should.eql([]);
                return names({ where: { or: [] } });
            }).then(function (found) {
                found.should.eql([]);
            });
        });

        it('selects the rows by a range on a number, a date or a boolean', function () {
            return names({ where: { n: { gte: 2 }, ts: { lt: new Date('2021-01-01T00:00:00Z') }, active: true, price: { lt: 3 } } }).then(function (found) {
                found.should.eql([]);
                statements[0].sql.should.equal('SELECT * FROM item WHERE n >= ? AND ts < ? AND active = ? AND price < ? ALLOW FILTERING');
            });
        });

        it('is not selected by a text pattern or a range on a text', function () {
            return names({ where: { name: { like: 'a%' }, language: { gt: 'a' } } }).then(function () {
                statements[0].sql.should.equal('SELECT * FROM item');
            });
        });

        it('is not selected by a value of another type than the column', function () {
            return names({ where: { n: { gt: '2 OR 1=1' }, language: 7 } }).then(function (found) {
                found.should.eql([]);
                statements[0].sql.should.equal('SELECT * FROM item');
            });
        });
    });

    describe('order, window and fields', function () {
        it('sorts by the columns asked for, in their order', function () {
            return adapter.all('Item', { order: ['language DESC', 'n ASC'] }).then(function (found) {
                found.map(function (row) { return row.name; }).should.eql(['beta', 'Gamma', 'alpha']);
            });
        });

        it('leaves out the rows before the offset and after the limit', function () {
            return adapter.all('Item', { where: { n: { gt: 0 } }, order: 'sortOrder DESC', offset: 1, limit: 1 }).then(function (found) {
                found.should.have.lengthOf(1);
                found[0].name.should.equal('Gamma');
            });
        });

        it('returns only the fields asked for', function () {
            return adapter.all('Item', { fields: 'name, n', order: 'n' }).then(function (found) {
                found.should.eql([{ name: 'alpha', n: 1 }, { name: 'beta', n: 2 }, { name: 'Gamma', n: 3 }]);
            });
        });
    });

    describe('count, update and remove', function () {
        it('counts the rows of a table in CQL', function () {
            return adapter.count('Item').then(function (count) {
                count.should.equal(3);
                statements[0].sql.should.equal('SELECT count(*) FROM item');
            });
        });

        it('counts the rows a condition matches', function () {
            return adapter.count('Item', null, { where: { language: 'ru' } }).then(function (count) {
                count.should.equal(1);
            });
        });

        it('updates the rows a condition matches by their ids', function () {
            return adapter.update('Item', { where: { language: { ne: 'en' } } }, { name: 'x', doc: { c: 3 } }).then(function (affected) {
                affected.should.equal(2);
                statements.should.have.lengthOf(2);
                statements[0].sql.should.equal('SELECT * FROM item');
                statements[1].sql.should.equal('UPDATE item SET name = ?,doc = ? WHERE id IN ?');
                statements[1].params.should.eql(['x', '{"c":3}', [ids[1], ids[2]]]);
            });
        });

        it('removes the rows a condition matches by their ids', function () {
            return adapter.remove('Item', { where: { n: 3 } }).then(function () {
                statements.should.have.lengthOf(2);
                statements[0].sql.should.equal('SELECT * FROM item WHERE n = ? ALLOW FILTERING');
                statements[1].sql.should.equal('DELETE FROM item WHERE id IN ?');
                statements[1].params.should.eql([[ids[2]]]);
            });
        });

        it('refuses to remove without a condition, before a statement runs', function () {
            return adapter.remove('Item', {}).then(function () {
                throw new Error('the rows were removed');
            }, function (err) {
                err.message.should.equal('Undefined cond.where');
                statements.should.have.lengthOf(0);
            });
        });
    });

    describe('a query it refuses', function () {
        var refused = function (filter) {
            return adapter.all('Item', filter).then(function () {
                throw new Error('the query ran');
            }, function (err) {
                statements.should.have.lengthOf(0);
                return err.message;
            });
        };

        it('has a column that is not one', function () {
            return refused({ where: { 'n; DROP TABLE item': 1 } }).then(function (message) {
                message.should.equal('Invalid column name in query: n; DROP TABLE item');
            });
        });

        it('has an operator that is not one', function () {
            return refused({ where: { n: { '> 0 OR 1=1': 1 } } }).then(function (message) {
                message.should.equal('Unsupported where operator "> 0 OR 1=1" for column "n"');
            });
        });

        it('has a column named like a prototype property', function () {
            return refused({ where: JSON.parse('{"constructor": "x"}') }).then(function (message) {
                message.should.equal('Invalid column name in query: constructor');
            });
        });

        it('orders by a direction that is not one', function () {
            return refused({ order: 'n DESC; DROP TABLE item' }).then(function (message) {
                message.should.equal('Invalid sort direction: DESC;');
            });
        });

        it('asks for fields that are not column names', function () {
            return refused({ fields: 'name FROM item; DROP TABLE item --' }).then(function (message) {
                message.should.equal('Invalid column name in query: name FROM item; DROP TABLE item --');
            });
        });

        it('groups, which CQL has no counterpart of', function () {
            return refused({ group: 'language' }).then(function (message) {
                message.should.equal('CQL has no GROUP BY');
            });
        });

        it('reports the refusal to a callback', function (done) {
            adapter.all('Item', { where: { 'n OR 1=1': 1 } }, function (err) {
                try {
                    err.should.be.an.Error();
                    statements.should.have.lengthOf(0);
                    done();
                } catch (assertion) {
                    done(assertion);
                }
            });
        });
    });
});
