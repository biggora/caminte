/**
 * Created by Alex on 12/18/2015.
 */
/*global
 describe, before, after, it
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

// only the adapters that own their tables can alter them
var sqlDrivers = ['sqlite3', 'mysql', 'postgres'];
var describeSql = sqlDrivers.indexOf(dbConf.driver) !== -1 ? describe : describe.skip;

// the model as an earlier version of an app defined it
function version1(schema) {
    return schema.define('MigrationItem', {
        name: { type: String, limit: 100, index: true },
        count: { type: Number, default: 0 },
        legacy: { type: String, limit: 10 }
    });
}

// the same model after a column was added, another one changed and one dropped
function version2(schema) {
    return schema.define('MigrationItem', {
        name: { type: String, limit: 100, index: true },
        count: { type: String, limit: 50 },
        extra: { type: Number, default: 7 }
    });
}

describeSql(driver + ' - schema migration:', function () {
    'use strict';
    this.timeout(10000);

    var dbFile = path.join(process.cwd(), 'db', 'migration-test.db');
    var first, second, ids;

    function open(version) {
        var settings = {};
        Object.keys(dbConf).forEach(function (key) {
            settings[key] = dbConf[key];
        });
        if (dbConf.driver === 'sqlite3') {
            settings.database = dbFile;
        }
        var schema = new Schema(dbConf.driver, settings);
        version(schema);
        if (schema.connected) {
            return Promise.resolve(schema);
        }
        return new Promise(function (resolve, reject) {
            schema.once('connected', function () { resolve(schema); });
            schema.once('connectionError', reject);
        });
    }

    before(function () {
        if (dbConf.driver === 'sqlite3') {
            try {
                fs.unlinkSync(dbFile);
            } catch (err) {
                // no database of an earlier run
            }
        }
        return open(version1).then(function (schema) {
            first = schema;
            // a table of an earlier run must not be mistaken for the earlier version
            return schema.automigrate();
        }).then(function () {
            var Item = first.model('MigrationItem');
            return Item.create({ name: 'one', count: 1, legacy: 'x' }).then(function (one) {
                return Item.create({ name: 'two', count: 2, legacy: 'y' }).then(function (two) {
                    ids = [one.id, two.id];
                });
            });
        }).then(function () {
            return first.disconnect();
        });
    });

    after(function () {
        var closing = second ? second.disconnect() : Promise.resolve();
        return closing.then(function () {
            if (dbConf.driver === 'sqlite3') {
                try {
                    fs.unlinkSync(dbFile);
                } catch (err) {
                    // removed with the database
                }
            }
        });
    });

    it('must report a changed model as not actual', function () {
        return open(version2).then(function (schema) {
            second = schema;
            return schema.isActual();
        }).then(function (actual) {
            actual.should.be.false();
        });
    });

    it('must keep the rows when the table is altered', function () {
        return second.autoupdate().then(function () {
            return second.model('MigrationItem').find();
        }).then(function (rows) {
            rows.should.have.lengthOf(2);
            rows.map(function (row) {
                return row.id;
            }).should.eql(ids);
            rows.map(function (row) {
                return row.name;
            }).sort().should.eql(['one', 'two']);
            rows.forEach(function (row) {
                // the default of the new column, as the database filled it in
                row.extra.should.equal(7);
                // the column that is gone from the model is not reported
                should(row).not.have.property('legacy');
            });
        });
    });

    it('must report an updated schema as actual', function () {
        return second.isActual().then(function (actual) {
            actual.should.be.true();
        });
    });
});
