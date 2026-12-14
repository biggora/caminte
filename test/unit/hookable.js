/**
 * Hookable Unit Test
 *
 * Tests for lib/hookable.js - lifecycle hooks mixin
 */
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

var should = require('should');
var { Hookable } = require('../../lib/hookable');

describe('Hookable', function () {
  'use strict';

  describe('static hook properties', function () {
    it('should have all lifecycle hooks defined as null', function () {
      should.not.exist(Hookable.afterInitialize);
      should.not.exist(Hookable.beforeValidation);
      should.not.exist(Hookable.afterValidation);
      should.not.exist(Hookable.beforeSave);
      should.not.exist(Hookable.afterSave);
      should.not.exist(Hookable.beforeCreate);
      should.not.exist(Hookable.afterCreate);
      should.not.exist(Hookable.beforeUpdate);
      should.not.exist(Hookable.afterUpdate);
      should.not.exist(Hookable.beforeDestroy);
      should.not.exist(Hookable.afterDestroy);
    });
  });

  describe('trigger', function () {
    var TestClass;

    beforeEach(function () {
      // Create a fresh test class extending Hookable
      TestClass = class extends Hookable {};
      // Reset all hooks
      TestClass.afterInitialize = null;
      TestClass.beforeSave = null;
      TestClass.afterSave = null;
      TestClass.beforeCreate = null;
      TestClass.afterCreate = null;
      TestClass.beforeUpdate = null;
      TestClass.afterUpdate = null;
      TestClass.beforeDestroy = null;
      TestClass.afterDestroy = null;
      TestClass.beforeValidation = null;
      TestClass.afterValidation = null;
    });

    it('should call work function without hooks', function (done) {
      var inst = new TestClass();
      var workCalled = false;

      inst.trigger('save', function (next) {
        workCalled = true;
        next();
      });

      workCalled.should.be.true;
      done();
    });

    it('should call before hook then work', function (done) {
      var order = [];

      TestClass.beforeSave = function (next) {
        order.push('before');
        next();
      };

      var inst = new TestClass();
      inst.trigger('save', function (next) {
        order.push('work');
        next();
      });

      order.should.deepEqual(['before', 'work']);
      done();
    });

    it('should call after hook after work', function (done) {
      var order = [];

      TestClass.afterSave = function (next) {
        order.push('after');
        if (next) {next();}
      };

      var inst = new TestClass();
      inst.trigger('save', function (next) {
        order.push('work');
        next();
      });

      order.should.deepEqual(['work', 'after']);
      done();
    });

    it('should call before, work, and after in order', function (done) {
      var order = [];

      TestClass.beforeCreate = function (next) {
        order.push('before');
        next();
      };

      TestClass.afterCreate = function (next) {
        order.push('after');
        if (next) {next();}
      };

      var inst = new TestClass();
      inst.trigger('create', function (next) {
        order.push('work');
        next();
      });

      order.should.deepEqual(['before', 'work', 'after']);
      done();
    });

    it('should execute after hook when no work provided', function (done) {
      var afterCalled = false;

      TestClass.afterInitialize = function (next) {
        afterCalled = true;
        if (next) {next();}
      };

      var inst = new TestClass();
      inst.trigger('initialize');

      afterCalled.should.be.true;
      done();
    });

    it('should call hooks on the instance context', function (done) {
      var hookContext = null;

      TestClass.beforeSave = function (next) {
        hookContext = this;
        next();
      };

      var inst = new TestClass();
      inst.trigger('save', function (next) {
        next();
      });

      hookContext.should.equal(inst);
      done();
    });
  });
});
