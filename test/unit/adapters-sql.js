/**
 * The SQL adapters on definitions of their own
 *
 * The `id` column a model brings — a declared `id` that is a primary key —
 * and the id of an inserted record. No database takes part: the adapters
 * get a stand-in driver, and only the statements and the answers are
 * looked at.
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

function defined(make, name, properties, settings) {
  var adapter = make();
  adapter.define(definition(name, properties, settings));
  return adapter;
}

// the key caminte makes itself
var GENERATED = {
  mysql: ['`id` INT(11) NOT NULL AUTO_INCREMENT UNIQUE PRIMARY KEY'],
  sqlite3: ['`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL'],
  postgres: ['"id" SERIAL PRIMARY KEY']
};
// the column of a declared `id` that is not an integer
var DECLARED = {
  mysql: ['`id` VARCHAR(36) NOT NULL', 'PRIMARY KEY (`id`)'],
  sqlite3: ['`id` VARCHAR(36) NOT NULL PRIMARY KEY'],
  postgres: ['"id" varchar NOT NULL PRIMARY KEY']
};

describe('SQL adapters: the id column of a model', function () {
  'use strict';

  var makers = {
    mysql: function () { return new MySQL(); },
    sqlite3: function () { return new SQLite3(); },
    postgres: function () { return new PG(); }
  };
  var keyed = { id: { type: String, limit: 36 }, name: { type: String } };

  Object.keys(makers).forEach(function (name) {
    var make = makers[name];

    // the lines of CREATE TABLE that are about `id` and the primary key
    function idLines(adapter, model) {
      return adapter.propertiesSQL(model).split(/,\n\s*/).filter(function (line) {
        return /`id`|"id"|PRIMARY KEY/i.test(line);
      });
    }

    describe(name, function () {
      it('makes the integer key itself when the model names no primary keys', function () {
        var adapter = defined(make, 'Plain', keyed);
        adapter.hasDeclaredId('Plain').should.be.false();
        idLines(adapter, 'Plain').should.eql(GENERATED[name]);
      });

      it('makes the integer key itself when primaryKeys names an `id` the model does not declare', function () {
        // `define` gives such a model caminte's integer `id`
        var adapter = defined(make, 'Named', { name: keyed.name }, { primaryKeys: ['id'] });
        adapter.hasDeclaredId('Named').should.be.true();
        idLines(adapter, 'Named').should.eql(GENERATED[name]);
      });

      it('makes the integer key itself for a declared integer `id`', function () {
        var adapter = defined(make, 'Numbered', { id: { type: Number }, name: keyed.name }, { primaryKeys: ['id'] });
        adapter.hasDeclaredId('Numbered').should.be.true();
        idLines(adapter, 'Numbered').should.eql(GENERATED[name]);
      });

      it('takes the column from a declared `id` of another type', function () {
        var adapter = defined(make, 'Keyed', keyed, { primaryKeys: ['id'] });
        adapter.hasDeclaredId('Keyed').should.be.true();
        idLines(adapter, 'Keyed').should.eql(DECLARED[name]);
      });

      it('leaves a declared `id` alone when the model names no primary keys', function () {
        var adapter = defined(make, 'Loose', keyed);
        adapter.hasDeclaredId('Loose').should.be.false();
        idLines(adapter, 'Loose').should.eql(GENERATED[name]);
      });
    });
  });

  it('sees the id a record was given, or the one the database made', function () {
    var sqlite = new SQLite3();
    sqlite.insertedId({ id: 'row-1' }, 41).should.equal('row-1');
    sqlite.insertedId({ id: null }, 41).should.equal(41);
    sqlite.insertedId({}, 41).should.equal(41);
  });
});

describe('SQL adapters: the id of an inserted record', function () {
  'use strict';

  var keyed = { id: { type: String, limit: 36 }, name: { type: String } };
  var settings = { primaryKeys: ['id'] };

  // SQLite3 hands the driver the statement, the values one by one, and the
  // callback last; the callback reports the key it made on `this`
  function sqliteCallback(generated, statements) {
    return function () {
      var args = Array.prototype.slice.call(arguments);
      var done = args.pop();
      statements.push(args[0]);
      done.call({ lastID: generated, changes: 1 }, null);
    };
  }

  function sqlite(generated, inserts) {
    var adapter = new SQLite3();
    adapter.client = { run: sqliteCallback(generated, inserts) };
    return adapter;
  }

  function mysql(generated, inserts) {
    var adapter = new MySQL();
    adapter.client = {
      query: function (sql, params, done) {
        inserts.push(sql);
        done(null, { insertId: generated });
      }
    };
    return adapter;
  }

  it('is the id the record brought when the model declares `id` (sqlite3)', function () {
    var inserts = [];
    var adapter = sqlite(41, inserts);
    adapter.define(definition('Keyed', keyed, settings));
    return adapter.create('Keyed', { id: 'row-1', name: 'one' }).then(function (id) {
      id.should.equal('row-1');
      inserts.should.eql(['INSERT INTO `Keyed` (`id`,`name`) VALUES (?,?)']);
    });
  });

  it('is the id the record brought when the model declares `id` (mysql)', function () {
    var inserts = [];
    var adapter = mysql(0, inserts);
    adapter.define(definition('Keyed', keyed, settings));
    return adapter.create('Keyed', { id: 'row-1', name: 'one' }).then(function (id) {
      id.should.equal('row-1');
      inserts.should.eql(['INSERT INTO `Keyed` SET `id` = ?,`name` = ?']);
    });
  });

  it('is the one the database made when a record of such a model brings none', function () {
    var sqliteAdapter = sqlite(41, []);
    sqliteAdapter.define(definition('Keyed', keyed, settings));
    var mysqlAdapter = mysql(41, []);
    mysqlAdapter.define(definition('Keyed', keyed, settings));
    return Promise.all([
      sqliteAdapter.create('Keyed', { id: null, name: 'one' }),
      mysqlAdapter.create('Keyed', { id: null, name: 'one' })
    ]).then(function (ids) {
      ids.should.eql([41, 41]);
    });
  });

  it('is the one the database made for the key caminte makes itself', function () {
    var sqliteAdapter = sqlite(41, []);
    sqliteAdapter.define(definition('Plain', keyed));
    var mysqlAdapter = mysql(41, []);
    mysqlAdapter.define(definition('Plain', keyed));
    return Promise.all([
      sqliteAdapter.create('Plain', { id: 'row-1', name: 'one' }),
      mysqlAdapter.create('Plain', { id: 'row-1', name: 'one' })
    ]).then(function (ids) {
      ids.should.eql([41, 41]);
    });
  });
});
