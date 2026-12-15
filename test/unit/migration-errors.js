/**
 * `autoupdate` and `isActual` of the SQL adapters when a statement fails
 *
 * Only a missing table makes `autoupdate` create the table and `isActual`
 * report a schema that is not actual; any other failure is reported. No
 * database takes part: the adapters get a stand-in driver that fails the way
 * the test tells it to.
 */
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

var should = require('should');
var caminte = require('../../');
var MySQL = require('../../lib/adapters/mysql').MySQL;
var SQLite3 = require('../../lib/adapters/sqlite3').SQLite3;
var PG = require('../../lib/adapters/postgres').PG;
var Schema = caminte.Schema;

// the definition `schema.define` makes of a model, the way an adapter gets it
function definition(name, properties, settings) {
  var schema = new Schema('memory', { database: ':memory:' });
  var Model = schema.define(name, properties, settings || {});
  return {
    model: Model,
    properties: schema.definitions[name].properties,
    settings: schema.definitions[name].settings
  };
}

describe('SQL adapters: a failure in autoupdate and isActual', function () {
  'use strict';

  var plain = { name: { type: String } };

  // an error that is not about a missing table
  function lost() {
    var err = new Error('Connection lost: The server closed the connection.');
    err.code = 'PROTOCOL_CONNECTION_LOST';
    return err;
  }

  describe('MySQL', function () {
    var fields = [
      { Field: 'id', Type: 'int', Null: 'NO', Key: 'PRI', Default: null, Extra: 'auto_increment' },
      { Field: 'name', Type: 'varchar(255)', Null: 'YES', Key: '', Default: null, Extra: '' }
    ];

    function adapter(answer, statements) {
      var instance = new MySQL();
      instance.client = {
        query: function (sql, params, done) {
          statements.push(sql);
          answer(sql, done);
        }
      };
      instance.define(definition('Thing', plain));
      return instance;
    }

    it('is reported by autoupdate, and no table is created', function () {
      var statements = [];
      var failure = lost();
      var instance = adapter(function (sql, done) {
        done(failure);
      }, statements);
      return instance.autoupdate().then(function () {
        throw new Error('autoupdate must not succeed');
      }, function (err) {
        err.should.equal(failure);
        statements.should.eql(['SHOW FIELDS FROM `Thing`']);
      });
    });

    it('is reported by isActual', function () {
      var statements = [];
      var failure = lost();
      var instance = adapter(function (sql, done) {
        if (/^SHOW FIELDS/.test(sql)) {
          return done(null, fields);
        }
        done(failure);
      }, statements);
      return instance.isActual().then(function () {
        throw new Error('isActual must not succeed');
      }, function (err) {
        err.should.equal(failure);
      });
    });

    it('leaves autoupdate to create the table when the table is missing', function () {
      var statements = [];
      var missing = new Error("Table 'test.Thing' doesn't exist");
      missing.code = 'ER_NO_SUCH_TABLE';
      var instance = adapter(function (sql, done) {
        if (/^SHOW /.test(sql)) {
          return done(missing);
        }
        done(null, []);
      }, statements);
      return instance.autoupdate().then(function () {
        statements.should.have.lengthOf(2);
        statements[0].should.equal('SHOW FIELDS FROM `Thing`');
        statements[1].should.match(/^CREATE TABLE `Thing` \(/);
      });
    });

    it('leaves isActual to report a missing table as not actual', function () {
      var statements = [];
      var missing = new Error("Table 'test.Thing' doesn't exist");
      missing.code = 'ER_NO_SUCH_TABLE';
      var instance = adapter(function (sql, done) {
        done(missing);
      }, statements);
      return instance.isActual().then(function (actual) {
        actual.should.be.false();
      });
    });
  });

  describe('SQLite3', function () {
    function adapter(answer, statements) {
      var instance = new SQLite3();
      instance.client = {
        all: function (sql, done) {
          statements.push(sql);
          answer(sql, done);
        },
        run: function () {
          var args = Array.prototype.slice.call(arguments);
          var done = args.pop();
          statements.push(args[0]);
          answer(args[0], done);
        }
      };
      instance.define(definition('Thing', plain));
      return instance;
    }

    it('is reported by autoupdate, and no table is created', function () {
      var statements = [];
      var failure = new Error('SQLITE_IOERR: disk I/O error');
      var instance = adapter(function (sql, done) {
        done(failure);
      }, statements);
      return instance.autoupdate().then(function () {
        throw new Error('autoupdate must not succeed');
      }, function (err) {
        err.should.equal(failure);
        statements.should.eql(['PRAGMA TABLE_INFO(`Thing`);']);
      });
    });

    it('is reported by isActual', function () {
      var statements = [];
      var failure = new Error('SQLITE_IOERR: disk I/O error');
      var instance = adapter(function (sql, done) {
        done(failure);
      }, statements);
      return instance.isActual().then(function () {
        throw new Error('isActual must not succeed');
      }, function (err) {
        err.should.equal(failure);
      });
    });

    it('leaves autoupdate to create the table when the table is missing', function () {
      var statements = [];
      var missing = new Error('SQLITE_ERROR: no such table: Thing');
      var instance = adapter(function (sql, done) {
        if (/^PRAGMA/.test(sql)) {
          return done(missing);
        }
        done.call({ lastID: 0, changes: 0 }, null);
      }, statements);
      return instance.autoupdate().then(function () {
        statements.should.have.lengthOf(2);
        statements[0].should.equal('PRAGMA TABLE_INFO(`Thing`);');
        statements[1].should.match(/^CREATE TABLE `Thing` \(/);
      });
    });

    it('leaves isActual to report a missing table as not actual', function () {
      var statements = [];
      var missing = new Error('SQLITE_ERROR: no such table: Thing');
      var instance = adapter(function (sql, done) {
        done(missing);
      }, statements);
      return instance.isActual().then(function (actual) {
        actual.should.be.false();
      });
    });
  });

  describe('PostgreSQL', function () {
    function adapter(answer) {
      var instance = new PG();
      instance.client = {
        query: function (sql, vals, done) {
          answer(sql, done);
        }
      };
      instance.define(definition('Thing', plain));
      return instance;
    }

    it('is reported by isActual', function () {
      var failure = lost();
      var instance = adapter(function (sql, done) {
        done(failure);
      });
      return instance.isActual().then(function () {
        throw new Error('isActual must not succeed');
      }, function (err) {
        err.should.equal(failure);
      });
    });

    it('leaves isActual to report a missing table as not actual', function () {
      var missing = new Error('relation "Thing" does not exist');
      missing.code = '42P01';
      var instance = adapter(function (sql, done) {
        done(missing);
      });
      return instance.isActual().then(function (actual) {
        actual.should.be.false();
      });
    });
  });
});
