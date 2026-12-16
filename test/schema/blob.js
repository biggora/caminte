/**
 * A `Blob` property of a model on sqlite3, MySQL, MariaDB and PostgreSQL.
 *
 * The column is a binary one. A Buffer comes back as it was stored: on
 * MySQL it used to fail with `Incorrect string value`, and PostgreSQL
 * refused it. The column of a table caminte 0.4.1 made for the same model
 * was a text one; `autoupdate()` brings it to the model.
 *
 * The sqlite3 part is the change of pull request #172.
 */
/*global
 describe, after, it
 */
if (!process.env.NODE_ENV) {
    process.env.NODE_ENV = 'test';
}
var driver = process.env.CAMINTE_DRIVER || 'sqlite';
var should = require('should');
var fs = require('fs');
var path = require('path');
var caminte = require('../../');
var getDbConfig = require('./../lib/helper').getDbConfig;
var Schema = caminte.Schema;
var dbConf = getDbConfig(driver);
dbConf.host = process.env.DB_HOST || dbConf.host || '';

// MySQL and MariaDB share the adapter
var blobDrivers = ['mysql', 'sqlite3', 'postgres'];
var describeSql = blobDrivers.indexOf(dbConf.driver) !== -1 ? describe : describe.skip;

describeSql(driver + ' - a Blob property:', function () {
    'use strict';
    this.timeout(10000);

    var model = 'Blobby';
    var isMysql = dbConf.driver === 'mysql';
    var isSqlite = dbConf.driver === 'sqlite3';
    var dbFile = path.join(process.cwd(), 'db', 'blob-test.db');
    var bytes = Buffer.from([0x00, 0x01, 0xfe, 0xff, 0x41]);
    var text = 'a\\b ü é';

    function open(define) {
        var settings = {};
        Object.keys(dbConf).forEach(function (key) {
            settings[key] = dbConf[key];
        });
        if (isSqlite) {
            settings.database = dbFile;
        }
        var schema = new Schema(dbConf.driver, settings);
        define(schema);
        if (schema.connected) {
            return Promise.resolve(schema);
        }
        return new Promise(function (resolve, reject) {
            schema.once('connected', function () { resolve(schema); });
            schema.once('connectionError', reject);
        });
    }

    function withBlob(schema) {
        return schema.define(model, {
            name: { type: String },
            data: { type: schema.Blob }
        });
    }

    // `work(schema)`, with the schema closed when it is done or has failed
    function using(define, work) {
        return open(define).then(function (schema) {
            return Promise.resolve().then(function () {
                return work(schema);
            }).then(function (result) {
                return schema.disconnect().then(function () {
                    return result;
                });
            }, function (err) {
                return schema.disconnect().then(function () {
                    throw err;
                });
            });
        });
    }

    function dropTable(schema) {
        return schema.adapter.command('DROP TABLE IF EXISTS ' + schema.adapter.tableEscaped(model));
    }

    // the declared type of the `data` column
    function dataType(schema) {
        var adapter = schema.adapter;
        var table = adapter.tableEscaped(model);
        if (isSqlite) {
            return adapter.queryAll('PRAGMA table_info(' + table + ')').then(function (columns) {
                return columns.filter(function (column) { return column.name === 'data'; })[0].type;
            });
        }
        if (isMysql) {
            return adapter.query('SHOW COLUMNS FROM ' + table).then(function (columns) {
                return columns.filter(function (column) { return column.Field === 'data'; })[0].Type;
            });
        }
        return adapter.query('SELECT data_type FROM information_schema.columns ' +
            'WHERE table_name = $1 AND column_name = $2', [adapter.table(model), 'data']).then(function (rows) {
            return rows[0].data_type;
        });
    }

    // the table as caminte 0.4.1 made it for the model: `data` is a text
    // column, with a text, a number that looks like one and a null in it
    function createTableOf041(schema) {
        var adapter = schema.adapter;
        var table = adapter.tableEscaped(model);
        var rows = ['text', 'abc def', 'digits', '123', 'empty', null];
        var created;
        if (isSqlite) {
            created = adapter.command('CREATE TABLE ' + table + ' (\n' +
                '  `id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,\n' +
                '  `name` VARCHAR(255) NULL,\n' +
                '  `data` TEXT NULL\n' +
                ')').then(function () {
                return adapter.command('INSERT INTO ' + table + ' (`name`, `data`) ' +
                    'VALUES (?, ?), (?, ?), (?, ?)', rows);
            });
        } else if (isMysql) {
            created = adapter.query('CREATE TABLE ' + table + ' (\n' +
                '  `id` INT(11) NOT NULL AUTO_INCREMENT,\n' +
                '  `name` VARCHAR(255) NULL,\n' +
                '  `data` VARCHAR(255) NULL,\n' +
                '  PRIMARY KEY (`id`)\n' +
                ') CHARSET=utf8;').then(function () {
                return adapter.query('INSERT INTO ' + table + ' (`name`, `data`) ' +
                    'VALUES (?, ?), (?, ?), (?, ?)', rows);
            });
        } else {
            created = adapter.query('CREATE TABLE ' + table + ' (\n' +
                '  "id" SERIAL PRIMARY KEY,\n' +
                '  "name" varchar NULL,\n' +
                '  "data" varchar NULL\n' +
                ')').then(function () {
                return adapter.query('INSERT INTO ' + table + ' ("name", "data") ' +
                    'VALUES ($1, $2), ($3, $4), ($5, $6)', rows);
            });
        }
        return created;
    }

    // what the adapter gives back for the string `value` of the property:
    // a BLOB column holds bytes, and sqlite3 keeps a text as text
    function stored(value) {
        if (isSqlite) {
            return value;
        }
        return Buffer.from(value, 'utf8');
    }

    function mustBeActual(schema) {
        return schema.isActual().then(function (actual) {
            actual.should.be.true();
        });
    }

    function readRows(schema) {
        return schema.model(model).find({ order: 'id' }).then(function (rows) {
            return rows.map(function (row) {
                return { name: row.name, data: row.data };
            });
        });
    }

    after(function () {
        return using(withBlob, dropTable).then(function () {
            if (isSqlite) {
                try {
                    fs.unlinkSync(dbFile);
                } catch (err) {
                    // removed with the database
                }
            }
        });
    });

    it('must be a binary column that gives a Buffer back as it was', function () {
        return using(withBlob, function (schema) {
            return dropTable(schema).then(function () {
                return schema.automigrate();
            }).then(function () {
                return dataType(schema).should.be.fulfilledWith(isMysql ? 'blob' : (isSqlite ? 'BLOB' : 'bytea'));
            }).then(function () {
                return mustBeActual(schema);
            }).then(function () {
                return schema.model(model).create({ name: 'one', data: bytes });
            }).then(function (created) {
                created.data.should.eql(bytes);
                return schema.model(model).findById(created.id);
            }).then(function (row) {
                row.data.should.eql(bytes);
                // another Buffer through save()
                row.data = Buffer.from('after');
                return row.save();
            }).then(function (saved) {
                return schema.model(model).findById(saved.id);
            }).then(function (row) {
                row.data.toString().should.equal('after');
                // found by its bytes, and by a Buffer in a condition
                return schema.model(model).find({ where: { data: Buffer.from('after') } });
            }).then(function (rows) {
                rows.should.have.lengthOf(1);
                rows[0].name.should.equal('one');
            });
        });
    });

    it('must take a string, and give back what the column holds', function () {
        return using(withBlob, function (schema) {
            var Item = schema.model(model);
            return dropTable(schema).then(function () {
                return schema.automigrate();
            }).then(function () {
                return Item.create({ name: 'text', data: text });
            }).then(function () {
                return Item.findOne({ where: { name: 'text' } });
            }).then(function (row) {
                var expected = stored(text);
                if (Buffer.isBuffer(expected)) {
                    row.data.should.be.instanceOf(Buffer);
                    row.data.toString('hex').should.equal(expected.toString('hex'));
                } else {
                    row.data.should.equal(expected);
                }
                // a condition with a Buffer finds a row that came from a
                // Buffer, one with a string a row that came from a string
                return Item.create({ name: 'bytes', data: bytes });
            }).then(function () {
                return Item.count({ where: { data: bytes } });
            }).then(function (count) {
                count.should.equal(1);
                return Item.count({ where: { data: text } });
            }).then(function (count) {
                count.should.equal(1);
                // the bytes of the string: a BLOB column holds them, sqlite3
                // holds the text itself
                return Item.count({ where: { data: Buffer.from(text, 'utf8') } });
            }).then(function (count) {
                count.should.equal(isSqlite ? 0 : 1);
            });
        });
    });

    it('must bring the text column of caminte 0.4.1 to the model', function () {
        return using(withBlob, function (schema) {
            return dropTable(schema).then(function () {
                return createTableOf041(schema);
            });
        }).then(function () {
            return using(withBlob, function (schema) {
                return schema.isActual().then(function (actual) {
                    actual.should.be.false();
                    return schema.autoupdate();
                }).then(function () {
                    return dataType(schema).should.be.fulfilledWith(isMysql ? 'blob' : (isSqlite ? 'BLOB' : 'bytea'));
                }).then(function () {
                    return readRows(schema);
                }).then(function (rows) {
                    rows.should.eql([
                        { name: 'text', data: stored('abc def') },
                        { name: 'digits', data: stored('123') },
                        { name: 'empty', data: null }
                    ]);
                    return mustBeActual(schema);
                });
            });
        });
    });
});
