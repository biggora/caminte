/**
 * Test Helpers and Utilities
 *
 * Shared utilities for CaminteJS unit and integration tests.
 */
'use strict';

var caminte = require('../../');
var Schema = caminte.Schema;

/**
 * Create a memory-backed schema for testing.
 * @param {Object} [options] - Additional schema options
 * @returns {Schema} A schema instance using the memory adapter
 */
exports.createMemorySchema = function createMemorySchema(options) {
  return new Schema('memory', Object.assign({ database: ':memory:' }, options || {}));
};

/**
 * Define a standard User model on the given schema.
 * @param {Schema} schema - Schema instance
 * @returns {Function} The User model constructor
 */
exports.defineUserModel = function defineUserModel(schema) {
  return schema.define('User', {
    name: { type: String, limit: 255 },
    email: { type: String, limit: 255, index: true },
    password: { type: String, limit: 255 },
    age: { type: Number },
    active: { type: Boolean, default: true },
    createdAt: { type: Date, default: function () { return new Date(); } }
  });
};

/**
 * Define a standard Post model on the given schema.
 * @param {Schema} schema - Schema instance
 * @returns {Function} The Post model constructor
 */
exports.definePostModel = function definePostModel(schema) {
  return schema.define('Post', {
    title: { type: String, limit: 255 },
    content: { type: Schema.Text },
    published: { type: Boolean, default: false },
    views: { type: Number, default: 0 },
    authorId: { type: Number },
    createdAt: { type: Date, default: function () { return new Date(); } }
  });
};

/**
 * Define a standard Tag model on the given schema.
 * @param {Schema} schema - Schema instance
 * @returns {Function} The Tag model constructor
 */
exports.defineTagModel = function defineTagModel(schema) {
  return schema.define('Tag', {
    name: { type: String, limit: 100 },
    slug: { type: String, limit: 100, index: true }
  });
};

/**
 * Seed User fixtures into the model.
 * @param {Function} User - User model constructor
 * @param {Function} callback - Callback(err, users)
 */
exports.seedUsers = function seedUsers(User, callback) {
  var fixtures = exports.fixtures.users;
  var created = [];
  var pending = fixtures.length;

  fixtures.forEach(function (data) {
    User.create(data, function (err, user) {
      if (err) {return callback(err);}
      created.push(user);
      pending--;
      if (pending === 0) {
        callback(null, created);
      }
    });
  });
};

/**
 * Seed Post fixtures into the model.
 * @param {Function} Post - Post model constructor
 * @param {Function} callback - Callback(err, posts)
 */
exports.seedPosts = function seedPosts(Post, callback) {
  var fixtures = exports.fixtures.posts;
  var created = [];
  var pending = fixtures.length;

  fixtures.forEach(function (data) {
    Post.create(data, function (err, post) {
      if (err) {return callback(err);}
      created.push(post);
      pending--;
      if (pending === 0) {
        callback(null, created);
      }
    });
  });
};

/**
 * Wait for schema to be ready (autoupdate).
 * @param {Schema} schema - Schema instance
 * @param {Function} callback - Callback when ready
 */
exports.waitForSchema = function waitForSchema(schema, callback) {
  if (typeof schema.autoupdate === 'function') {
    schema.autoupdate(callback);
  } else {
    process.nextTick(callback);
  }
};

/**
 * Destroy all records in a model.
 * @param {Function} Model - Model constructor
 * @param {Function} callback - Callback when done
 */
exports.clearModel = function clearModel(Model, callback) {
  Model.destroyAll(function (err) {
    callback(err);
  });
};

/**
 * Assert that an object has the expected properties.
 * @param {Object} obj - Object to check
 * @param {Array<string>} props - Expected property names
 */
exports.assertHasProperties = function assertHasProperties(obj, props) {
  props.forEach(function (prop) {
    if (!(prop in obj)) {
      throw new Error('Expected object to have property "' + prop + '"');
    }
  });
};

/**
 * Standard test fixtures for use across test suites.
 */
exports.fixtures = {
  users: [
    {
      name: 'Alice',
      email: 'alice@example.com',
      password: 'password123',
      age: 30,
      active: true
    },
    {
      name: 'Bob',
      email: 'bob@example.com',
      password: 'password456',
      age: 25,
      active: true
    },
    {
      name: 'Charlie',
      email: 'charlie@example.com',
      password: 'password789',
      age: 35,
      active: false
    }
  ],
  posts: [
    {
      title: 'First Post',
      content: 'Hello world content',
      published: true,
      views: 100,
      authorId: 1
    },
    {
      title: 'Draft Post',
      content: 'This is a draft',
      published: false,
      views: 0,
      authorId: 1
    },
    {
      title: 'Popular Post',
      content: 'This post is very popular',
      published: true,
      views: 5000,
      authorId: 2
    }
  ],
  tags: [
    { name: 'JavaScript', slug: 'javascript' },
    { name: 'Node.js', slug: 'nodejs' },
    { name: 'Database', slug: 'database' }
  ]
};

/**
 * Get a database config for the specified driver.
 * @param {string} driver - Test profile, canonical adapter name or core alias
 * @returns {Object} Database configuration
 */
exports.getDbConfig = function getDbConfig(driver) {
  var configs = require('./database');
  var profile = require('./adapter-profiles').resolve(driver || 'memory');
  return Object.assign({}, configs[profile]);
};
