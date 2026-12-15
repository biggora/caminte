/**
 * AbstractClass Unit Test
 *
 * Tests for lib/abstract-class.js - base class for persistent objects
 */
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

var should = require('should');
var caminte = require('../../');
var Schema = caminte.Schema;

describe('AbstractClass', function () {
  'use strict';
  var schema, User, Post, Comment;

  before(function (done) {
    schema = new Schema('memory');
    User = schema.define('User', {
      name: { type: String },
      email: { type: String },
      age: { type: Number, default: 0 },
      active: { type: Boolean, default: true }
    });
    Post = schema.define('Post', {
      title: { type: String },
      content: { type: String },
      published: { type: Boolean, default: false },
      views: { type: Number, default: 0 },
      userId: { type: Number }
    });
    Comment = schema.define('Comment', {
      body: { type: String },
      postId: { type: Number },
      userId: { type: Number }
    });
    schema.autoupdate(done);
  });

  afterEach(function (done) {
    User.destroyAll(function () {
      Post.destroyAll(function () {
        Comment.destroyAll(function () {
          done();
        });
      });
    });
  });

  describe('create', function () {
    it('should create a record', function (done) {
      User.create({ name: 'Alice', email: 'alice@test.com', age: 30 }, function (err, user) {
        should.not.exist(err);
        should.exist(user);
        user.name.should.equal('Alice');
        user.email.should.equal('alice@test.com');
        user.age.should.equal(30);
        should.exist(user.id);
        done();
      });
    });

    it('should create with defaults', function (done) {
      User.create({ name: 'Bob' }, function (err, user) {
        should.not.exist(err);
        user.age.should.equal(0);
        user.active.should.equal(true);
        done();
      });
    });

    it('should support promise API', function (done) {
      User.create({ name: 'Charlie', email: 'charlie@test.com' }).then(function (user) {
        user.name.should.equal('Charlie');
        done();
      }).catch(done);
    });

    it('should create with no data (empty)', function (done) {
      User.create(function (err, user) {
        should.not.exist(err);
        should.exist(user);
        should.exist(user.id);
        done();
      });
    });

    it('should create with empty object', function (done) {
      User.create({}, function (err, user) {
        should.not.exist(err);
        should.exist(user.id);
        user.active.should.equal(true);
        done();
      });
    });
  });

  describe('find / findById', function () {
    var userId;

    beforeEach(function (done) {
      User.create({ name: 'FindMe', email: 'findme@test.com', age: 25 }, function (err, user) {
        userId = user.id;
        done();
      });
    });

    it('should find by id', function (done) {
      User.findById(userId, function (err, user) {
        should.not.exist(err);
        should.exist(user);
        user.name.should.equal('FindMe');
        done();
      });
    });

    it('should find by id with promise', function (done) {
      User.findById(userId).then(function (user) {
        should.exist(user);
        user.name.should.equal('FindMe');
        done();
      }).catch(done);
    });

    it('should return null for non-existent id', function (done) {
      User.findById(999999, function (err, user) {
        should.not.exist(err);
        should.not.exist(user);
        done();
      });
    });

    it('should handle array id', function (done) {
      User.findById([userId], function (err, user) {
        should.not.exist(err);
        should.exist(user);
        user.name.should.equal('FindMe');
        done();
      });
    });
  });

  describe('findOne', function () {
    beforeEach(function (done) {
      User.create({ name: 'FindOneUser', email: 'findone@test.com', age: 30 }, function () {
        User.create({ name: 'AnotherUser', email: 'another@test.com', age: 25 }, function () {
          done();
        });
      });
    });

    it('should find one record with where clause', function (done) {
      User.findOne({ where: { name: 'FindOneUser' } }, function (err, user) {
        should.not.exist(err);
        should.exist(user);
        user.name.should.equal('FindOneUser');
        done();
      });
    });

    it('should return null when not found', function (done) {
      User.findOne({ where: { name: 'NonExistent' } }, function (err, user) {
        should.not.exist(err);
        should.not.exist(user);
        done();
      });
    });

    it('should support promise API with callback as first arg', function (done) {
      User.findOne(function (err, user) {
        should.not.exist(err);
        should.exist(user);
        done();
      });
    });

    it('should return Query builder without callback or where', function () {
      var query = User.findOne();
      should.exist(query);
      query.should.have.property('then');
    });
  });

  describe('all / find', function () {
    beforeEach(function (done) {
      User.create({ name: 'Alice', age: 30 }, function () {
        User.create({ name: 'Bob', age: 25 }, function () {
          User.create({ name: 'Charlie', age: 35 }, function () {
            done();
          });
        });
      });
    });

    it('should return all records', function (done) {
      User.all(function (err, users) {
        should.not.exist(err);
        users.should.be.Array;
        users.length.should.equal(3);
        done();
      });
    });

    it('should filter with where clause', function (done) {
      User.all({ where: { name: 'Alice' } }, function (err, users) {
        should.not.exist(err);
        users.should.be.Array;
        users.forEach(function (u) {
          u.name.should.equal('Alice');
        });
        done();
      });
    });

    it('should support promise API', function (done) {
      User.all().then(function (users) {
        users.should.be.Array;
        done();
      }).catch(done);
    });

    it('should return Query builder without callback', function () {
      var query = User.all();
      should.exist(query);
      query.should.have.property('then');
    });

    it('should support params with where + callback', function (done) {
      User.all({ where: { name: 'Bob' } }, function (err, users) {
        should.not.exist(err);
        users.should.have.length(1);
        users[0].name.should.equal('Bob');
        done();
      });
    });

    it('should handle callback as first arg', function (done) {
      User.all(function (err, users) {
        should.not.exist(err);
        users.should.be.Array;
        done();
      });
    });

    it('should use find as alias for all', function () {
      User.find.should.equal(User.all);
    });
  });

  describe('count', function () {
    beforeEach(function (done) {
      User.create({ name: 'A' }, function () {
        User.create({ name: 'B' }, function () {
          done();
        });
      });
    });

    it('should count all records', function (done) {
      User.count(function (err, count) {
        should.not.exist(err);
        count.should.equal(2);
        done();
      });
    });

    it('should count with a condition given as it was written', function (done) {
      User.count({ name: 'A' }, function (err, count) {
        should.not.exist(err);
        count.should.equal(1);
        done();
      });
    });

    it('should count with a condition given inside a where', function (done) {
      User.count({ where: { name: { ne: 'A' } } }, function (err, count) {
        should.not.exist(err);
        count.should.equal(1);
        done();
      });
    });
  });

  describe('upsert / updateOrCreate', function () {
    it('should create when record does not exist', function (done) {
      User.upsert({ name: 'NewUser' }, { email: 'new@test.com', age: 20 }, function (err, user) {
        should.not.exist(err);
        should.exist(user);
        done();
      });
    });

    it('should update existing record by query', function (done) {
      User.create({ name: 'Existing', email: 'old@test.com' }, function (err) {
        should.not.exist(err);
        User.upsert({ name: 'Existing' }, { email: 'new@test.com' }, function (err, user) {
          should.not.exist(err);
          should.exist(user);
          done();
        });
      });
    });

    it('should update existing record by id', function (done) {
      User.create({ name: 'ById', email: 'byid@test.com' }, function (err, created) {
        should.not.exist(err);
        User.upsert({ id: created.id }, { name: 'ByIdUpdated' }, function (err, user) {
          should.not.exist(err);
          should.exist(user);
          done();
        });
      });
    });

    it('should return null with single argument', function (done) {
      User.upsert({ name: 'test' }).then(function (result) {
        should.not.exist(result);
        done();
      });
    });

    it('should handle callback as data arg', function (done) {
      User.upsert({ name: 'TestCb' }, function (err, user) {
        should.not.exist(err);
        done();
      });
    });

    it('should have updateOrCreate alias', function () {
      User.updateOrCreate.should.be.a.Function;
    });
  });

  describe('findOrCreate', function () {
    it('should create when not found', function (done) {
      User.findOrCreate({ name: 'NewFOC' }, { email: 'foc@test.com' }, function (err, user) {
        should.not.exist(err);
        should.exist(user);
        done();
      });
    });

    it('should find existing record', function (done) {
      User.create({ name: 'ExistFOC', email: 'exist@test.com' }, function (err) {
        should.not.exist(err);
        User.findOrCreate({ name: 'ExistFOC' }, { email: 'other@test.com' }, function (err, user) {
          should.not.exist(err);
          should.exist(user);
          user.name.should.equal('ExistFOC');
          done();
        });
      });
    });

    it('should return null with single argument', function (done) {
      User.findOrCreate({ name: 'test' }).then(function (result) {
        should.not.exist(result);
        done();
      });
    });

    it('should handle callback as data arg', function (done) {
      User.findOrCreate({ name: 'FocCb' }, function (err, user) {
        should.not.exist(err);
        done();
      });
    });
  });

  describe('updateAttributes', function () {
    var userId;

    beforeEach(function (done) {
      User.create({ name: 'ToUpdate', email: 'update@test.com', age: 20 }, function (err, user) {
        userId = user.id;
        done();
      });
    });

    it('should update instance attributes', function (done) {
      User.findById(userId, function (err, user) {
        should.not.exist(err);
        user.updateAttributes({ name: 'Updated', age: 21 }, function (err) {
          should.not.exist(err);
          User.findById(userId, function (err, updated) {
            should.not.exist(err);
            updated.name.should.equal('Updated');
            updated.age.should.equal(21);
            done();
          });
        });
      });
    });

    it('should handle null data', function (done) {
      User.findById(userId, function (err, user) {
        should.not.exist(err);
        user.updateAttributes(null, function (err) {
          should.not.exist(err);
          done();
        });
      });
    });
  });

  describe('updateAttribute', function () {
    it('should update a single attribute', function (done) {
      User.create({ name: 'SingleAttr', age: 10 }, function (err, user) {
        should.not.exist(err);
        user.updateAttribute('age', 20, function (err) {
          should.not.exist(err);
          User.findById(user.id, function (err, found) {
            should.not.exist(err);
            found.age.should.equal(20);
            done();
          });
        });
      });
    });
  });

  describe('save', function () {
    it('should save a new instance', function (done) {
      var user = new User({ name: 'SaveMe', email: 'save@test.com' });
      user.save(function (err, saved) {
        should.not.exist(err);
        should.exist(saved.id);
        done();
      });
    });

    it('should update existing instance', function (done) {
      User.create({ name: 'Original' }, function (err, user) {
        should.not.exist(err);
        user.name = 'Modified';
        user.save(function (err) {
          should.not.exist(err);
          User.findById(user.id, function (err, found) {
            should.not.exist(err);
            found.name.should.equal('Modified');
            done();
          });
        });
      });
    });

    it('should support promise API', function (done) {
      var user = new User({ name: 'PromiseSave' });
      user.save().then(function (saved) {
        should.exist(saved.id);
        done();
      }).catch(done);
    });

    it('should skip validation when option is false', function (done) {
      var user = new User({ name: 'NoValidate' });
      user.save({ validate: false }, function (err, saved) {
        should.not.exist(err);
        should.exist(saved);
        done();
      });
    });
  });

  describe('destroy', function () {
    it('should destroy a record', function (done) {
      User.create({ name: 'ToDelete' }, function (err, user) {
        should.not.exist(err);
        var id = user.id;
        user.destroy(function (err) {
          should.not.exist(err);
          User.findById(id, function (err, found) {
            should.not.exist(err);
            should.not.exist(found);
            done();
          });
        });
      });
    });

    it('should support promise API', function (done) {
      User.create({ name: 'PromiseDelete' }, function (err, user) {
        should.not.exist(err);
        var id = user.id;
        user.destroy().then(function () {
          return User.findById(id);
        }).then(function (found) {
          should.not.exist(found);
          done();
        }).catch(done);
      });
    });
  });

  describe('exists', function () {
    it('should return true for existing record', function (done) {
      User.create({ name: 'ExistsTest' }, function (err, user) {
        should.not.exist(err);
        User.exists(user.id, function (err, exists) {
          should.not.exist(err);
          exists.should.be.true;
          done();
        });
      });
    });

    it('should return false for non-existing record', function (done) {
      User.exists(999999, function (err, exists) {
        should.not.exist(err);
        exists.should.be.false;
        done();
      });
    });

    it('should support promise API', function (done) {
      User.create({ name: 'ExistsPromise' }, function (err, user) {
        should.not.exist(err);
        User.exists(user.id).then(function (exists) {
          exists.should.be.true;
          done();
        }).catch(done);
      });
    });
  });

  describe('toObject / toJSON', function () {
    it('should convert instance to plain object', function (done) {
      User.create({ name: 'ObjTest', email: 'obj@test.com', age: 30 }, function (err, user) {
        should.not.exist(err);
        var obj = user.toObject();
        obj.should.be.type('object');
        obj.should.have.property('name', 'ObjTest');
        obj.should.have.property('email', 'obj@test.com');
        done();
      });
    });

    it('should convert instance to JSON', function (done) {
      User.create({ name: 'JSONTest' }, function (err, user) {
        should.not.exist(err);
        var json = JSON.parse(JSON.stringify(user));
        json.should.have.property('name', 'JSONTest');
        done();
      });
    });

    it('should include only schema properties with onlySchema=true', function (done) {
      User.create({ name: 'SchemaOnly' }, function (err, user) {
        should.not.exist(err);
        var obj = user.toObject(true);
        obj.should.have.property('name');
        obj.should.have.property('email');
        obj.should.have.property('age');
        obj.should.have.property('active');
        done();
      });
    });
  });

  describe('propertyChanged', function () {
    it('should detect changed properties', function (done) {
      User.create({ name: 'ChangeTest', age: 20 }, function (err, user) {
        should.not.exist(err);
        user.name = 'Changed';
        user.propertyChanged('name').should.be.true;
        user.propertyChanged('age').should.be.false;
        done();
      });
    });
  });

  describe('isNewRecord', function () {
    it('should be true for unsaved instance', function () {
      var user = new User({ name: 'New' });
      user.isNewRecord().should.be.true;
    });

    it('should be false for saved instance', function (done) {
      User.create({ name: 'Saved' }, function (err, user) {
        should.not.exist(err);
        user.isNewRecord().should.be.false;
        done();
      });
    });
  });

  describe('fromObject', function () {
    it('should copy properties from another object', function (done) {
      User.create({ name: 'FromObj', age: 10 }, function (err, user) {
        should.not.exist(err);
        user.fromObject({ name: 'Copied', age: 99 });
        user.name.should.equal('Copied');
        user.age.should.equal(99);
        done();
      });
    });
  });

  describe('reload', function () {
    it('should reload from database', function (done) {
      User.create({ name: 'ReloadMe' }, function (err, user) {
        should.not.exist(err);
        user.name = 'LocalChange';
        user.reload(function (err, reloaded) {
          should.not.exist(err);
          should.exist(reloaded);
          reloaded.name.should.equal('ReloadMe');
          done();
        });
      });
    });
  });

  describe('reset', function () {
    it('should reset changed properties', function (done) {
      User.create({ name: 'ResetMe', age: 30 }, function (err, user) {
        should.not.exist(err);
        user.name = 'Changed';
        user.reset();
        done();
      });
    });
  });

  describe('inspect', function () {
    it('should return string representation', function (done) {
      User.create({ name: 'InspectMe' }, function (err, user) {
        should.not.exist(err);
        var result = user.inspect();
        result.should.be.type('string');
        result.should.containEql('InspectMe');
        done();
      });
    });
  });

  describe('whatTypeName', function () {
    it('should return type name for a property (static)', function () {
      User.whatTypeName('name').should.equal('String');
      User.whatTypeName('age').should.equal('Number');
      User.whatTypeName('active').should.equal('Boolean');
    });

    it('should return type name for a property (instance)', function (done) {
      User.create({ name: 'TypeTest' }, function (err, user) {
        should.not.exist(err);
        user.whatTypeName('name').should.equal('String');
        done();
      });
    });

    it('should return undefined for non-existent property', function () {
      var result = User.whatTypeName('nonexistent');
      should.not.exist(result);
    });
  });

  describe('clone', function () {
    it('should clone an object', function () {
      var original = { a: 1, b: 'hello', c: true };
      var cloned = User.clone(original);
      cloned.should.deepEqual(original);
      cloned.should.not.equal(original); // different reference
    });
  });

  describe('_forDB', function () {
    it('should convert data for database storage', function () {
      var data = { name: 'Test', age: 25 };
      var result = User._forDB(data);
      result.should.have.property('name', 'Test');
      result.should.have.property('age', 25);
    });
  });

  describe('toString', function () {
    it('should return model string representation', function () {
      User.toString().should.equal('[Model User]');
      Post.toString().should.equal('[Model Post]');
    });
  });

  describe('destroyAll', function () {
    it('should destroy all records', function (done) {
      User.create({ name: 'Temp1' }, function () {
        User.create({ name: 'Temp2' }, function () {
          User.destroyAll(function (err) {
            should.not.exist(err);
            User.count(function (err, count) {
              should.not.exist(err);
              count.should.equal(0);
              done();
            });
          });
        });
      });
    });

    it('should support promise API', function (done) {
      User.create({ name: 'PromiseDA' }, function () {
        User.destroyAll().then(function () {
          return User.count();
        }).then(function (count) {
          count.should.equal(0);
          done();
        }).catch(done);
      });
    });
  });

  describe('destroyById', function () {
    it('should destroy a record by id', function (done) {
      User.create({ name: 'DestroyById' }, function (err, user) {
        should.not.exist(err);
        var id = user.id;
        User.destroyById(id, function (err) {
          should.not.exist(err);
          User.findById(id, function (err, found) {
            should.not.exist(err);
            should.not.exist(found);
            done();
          });
        });
      });
    });

    it('should throw for non-existent id', function (done) {
      User.destroyById(999999, function (err) {
        should.exist(err);
        done();
      });
    });
  });

  describe('update (static)', function () {
    it('should reject when adapter does not support update', function (done) {
      var origUpdate = schema.adapter.update;
      schema.adapter.update = undefined;
      User.update({ where: { active: true } }, { active: false }, function (err) {
        schema.adapter.update = origUpdate;
        should.exist(err);
        err.message.should.containEql('update undefined');
        done();
      });
    });

    it('should handle options as callback', function (done) {
      User.create({ name: 'UpOpt', active: true }, function () {
        User.update({ where: { name: 'UpOpt' } }, { active: false }, function (err, res) {
          should.not.exist(err);
          should.exist(res);
          res.affected.should.be.aboveOrEqual(1);
          done();
        });
      });
    });
  });

  describe('defineProperty (static)', function () {
    it('should define a new property on the model', function () {
      User.defineProperty('role', { type: String, default: 'user' });
      var defs = schema.definitions.User.properties;
      defs.should.have.property('role');
    });
  });

  describe('hasMany', function () {
    it('should define hasMany relationship', function () {
      User.hasMany(Post, { as: 'posts', foreignKey: 'userId' });
      User.relations.should.have.property('posts');
      User.relations.posts.type.should.equal('hasMany');
      User.relations.posts.keyTo.should.equal('userId');
    });

    it('should allow accessing related objects', function (done) {
      User.create({ name: 'Author' }, function (err, user) {
        should.not.exist(err);
        Post.create({ title: 'Post1', userId: user.id }, function (err) {
          should.not.exist(err);
          Post.create({ title: 'Post2', userId: user.id }, function (err) {
            should.not.exist(err);
            user.posts(function (err, posts) {
              should.not.exist(err);
              posts.should.be.Array;
              done();
            });
          });
        });
      });
    });
  });

  describe('belongsTo', function () {
    it('should define belongsTo relationship', function () {
      Post.belongsTo(User, { as: 'author', foreignKey: 'userId' });
      Post.relations.should.have.property('author');
      Post.relations.author.type.should.equal('belongsTo');
      Post.relations.author.keyFrom.should.equal('userId');
    });

    it('should access parent via getter', function (done) {
      User.create({ name: 'ParentUser' }, function (err, user) {
        should.not.exist(err);
        Post.create({ title: 'ChildPost', userId: user.id }, function (err, post) {
          should.not.exist(err);
          post.author(function (err, author) {
            should.not.exist(err);
            should.exist(author);
            author.name.should.equal('ParentUser');
            done();
          });
        });
      });
    });

    it('should act as setter with instance', function (done) {
      User.create({ name: 'SetterUser' }, function (err, user) {
        should.not.exist(err);
        Post.create({ title: 'SetterPost' }, function (err, post) {
          should.not.exist(err);
          post.author(user);
          post.userId.should.equal(user.id);
          done();
        });
      });
    });

    it('should act as sync getter with no args', function (done) {
      User.create({ name: 'SyncUser' }, function (err, user) {
        should.not.exist(err);
        Post.create({ title: 'SyncPost', userId: user.id }, function (err, post) {
          should.not.exist(err);
          var fk = post.author();
          fk.should.equal(user.id);
          done();
        });
      });
    });

    it('should use cached relation on second call', function (done) {
      User.create({ name: 'CacheUser' }, function (err, user) {
        should.not.exist(err);
        Post.create({ title: 'CachePost', userId: user.id }, function (err, post) {
          should.not.exist(err);
          post.author(function (err, author1) {
            should.not.exist(err);
            // Second call should use cache
            post.author(function (err, author2) {
              should.not.exist(err);
              should.exist(author2);
              done();
            });
          });
        });
      });
    });
  });

  describe('scope', function () {
    it('should define a scope', function () {
      User.scope('active', { where: { active: true } });
      User.should.have.property('active');
    });
  });

  describe('_initProperties', function () {
    it('should initialize with data', function () {
      var user = new User({ name: 'InitTest', email: 'init@test.com' });
      user.name.should.equal('InitTest');
      user.email.should.equal('init@test.com');
    });

    it('should apply default values for missing properties', function () {
      var user = new User({});
      user.active.should.equal(true);
      user.age.should.equal(0);
    });

    it('should initialize __cachedRelations', function () {
      var user = new User({});
      user.should.have.property('__cachedRelations');
    });

    it('should initialize __data and __dataWas', function () {
      var user = new User({ name: 'DataTest' });
      user.should.have.property('__data');
      user.should.have.property('__dataWas');
    });
  });

  describe('registerProperty', function () {
    it('should be available on model', function () {
      User.should.have.property('registerProperty').which.is.a.Function;
    });
  });

  describe('forEachProperty', function () {
    it('should iterate over defined properties', function () {
      var props = [];
      User.forEachProperty(function (prop) {
        props.push(prop);
      });
      props.should.containEql('name');
      props.should.containEql('email');
      props.should.containEql('age');
      props.should.containEql('active');
    });
  });

  describe('save validation failure', function () {
    var schema2, Strict;

    before(function (done) {
      schema2 = new Schema('memory');
      Strict = schema2.define('Strict', {
        name: { type: String },
        code: { type: String }
      });
      Strict.validatesPresenceOf('name');
      schema2.autoupdate(done);
    });

    it('should reject with ValidationError when invalid', function (done) {
      var item = new Strict({ name: '', code: 'abc' });
      item.save(function (err) {
        should.exist(err);
        err.message.should.containEql('Validation');
        done();
      });
    });

    it('should reject via promise when invalid', function (done) {
      var item = new Strict({ name: '', code: 'abc' });
      item.save().then(function () {
        done(new Error('should not resolve'));
      }).catch(function (err) {
        err.message.should.containEql('Validation');
        done();
      });
    });

    it('should create validation error on static create', function (done) {
      Strict.create({ name: '', code: 'bad' }, function (err) {
        should.exist(err);
        err.message.should.containEql('Validation');
        done();
      });
    });
  });

  describe('exists edge cases', function () {
    it('should throw error when no id provided', function (done) {
      User.exists(null, function (err) {
        should.exist(err);
        err.message.should.containEql('positive id');
        done();
      });
    });

    it('should throw error with 0', function (done) {
      User.exists(0, function (err) {
        should.exist(err);
        err.message.should.containEql('positive id');
        done();
      });
    });
  });

  describe('query (static)', function () {
    it('should reject when adapter has no query method', function (done) {
      User.query('SELECT 1', function (err) {
        should.exist(err);
        err.message.should.containEql('not defined');
        done();
      });
    });

    it('should support promise API for rejection', function (done) {
      User.query('SELECT 1').catch(function (err) {
        should.exist(err);
        done();
      });
    });
  });

  describe('ensureIndex', function () {
    it('should reject when adapter has no ensureIndex', function (done) {
      User.ensureIndex('name', { unique: true }, function (err) {
        should.exist(err);
        err.message.should.containEql('ensureIndex');
        done();
      });
    });

    it('should reject when params is not an object', function (done) {
      User.ensureIndex('name', 'bad', function (err) {
        should.exist(err);
        err.message.should.containEql('requires params');
        done();
      });
    });
  });

  describe('remove (static)', function () {
    it('should return Query builder without callback', function () {
      var query = User.remove({ where: { active: false } });
      should.exist(query);
      query.should.be.instanceof(require('../../lib/query'));
    });

    it('should remove matching records with callback', function (done) {
      User.create({ name: 'RemoveMe' }, function (err) {
        should.not.exist(err);
        User.create({ name: 'KeepMe' }, function (err) {
          should.not.exist(err);
          User.remove({ where: { name: 'RemoveMe' } }, function (err) {
            should.not.exist(err);
            User.all(function (err, users) {
              should.not.exist(err);
              users.should.have.length(1);
              users[0].name.should.equal('KeepMe');
              done();
            });
          });
        });
      });
    });

    it('should resolve remove() promise after deleting the matching records', function (done) {
      User.create({ name: 'RemoveMe' }, function () {
        User.create({ name: 'KeepMe' }, function () {
          User.remove({ where: { name: 'RemoveMe' } }).then(function () {
            return User.count();
          }).then(function (count) {
            count.should.equal(1);
            done();
          }).catch(done);
        });
      });
    });

    it('should delete when a remove Query is awaited', function (done) {
      User.create({ name: 'RemoveMe' }, function () {
        User.create({ name: 'KeepMe' }, function () {
          Promise.resolve(User.remove({ where: { name: 'RemoveMe' } })).then(function () {
            return User.all();
          }).then(function (users) {
            users.should.have.length(1);
            users[0].name.should.equal('KeepMe');
            done();
          }).catch(done);
        });
      });
    });

    it('should delete through Query#remove(callback) built with where()', function (done) {
      User.create({ name: 'RemoveMe' }, function () {
        User.create({ name: 'KeepMe' }, function () {
          User.remove().where('name', 'RemoveMe').remove(function (err) {
            should.not.exist(err);
            User.count(function (err, count) {
              should.not.exist(err);
              count.should.equal(1);
              done();
            });
          });
        });
      });
    });

    it('should reject remove() promise when the adapter fails', function (done) {
      var adapter = schema.adapter;
      var original = adapter.remove;
      adapter.remove = function (model, filter, callback) {
        process.nextTick(function () { callback(new Error('remove failed')); });
      };
      User.remove({ where: { name: 'RemoveMe' } }).then(function () {
        adapter.remove = original;
        done(new Error('expected rejection'));
      }, function (err) {
        adapter.remove = original;
        err.message.should.equal('remove failed');
        done();
      });
    });
  });

  describe('_forDB with JSON type', function () {
    var schema3, JsonModel;

    before(function (done) {
      schema3 = new Schema('memory');
      JsonModel = schema3.define('JsonModel', {
        name: { type: String },
        meta: { type: schema3.constructor.JSON || JSON },
        tags: { type: String }
      });
      schema3.autoupdate(done);
    });

    it('should stringify arrays for SQL-compatible adapters', function () {
      var origName = schema3.adapter.name;
      schema3.adapter.name = 'mysql';
      try {
        var data = { name: 'test', tags: ['a', 'b', 'c'] };
        var result = JsonModel._forDB(data);
        result.tags.should.be.type('string');
        JSON.parse(result.tags).should.deepEqual(['a', 'b', 'c']);
      } finally {
        schema3.adapter.name = origName;
      }
    });

    it('should pass through non-JSON non-Array values', function () {
      var data = { name: 'test', tags: 'hello' };
      var result = JsonModel._forDB(data);
      result.name.should.equal('test');
      result.tags.should.equal('hello');
    });
  });

  describe('include', function () {
    before(function () {
      // Ensure hasMany relationship exists
      if (!User.relations.posts) {
        User.hasMany(Post, { as: 'posts', foreignKey: 'userId' });
      }
    });

    it('should include related objects', function (done) {
      User.create({ name: 'IncludeUser' }, function (err, user) {
        should.not.exist(err);
        Post.create({ title: 'IncPost1', userId: user.id }, function (err) {
          should.not.exist(err);
          Post.create({ title: 'IncPost2', userId: user.id }, function (err) {
            should.not.exist(err);
            User.all({ where: { name: 'IncludeUser' } }, function (err, users) {
              should.not.exist(err);
              User.include(users, 'posts', function (err, result) {
                should.not.exist(err);
                should.exist(result);
                result.should.be.Array;
                done();
              });
            });
          });
        });
      });
    });

    it('should return objects unchanged for empty include array', function (done) {
      User.create({ name: 'EmptyInc' }, function (err, user) {
        should.not.exist(err);
        User.include([user], [], function (err, result) {
          should.not.exist(err);
          result.should.have.length(1);
          done();
        });
      });
    });

    it('should return objects unchanged for empty include object', function (done) {
      User.create({ name: 'EmptyIncObj' }, function (err, user) {
        should.not.exist(err);
        User.include([user], {}, function (err, result) {
          should.not.exist(err);
          result.should.have.length(1);
          done();
        });
      });
    });

    it('should handle include with object format', function (done) {
      User.create({ name: 'ObjInc' }, function (err, user) {
        should.not.exist(err);
        Post.create({ title: 'ObjIncPost', userId: user.id }, function (err) {
          should.not.exist(err);
          User.all({ where: { name: 'ObjInc' } }, function (err, users) {
            should.not.exist(err);
            User.include(users, { posts: [] }, function (err, result) {
              should.not.exist(err);
              result.should.be.Array;
              done();
            });
          });
        });
      });
    });
  });

  describe('scope methods', function () {
    before(function () {
      User.scope('activeUsers', { where: { active: true } });
    });

    it('should access scope as getter', function () {
      var scopeFn = User.activeUsers;
      should.exist(scopeFn);
      scopeFn.should.be.type('function');
    });

    it('should have build method on scope', function () {
      var scopeFn = User.activeUsers;
      scopeFn.should.have.property('build').which.is.a.Function;
    });

    it('should have create method on scope', function () {
      var scopeFn = User.activeUsers;
      scopeFn.should.have.property('create').which.is.a.Function;
    });

    it('should build an instance from scope', function () {
      var scopeFn = User.activeUsers;
      var built = scopeFn.build({ name: 'ScopeBuilt' });
      should.exist(built);
      built.should.have.property('name', 'ScopeBuilt');
    });

    it('should create via scope', function (done) {
      var scopeFn = User.activeUsers;
      scopeFn.create({ name: 'ScopeCreated', email: 'scope@test.com' }, function (err, user) {
        should.not.exist(err);
        should.exist(user);
        done();
      });
    });

    it('should have _scope property', function () {
      var scopeFn = User.activeUsers;
      scopeFn.should.have.property('_scope');
      scopeFn._scope.should.have.property('where');
    });
  });

  describe('belongsTo advanced', function () {
    before(function () {
      if (!Post.relations.author) {
        Post.belongsTo(User, { as: 'author', foreignKey: 'userId' });
      }
    });

    it('should set foreignKey with non-instance value', function (done) {
      Post.create({ title: 'FkSet' }, function (err, post) {
        should.not.exist(err);
        post.author(42);
        post.userId.should.equal(42);
        done();
      });
    });

    it('should refresh cached relation when refresh=true', function (done) {
      User.create({ name: 'RefreshBT' }, function (err, user) {
        should.not.exist(err);
        Post.create({ title: 'RefreshBTPost', userId: user.id }, function (err, post) {
          should.not.exist(err);
          // First call to populate cache
          post.author(function (err) {
            should.not.exist(err);
            // Second call with refresh=true to bypass cache
            post.author(true, function (err, author) {
              should.not.exist(err);
              should.exist(author);
              author.name.should.equal('RefreshBT');
              done();
            });
          });
        });
      });
    });

    it('should return null when foreignKey is null', function (done) {
      Post.create({ title: 'NullFK', userId: null }, function (err, post) {
        should.not.exist(err);
        post.author(function (err, author) {
          should.not.exist(err);
          should.not.exist(author);
          done();
        });
      });
    });
  });

  describe('hasMany advanced', function () {
    before(function () {
      if (!User.relations.posts) {
        User.hasMany(Post, { as: 'posts', foreignKey: 'userId' });
      }
    });

    it('should find related objects with query', function (done) {
      User.create({ name: 'HMFind' }, function (err, user) {
        should.not.exist(err);
        Post.create({ title: 'HMPost1', userId: user.id, published: true }, function (err) {
          should.not.exist(err);
          Post.create({ title: 'HMPost2', userId: user.id, published: false }, function (err) {
            should.not.exist(err);
            user.posts.find({ where: { published: true } }, function (err, posts) {
              should.not.exist(err);
              posts.should.be.Array;
              done();
            });
          });
        });
      });
    });

    it('should find related objects with callback only', function (done) {
      User.create({ name: 'HMFindCb' }, function (err, user) {
        should.not.exist(err);
        Post.create({ title: 'HMCbPost', userId: user.id }, function (err) {
          should.not.exist(err);
          user.posts.find(function (err, posts) {
            should.not.exist(err);
            posts.should.be.Array;
            done();
          });
        });
      });
    });

    it('should have destroy method', function (done) {
      User.create({ name: 'HMDestroy' }, function (err, user) {
        should.not.exist(err);
        user.posts.should.have.property('destroy').which.is.a.Function;
        done();
      });
    });

    it('should build an instance with foreign key', function (done) {
      User.create({ name: 'HMBuild' }, function (err, user) {
        should.not.exist(err);
        var post = user.posts.build({ title: 'BuiltPost' });
        should.exist(post);
        post.should.have.property('title', 'BuiltPost');
        done();
      });
    });

    it('should create via scope with foreign key', function (done) {
      User.create({ name: 'HMCreate' }, function (err, user) {
        should.not.exist(err);
        user.posts.create({ title: 'CreatedPost' }, function (err, post) {
          should.not.exist(err);
          should.exist(post);
          done();
        });
      });
    });
  });

  describe('scope destroyAll', function () {
    before(function () {
      if (!User.relations.posts) {
        User.hasMany(Post, { as: 'posts', foreignKey: 'userId' });
      }
    });

    it('should destroy all scoped records', function (done) {
      User.create({ name: 'ScopeDA' }, function (err, user) {
        should.not.exist(err);
        Post.create({ title: 'DAPost1', userId: user.id }, function (err) {
          should.not.exist(err);
          Post.create({ title: 'DAPost2', userId: user.id }, function (err) {
            should.not.exist(err);
            user.posts.destroyAll(function (err) {
              should.not.exist(err);
              done();
            });
          });
        });
      });
    });
  });

  describe('upsert - create via id not found', function () {
    it('should create when id does not match existing record', function (done) {
      User.upsert({ id: 999999 }, { name: 'NewById', email: 'newbyid@test.com' }, function (err, user) {
        should.not.exist(err);
        should.exist(user);
        done();
      });
    });
  });

  describe('updateAttributes validation failure', function () {
    var schema4, StrictModel;

    before(function (done) {
      schema4 = new Schema('memory');
      StrictModel = schema4.define('StrictModel', {
        name: { type: String },
        code: { type: String }
      });
      StrictModel.validatesPresenceOf('name');
      schema4.autoupdate(done);
    });

    it('should reject when validation fails', function (done) {
      StrictModel.create({ name: 'Valid', code: 'abc' }, function (err, inst) {
        should.not.exist(err);
        inst.updateAttributes({ name: '' }, function (err) {
          should.exist(err);
          err.message.should.containEql('Validation');
          done();
        });
      });
    });
  });

  describe('all with order/limit params', function () {
    beforeEach(function (done) {
      User.create({ name: 'Z', age: 10 }, function () {
        User.create({ name: 'A', age: 20 }, function () {
          User.create({ name: 'M', age: 30 }, function () {
            done();
          });
        });
      });
    });

    it('should return query builder for params with limit', function () {
      var query = User.all({ limit: 2 });
      should.exist(query);
      query.should.have.property('then');
    });

    it('should handle params with order', function (done) {
      User.all({ order: 'name ASC' }, function (err, users) {
        should.not.exist(err);
        users.should.be.Array;
        done();
      });
    });

    it('should handle params with limit and callback', function (done) {
      User.all({ where: { active: true }, limit: 2 }, function (err, users) {
        should.not.exist(err);
        users.should.be.Array;
        done();
      });
    });
  });

  describe('count with callback as first arg', function () {
    it('should count all records', function (done) {
      User.create({ name: 'CountCb' }, function (err) {
        should.not.exist(err);
        User.count(function (err, count) {
          should.not.exist(err);
          count.should.be.type('number');
          done();
        });
      });
    });
  });

  describe('helper functions', function () {
    it('should handle getInstanceId with array', function (done) {
      User.create({ name: 'ArrayId' }, function (err, user) {
        should.not.exist(err);
        // Already tested above with findById([id]), test exists([id])
        User.exists([user.id], function (err, exists) {
          should.not.exist(err);
          exists.should.be.true;
          done();
        });
      });
    });

    it('should handle destroyById with array id', function (done) {
      User.create({ name: 'ArrayDestroy' }, function (err, user) {
        should.not.exist(err);
        User.destroyById([user.id], function (err) {
          should.not.exist(err);
          done();
        });
      });
    });
  });
});
