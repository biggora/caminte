/**
 * The indexes of a model on the adapters that create them, MySQL, MariaDB
 * and sqlite3: a `unique` property is one named UNIQUE index, and every
 * index of the model is created.
 *
 * Created for pull request #147. On MySQL the column of a unique property was
 * declared `UNIQUE` as well, so the one ALTER TABLE that names the indexes
 * failed with `Duplicate key name`, and with it every index of the statement,
 * the plain ones too. On sqlite3 the statement did not fail, and the column
 * got two unique indexes.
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
var indexDrivers = ['mysql', 'sqlite3'];
var describeSql = indexDrivers.indexOf(dbConf.driver) !== -1 ? describe : describe.skip;

describeSql(driver + ' - indexes of a model:', function () {
    'use strict';
    this.timeout(10000);

    var model = 'IndexedItem';
    var isMysql = dbConf.driver === 'mysql';
    var dbFile = path.join(process.cwd(), 'db', 'indexes-test.db');

    function open(define) {
        var settings = {};
        Object.keys(dbConf).forEach(function (key) {
            settings[key] = dbConf[key];
        });
        if (dbConf.driver === 'sqlite3') {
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

    // the model of the pull request with another length of a unique column
    function withShorterEmail(schema) {
        return schema.define(model, {
            username: { type: String, unique: true },
            email: { type: String, unique: true, limit: 100 },
            testcolumn: { type: Date, index: true }
        });
    }

    // the model of the pull request with a default on a unique column
    function withDefault(schema) {
        return schema.define(model, {
            username: { type: String, unique: true, default: 'user' },
            email: { type: String, unique: true },
            testcolumn: { type: Date, index: true }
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

    // the table as caminte 0.4.1 left it: the unique columns declared
    // `UNIQUE`; on MySQL the named indexes never arrived, on sqlite3 the
    // unique ones are there twice
    function createTableOf041(schema) {
        var table = schema.adapter.tableEscaped(model);
        if (isMysql) {
            return schema.adapter.query('CREATE TABLE ' + table + ' (\n' +
                '  `id` INT(11) NOT NULL AUTO_INCREMENT UNIQUE PRIMARY KEY,\n' +
                '  `username` VARCHAR(255) NULL UNIQUE,\n' +
                '  `email` VARCHAR(255) NULL UNIQUE,\n' +
                '  `testcolumn` DATETIME NULL\n' +
                ') CHARSET=utf8;');
        }
        return schema.adapter.command('CREATE TABLE ' + table + ' (\n' +
            '  `id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,\n' +
            '  `username` VARCHAR(255) NULL UNIQUE,\n' +
            '  `email` VARCHAR(255) NULL UNIQUE,\n' +
            '  `testcolumn` DATETIME NULL\n' +
            ')').then(function () {
            return schema.adapter.command('CREATE UNIQUE INDEX `' + model + '_username` ON ' + table +
                ' (`username` ASC)');
        }).then(function () {
            return schema.adapter.command('CREATE UNIQUE INDEX `' + model + '_email` ON ' + table +
                ' (`email` ASC)');
        }).then(function () {
            return schema.adapter.command('CREATE INDEX `' + model + '_testcolumn` ON ' + table +
                ' (`testcolumn` ASC)');
        });
    }

    function count(byColumn, entry) {
        // the primary key, and the UNIQUE index of the `id` column on MySQL
        if (!entry.column || entry.column === 'id') {
            return;
        }
        var index = byColumn[entry.column] || { unique: entry.unique, count: 0 };
        index.count += 1;
        byColumn[entry.column] = index;
    }

    // the indexes of the table, by column
    function indexes(schema) {
        var adapter = schema.adapter;
        var table = adapter.tableEscaped(model);
        if (isMysql) {
            return adapter.query('SHOW INDEX FROM ' + table).then(function (rows) {
                var byColumn = {};
                rows.forEach(function (row) {
                    count(byColumn, { column: row.Key_name === 'PRIMARY' ? null : row.Column_name,
                        unique: Number(row.Non_unique) === 0 });
                });
                return byColumn;
            });
        }
        return adapter.queryAll('PRAGMA index_list(' + table + ')').then(function (list) {
            return Promise.all(list.map(function (index) {
                return adapter.queryAll('PRAGMA index_info(' + adapter.escapeName(index.name) + ')').then(function (columns) {
                    return { column: columns[0] && columns[0].name, unique: !!Number(index.unique) };
                });
            }));
        }).then(function (entries) {
            var byColumn = {};
            entries.forEach(function (entry) {
                count(byColumn, entry);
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
                should(String(err && err.message)).match(/duplicate|unique/i);
            });
        });
    }

    function mustBeActual(schema) {
        return schema.isActual().then(function (actual) {
            actual.should.be.true();
        });
    }

    after(function () {
        return using(earlierVersion, dropTable).then(function () {
            if (dbConf.driver === 'sqlite3') {
                try {
                    fs.unlinkSync(dbFile);
                } catch (err) {
                    // removed with the database
                }
            }
        });
    });

    it('must create a unique index and a plain index with the table', function () {
        return using(earlierVersion, dropTable).then(function () {
            return using(withIndexes, function (schema) {
                return schema.automigrate().then(function () {
                    return mustHaveOneIndexEach(schema);
                }).then(function () {
                    return mustRefuseADuplicate(schema);
                }).then(function () {
                    return mustBeActual(schema);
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
                    return mustBeActual(schema);
                });
            });
        });
    });

    it('must work with the table that caminte 0.4.1 left', function () {
        return using(withIndexes, function (schema) {
            return dropTable(schema).then(function () {
                return createTableOf041(schema);
            });
        }).then(function () {
            return using(withIndexes, function (schema) {
                return schema.autoupdate().then(function () {
                    if (isMysql) {
                        // the plain index that never arrived is created
                        return mustHaveOneIndexEach(schema);
                    }
                    // the second unique index of a column is left alone: it
                    // belongs to the table, and goes when the table is rebuilt
                    return indexes(schema).then(function (byColumn) {
                        byColumn.should.eql({
                            username: { unique: true, count: 2 },
                            email: { unique: true, count: 2 },
                            testcolumn: { unique: false, count: 1 }
                        });
                    });
                }).then(function () {
                    return mustRefuseADuplicate(schema);
                }).then(function () {
                    return mustBeActual(schema);
                });
            });
        });
    });

    it('must leave one unique index when the table is rebuilt', function () {
        // a shorter `email` column changes its type, which rebuilds the table
        return using(withIndexes, function (schema) {
            return dropTable(schema).then(function () {
                return createTableOf041(schema);
            });
        }).then(function () {
            return using(withShorterEmail, function (schema) {
                return schema.autoupdate().then(function () {
                    return mustHaveOneIndexEach(schema);
                }).then(function () {
                    return mustRefuseADuplicate(schema);
                }).then(function () {
                    return mustBeActual(schema);
                });
            });
        });
    });

    it('must keep the indexes when new ones and a rebuild come at once', function () {
        // `email` is a new unique column, `testcolumn` gets its index, and the
        // default of `username` changes the column, which rebuilds the table
        return using(earlierVersion, function (schema) {
            return dropTable(schema).then(function () {
                return schema.automigrate();
            });
        }).then(function () {
            return using(withDefault, function (schema) {
                return schema.autoupdate().then(function () {
                    return mustHaveOneIndexEach(schema);
                }).then(function () {
                    return mustRefuseADuplicate(schema);
                }).then(function () {
                    return mustBeActual(schema);
                });
            });
        });
    });

    it('must keep the one unique index when the definition of the column changes', function () {
        return using(withIndexes, function (schema) {
            return dropTable(schema).then(function () {
                return schema.automigrate();
            });
        }).then(function () {
            return using(withDefault, function (schema) {
                return schema.autoupdate().then(function () {
                    return mustHaveOneIndexEach(schema);
                }).then(function () {
                    return mustBeActual(schema);
                }).then(function () {
                    return schema.autoupdate();
                }).then(function () {
                    return mustHaveOneIndexEach(schema);
                });
            });
        });
    });
});
