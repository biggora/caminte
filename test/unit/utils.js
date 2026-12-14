/**
 * Utils Unit Test
 *
 * Tests for lib/utils.js - error classes, security utilities, helpers
 */
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

var should = require('should');
var utils = require('../../lib/utils');

describe('Utils', function () {
  'use strict';

  // ========================
  // Error Classes
  // ========================

  describe('Error Classes', function () {

    describe('CaminteError', function () {
      var CaminteError = utils.errors.CaminteError;

      it('should create error with message and code', function () {
        var err = new CaminteError('Test error', 'TEST_CODE');
        err.should.be.instanceOf(Error);
        err.message.should.equal('Test error');
        err.code.should.equal('TEST_CODE');
        err.name.should.equal('CaminteError');
      });

      it('should use defaults when no args', function () {
        var err = new CaminteError();
        err.message.should.equal('An error occurred in CaminteJS');
        err.code.should.equal('CAMINTE_ERROR');
      });

      it('should store cause', function () {
        var cause = new Error('original');
        var err = new CaminteError('wrapper', 'CODE', cause);
        err.cause.should.equal(cause);
      });

      it('should have date property', function () {
        var err = new CaminteError('test');
        err.date.should.be.instanceOf(Date);
      });
    });

    describe('ValidationError', function () {
      var ValidationError = utils.errors.ValidationError;

      it('should create with details', function () {
        var err = new ValidationError('Invalid', { field: 'name', value: '', constraint: 'presence' });
        err.should.be.instanceOf(Error);
        err.code.should.equal('VALIDATION_ERROR');
        err.field.should.equal('name');
        err.value.should.equal('');
        err.constraint.should.equal('presence');
      });

      it('should handle missing details', function () {
        var err = new ValidationError('Invalid', {});
        should.not.exist(err.field);
        should.not.exist(err.value);
        should.not.exist(err.constraint);
      });
    });

    describe('ConnectionError', function () {
      var ConnectionError = utils.errors.ConnectionError;

      it('should create with adapter name', function () {
        var err = new ConnectionError('Connection failed', 'mysql');
        err.code.should.equal('CONNECTION_ERROR');
        err.adapter.should.equal('mysql');
        err.retryable.should.be.true;
      });
    });

    describe('QueryError', function () {
      var QueryError = utils.errors.QueryError;

      it('should create with query and params', function () {
        var err = new QueryError('Query failed', 'SELECT * FROM users', [1, 2]);
        err.code.should.equal('QUERY_ERROR');
        err.query.should.equal('SELECT * FROM users');
        err.params.should.deepEqual([1, 2]);
      });
    });

    describe('AdapterError', function () {
      var AdapterError = utils.errors.AdapterError;

      it('should create with adapter name', function () {
        var err = new AdapterError('Adapter error', 'postgres');
        err.code.should.equal('ADAPTER_ERROR');
        err.adapter.should.equal('postgres');
      });
    });

    describe('NotFoundError', function () {
      var NotFoundError = utils.errors.NotFoundError;

      it('should create with model and id', function () {
        var err = new NotFoundError('Not found', 'User', 42);
        err.code.should.equal('NOT_FOUND');
        err.model.should.equal('User');
        err.id.should.equal(42);
      });
    });

    describe('DuplicateKeyError', function () {
      var DuplicateKeyError = utils.errors.DuplicateKeyError;

      it('should create with field and value', function () {
        var err = new DuplicateKeyError('Duplicate', 'email', 'test@test.com');
        err.code.should.equal('DUPLICATE_KEY');
        err.field.should.equal('email');
        err.value.should.equal('test@test.com');
      });
    });
  });

  // ========================
  // Error Codes
  // ========================

  describe('errorCodes', function () {
    it('should have all error codes', function () {
      utils.errorCodes.should.have.property('VALIDATION_ERROR');
      utils.errorCodes.should.have.property('CONNECTION_ERROR');
      utils.errorCodes.should.have.property('QUERY_ERROR');
      utils.errorCodes.should.have.property('ADAPTER_ERROR');
      utils.errorCodes.should.have.property('NOT_FOUND');
      utils.errorCodes.should.have.property('DUPLICATE_KEY');
      utils.errorCodes.should.have.property('TIMEOUT');
      utils.errorCodes.should.have.property('PERMISSION_DENIED');
      utils.errorCodes.should.have.property('UNKNOWN_ADAPTER');
      utils.errorCodes.should.have.property('INVALID_CONFIGURATION');
    });
  });

  // ========================
  // inherits
  // ========================

  describe('inherits', function () {
    it('should set up prototype chain', function () {
      function Parent() {}
      Parent.prototype.parentMethod = function () { return 'parent'; };

      function Child() {}
      utils.inherits(Child, Parent);

      var child = new Child();
      child.parentMethod().should.equal('parent');
      (child instanceof Parent).should.be.true;
    });
  });

  // ========================
  // Query helpers
  // ========================

  describe('query helpers', function () {
    var props = { name: { type: String }, age: { type: Number }, 'odd name': { type: String } };

    describe('isUnsafeKey', function () {
      it('should name the keys that change what an object is', function () {
        utils.isUnsafeKey('__proto__').should.be.true;
        utils.isUnsafeKey('constructor').should.be.true;
        utils.isUnsafeKey('prototype').should.be.true;
        utils.isUnsafeKey('name').should.be.false;
      });
    });

    describe('isColumnName', function () {
      it('should accept a plain identifier', function () {
        utils.isColumnName('name').should.be.true;
        utils.isColumnName('user_name2').should.be.true;
        utils.isColumnName('a.b').should.be.true;
      });

      it('should accept a property of the model, however it is spelled', function () {
        utils.isColumnName('odd name', props).should.be.true;
        utils.isColumnName('odd name').should.be.false;
      });

      it('should refuse a name holding a quote, a space or a comment marker', function () {
        utils.isColumnName('id OR 1=1').should.be.false;
        utils.isColumnName('id`').should.be.false;
        utils.isColumnName('a b', {}).should.be.false;
        utils.isColumnName('').should.be.false;
      });

      it('should refuse the keys every object answers to, a property of the model included', function () {
        utils.isColumnName('__proto__', props).should.be.false;
        utils.isColumnName('constructor', props).should.be.false;
        utils.isColumnName('prototype', props).should.be.false;
      });

      it('should refuse a name that is not text', function () {
        utils.isColumnName(5).should.be.false;
        utils.isColumnName(null).should.be.false;
        utils.isColumnName(undefined).should.be.false;
      });
    });

    describe('quoteName', function () {
      it('should put the name between backticks and double a backtick inside it', function () {
        utils.quoteName('name').should.equal('`name`');
        utils.quoteName('a`b').should.equal('`a``b`');
      });
    });

    describe('conditionOf', function () {
      it('should give the condition as it was written, or the one inside a where', function () {
        utils.conditionOf({ age: 1 }).should.eql({ age: 1 });
        utils.conditionOf({ where: { age: 1 } }).should.eql({ age: 1 });
      });

      it('should give undefined for no condition', function () {
        should(utils.conditionOf(undefined)).equal(undefined);
        should(utils.conditionOf(null)).equal(undefined);
        should(utils.conditionOf('age = 1')).equal(undefined);
        should(utils.conditionOf([1])).equal(undefined);
      });
    });

    describe('filterOf', function () {
      it('should wrap a condition given as it was written in a where', function () {
        utils.filterOf({ age: 1 }).should.eql({ where: { age: 1 } });
      });

      it('should give a filter back as it is, and anything that is not a condition', function () {
        var filter = { where: { age: 1 } };
        utils.filterOf(filter).should.equal(filter);
        var empty = {};
        utils.filterOf(empty).should.equal(empty);
        should(utils.filterOf(null)).equal(null);
      });
    });

    describe('isWhereOperator', function () {
      it('should know the operators of a condition, and nothing else', function () {
        ['gt', 'gte', 'lt', 'lte', 'ne', 'neq', 'like', 'nlike', 'regex', 'between', 'in', 'inq', 'nin']
          .forEach(function (operator) {
            utils.isWhereOperator(operator).should.be.true;
          });
        utils.isWhereOperator('= 1 OR 1=1').should.be.false;
        utils.isWhereOperator('or').should.be.false;
      });
    });

    describe('isOperatorObject', function () {
      it('should tell an object made of operators only', function () {
        utils.isOperatorObject({ gt: 1, lt: 5 }).should.be.true;
        utils.isOperatorObject({ gt: 1, k: 5 }).should.be.false;
        utils.isOperatorObject({}).should.be.false;
      });
    });

    describe('kindOf', function () {
      it('should give the type of a property in lower case, and nothing for no property', function () {
        utils.kindOf({ type: String }).should.equal('string');
        utils.kindOf({ type: Date }).should.equal('date');
        utils.kindOf(undefined).should.equal('');
      });
    });

    describe('asBoolean', function () {
      it('should read a boolean the way a number or a text spells it', function () {
        utils.asBoolean(true).should.be.true;
        utils.asBoolean(1).should.be.true;
        utils.asBoolean('1').should.be.true;
        utils.asBoolean('true').should.be.true;
        utils.asBoolean(false).should.be.false;
        utils.asBoolean(0).should.be.false;
        utils.asBoolean('0').should.be.false;
        utils.asBoolean('yes').should.be.false;
      });
    });

    describe('regexOf', function () {
      it('should give the expression a /pattern/flags text stands for', function () {
        var pattern = utils.regexOf('/a.c/i');
        pattern.should.be.instanceof(RegExp);
        pattern.source.should.equal('a.c');
        pattern.ignoreCase.should.be.true;
      });

      it('should give the expression of a RegExp, with its flags', function () {
        utils.regexOf(/a/i).ignoreCase.should.be.true;
        utils.regexOf(/a/g).global.should.be.true;
        utils.regexOf(/a/).ignoreCase.should.be.false;
      });

      it('should take a text that is not in slashes as the pattern itself', function () {
        utils.regexOf('^a').source.should.equal('^a');
      });

      it('should give null for a pattern that cannot be built, or for a value that is not one', function () {
        should(utils.regexOf('/a(/')).equal(null);
        should(utils.regexOf(5)).equal(null);
        should(utils.regexOf(null)).equal(null);
      });
    });

    describe('helpers.matches', function () {
      it('should read every part of an or as a condition of its own', function () {
        var where = { or: [{ name: 'a', age: 1 }, { age: 2 }] };
        utils.helpers.matches({ name: 'a', age: 1 }, where).should.be.true;
        utils.helpers.matches({ name: 'a', age: 3 }, where).should.be.false;
        utils.helpers.matches({ name: 'b', age: 2 }, where).should.be.true;
        utils.helpers.matches({ name: 'b', age: 3 }, where).should.be.false;
      });

      it('should match nothing for an empty or, and every record for a part without keys', function () {
        utils.helpers.matches({ name: 'a' }, { or: [] }).should.be.false;
        utils.helpers.matches({ name: 'a' }, { or: [{}] }).should.be.true;
      });

      it('should read a case-insensitive regular expression without regard to case', function () {
        utils.helpers.matches({ name: 'Alpha' }, { name: /alpha/ }).should.be.false;
        utils.helpers.matches({ name: 'Alpha' }, { name: /alpha/i }).should.be.true;
      });
    });
  });

  // ========================
  // Security Utilities
  // ========================

  describe('security', function () {
    var security = utils.security;

    describe('isValidIdentifier', function () {
      it('should accept valid identifiers', function () {
        security.isValidIdentifier('users').should.be.true;
        security.isValidIdentifier('user_name').should.be.true;
        security.isValidIdentifier('table1').should.be.true;
        security.isValidIdentifier('db.table').should.be.true;
      });

      it('should reject invalid identifiers', function () {
        security.isValidIdentifier('').should.be.false;
        security.isValidIdentifier(123).should.be.false;
        security.isValidIdentifier('1table').should.be.false;
        security.isValidIdentifier('table;DROP').should.be.false;
        security.isValidIdentifier("table'name").should.be.false;
        security.isValidIdentifier('table--name').should.be.false;
      });
    });

    describe('escapeIdentifier', function () {
      it('should escape valid identifiers', function () {
        security.escapeIdentifier('users').should.equal('`users`');
        security.escapeIdentifier('user_name').should.equal('`user_name`');
      });

      it('should throw on invalid identifiers', function () {
        (function () {
          security.escapeIdentifier('; DROP TABLE');
        }).should.throw();
      });
    });

    describe('isValidModelName', function () {
      it('should accept valid model names', function () {
        security.isValidModelName('User').should.be.true;
        security.isValidModelName('blog_post').should.be.true;
      });

      it('should reject names over 64 chars', function () {
        security.isValidModelName('a'.repeat(65)).should.be.false;
      });
    });

    describe('sanitizeErrorMessage', function () {
      it('should sanitize password patterns', function () {
        var result = security.sanitizeErrorMessage('password: mysecret123');
        result.should.equal('[REDACTED_CREDENTIAL]');
      });

      it('should sanitize connection strings', function () {
        var result = security.sanitizeErrorMessage('mongodb://user:pass@host.com/db');
        result.should.not.containEql('user:pass');
      });

      it('should pass through safe messages', function () {
        var result = security.sanitizeErrorMessage('Table not found');
        result.should.equal('Table not found');
      });

      it('should handle Error objects', function () {
        var err = new Error('password: secret');
        var result = security.sanitizeErrorMessage(err);
        result.should.equal('[REDACTED_CREDENTIAL]');
      });
    });
  });

  // ========================
  // Helpers
  // ========================

  describe('helpers', function () {
    var helpers = utils.helpers;

    describe('merge', function () {
      it('should merge properties into base', function () {
        var base = { a: 1, b: 2 };
        var update = { b: 3, c: 4 };
        var result = helpers.merge(base, update);
        result.should.deepEqual({ a: 1, b: 3, c: 4 });
      });

      it('should return update when base is falsy', function () {
        var update = { a: 1 };
        helpers.merge(null, update).should.deepEqual({ a: 1 });
      });
    });

    describe('reverse', function () {
      it('should return 1 for ASC', function () {
        helpers.reverse('name ASC').should.equal(1);
      });

      it('should return -1 for DESC', function () {
        helpers.reverse('name DESC').should.equal(-1);
      });

      it('should return 1 for no order', function () {
        helpers.reverse('name').should.equal(1);
      });
    });

    describe('inArray', function () {
      it('should find existing value', function () {
        helpers.inArray(2, [1, 2, 3]).should.be.true;
      });

      it('should not find missing value', function () {
        helpers.inArray(4, [1, 2, 3]).should.be.false;
      });
    });

    describe('stripOrder', function () {
      it('should strip ASC', function () {
        helpers.stripOrder('name ASC').should.equal('name');
      });

      it('should strip DESC', function () {
        helpers.stripOrder('name DESC').should.equal('name');
      });

      it('should leave plain key unchanged', function () {
        helpers.stripOrder('name').should.equal('name');
      });
    });

    describe('parseCond', function () {
      it('should handle gt', function () {
        helpers.parseCond(10, { gt: 5 }).should.be.true;
        helpers.parseCond(3, { gt: 5 }).should.be.false;
      });

      it('should handle gte', function () {
        helpers.parseCond(5, { gte: 5 }).should.be.true;
        helpers.parseCond(4, { gte: 5 }).should.be.false;
      });

      it('should handle lt', function () {
        helpers.parseCond(3, { lt: 5 }).should.be.true;
        helpers.parseCond(7, { lt: 5 }).should.be.false;
      });

      it('should handle lte', function () {
        helpers.parseCond(5, { lte: 5 }).should.be.true;
        helpers.parseCond(6, { lte: 5 }).should.be.false;
      });

      it('should handle between', function () {
        helpers.parseCond(5, { between: [1, 10] }).should.be.true;
        helpers.parseCond(15, { between: [1, 10] }).should.be.false;
      });

      it('should handle in/inq', function () {
        helpers.parseCond(2, { in: [1, 2, 3] }).should.be.true;
        helpers.parseCond(5, { in: [1, 2, 3] }).should.be.false;
      });

      it('should handle nin', function () {
        helpers.parseCond(5, { nin: [1, 2, 3] }).should.be.true;
        helpers.parseCond(2, { nin: [1, 2, 3] }).should.be.false;
      });

      it('should handle ne/neq', function () {
        helpers.parseCond(5, { ne: 3 }).should.be.true;
        helpers.parseCond(3, { ne: 3 }).should.be.false;
      });

      it('should handle regex/like', function () {
        helpers.parseCond('hello', { like: 'hel' }).should.be.true;
        helpers.parseCond('world', { like: '^hel' }).should.be.false;
      });

      it('should handle nlike', function () {
        helpers.parseCond('world', { nlike: '^hel' }).should.be.true;
        helpers.parseCond('hello', { nlike: '^hel' }).should.be.false;
      });
    });

    describe('testString', function () {
      it('should compare strings', function () {
        helpers.testString('hello', 'hello').should.be.ok;
        helpers.testString('hello', 'world').should.not.be.ok;
      });

      it('should compare numbers as strings', function () {
        helpers.testString(1, 1).should.be.ok;
      });
    });
  });

  // ========================
  // Async Utilities
  // ========================

  describe('async utilities', function () {
    var asyncUtils = utils.async;

    describe('delay', function () {
      it('should wait specified time', function (done) {
        var start = Date.now();
        asyncUtils.delay(50).then(function () {
          var elapsed = Date.now() - start;
          elapsed.should.be.aboveOrEqual(40);
          done();
        });
      });
    });

    describe('parallel', function () {
      it('should run promises in parallel', function (done) {
        asyncUtils.parallel([
          Promise.resolve(1),
          Promise.resolve(2),
          Promise.resolve(3)
        ]).then(function (results) {
          results.should.deepEqual([1, 2, 3]);
          done();
        });
      });
    });

    describe('series', function () {
      it('should run functions in series', function (done) {
        var order = [];
        asyncUtils.series([
          function () { order.push(1); return Promise.resolve('a'); },
          function () { order.push(2); return Promise.resolve('b'); },
          function () { order.push(3); return Promise.resolve('c'); }
        ]).then(function (results) {
          results.should.deepEqual(['a', 'b', 'c']);
          order.should.deepEqual([1, 2, 3]);
          done();
        });
      });
    });

    describe('promisify', function () {
      it('should convert callback function to promise', function (done) {
        function cbFn(val, cb) {
          cb(null, val * 2);
        }
        var promiseFn = asyncUtils.promisify(cbFn);
        promiseFn(5).then(function (result) {
          result.should.equal(10);
          done();
        });
      });

      it('should reject on error', function (done) {
        function cbFn(cb) {
          cb(new Error('fail'));
        }
        var promiseFn = asyncUtils.promisify(cbFn);
        promiseFn().catch(function (err) {
          err.message.should.equal('fail');
          done();
        });
      });
    });

    describe('callbackify', function () {
      it('should support callback usage', function (done) {
        var asyncFn = function (val) {
          return Promise.resolve(val * 2);
        };
        var cbFn = asyncUtils.callbackify(asyncFn);
        cbFn(5, function (err, result) {
          should.not.exist(err);
          result.should.equal(10);
          done();
        });
      });

      it('should support promise usage', function (done) {
        var asyncFn = function (val) {
          return Promise.resolve(val * 2);
        };
        var cbFn = asyncUtils.callbackify(asyncFn);
        cbFn(5).then(function (result) {
          result.should.equal(10);
          done();
        });
      });
    });

    describe('retry', function () {
      it('should succeed on first try', function (done) {
        asyncUtils.retry(function () {
          return Promise.resolve('ok');
        }).then(function (result) {
          result.should.equal('ok');
          done();
        });
      });

      it('should retry and eventually succeed', function (done) {
        var attempts = 0;
        asyncUtils.retry(function () {
          attempts++;
          if (attempts < 3) {
            return Promise.reject(new Error('retry'));
          }
          return Promise.resolve('ok');
        }, { maxRetries: 5, initialDelay: 10 }).then(function (result) {
          result.should.equal('ok');
          attempts.should.equal(3);
          done();
        });
      });

      it('should fail after max retries', function (done) {
        asyncUtils.retry(function () {
          return Promise.reject(new Error('always fails'));
        }, { maxRetries: 2, initialDelay: 10 }).catch(function (err) {
          err.message.should.equal('always fails');
          done();
        });
      });
    });

    describe('wrapMethod', function () {
      it('should wrap callback-style method with promise', function (done) {
        function cbMethod(val, cb) {
          cb(null, val * 3);
        }
        var wrapped = asyncUtils.wrapMethod(cbMethod);
        wrapped(5).then(function (result) {
          result.should.equal(15);
          done();
        });
      });

      it('should still support callback usage', function (done) {
        function cbMethod(val, cb) {
          cb(null, val + 1);
        }
        var wrapped = asyncUtils.wrapMethod(cbMethod);
        wrapped(5, function (err, result) {
          should.not.exist(err);
          result.should.equal(6);
          done();
        });
      });

      it('should reject on error', function (done) {
        function cbMethod(cb) {
          cb(new Error('wrapped fail'));
        }
        var wrapped = asyncUtils.wrapMethod(cbMethod);
        wrapped().catch(function (err) {
          err.message.should.equal('wrapped fail');
          done();
        });
      });

      it('should use provided context', function (done) {
        var ctx = { multiplier: 4 };
        function cbMethod(val, cb) {
          cb(null, val * this.multiplier);
        }
        var wrapped = asyncUtils.wrapMethod(cbMethod, ctx);
        wrapped(3).then(function (result) {
          result.should.equal(12);
          done();
        });
      });
    });
  });

  // ========================
  // Additional Helpers
  // ========================

  describe('helpers (extended)', function () {
    var helpers = utils.helpers;

    describe('__bind', function () {
      it('should bind function to context', function () {
        var ctx = { val: 42 };
        function getVal() { return this.val; }
        var bound = helpers.__bind(getVal, ctx);
        bound().should.equal(42);
      });
    });

    describe('savePrep', function () {
      it('should convert id to _id', function () {
        var data = { id: '123', name: 'test' };
        helpers.savePrep(data);
        data._id.should.equal('123');
        should.not.exist(data.id);
      });

      it('should handle falsy id', function () {
        var data = { id: null, name: 'test' };
        helpers.savePrep(data);
        should.not.exist(data.id);
      });

      it('should delete _rev if null', function () {
        var data = { id: '123', _rev: null };
        helpers.savePrep(data);
        should.not.exist(data._rev);
      });

      it('should keep _rev if not null', function () {
        var data = { id: '123', _rev: '1-abc' };
        helpers.savePrep(data);
        data._rev.should.equal('1-abc');
      });
    });

    describe('applyFilter', function () {
      it('should create filter function from where clause', function () {
        var filter = { where: { active: true } };
        var fn = helpers.applyFilter(filter);
        fn.should.be.a.Function;
        fn({ active: true, name: 'test' }).should.be.true;
        fn({ active: false, name: 'test' }).should.be.false;
      });

      it('should handle complex conditions', function () {
        var filter = { where: { age: { gt: 18 } } };
        var fn = helpers.applyFilter(filter);
        fn({ age: 25 }).should.be.true;
        fn({ age: 10 }).should.be.false;
      });

      it('should use function where clause as-is', function () {
        var filter = { where: function (obj) { return obj.x > 0; } };
        var fn = helpers.applyFilter(filter);
        fn({ x: 5 }).should.be.true;
        fn({ x: -1 }).should.be.false;
      });
    });

    describe('testString with regex', function () {
      it('should match regex', function () {
        helpers.testString(/^hello/, 'hello world').should.be.ok;
      });

      it('should not match failing regex', function () {
        should(helpers.testString(/^foo/, 'hello world')).not.be.ok;
      });

      it('should handle null values', function () {
        should(helpers.testString(null, null)).be.ok;
      });
    });

    describe('parseCond additional', function () {
      it('should handle inq (alias for in)', function () {
        helpers.parseCond(2, { inq: [1, 2, 3] }).should.be.true;
        helpers.parseCond(5, { inq: [1, 2, 3] }).should.be.false;
      });

      it('should handle neq (alias for ne)', function () {
        helpers.parseCond(5, { neq: 3 }).should.be.true;
        helpers.parseCond(3, { neq: 3 }).should.be.false;
      });

      it('should handle regex condition', function () {
        helpers.parseCond('hello', { regex: '^hel' }).should.be.true;
        helpers.parseCond('world', { regex: '^hel' }).should.be.false;
      });

      it('should handle default condition (equality)', function () {
        helpers.parseCond(5, { unknown: 5 }).should.be.true;
        helpers.parseCond(5, { unknown: 3 }).should.be.false;
      });
    });
  });

  // ========================
  // getState
  // ========================

  describe('getState', function () {
    it('should be exported', function () {
      utils.should.have.property('getState').which.is.a.Function;
    });
  });
});
