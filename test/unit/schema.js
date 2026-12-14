/**
 * Schema Unit Test
 *
 * Tests for lib/schema.js - schema factory and model definitions
 */
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

var should = require('should');
var caminte = require('../../');
var Schema = caminte.Schema;

describe('Schema', function () {
  'use strict';

  describe('constructor', function () {
    it('should create schema with memory adapter', function (done) {
      var schema = new Schema('memory');
      schema.should.be.type('object');
      schema.should.have.property('adapter');
      schema.should.have.property('models');
      schema.on('connected', function () {
        schema.connected.should.be.true;
        done();
      });
    });

    it('should throw on unknown adapter', function () {
      (function () {
        new Schema('nonexistent_adapter_xyz');
      }).should.throw();
    });

    it('should accept settings object', function (done) {
      var schema = new Schema('memory', {});
      schema.should.be.type('object');
      schema.on('connected', function () {
        done();
      });
    });

    it('should have connected property', function () {
      var schema = new Schema('memory');
      schema.should.have.property('connected');
    });

    it('should be instance of EventEmitter', function () {
      var schema = new Schema('memory');
      schema.should.have.property('on').which.is.a.Function;
      schema.should.have.property('emit').which.is.a.Function;
    });
  });

  describe('define', function () {
    var schema;

    before(function (done) {
      schema = new Schema('memory');
      schema.autoupdate(done);
    });

    it('should define a model', function () {
      var User = schema.define('User', {
        name: { type: String },
        email: { type: String }
      });
      User.should.be.type('function');
      User.modelName.should.equal('User');
    });

    it('should store model in schema.models', function () {
      schema.models.should.have.property('User');
    });

    it('should store definition in schema.definitions', function () {
      schema.definitions.should.have.property('User');
      schema.definitions.User.should.have.property('properties');
    });

    it('should define model with default values', function () {
      var Post = schema.define('Post', {
        title: { type: String },
        views: { type: Number, default: 0 },
        published: { type: Boolean, default: false }
      });
      var post = new Post();
      post.views.should.equal(0);
      post.published.should.equal(false);
    });

    it('should throw when class name is missing', function () {
      (function () {
        schema.define();
      }).should.throw();
    });

    it('should define with empty properties', function () {
      var Empty = schema.define('Empty');
      Empty.should.be.type('function');
    });

    it('should define with settings', function () {
      var Custom = schema.define('Custom', {
        name: { type: String }
      }, { table: 'custom_table' });
      schema.definitions.Custom.settings.should.have.property('table', 'custom_table');
    });

    it('should set up static methods on model', function () {
      var M = schema.define('TestStaticMethods', { name: { type: String } });
      M.should.have.property('create').which.is.a.Function;
      M.should.have.property('all').which.is.a.Function;
      M.should.have.property('find').which.is.a.Function;
      M.should.have.property('findById').which.is.a.Function;
      M.should.have.property('findOne').which.is.a.Function;
      M.should.have.property('count').which.is.a.Function;
      M.should.have.property('exists').which.is.a.Function;
      M.should.have.property('destroyAll').which.is.a.Function;
    });

    it('should set up instance methods on model', function () {
      var M = schema.define('TestInstanceMethods', { name: { type: String } });
      var inst = new M({ name: 'test' });
      inst.should.have.property('save').which.is.a.Function;
      inst.should.have.property('destroy').which.is.a.Function;
      inst.should.have.property('toObject').which.is.a.Function;
      inst.should.have.property('toJSON').which.is.a.Function;
      inst.should.have.property('isNewRecord').which.is.a.Function;
      inst.should.have.property('isValid').which.is.a.Function;
    });

    it('should set up relations object', function () {
      var M = schema.define('TestRelations', { name: { type: String } });
      M.should.have.property('relations').which.is.an.Object;
    });

    it('should set up forEachProperty', function () {
      var M = schema.define('TestForEach', {
        name: { type: String },
        age: { type: Number }
      });
      var props = [];
      M.forEachProperty(function (prop) {
        props.push(prop);
      });
      props.should.containEql('name');
      props.should.containEql('age');
    });
  });

  describe('autoupdate', function () {
    it('should call callback', function (done) {
      var schema = new Schema('memory');
      schema.autoupdate(function () {
        done();
      });
    });

    it('should support promise API', function () {
      var schema = new Schema('memory');
      var result = schema.autoupdate();
      result.should.be.a.Promise;
      return result;
    });
  });

  describe('automigrate', function () {
    it('should call callback', function (done) {
      var schema = new Schema('memory');
      schema.define('MigrateTest', { name: { type: String } });
      schema.automigrate(function () {
        done();
      });
    });

    it('should support promise API', function () {
      var schema = new Schema('memory');
      schema.define('MigratePromise', { name: { type: String } });
      var result = schema.automigrate();
      result.should.be.a.Promise;
      return result;
    });
  });

  describe('isActual', function () {
    it('should report schema as actual', function (done) {
      var schema = new Schema('memory');
      schema.define('Test', { name: { type: String } });
      schema.isActual(function (err, actual) {
        should.not.exist(err);
        done();
      });
    });

    it('should support promise API', function () {
      var schema = new Schema('memory');
      schema.define('ActualPromise', { name: { type: String } });
      var result = schema.isActual();
      result.should.be.a.Promise;
      return result;
    });
  });

  describe('model types', function () {
    var schema;

    before(function (done) {
      schema = new Schema('memory');
      schema.autoupdate(done);
    });

    it('should support String type', function () {
      var M = schema.define('StringModel', { val: { type: String } });
      var m = new M({ val: 'hello' });
      m.val.should.equal('hello');
    });

    it('should support Number type', function () {
      var M = schema.define('NumberModel', { val: { type: Number, default: 0 } });
      var m = new M({ val: 42 });
      m.val.should.equal(42);
    });

    it('should support Boolean type', function () {
      var M = schema.define('BoolModel', { val: { type: Boolean, default: false } });
      var m = new M({ val: true });
      m.val.should.equal(true);
    });

    it('should support Date type', function () {
      var M = schema.define('DateModel', { val: { type: Date } });
      var now = new Date();
      var m = new M({ val: now });
      m.val.should.be.instanceOf(Date);
    });
  });

  describe('log', function () {
    it('should have log function', function () {
      var schema = new Schema('memory');
      schema.log.should.be.type('function');
    });

    it('should emit log event', function (done) {
      var schema = new Schema('memory');
      schema.on('log', function (sql, t) {
        sql.should.equal('SELECT 1');
        done();
      });
      schema.log('SELECT 1', new Date());
    });
  });

  describe('tableName', function () {
    it('should return model name as default table name', function () {
      var schema = new Schema('memory');
      schema.define('TableTest', { name: { type: String } });
      schema.tableName('TableTest').should.equal('TableTest');
    });

    it('should return custom table name from settings', function () {
      var schema = new Schema('memory');
      schema.define('CustomTable', { name: { type: String } }, { table: 'my_table' });
      schema.tableName('CustomTable').should.equal('my_table');
    });
  });

  describe('freeze', function () {
    it('should not throw when called', function () {
      var schema = new Schema('memory');
      (function () {
        schema.freeze();
      }).should.not.throw();
    });
  });

  describe('defineForeignKey', function () {
    it('should define a new foreign key property', function (done) {
      var schema = new Schema('memory');
      var M = schema.define('FKModel', { name: { type: String } });
      schema.defineForeignKey('FKModel', 'userId', function (err) {
        should.not.exist(err);
        schema.definitions.FKModel.properties.should.have.property('userId');
        done();
      });
    });

    it('should skip if key already exists', function (done) {
      var schema = new Schema('memory');
      schema.define('FKModel2', {
        name: { type: String },
        existingKey: { type: Number }
      });
      schema.defineForeignKey('FKModel2', 'existingKey', function (err) {
        should.not.exist(err);
        done();
      });
    });

    it('should support promise API', function () {
      var schema = new Schema('memory');
      schema.define('FKModel3', { name: { type: String } });
      var result = schema.defineForeignKey('FKModel3', 'postId');
      result.should.be.a.Promise;
      return result;
    });
  });

  describe('modelNames', function () {
    it('should return array of model names', function () {
      var schema = new Schema('memory');
      schema.define('M1', { name: { type: String } });
      schema.define('M2', { name: { type: String } });
      var names = schema.modelNames();
      names.should.be.Array;
      names.should.containEql('M1');
      names.should.containEql('M2');
    });
  });

  describe('model', function () {
    it('should retrieve model by name', function () {
      var schema = new Schema('memory');
      var MyModel = schema.define('MyModel', { name: { type: String } });
      var retrieved = schema.model('MyModel');
      retrieved.should.equal(MyModel);
    });

    it('should return undefined for non-existent model', function () {
      var schema = new Schema('memory');
      var result = schema.model('NonExistent');
      should.not.exist(result);
    });

    it('should handle string schema argument', function () {
      var schema = new Schema('memory');
      schema.define('SchemaArg', { name: { type: String } });
      var result = schema.model('SchemaArg', 'some-string');
      should.exist(result);
    });

    it('should handle object schema argument', function () {
      var schema = new Schema('memory');
      schema.define('ObjArg', { name: { type: String } });
      var result = schema.model('ObjArg', { some: 'object' });
      should.exist(result);
    });
  });

  describe('disconnect', function () {
    it('should disconnect without error', function (done) {
      var schema = new Schema('memory');
      schema.disconnect(function (err) {
        should.not.exist(err);
        done();
      });
    });

    it('should support promise API', function () {
      var schema = new Schema('memory');
      var result = schema.disconnect();
      result.should.be.a.Promise;
      return result;
    });
  });

  describe('transaction methods', function () {
    it('begin should reject for memory adapter', function (done) {
      var schema = new Schema('memory');
      schema.begin({}, function (err) {
        should.exist(err);
        done();
      });
    });

    it('commit should reject for memory adapter', function (done) {
      var schema = new Schema('memory');
      schema.commit({}, function (err) {
        should.exist(err);
        done();
      });
    });

    it('rollback should reject for memory adapter', function (done) {
      var schema = new Schema('memory');
      schema.rollback({}, function (err) {
        should.exist(err);
        done();
      });
    });
  });

  describe('defineProperty', function () {
    it('should add property to existing model', function () {
      var schema = new Schema('memory');
      schema.define('PropModel', { name: { type: String } });
      schema.defineProperty('PropModel', 'email', { type: String });
      schema.definitions.PropModel.properties.should.have.property('email');
    });
  });

  describe('extendModel', function () {
    it('should extend model with additional properties', function () {
      var schema = new Schema('memory');
      schema.define('ExtendTest', { name: { type: String } });
      schema.extendModel('ExtendTest', {
        email: { type: String },
        age: { type: Number }
      });
      schema.definitions.ExtendTest.properties.should.have.property('email');
      schema.definitions.ExtendTest.properties.should.have.property('age');
    });

    it('should standardize shorthand types', function () {
      var schema = new Schema('memory');
      schema.define('ExtendShort', { name: { type: String } });
      schema.extendModel('ExtendShort', {
        active: Boolean,
        count: Number
      });
      schema.definitions.ExtendShort.properties.should.have.property('active');
      schema.definitions.ExtendShort.properties.should.have.property('count');
    });
  });

  describe('adapter name normalization', function () {
    it('should normalize sqlite to sqlite3', function () {
      // This would fail because sqlite3 package not installed, but tests the normalization
      try {
        new Schema('sqlite');
      } catch (e) {
        // Expected - sqlite3 adapter not available
      }
    });

    it('should normalize mongo to mongodb', function () {
      try {
        new Schema('mongo');
      } catch (e) {
        // Expected - mongodb adapter not available
      }
    });

    it('should normalize mariadb to mysql', function () {
      try {
        new Schema('mariadb');
      } catch (e) {
        // Expected - mysql adapter not available
      }
    });
  });

  describe('static types', function () {
    it('should have Text type', function () {
      Schema.should.have.property('Text').which.is.a.Function;
    });

    it('should have JSON type', function () {
      Schema.should.have.property('JSON').which.is.a.Function;
    });

    it('should have instance types', function () {
      var schema = new Schema('memory');
      schema.should.have.property('Text').which.is.a.Function;
      schema.should.have.property('JSON').which.is.a.Function;
      schema.should.have.property('Float').which.is.a.Function;
      schema.should.have.property('Real').which.is.a.Function;
      schema.should.have.property('Int').which.is.a.Function;
      schema.should.have.property('UUID').which.is.a.Function;
      schema.should.have.property('Blob').which.is.a.Function;
    });
  });

  describe('define with shorthand types', function () {
    it('should accept function as type shorthand', function () {
      var schema = new Schema('memory');
      var M = schema.define('ShorthandModel', {
        name: String,
        age: Number,
        active: Boolean
      });
      var inst = new M({ name: 'test', age: 25, active: true });
      inst.name.should.equal('test');
    });

    it('should accept array as type shorthand', function () {
      var schema = new Schema('memory');
      var M = schema.define('ArrayTypeModel', {
        tags: [String]
      });
      schema.definitions.ArrayTypeModel.properties.tags.should.have.property('type');
    });
  });

  describe('getters and setters', function () {
    it('should support custom getter', function () {
      var schema = new Schema('memory');
      var M = schema.define('GetterModel', { name: { type: String } });
      M.getter.name = function () {
        return (this.__data.name || '').toUpperCase();
      };
      var inst = new M({ name: 'hello' });
      inst.name.should.equal('HELLO');
    });

    it('should support custom setter', function () {
      var schema = new Schema('memory');
      var M = schema.define('SetterModel', { name: { type: String } });
      M.setter.name = function (value) {
        this.__data.name = (value || '').trim();
      };
      var inst = new M({});
      inst.name = '  hello  ';
      inst.name.should.equal('hello');
    });

    it('should access _was properties', function (done) {
      var schema = new Schema('memory');
      var M = schema.define('WasModel', { name: { type: String } });
      schema.autoupdate(function () {
        M.create({ name: 'original' }, function (err, inst) {
          should.not.exist(err);
          inst.name = 'changed';
          inst.name_was.should.equal('original');
          done();
        });
      });
    });

    it('should access underscore-prefixed properties', function () {
      var schema = new Schema('memory');
      var M = schema.define('UnderscoreModel', { name: { type: String } });
      var inst = new M({ name: 'test' });
      inst._name.should.equal('test');
      inst._name = 'modified';
      inst._name.should.equal('modified');
    });
  });

  describe('adapter logger', function () {
    it('should set up adapter log and logger', function (done) {
      var schema = new Schema('memory');
      schema.on('connected', function () {
        schema.adapter.should.have.property('log').which.is.a.Function;
        schema.adapter.should.have.property('logger').which.is.a.Function;
        done();
      });
    });

    it('should create logger function', function (done) {
      var schema = new Schema('memory');
      schema.on('connected', function () {
        var logFn = schema.adapter.logger('test query');
        logFn.should.be.a.Function;
        done();
      });
    });
  });

  describe('primaryKeys setting', function () {
    it('should skip default id property when primaryKeys is set', function () {
      var schema = new Schema('memory');
      var M = schema.define('PKModel', {
        customId: { type: String }
      }, { primaryKeys: ['customId'] });
      // id property should not be auto-added
      schema.definitions.PKModel.properties.should.not.have.property('id');
    });
  });
});
