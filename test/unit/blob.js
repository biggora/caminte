/**
 * A `Blob` property of a model
 *
 * The column the SQL adapters make for it, the bytes PostgreSQL takes for
 * it, the statement that brings a text column to the model, and what an
 * instance holds. No database takes part: the adapters get a stand-in
 * driver, and only the statements are looked at.
 */
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

var should = require('should');
var caminte = require('../../');
var utils = require('../../lib/utils');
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

function blobDefinition() {
  var schema = new Schema('memory', { database: ':memory:' });
  return definition('Blobby', { name: { type: String }, data: { type: schema.Blob } });
}

function columnOf(adapter) {
  return adapter.propertiesSQL('Blobby').split(/,\n\s*/).filter(function (line) {
    return /["`]data["`]/.test(line);
  })[0];
}

describe('SQL adapters: the column of a Blob property', function () {
  'use strict';

  var columns = {
    mysql: '`data` BLOB NULL',
    sqlite3: '`data` BLOB NULL',
    // the type PostgreSQL reports for a String property is `varchar`
    postgres: '"data" bytea '
  };
  var makers = {
    mysql: function () { return new MySQL(); },
    sqlite3: function () { return new SQLite3(); },
    postgres: function () { return new PG(); }
  };

  Object.keys(makers).forEach(function (name) {
    it('is a binary column on ' + name, function () {
      var adapter = makers[name]();
      adapter.define(blobDefinition());
      columnOf(adapter).should.equal(columns[name]);
    });
  });
});

describe('the bytes of a Blob property', function () {
  'use strict';

  it('are the Buffer itself', function () {
    var bytes = Buffer.from([0, 1, 2, 255]);
    utils.toBytes(bytes).should.equal(bytes);
  });

  it('are the bytes in UTF-8 of a string', function () {
    utils.toBytes('a\\b ü é').toString('hex').should.equal('615c6220c3bc20c3a9');
  });

  it('are the bytes of a typed array', function () {
    var whole = new Uint8Array([9, 0, 1, 2, 9]);
    utils.toBytes(whole.subarray(1, 4)).toString('hex').should.equal('000102');
    utils.toBytes(whole.buffer.slice(1, 4)).toString('hex').should.equal('000102');
  });

  it('are the text in UTF-8 of anything else', function () {
    utils.toBytes(123).toString().should.equal('123');
    utils.toBytes(true).toString().should.equal('true');
  });
});

describe('PostgreSQL: the value of a Blob property', function () {
  'use strict';

  function propOf() {
    return blobDefinition().properties.data;
  }

  it('is a Buffer for a Buffer', function () {
    var adapter = new PG();
    var bytes = Buffer.from([0, 1, 2, 255]);
    adapter.toDatabase(propOf(), bytes).should.equal(bytes);
  });

  // a string would be read by the server in the input format of bytea: a
  // backslash or a NUL in it does not give the bytes of the string
  it('is the bytes in UTF-8 of a string', function () {
    var adapter = new PG();
    adapter.toDatabase(propOf(), 'a\\b ü é').toString('hex').should.equal('615c6220c3bc20c3a9');
  });

  it('is null for no value', function () {
    var adapter = new PG();
    should(adapter.toDatabase(propOf(), null)).equal(null);
    should(adapter.toDatabase(propOf(), undefined)).equal(null);
  });
});

describe('PostgreSQL: a text column that becomes a Blob property', function () {
  'use strict';

  it('is changed with a statement that tells how the rows are cast', function () {
    var instance = new PG();
    var statements = [];
    instance.client = {
      query: function (sql, vals, done) {
        statements.push(sql);
        done(null, []);
      }
    };
    instance.define(blobDefinition());
    // the columns as `autoupdate` reads them, from information_schema
    var fields = [
      { Field: 'id', Type: 'integer', Null: 'NO', Default: "nextval('\"Blobby_id_seq\"'::regclass)" },
      { Field: 'name', Type: 'varchar', Null: 'YES', Default: null },
      { Field: 'data', Type: 'varchar', Null: 'YES', Default: null }
    ];
    return instance.alterTable('Blobby', fields).then(function () {
      statements.should.have.lengthOf(1);
      statements[0].should.equal('ALTER TABLE "Blobby" ' +
        'ALTER COLUMN "data" TYPE bytea USING convert_to("data"::text, \'UTF8\')');
    });
  });

  it('is left alone when it is bytea already', function () {
    var instance = new PG();
    var statements = [];
    instance.client = {
      query: function (sql, vals, done) {
        statements.push(sql);
        done(null, []);
      }
    };
    instance.define(blobDefinition());
    var fields = [
      { Field: 'id', Type: 'integer', Null: 'NO', Default: "nextval('\"Blobby_id_seq\"'::regclass)" },
      { Field: 'name', Type: 'varchar', Null: 'YES', Default: null },
      { Field: 'data', Type: 'bytea', Null: 'YES', Default: null }
    ];
    return instance.alterTable('Blobby', fields).then(function () {
      statements.should.be.empty();
    });
  });
});

describe('MySQL: a text column that becomes a Blob property', function () {
  'use strict';

  it('is changed with the column definition of the property', function () {
    var instance = new MySQL();
    var statements = [];
    instance.client = {
      query: function (sql, params, done) {
        statements.push(sql);
        done(null, []);
      }
    };
    instance.define(blobDefinition());
    var fields = [
      { Field: 'id', Type: 'int', Null: 'NO', Key: 'PRI', Default: null, Extra: 'auto_increment' },
      { Field: 'name', Type: 'varchar(255)', Null: 'YES', Key: '', Default: null, Extra: '' },
      { Field: 'data', Type: 'varchar(255)', Null: 'YES', Key: '', Default: null, Extra: '' }
    ];
    return instance.alterTable('Blobby', fields).then(function () {
      statements.should.have.lengthOf(1);
      statements[0].should.equal('ALTER TABLE `Blobby` \nCHANGE COLUMN `data` `data` BLOB NULL');
    });
  });
});

describe('a model: the value of a property of a type caminte defines', function () {
  'use strict';

  var schema = new Schema('memory', { database: ':memory:' });
  // a type of the application, a value of which the adapters keep as JSON
  function Money() {}
  var Model = schema.define('Typed', {
    blob: { type: schema.Blob },
    token: { type: schema.TimeUUID },
    count: { type: schema.Int },
    price: { type: Money }
  });

  it('is kept as it is given, whatever looks like JSON', function () {
    // used to be read as JSON: `'123'` became the number `123`, and `'true'`
    // the boolean
    new Model({ blob: '123' }).blob.should.equal('123');
    new Model({ blob: 'true' }).blob.should.equal('true');
    new Model({ token: '123' }).token.should.equal('123');
    new Model({ count: '0123' }).count.should.equal('0123');
    new Model({ blob: Buffer.from([1]) }).blob.toString('hex').should.equal('01');
  });

  it('is written to the console no more when it is not JSON', function () {
    var written = [];
    var log = console.log;
    console.log = function () {
      written.push(Array.prototype.slice.call(arguments));
    };
    try {
      new Model({ price: '12 USD' }).price.should.equal('12 USD');
    } finally {
      console.log = log;
    }
    written.should.be.empty();
  });

  it('is still read as JSON for a type of the application', function () {
    new Model({ price: '"12 USD"' }).price.should.equal('12 USD');
    new Model({ price: '123' }).price.should.equal(123);
  });
});
