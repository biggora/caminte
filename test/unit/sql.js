/**
 * BaseSQL Unit Test
 *
 * Tests for lib/sql.js - base SQL adapter class
 */
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

var should = require('should');
var BaseSQL = require('../../lib/sql');

describe('BaseSQL', function () {
  'use strict';

  describe('constructor', function () {
    it('should create an instance', function () {
      var sql = new BaseSQL();
      sql.should.be.instanceOf(BaseSQL);
    });
  });

  describe('query', function () {
    it('should throw error (must be implemented by adapter)', function () {
      var sql = new BaseSQL();
      (function () {
        sql.query();
      }).should.throw('query method should be declared in adapter');
    });
  });

  describe('command', function () {
    it('should delegate to query', function () {
      var sql = new BaseSQL();
      var called = false;
      sql.query = function (s) { called = true; return s; };
      sql.command('SELECT 1');
      called.should.be.true;
    });
  });

  describe('escapeName', function () {
    it('should throw error (must be implemented by adapter)', function () {
      var sql = new BaseSQL();
      (function () {
        sql.escapeName();
      }).should.throw('escapeName method should be declared in adapter');
    });
  });

  describe('define', function () {
    it('should store model definition', function () {
      var sql = new BaseSQL();
      sql._models = {};
      sql.define({
        model: { modelName: 'User' },
        properties: { name: { type: String } }
      });
      sql._models.should.have.property('User');
      sql._models.User.should.have.property('properties');
    });

    it('should add default settings if missing', function () {
      var sql = new BaseSQL();
      sql._models = {};
      sql.define({
        model: { modelName: 'Post' },
        properties: { title: { type: String } }
      });
      sql._models.Post.should.have.property('settings');
    });
  });

  describe('defineProperty', function () {
    it('should add property to model', function () {
      var sql = new BaseSQL();
      sql._models = {
        User: { properties: { name: { type: String } } }
      };
      sql.defineProperty('User', 'email', { type: String });
      sql._models.User.properties.should.have.property('email');
    });
  });

  describe('table', function () {
    it('should return table name from schema', function () {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: {
            schema: {
              tableName: function (m) { return m.toLowerCase() + 's'; }
            }
          }
        }
      };
      sql.table('User').should.equal('users');
    });
  });

  describe('tableEscaped', function () {
    it('should escape table name', function () {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: {
            schema: {
              tableName: function () { return 'users'; }
            }
          }
        }
      };
      sql.escapeName = function (n) { return '`' + n + '`'; };
      sql.tableEscaped('User').should.equal('`users`');
    });
  });

  describe('queryOne', function () {
    it('should return first row from query result', function (done) {
      var sql = new BaseSQL();
      sql.query = function (s, cb) {
        cb(null, [{ id: 1, name: 'Alice' }, { id: 2, name: 'Bob' }]);
      };
      sql.queryOne('SELECT * FROM users', function (err, row) {
        should.not.exist(err);
        row.should.have.property('id', 1);
        row.should.have.property('name', 'Alice');
        done();
      });
    });

    it('should return null when no results', function (done) {
      var sql = new BaseSQL();
      sql.query = function (s, cb) {
        cb(null, []);
      };
      sql.queryOne('SELECT * FROM users WHERE id = 999', function (err, row) {
        should.not.exist(err);
        should.not.exist(row);
        done();
      });
    });

    it('should propagate errors', function (done) {
      var sql = new BaseSQL();
      sql.query = function (s, cb) {
        cb(new Error('query failed'));
      };
      sql.queryOne('SELECT * FROM users', function (err) {
        should.exist(err);
        err.message.should.equal('query failed');
        done();
      });
    });

    it('should return promise', function () {
      var sql = new BaseSQL();
      sql.query = function (s, cb) {
        cb(null, [{ id: 1 }]);
      };
      var result = sql.queryOne('SELECT 1');
      result.should.be.a.Promise;
      return result.then(function (row) {
        row.should.have.property('id', 1);
      });
    });
  });

  describe('exists', function () {
    function adapterWithRows(rows) {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: {
            schema: { tableName: function () { return 'users'; } }
          }
        }
      };
      sql.escapeName = function (n) { return '`' + n + '`'; };
      sql.query = function (s, params, cb) {
        cb(null, rows);
      };
      return sql;
    }

    it('should return true when record found', function (done) {
      var sql = adapterWithRows([{ 1: 1 }]);
      sql.exists('User', 1, function (err, exists) {
        should.not.exist(err);
        exists.should.be.true;
        done();
      });
    });

    it('should return false when no record', function (done) {
      var sql = adapterWithRows([]);
      sql.exists('User', 999, function (err, exists) {
        should.not.exist(err);
        exists.should.be.false;
        done();
      });
    });

    it('should handle array id', function (done) {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: {
            schema: { tableName: function () { return 'users'; } }
          }
        }
      };
      sql.escapeName = function (n) { return '`' + n + '`'; };
      sql.query = function (s, params, cb) {
        params.should.eql([1]);
        cb(null, [{ 1: 1 }]);
      };
      sql.exists('User', [1], function (err, exists) {
        should.not.exist(err);
        exists.should.be.true;
        done();
      });
    });

    it('should bind the id instead of splicing it into the statement', function (done) {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: {
            schema: { tableName: function () { return 'users'; } }
          }
        }
      };
      sql.escapeName = function (n) { return '`' + n + '`'; };
      sql.query = function (s, params, cb) {
        s.should.equal('SELECT 1 FROM `users` WHERE `id` = ? LIMIT 1');
        params.should.eql(['1 OR 1=1']);
        cb(null, []);
      };
      sql.exists('User', '1 OR 1=1', function (err) {
        should.not.exist(err);
        done();
      });
    });
  });

  describe('findById', function () {
    it('should find record by id', function (done) {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: {
            schema: { tableName: function () { return 'users'; } }
          },
          properties: { name: { type: String } }
        }
      };
      sql.escapeName = function (n) { return '`' + n + '`'; };
      sql.fromDatabase = function (model, data) { return data; };
      sql.query = function (s, params, cb) {
        params.should.eql([1]);
        cb(null, [{ name: 'Alice' }]);
      };
      sql.findById('User', 1, function (err, data) {
        should.not.exist(err);
        data.should.have.property('name', 'Alice');
        data.should.have.property('id', 1);
        done();
      });
    });

    it('should return null when not found', function (done) {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: {
            schema: { tableName: function () { return 'users'; } }
          }
        }
      };
      sql.escapeName = function (n) { return '`' + n + '`'; };
      sql.query = function (s, params, cb) {
        cb(null, []);
      };
      sql.findById('User', 999, function (err, data) {
        should.not.exist(err);
        should.not.exist(data);
        done();
      });
    });

    it('should bind the id instead of splicing it into the statement', function (done) {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: {
            schema: { tableName: function () { return 'users'; } }
          }
        }
      };
      sql.escapeName = function (n) { return '`' + n + '`'; };
      sql.query = function (s, params, cb) {
        s.should.equal('SELECT * FROM `users` WHERE `id` = ? LIMIT 1');
        params.should.eql(['1 OR 1=1']);
        cb(null, []);
      };
      sql.findById('User', '1 OR 1=1', function (err, data) {
        should.not.exist(err);
        should.not.exist(data);
        done();
      });
    });
  });

  describe('save', function () {
    it('should generate UPDATE sql', function (done) {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: {
            schema: { tableName: function () { return 'users'; } }
          }
        }
      };
      sql.escapeName = function (n) { return '`' + n + '`'; };
      sql.toFields = function () { return '`name` = "Alice"'; };
      sql.query = function (s, params, cb) {
        s.should.containEql('UPDATE');
        s.should.containEql('`users`');
        s.should.containEql('`name` = "Alice"');
        cb(null);
      };
      sql.save('User', { id: 1, name: 'Alice' }, function (err) {
        should.not.exist(err);
        done();
      });
    });

    it('should bind the id instead of splicing it into the statement', function (done) {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: {
            schema: { tableName: function () { return 'users'; } }
          },
          properties: { name: { type: String } }
        }
      };
      sql.escapeName = function (n) { return '`' + n + '`'; };
      sql.query = function (s, params, cb) {
        s.should.equal('UPDATE `users` SET `name` = ? WHERE `id` = ?');
        params.should.eql(['Alice', '1 OR 1=1']);
        cb(null);
      };
      sql.save('User', { id: '1 OR 1=1', name: 'Alice' }, function (err) {
        should.not.exist(err);
        done();
      });
    });
  });

  describe('destroy', function () {
    it('should generate DELETE sql', function (done) {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: {
            schema: { tableName: function () { return 'users'; } }
          }
        }
      };
      sql.escapeName = function (n) { return '`' + n + '`'; };
      sql.query = function (s, params, cb) {
        s.should.containEql('DELETE FROM');
        s.should.containEql('`users`');
        params.should.eql([1]);
        cb(null);
      };
      sql.destroy('User', 1, function (err) {
        should.not.exist(err);
        done();
      });
    });

    it('should bind the id instead of splicing it into the statement', function (done) {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: {
            schema: { tableName: function () { return 'users'; } }
          }
        }
      };
      sql.escapeName = function (n) { return '`' + n + '`'; };
      sql.query = function (s, params, cb) {
        s.should.equal('DELETE FROM `users` WHERE `id` = ?');
        params.should.eql(['1 OR 1=1']);
        cb(null);
      };
      sql.destroy('User', '1 OR 1=1', function (err) {
        should.not.exist(err);
        done();
      });
    });
  });

  describe('destroyAll', function () {
    it('should delete all records', function (done) {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: {
            schema: { tableName: function () { return 'users'; } }
          }
        }
      };
      sql.escapeName = function (n) { return '`' + n + '`'; };
      sql.query = function (s, cb) {
        s.should.containEql('DELETE FROM');
        cb(null);
      };
      sql.destroyAll('User', function (err) {
        should.not.exist(err);
        done();
      });
    });
  });

  describe('count', function () {
    it('should count records', function (done) {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: {
            schema: { tableName: function () { return 'users'; } }
          }
        }
      };
      sql.escapeName = function (n) { return '`' + n + '`'; };
      sql.query = function (s, cb) {
        s.should.containEql('count(*)');
        cb(null, [{ cnt: 5 }]);
      };
      sql.count('User', function (err, count) {
        should.not.exist(err);
        count.should.equal(5);
        done();
      });
    });

    it('should count with conditions', function (done) {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: {
            schema: { tableName: function () { return 'users'; } }
          }
        }
      };
      sql.escapeName = function (n) { return '`' + n + '`'; };
      sql.buildWhere = function () { return 'WHERE `active` = 1'; };
      sql.query = function (s, cb) {
        s.should.containEql('WHERE `active` = 1');
        cb(null, [{ cnt: 3 }]);
      };
      sql.count('User', function (err, count) {
        should.not.exist(err);
        count.should.equal(3);
        done();
      }, { where: { active: true } });
    });

    it('should return 0 when no results', function (done) {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: {
            schema: { tableName: function () { return 'users'; } }
          }
        }
      };
      sql.escapeName = function (n) { return '`' + n + '`'; };
      sql.query = function (s, cb) {
        cb(null, []);
      };
      sql.count('User', function (err, count) {
        should.not.exist(err);
        count.should.equal(0);
        done();
      });
    });
  });

  describe('updateAttributes', function () {
    it('should delegate to save with id', function (done) {
      var sql = new BaseSQL();
      sql.save = function (model, data, cb) {
        data.should.have.property('id', 1);
        data.should.have.property('name', 'Updated');
        cb(null);
      };
      sql.updateAttributes('User', 1, { name: 'Updated' }, function (err) {
        should.not.exist(err);
        done();
      });
    });
  });

  describe('remove', function () {
    it('should delete with conditions', function (done) {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: {
            schema: { tableName: function () { return 'users'; } }
          }
        }
      };
      sql.escapeName = function (n) { return '`' + n + '`'; };
      sql.buildWhere = function () { return 'WHERE `active` = 0'; };
      sql.query = function (s, cb) {
        s.should.containEql('DELETE FROM');
        s.should.containEql('WHERE `active` = 0');
        cb(null);
      };
      sql.remove('User', { where: { active: false } }, function (err) {
        should.not.exist(err);
        done();
      });
    });

    it('should reject when no where clause', function (done) {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: {
            schema: { tableName: function () { return 'users'; } }
          }
        }
      };
      sql.escapeName = function (n) { return '`' + n + '`'; };
      sql.remove('User', {}, function (err) {
        should.exist(err);
        err.message.should.containEql('Undefined cond.where');
        done();
      });
    });
  });

  describe('buildWhere', function () {
    var sql;

    beforeEach(function () {
      sql = new BaseSQL();
      sql._models = {
        User: { properties: { name: {}, age: {} } }
      };
      sql.escapeName = function (n) { return '`' + n + '`'; };
    });

    it('should and the keys of a condition, binding the values in order', function () {
      var params = [];
      sql.buildWhere({ name: 'a', age: { gt: 18 } }, sql, 'User', params).should
        .equal('WHERE `name` = ? AND `age` > ?');
      params.should.eql(['a', 18]);
    });

    it('should hold the keys of a part of an or together, and or the parts', function () {
      var params = [];
      sql.buildWhere({ or: [{ name: 'a', age: 1 }, { name: 'b' }] }, sql, 'User', params).should
        .equal('WHERE  ((`name` = ? AND `age` = ?) OR `name` = ?) ');
      params.should.eql(['a', 1, 'b']);
    });

    it('should and the parts of an or with the other keys', function () {
      var params = [];
      sql.buildWhere({ age: 2, or: [{ name: 'a' }, { name: 'b' }] }, sql, 'User', params).should
        .equal('WHERE  (`name` = ? OR `name` = ?)  AND `age` = ?');
      params.should.eql([2, 'a', 'b']);
    });

    it('should match nothing for an empty or, and every record for a part without keys', function () {
      sql.buildWhere({ or: [] }, sql, 'User', []).should.equal('WHERE  (0) ');
      sql.buildWhere({ or: [{}], age: 1 }, sql, 'User', []).should.equal('WHERE  (1)  AND `age` = ?');
    });

    it('should refuse a part of an or that is not a condition', function () {
      (function () {
        sql.buildWhere({ or: 'name = a' }, sql, 'User', []);
      }).should.throw(/where\.or must be an array of conditions/);
      (function () {
        sql.buildWhere({ or: [1] }, sql, 'User', []);
      }).should.throw(/where\.or must be an array of conditions/);
    });

    it('should give an empty clause for no condition', function () {
      sql.buildWhere({}, sql, 'User', []).should.equal('');
    });

    it('should accept the name of a column the way the adapters that build no SQL do', function () {
      sql.isColumnName('name', sql._models.User.properties).should.be.true;
      sql.isColumnName('name OR 1=1', sql._models.User.properties).should.be.false;
    });
  });

  describe('disconnect', function () {
    it('should close client connection', function (done) {
      var sql = new BaseSQL();
      var ended = false;
      sql.client = { end: function () { ended = true; } };
      sql.disconnect(function (err) {
        should.not.exist(err);
        ended.should.be.true;
        done();
      });
    });

    it('should handle no client', function (done) {
      var sql = new BaseSQL();
      sql.disconnect(function (err) {
        should.not.exist(err);
        done();
      });
    });

    it('should support promise API', function () {
      var sql = new BaseSQL();
      var result = sql.disconnect();
      result.should.be.a.Promise;
      return result;
    });
  });

  describe('automigrate', function () {
    it('should drop and create tables', function (done) {
      var dropped = [];
      var created = [];
      var sql = new BaseSQL();
      sql._models = {
        User: { settings: {} },
        Post: { settings: {} }
      };
      sql.dropTable = function (model) {
        dropped.push(model);
        return Promise.resolve();
      };
      sql.createTable = function (model) {
        created.push(model);
        return Promise.resolve();
      };
      sql.automigrate(function (err) {
        should.not.exist(err);
        dropped.should.containEql('User');
        dropped.should.containEql('Post');
        created.should.containEql('User');
        created.should.containEql('Post');
        done();
      });
    });
  });

  describe('dropTable', function () {
    it('should execute DROP TABLE sql', function (done) {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: {
            schema: { tableName: function () { return 'users'; } }
          }
        }
      };
      sql.escapeName = function (n) { return '`' + n + '`'; };
      sql.query = function (s, cb) {
        s.should.containEql('DROP TABLE IF EXISTS');
        s.should.containEql('`users`');
        cb(null);
      };
      sql.dropTable('User', function (err) {
        should.not.exist(err);
        done();
      });
    });
  });

  describe('createTable', function () {
    it('should execute CREATE TABLE sql', function (done) {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: { modelName: 'User' },
          settings: {}
        }
      };
      sql.tableEscaped = function () { return '`users`'; };
      sql.propertiesSQL = function () { return '`id` INT PRIMARY KEY, `name` VARCHAR(255)'; };
      sql.query = function (s, cb) {
        s.should.containEql('CREATE TABLE');
        s.should.containEql('`users`');
        cb(null);
      };
      sql.createTable('User', function (err) {
        should.not.exist(err);
        done();
      });
    });

    it('should handle indexes callback', function (done) {
      var sql = new BaseSQL();
      sql._models = {
        User: {
          model: { modelName: 'User' },
          settings: {}
        }
      };
      sql.tableEscaped = function () { return '`users`'; };
      sql.propertiesSQL = function () { return '`id` INT'; };
      sql.query = function (s, cb) { cb(null); };
      // Pass function as second arg (indexes)
      sql.createTable('User', function (err) {
        should.not.exist(err);
        done();
      });
    });
  });
});
