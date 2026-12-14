/**
 * The indexes of a model on MySQL and MariaDB: a `unique` property is one
 * named UNIQUE index, and every index of the model is created.
 *
 * Created for pull request #147. The column of a unique property was declared
 * `UNIQUE` as well, so the one ALTER TABLE that names the indexes failed with
 * `Duplicate key name`, and with it every index of the statement, the plain
 * ones too.
 */
/*global
 describe, after, it
 */
if (!process.env.NODE_ENV) {
    process.env.NODE_ENV = 'test';
}
var driver = process.env.CAMINTE_DRIVER || 'sqlite';
var should = require('should');
var caminte = require('../../');
var config = require('./../lib/database');
var Schema = caminte.Schema;
var dbConf = config[driver];
dbConf.host = process.env.DB_HOST || dbConf.host || '';

// MySQL and MariaDB share the adapter
var describeMysql = dbConf.driver === 'mysql' ? describe : describe.skip;

describeMysql(driver + ' - indexes of a model:', function () {
    'use strict';
    this.timeout(10000);

    var model = 'IndexedItem';

    function open(define) {
        var settings = {};
        Object.keys(dbConf).forEach(function (key) {
            settings[key] = dbConf[key];
        });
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

    // the model of the pull request: two unique columns and a plain index
    function withIndexes(schema) {
        return schema.define(model, {
            username: { type: String, unique: true },
            email: { type: String, unique: true },
            testcolumn: { type: Date, index: true }
        });
    }

    // the model as an earlier version of the application defined it: no
    // index, and no `email` column
    function earlierVersion(schema) {
        return schema.define(model, {
            username: { type: String },
            testcolumn: { type: Date }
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
        return schema.adapter.query('DROP TABLE IF EXISTS ' + schema.adapter.tableEscaped(model));
    }

    // the indexes of the table, by column
    function indexes(schema) {
        return schema.adapter.query('SHOW INDEX FROM ' + schema.adapter.tableEscaped(model)).then(function (rows) {
            var byColumn = {};
            rows.forEach(function (row) {
                // the primary key, and the UNIQUE index of the `id` column
                if (row.Key_name === 'PRIMARY' || row.Column_name === 'id') {
                    return;
                }
                var index = byColumn[row.Column_name] || { unique: Number(row.Non_unique) === 0, count: 0 };
                index.count += 1;
                byColumn[row.Column_name] = index;
            });
            return byColumn;
        });
    }

    function mustHaveOneIndexEach(schema) {
        return indexes(schema).then(function (byColumn) {
            byColumn.should.eql({
                username: { unique: true, count: 1 },
                email: { unique: true, count: 1 },
                testcolumn: { unique: false, count: 1 }
            });
        });
    }

    // the database refuses the second row with the same value
    function mustRefuseADuplicate(schema) {
        var Item = schema.model(model);
        return Item.create({ username: 'one', email: 'one@example.com' }).then(function () {
            return Item.create({ username: 'two', email: 'one@example.com' }).then(function () {
                throw new Error('a duplicate email was accepted');
            }, function (err) {
                should(String(err && err.message)).match(/duplicate/i);
            });
        });
    }

    after(function () {
        return using(earlierVersion, dropTable);
    });

    it('must create a unique index and a plain index with the table', function () {
        return using(earlierVersion, dropTable).then(function () {
            return using(withIndexes, function (schema) {
                return schema.automigrate().then(function () {
                    return mustHaveOneIndexEach(schema);
                }).then(function () {
                    return mustRefuseADuplicate(schema);
                }).then(function () {
                    return schema.isActual();
                }).then(function (actual) {
                    actual.should.be.true();
                });
            });
        });
    });

    it('must add them to the table of an earlier version of the model', function () {
        // `email` is a new column here, and it is unique
        return using(earlierVersion, function (schema) {
            return dropTable(schema).then(function () {
                return schema.automigrate();
            });
        }).then(function () {
            return using(withIndexes, function (schema) {
                return schema.autoupdate().then(function () {
                    return mustHaveOneIndexEach(schema);
                }).then(function () {
                    return mustRefuseADuplicate(schema);
                }).then(function () {
                    return schema.isActual();
                }).then(function (actual) {
                    actual.should.be.true();
                });
            });
        });
    });

    it('must complete the table that caminte 0.4.1 left', function () {
        // 0.4.1 declared the unique columns with UNIQUE, and its ALTER TABLE
        // with the named indexes failed: the plain index never arrived
        return using(withIndexes, function (schema) {
            var table = schema.adapter.tableEscaped(model);
            return dropTable(schema).then(function () {
                return schema.adapter.query('CREATE TABLE ' + table + ' (\n' +
                    '  `id` INT(11) NOT NULL AUTO_INCREMENT UNIQUE PRIMARY KEY,\n' +
                    '  `username` VARCHAR(255) NULL UNIQUE,\n' +
                    '  `email` VARCHAR(255) NULL UNIQUE,\n' +
                    '  `testcolumn` DATETIME NULL\n' +
                    ') CHARSET=utf8;');
            });
        }).then(function () {
            return using(withIndexes, function (schema) {
                return schema.autoupdate().then(function () {
                    return mustHaveOneIndexEach(schema);
                }).then(function () {
                    return schema.isActual();
                }).then(function (actual) {
                    actual.should.be.true();
                });
            });
        });
    });

    it('must keep the one unique index when the definition of the column changes', function () {
        function withDefault(schema) {
            return schema.define(model, {
                username: { type: String, unique: true, default: 'user' },
                email: { type: String, unique: true },
                testcolumn: { type: Date, index: true }
            });
        }
        return using(earlierVersion, function (schema) {
            return dropTable(schema).then(function () {
                return schema.automigrate();
            });
        }).then(function () {
            return using(withDefault, function (schema) {
                return schema.autoupdate().then(function () {
                    return mustHaveOneIndexEach(schema);
                }).then(function () {
                    return schema.isActual();
                }).then(function (actual) {
                    actual.should.be.true();
                }).then(function () {
                    return schema.autoupdate();
                }).then(function () {
                    return mustHaveOneIndexEach(schema);
                });
            });
        });
    });
});
