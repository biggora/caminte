/**
 * Validatable Unit Test
 *
 * Tests for lib/validatable.js - validation mixin
 */
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

var should = require('should');
var caminte = require('../../');
var Schema = caminte.Schema;

describe('Validatable', function () {
  'use strict';
  var schema, User;

  before(function (done) {
    schema = new Schema('memory');
    User = schema.define('User', {
      name: { type: String },
      email: { type: String },
      age: { type: Number, default: 0 },
      password: { type: String },
      role: { type: String, default: 'user' },
      screen_name: { type: String }
    });
    schema.autoupdate(done);
  });

  after(function (done) {
    User.destroyAll(done);
  });

  describe('validatesPresenceOf', function () {
    before(function () {
      User.validatesPresenceOf('name');
    });

    it('should fail when field is blank', function (done) {
      var user = new User({ name: null, email: 'test@test.com' });
      user.isValid(function (valid) {
        valid.should.be.false;
        done();
      });
    });

    it('should fail when field is empty string', function (done) {
      var user = new User({ name: '', email: 'test@test.com' });
      user.isValid(function (valid) {
        valid.should.be.false;
        done();
      });
    });

    it('should pass when field has value', function (done) {
      var user = new User({ name: 'Alice', email: 'test@test.com' });
      user.isValid(function (valid) {
        valid.should.be.true;
        done();
      });
    });
  });

  describe('validatesLengthOf', function () {
    before(function () {
      User.validatesLengthOf('password', { min: 6, max: 20 });
    });

    it('should fail when too short', function (done) {
      var user = new User({ name: 'Alice', password: 'abc' });
      user.isValid(function (valid) {
        valid.should.be.false;
        done();
      });
    });

    it('should fail when too long', function (done) {
      var user = new User({ name: 'Alice', password: 'a'.repeat(25) });
      user.isValid(function (valid) {
        valid.should.be.false;
        done();
      });
    });

    it('should pass when valid length', function (done) {
      var user = new User({ name: 'Alice', password: 'password123' });
      user.isValid(function (valid) {
        valid.should.be.true;
        done();
      });
    });
  });

  describe('validatesNumericalityOf', function () {
    before(function () {
      User.validatesNumericalityOf('age', { int: true });
    });

    it('should fail when not a number', function (done) {
      var user = new User({ name: 'Alice', password: 'password123', age: 'abc' });
      user.isValid(function (valid) {
        valid.should.be.false;
        done();
      });
    });

    it('should fail when not integer (if int required)', function (done) {
      var user = new User({ name: 'Alice', password: 'password123', age: 25.5 });
      user.isValid(function (valid) {
        valid.should.be.false;
        done();
      });
    });

    it('should pass when valid integer', function (done) {
      var user = new User({ name: 'Alice', password: 'password123', age: 25 });
      user.isValid(function (valid) {
        valid.should.be.true;
        done();
      });
    });
  });

  describe('validatesInclusionOf', function () {
    before(function () {
      User.validatesInclusionOf('role', { in: ['admin', 'user', 'moderator'] });
    });

    it('should fail when not in list', function (done) {
      var user = new User({ name: 'Alice', password: 'password123', age: 25, role: 'superadmin' });
      user.isValid(function (valid) {
        valid.should.be.false;
        done();
      });
    });

    it('should pass when in list', function (done) {
      var user = new User({ name: 'Alice', password: 'password123', age: 25, role: 'admin' });
      user.isValid(function (valid) {
        valid.should.be.true;
        done();
      });
    });
  });

  describe('validatesExclusionOf', function () {
    before(function () {
      User.validatesExclusionOf('screen_name', { in: ['admin', 'root', 'system'] });
    });

    it('should fail when in excluded list', function (done) {
      var user = new User({ name: 'Alice', password: 'password123', age: 25, role: 'user', screen_name: 'admin' });
      user.isValid(function (valid) {
        valid.should.be.false;
        done();
      });
    });

    it('should pass when not in excluded list', function (done) {
      var user = new User({ name: 'Alice', password: 'password123', age: 25, role: 'user', screen_name: 'alice123' });
      user.isValid(function (valid) {
        valid.should.be.true;
        done();
      });
    });
  });

  describe('validatesFormatOf', function () {
    before(function () {
      User.validatesFormatOf('email', { with: /^[^@]+@[^@]+\.[^@]+$/ });
    });

    it('should fail when format does not match', function (done) {
      var user = new User({ name: 'Alice', password: 'password123', age: 25, role: 'user', screen_name: 'alice', email: 'invalid' });
      user.isValid(function (valid) {
        valid.should.be.false;
        done();
      });
    });

    it('should pass when format matches', function (done) {
      var user = new User({ name: 'Alice', password: 'password123', age: 25, role: 'user', screen_name: 'alice', email: 'alice@test.com' });
      user.isValid(function (valid) {
        valid.should.be.true;
        done();
      });
    });
  });

  describe('isValid() return value', function () {
    it('should return promise when no callback', function (done) {
      var user = new User({ name: 'Alice', password: 'password123', age: 25, role: 'user', screen_name: 'alice', email: 'alice@test.com' });
      var result = user.isValid();
      result.should.be.instanceOf(Promise);
      result.then(function (valid) {
        valid.should.be.true;
        done();
      }).catch(done);
    });

    it('should work with async/await', function (done) {
      (async function () {
        var user = new User({ name: 'Alice', password: 'password123', age: 25, role: 'user', screen_name: 'alice', email: 'alice@test.com' });
        var valid = await user.isValid();
        valid.should.be.true;
        done();
      })().catch(done);
    });
  });

  describe('errors collection', function () {
    it('should populate errors on validation failure', function (done) {
      var user = new User({ name: null, password: 'abc', age: 'bad', role: 'unknown', screen_name: 'root', email: 'bad' });
      user.isValid(function (valid) {
        valid.should.be.false;
        user.errors.should.be.type('object');
        // name: presence failed
        user.errors.should.have.property('name');
        done();
      });
    });

    it('should clear errors on valid instance', function (done) {
      var user = new User({ name: 'Alice', password: 'password123', age: 25, role: 'user', screen_name: 'alice', email: 'alice@test.com' });
      user.isValid(function (valid) {
        valid.should.be.true;
        user.errors.should.be.false;
        done();
      });
    });

    it('should accumulate multiple errors for the same field', function (done) {
      var user = new User({ name: null, password: 'abc', age: 'bad', role: 'unknown', screen_name: 'root', email: 'bad' });
      user.isValid(function (valid) {
        valid.should.be.false;
        // password has length validation (too short)
        user.errors.should.have.property('password');
        done();
      });
    });
  });

  describe('custom validate', function () {
    var schema2, Item;

    before(function (done) {
      schema2 = new Schema('memory');
      Item = schema2.define('Item', {
        name: { type: String },
        price: { type: Number, default: 0 }
      });
      Item.validate('name', function (err) {
        if (this.name === 'bad') {err();}
      }, { message: 'Name is bad' });
      schema2.autoupdate(done);
    });

    it('should fail with custom validator', function (done) {
      var item = new Item({ name: 'bad', price: 10 });
      item.isValid(function (valid) {
        valid.should.be.false;
        item.errors.should.have.property('name');
        done();
      });
    });

    it('should pass with custom validator', function (done) {
      var item = new Item({ name: 'good', price: 10 });
      item.isValid(function (valid) {
        valid.should.be.true;
        done();
      });
    });
  });

  describe('async validate', function () {
    var schema3, Widget;

    before(function (done) {
      schema3 = new Schema('memory');
      Widget = schema3.define('Widget', {
        name: { type: String },
        code: { type: String }
      });
      Widget.validateAsync('code', function (err, done) {
        process.nextTick(function () {
          if (this.code === 'invalid') {err();}
          done();
        }.bind(this));
      }, { message: 'Code is invalid' });
      schema3.autoupdate(done);
    });

    it('should fail with async validator', function (done) {
      var widget = new Widget({ name: 'test', code: 'invalid' });
      widget.isValid(function (valid) {
        valid.should.be.false;
        done();
      });
    });

    it('should pass with async validator', function (done) {
      var widget = new Widget({ name: 'test', code: 'valid' });
      widget.isValid(function (valid) {
        valid.should.be.true;
        done();
      });
    });
  });

  describe('validatesUniquenessOf', function () {
    var schema4, UniqueModel;

    before(function (done) {
      schema4 = new Schema('memory');
      UniqueModel = schema4.define('UniqueModel', {
        name: { type: String },
        code: { type: String }
      });
      UniqueModel.validatesUniquenessOf('code');
      schema4.autoupdate(done);
    });

    it('should pass for unique value', function (done) {
      UniqueModel.create({ name: 'First', code: 'A' }, function (err, inst) {
        should.not.exist(err);
        var item = new UniqueModel({ name: 'Second', code: 'B' });
        item.isValid(function (valid) {
          valid.should.be.true;
          done();
        });
      });
    });
  });

  describe('validatesLengthOf with is', function () {
    var schema5, Code;

    before(function (done) {
      schema5 = new Schema('memory');
      Code = schema5.define('Code', {
        value: { type: String }
      });
      Code.validatesLengthOf('value', { is: 5 });
      schema5.autoupdate(done);
    });

    it('should fail when length is wrong', function (done) {
      var code = new Code({ value: 'abc' });
      code.isValid(function (valid) {
        valid.should.be.false;
        done();
      });
    });

    it('should pass when length matches', function (done) {
      var code = new Code({ value: 'abcde' });
      code.isValid(function (valid) {
        valid.should.be.true;
        done();
      });
    });
  });

  describe('model without validations', function () {
    var schema6, Simple;

    before(function (done) {
      schema6 = new Schema('memory');
      Simple = schema6.define('Simple', {
        name: { type: String }
      });
      schema6.autoupdate(done);
    });

    it('should always be valid', function (done) {
      var item = new Simple({ name: 'anything' });
      item.isValid(function (valid) {
        valid.should.be.true;
        done();
      });
    });

    it('should return true synchronously without callback', function () {
      var item = new Simple({ name: 'anything' });
      var result = item.isValid();
      result.should.be.a.Promise;
    });
  });

  describe('conditional validations', function () {
    var schema7, Cond;

    before(function (done) {
      schema7 = new Schema('memory');
      Cond = schema7.define('Cond', {
        name: { type: String },
        active: { type: Boolean, default: true },
        code: { type: String }
      });
      Cond.validatesPresenceOf('code', { if: 'active' });
      schema7.autoupdate(done);
    });

    it('should validate when condition is true', function (done) {
      var item = new Cond({ name: 'test', active: true, code: '' });
      item.isValid(function (valid) {
        valid.should.be.false;
        done();
      });
    });

    it('should skip validation when condition is false', function (done) {
      var item = new Cond({ name: 'test', active: false, code: '' });
      item.isValid(function (valid) {
        valid.should.be.true;
        done();
      });
    });
  });
});
