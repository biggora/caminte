/**
 * Memory adapter unit test
 *
 * The memory adapter answers the queries the model builds the way the SQL
 * adapters do: a condition with operators, a limit, a window of rows.
 */

if (!process.env.NODE_ENV) {
    process.env.NODE_ENV = 'test';
}

var should = require('should');
var caminte = require('../../');

describe('Memory adapter', function () {
    'use strict';

    var schema;
    var Item;

    before(function () {
        schema = new caminte.Schema('memory', { database: ':memory:' });
        Item = schema.define('MemoryItem', {
            name: { type: String, limit: 20 },
            n: { type: Number }
        });
        return Promise.all([
            Item.create({ name: 'a', n: 1 }),
            Item.create({ name: 'b', n: 2 }),
            Item.create({ name: 'c', n: 3 })
        ]);
    });

    it('counts the records a condition with operators matches', function () {
        return Item.count({ where: { n: { gt: 1 } } }).then(function (count) {
            count.should.equal(2);
        });
    });

    it('counts the records an equality condition matches', function () {
        return Item.count({ where: { name: 'a' } }).then(function (count) {
            count.should.equal(1);
        });
    });

    it('counts every record without a condition', function () {
        return Item.count({}).then(function (count) {
            count.should.equal(3);
        });
    });

    it('leaves out the rows before the offset and after the limit', function () {
        return Item.find({ order: 'n ASC', limit: 2, offset: 1 }).then(function (rows) {
            rows.map(function (row) {
                return row.name;
            }).should.eql(['b', 'c']);
        });
    });

    it('returns only the fields asked for', function () {
        return Item.find({ fields: ['name'], order: 'n ASC', limit: 1 }).then(function (rows) {
            rows.should.have.lengthOf(1);
            rows[0].name.should.equal('a');
            should.not.exist(rows[0].n);
        });
    });

    describe('a condition', function () {
        var names = function (filter) {
            return Item.find(filter).then(function (rows) {
                return rows.map(function (row) {
                    return row.name;
                }).sort();
            });
        };

        it('holds only when every part of it holds', function () {
            return names({ where: { name: 'a', n: 1 } }).then(function (found) {
                found.should.eql(['a']);
                return names({ where: { name: 'a', n: 2 } });
            }).then(function (found) {
                found.should.eql([]);
            });
        });

        it('holds for the operators of one column together', function () {
            return names({ where: { n: { gt: 1, lt: 3 } } }).then(function (found) {
                found.should.eql(['b']);
                return names({ where: { n: { gt: 1, lt: 2 } } });
            }).then(function (found) {
                found.should.eql([]);
            });
        });

        it('is met by any part of an or, and by nothing when the or is empty', function () {
            return names({ where: { or: [{ name: 'a' }, { n: 3 }] } }).then(function (found) {
                found.should.eql(['a', 'c']);
                return names({ where: { or: [] } });
            }).then(function (found) {
                found.should.eql([]);
            });
        });

        it('is a text pattern or a regular expression', function () {
            return names({ where: { name: { like: 'c' } } }).then(function (found) {
                found.should.eql(['c']);
                return names({ where: { name: /^[ab]$/ } });
            }).then(function (found) {
                found.should.eql(['a', 'b']);
            });
        });
    });

    it('counts the records a condition given as it was written matches', function () {
        return Item.count({ n: { gte: 2 } }).then(function (count) {
            count.should.equal(2);
        });
    });

    it('removes the records a condition given as it was written matches', function () {
        var Spare = schema.define('MemorySpare', {
            name: { type: String, limit: 20 },
            n: { type: Number }
        });
        return Promise.all([
            Spare.create({ name: 'a', n: 1 }),
            Spare.create({ name: 'b', n: 2 }),
            Spare.create({ name: 'c', n: 2 })
        ]).then(function () {
            return Spare.remove({ n: 2 });
        }).then(function () {
            return Spare.find();
        }).then(function (rows) {
            rows.map(function (row) {
                return row.name;
            }).should.eql(['a']);
        });
    });

    it('updates records matching a condition (#161)', function () {
        var Updatable = schema.define('MemoryUpdatable', {
            name: { type: String, limit: 20 },
            n: { type: Number }
        });
        return Promise.all([
            Updatable.create({ name: 'x', n: 1 }),
            Updatable.create({ name: 'y', n: 2 }),
            Updatable.create({ name: 'z', n: 2 })
        ]).then(function () {
            return Updatable.update({ where: { n: 2 } }, { name: 'updated' });
        }).then(function (res) {
            res.affected.should.equal(2);
            return Updatable.find({ order: 'n ASC' });
        }).then(function (rows) {
            rows.map(function (r) { return r.name; }).should.eql(['x', 'updated', 'updated']);
        });
    });

    it('stores and returns JSON properties as objects, not strings (#192)', function () {
        var WithJson = schema.define('MemoryJson', {
            name: { type: String },
            meta: { type: schema.JSON }
        });
        return WithJson.create({ name: 'doc', meta: { a: 1, nested: ['x', 'y'] } })
            .then(function (created) {
                return WithJson.findById(created.id);
            })
            .then(function (found) {
                found.meta.should.be.type('object');
                found.meta.should.eql({ a: 1, nested: ['x', 'y'] });
            });
    });
});
