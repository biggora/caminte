/**
 * Query Unit Test
 *
 * Tests for lib/query.js - chainable query builder
 */
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

var should = require('should');
var caminte = require('../../');
var Schema = caminte.Schema;

describe('Query Builder', function () {
  'use strict';
  var schema, User;

  before(function (done) {
    schema = new Schema('memory');
    User = schema.define('User', {
      name: { type: String },
      email: { type: String },
      age: { type: Number, default: 0 },
      active: { type: Boolean, default: true }
    });
    schema.autoupdate(done);
  });

  after(function (done) {
    User.destroyAll(done);
  });

  describe('chaining methods', function () {
    it('should return Query from all() without callback', function () {
      var q = User.all();
      q.should.be.type('object');
      q.should.have.property('where');
      q.should.have.property('limit');
      q.should.have.property('skip');
      q.should.have.property('order');
    });

    it('should chain where conditions', function (done) {
      var q = User.all();
      var result = q.where('active', true);
      result.should.equal(q);
      done();
    });

    it('should chain limit', function (done) {
      var q = User.all();
      var result = q.limit(10);
      result.should.equal(q);
      done();
    });

    it('should chain skip', function (done) {
      var q = User.all();
      var result = q.skip(5);
      result.should.equal(q);
      done();
    });

    it('should chain order', function (done) {
      var q = User.all();
      var result = q.order('name', 'ASC');
      result.should.equal(q);
      done();
    });

    it('should chain sort (alias for order)', function (done) {
      var q = User.all();
      var result = q.sort('name', 'DESC');
      result.should.equal(q);
      done();
    });

    it('should chain group', function (done) {
      var q = User.all();
      var result = q.group('age');
      result.should.equal(q);
      done();
    });

    it('should chain asc', function (done) {
      var q = User.all();
      var result = q.asc('name');
      result.should.equal(q);
      done();
    });

    it('should chain desc', function (done) {
      var q = User.all();
      var result = q.desc('name');
      result.should.equal(q);
      done();
    });
  });

  describe('condition methods', function () {
    it('should chain gt', function (done) {
      var q = User.all().where('age');
      var result = q.gt(18);
      result.should.equal(q);
      done();
    });

    it('should chain gte', function (done) {
      var q = User.all().where('age');
      q.gte(18).should.equal(q);
      done();
    });

    it('should chain lt', function (done) {
      var q = User.all().where('age');
      q.lt(65).should.equal(q);
      done();
    });

    it('should chain lte', function (done) {
      var q = User.all().where('age');
      q.lte(65).should.equal(q);
      done();
    });

    it('should chain ne', function (done) {
      var q = User.all().where('active');
      q.ne(false).should.equal(q);
      done();
    });

    it('should chain in', function (done) {
      var q = User.all().where('age');
      q.in([25, 30, 35]).should.equal(q);
      done();
    });

    it('should chain nin', function (done) {
      var q = User.all().where('age');
      q.nin([0, 1]).should.equal(q);
      done();
    });

    it('should chain regex', function (done) {
      var q = User.all().where('name');
      q.regex('test').should.equal(q);
      done();
    });

    it('should chain like', function (done) {
      var q = User.all().where('name');
      q.like('test').should.equal(q);
      done();
    });

    it('should chain nlike', function (done) {
      var q = User.all().where('name');
      q.nlike('admin').should.equal(q);
      done();
    });

    it('should chain between', function (done) {
      var q = User.all().where('age');
      q.between([18, 65]).should.equal(q);
      done();
    });

    it('should chain or', function (done) {
      var q = User.all();
      q.or([{ name: 'Alice' }, { name: 'Bob' }]).should.equal(q);
      done();
    });

    it('should support gt with key and value args', function (done) {
      var q = User.all();
      q.gt('age', 18).should.equal(q);
      done();
    });

    it('should support range with key, from, to', function (done) {
      var q = User.all();
      q.range('age', 18, 65).should.equal(q);
      done();
    });
  });

  describe('execution methods', function () {
    before(function (done) {
      User.create({ name: 'Alice', email: 'alice@test.com', age: 30, active: true }, function (err) {
        if (err) {return done(err);}
        User.create({ name: 'Bob', email: 'bob@test.com', age: 25, active: true }, function (err) {
          if (err) {return done(err);}
          User.create({ name: 'Charlie', email: 'charlie@test.com', age: 35, active: false }, done);
        });
      });
    });

    it('should run with all() callback', function (done) {
      User.all().where('active', true).all(function (err, results) {
        should.not.exist(err);
        results.should.be.Array;
        results.length.should.be.aboveOrEqual(2);
        done();
      });
    });

    it('should run with run() alias', function (done) {
      User.all().where('active', true).run(function (err, results) {
        should.not.exist(err);
        results.should.be.Array;
        done();
      });
    });

    it('should support promise via then()', function (done) {
      User.all().where('active', true).then(function (results) {
        results.should.be.Array;
        results.length.should.be.aboveOrEqual(2);
        done();
      }).catch(done);
    });

    it('should support await (thenable)', function (done) {
      (async function () {
        var results = await User.all().where('active', true);
        results.should.be.Array;
        results.length.should.be.aboveOrEqual(2);
        done();
      })().catch(done);
    });

    it('should set limit param on query', function (done) {
      var q = User.all();
      q.limit(1);
      q.q.params.limit.should.equal(1);
      done();
    });

    it('should support slice', function (done) {
      var q = User.all();
      q.slice([0, 2]).should.equal(q);
      done();
    });
  });

  describe('order handling', function () {
    it('should handle order with single string', function (done) {
      var q = User.all();
      q.order('name');
      q.q.params.order.should.equal('name');
      done();
    });

    it('should handle order with key and direction', function (done) {
      var q = User.all();
      q.order('name', 'DESC');
      q.q.params.order.should.equal('name DESC');
      done();
    });

    it('should handle - prefix for desc', function (done) {
      var q = User.all();
      q.order('-name');
      q.q.params.order.should.equal('name DESC');
      done();
    });
  });

  describe('additional query methods', function () {
    it('should run with findOne on query', function (done) {
      User.all().where('name', 'Alice').findOne(function (err, result) {
        should.not.exist(err);
        done();
      });
    });

    it('should chain inq (alias for in)', function () {
      var q = User.all().where('age');
      q.inq([25, 30]).should.equal(q);
    });

    it('should chain neq (alias for ne)', function () {
      var q = User.all().where('active');
      q.neq(false).should.equal(q);
    });

    it('should support range with pkey set', function () {
      var q = User.all().where('age');
      q.range(10, 50).should.equal(q);
    });

    it('should support slice with single value', function () {
      var q = User.all();
      q.slice([5]);
      q.q.params.limit.should.equal(5);
    });

    it('should support slice with two values', function () {
      var q = User.all();
      q.slice([5, 10]);
      q.q.params.skip.should.equal(5);
      q.q.params.limit.should.equal(10);
    });

    it('should support gt with key and value', function () {
      var q = User.all();
      q.gt('age', 18);
      q.q.conditions.age.gt.should.equal(18);
    });

    it('should support gte with key and value', function () {
      var q = User.all();
      q.gte('age', 18);
      q.q.conditions.age.gte.should.equal(18);
    });

    it('should support lt with key and value', function () {
      var q = User.all();
      q.lt('age', 65);
      q.q.conditions.age.lt.should.equal(65);
    });

    it('should support lte with key and value', function () {
      var q = User.all();
      q.lte('age', 65);
      q.q.conditions.age.lte.should.equal(65);
    });

    it('should support ne with key and value', function () {
      var q = User.all();
      q.ne('active', false);
      q.q.conditions.active.ne.should.equal(false);
    });

    it('should support in with key and value', function () {
      var q = User.all();
      q.in('age', [25, 30]);
      q.q.conditions.age.in.should.deepEqual([25, 30]);
    });

    it('should support nin with key and value', function () {
      var q = User.all();
      q.nin('age', [0, 1]);
      q.q.conditions.age.nin.should.deepEqual([0, 1]);
    });

    it('should support regex with key and value', function () {
      var q = User.all();
      q.regex('name', 'test');
      q.q.conditions.name.regex.should.equal('test');
    });

    it('should support like with key and value', function () {
      var q = User.all();
      q.like('name', '%test%');
      q.q.conditions.name.like.should.equal('%test%');
    });

    it('should support nlike with key and value', function () {
      var q = User.all();
      q.nlike('name', '%admin%');
      q.q.conditions.name.nlike.should.equal('%admin%');
    });

    it('should support between with key and value', function () {
      var q = User.all();
      q.between('age', [18, 65]);
      q.q.conditions.age.between.should.deepEqual([18, 65]);
    });

    it('should handle or with non-array gracefully', function () {
      var q = User.all();
      q.or('not-array').should.equal(q);
    });
  });

  describe('constructor', function () {
    it('should accept initial conditions', function () {
      var Query = require('../../lib/query');
      var q = new Query(User, 'all', { name: 'test' });
      q.q.conditions.should.have.property('name', 'test');
    });

    it('should default action to all', function () {
      var Query = require('../../lib/query');
      var q = new Query(User);
      q.action.should.equal('all');
    });

    it('should handle non-object conditions', function () {
      var Query = require('../../lib/query');
      var q = new Query(User, 'all', 'string');
      q.q.conditions.should.be.type('object');
    });
  });

  describe('where with a conditions object', function () {
    it('should keep the object as the conditions', function () {
      var q = User.all();
      q.where({ name: 'Alice', age: 30 }).should.equal(q);
      q.q.conditions.should.have.property('name', 'Alice');
      q.q.conditions.should.have.property('age', 30);
      q.q.pkey.should.be.false();
    });

    it('should answer only the records of the object', function (done) {
      User.all().where({ active: false }).run(function (err, results) {
        should.not.exist(err);
        results.map(function (user) { return user.name; }).should.eql(['Charlie']);
        done();
      });
    });

    it('should add the object to the conditions given before', function (done) {
      User.all().where('active', true).where({ age: 25 }).run(function (err, results) {
        should.not.exist(err);
        results.map(function (user) { return user.name; }).should.eql(['Bob']);
        done();
      });
    });

    it('should not let an operator that follows stand for the object', function () {
      var q = User.all();
      q.where({ name: 'Alice' }).gt(100);
      q.q.conditions.should.eql({ name: 'Alice' });
    });

    it('should still remember a key that is given alone', function (done) {
      User.all().where('age').gt(28).run(function (err, results) {
        should.not.exist(err);
        results.map(function (user) { return user.name; }).should.eql(['Alice', 'Charlie']);
        done();
      });
    });

    it('should remove only the records of the object', function (done) {
      User.count(function (err, before) {
        if (err) {return done(err);}
        User.create({ name: 'Dan', email: 'dan@test.com', age: 40, active: false }, function (err) {
          if (err) {return done(err);}
          User.find().where({ name: 'Dan' }).remove(function (err) {
            if (err) {return done(err);}
            User.count(function (err, after) {
              if (err) {return done(err);}
              after.should.equal(before);
              User.all().where({ name: 'Dan' }).run(function (err, left) {
                should.not.exist(err);
                left.should.have.length(0);
                done();
              });
            });
          });
        });
      });
    });

    it('should leave the unsafe keys of the object out', function () {
      var q = User.all();
      var conditions = JSON.parse('{"__proto__": {"name": "polluted"}, "name": "Alice"}');
      q.where(conditions).should.equal(q);
      Object.keys(q.q.conditions).should.eql(['name']);
      q.q.conditions.name.should.equal('Alice');
      should(({}).name).be.undefined();
    });
  });
});
