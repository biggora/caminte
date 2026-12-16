/**
 * A model that brings its own `id` column: it declares `id` and names it a
 * primary key (#143). The column is created from the property, a record is
 * written with the id it brings, and `findById`, `save` and the rest work
 * with it.
 *
 * Created by Alex on 12/15/2026.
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
var crypto = require('crypto');
var caminte = require('../../');
var getDbConfig = require('./../lib/helper').getDbConfig;
var Schema = caminte.Schema;
var dbConf = getDbConfig(driver);
dbConf.host = process.env.DB_HOST || dbConf.host || '';

// only the adapters that own their tables create the column
var sqlDrivers = ['sqlite3', 'mysql', 'postgres'];
var describeSql = sqlDrivers.indexOf(dbConf.driver) !== -1 ? describe : describe.skip;

describeSql(driver + ' - a model with its own id column:', function () {
    'use strict';
    this.timeout(10000);

    var dbFile = path.join(process.cwd(), 'db', 'id-test.db');
    var uuid = '6f13eba0-3b6d-11e7-80d5-c59d28f4b039';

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

    // the model of #143: the id is a string, and it is the primary key
    function keyed(schema) {
        return schema.define('Keyed', {
            id: { type: schema.String, unique: true },
            username: { type: schema.String, limit: 25 }
        }, { primaryKeys: ['id'] });
    }

    // the same, with the email column a later version of the model has
    function keyedWithEmail(schema) {
        return schema.define('Keyed', {
            id: { type: schema.String, unique: true },
            username: { type: schema.String, limit: 25 },
            email: { type: schema.String, limit: 100 }
        }, { primaryKeys: ['id'] });
    }

    // a refusal to name what the database said
    function refused(promise, what) {
        return promise.then(function () {
            throw new Error('the database must refuse ' + what);
        }, function (err) {
            should(err).be.an.Error();
        });
    }

    after(function () {
        if (dbConf.driver === 'sqlite3') {
            try {
                fs.unlinkSync(dbFile);
            } catch (err) {
                // removed with the tests
            }
        }
    });

    it('must create its table, and keep the id a record brings', function () {
        return using(keyed, function (schema) {
            var User = schema.model('Keyed');
            return schema.automigrate().then(function () {
                return User.create({ id: uuid, username: 'ann' });
            }).then(function (created) {
                created.id.should.equal(uuid);
                (typeof created.id).should.equal('string');
                return User.findById(uuid);
            }).then(function (found) {
                should(found).not.be.null();
                found.id.should.equal(uuid);
                found.username.should.equal('ann');
                return User.exists(uuid);
            }).then(function (exists) {
                exists.should.be.true();
                return User.count();
            }).then(function (count) {
                count.should.equal(1);
                return User.all();
            }).then(function (rows) {
                rows.map(function (row) { return row.id; }).should.eql([uuid]);
                return User.exists('no-such-id');
            }).then(function (exists) {
                exists.should.be.false();
                return refused(User.create({ id: uuid, username: 'again' }), 'the same id twice');
            });
        });
    });

    it('must save, update and destroy by such an id', function () {
        return using(keyed, function (schema) {
            var User = schema.model('Keyed');
            return schema.automigrate().then(function () {
                return User.create({ id: uuid, username: 'ann' });
            }).then(function (found) {
                found.username = 'ann2';
                return found.save();
            }).then(function (saved) {
                saved.id.should.equal(uuid);
                return User.findById(uuid);
            }).then(function (found) {
                found.username.should.equal('ann2');
                return found.updateAttributes({ username: 'ann3' });
            }).then(function () {
                return User.findById(uuid);
            }).then(function (found) {
                found.username.should.equal('ann3');
                return User.destroyById(uuid);
            }).then(function () {
                return User.exists(uuid);
            }).then(function (exists) {
                exists.should.be.false();
                return schema.isActual();
            }).then(function (actual) {
                actual.should.be.true();
            });
        });
    });

    it('must refuse a record that brings no id', function () {
        return using(keyed, function (schema) {
            var User = schema.model('Keyed');
            return schema.automigrate().then(function () {
                return refused(User.create({ username: 'nobody' }), 'a record without an id');
            }).then(function () {
                return User.count();
            }).then(function (count) {
                count.should.equal(0);
            });
        });
    });

    it('must take the id from the default of the property', function () {
        function generated(schema) {
            return schema.define('Generated', {
                id: { type: schema.UUID, default: function () { return crypto.randomUUID(); } },
                username: { type: schema.String, limit: 25 }
            }, { primaryKeys: ['id'] });
        }
        return using(generated, function (schema) {
            var User = schema.model('Generated');
            var ids = [];
            return schema.automigrate().then(function () {
                return User.create({ username: 'first' });
            }).then(function (created) {
                ids.push(created.id);
                created.id.should.match(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
                return User.create({ username: 'second' });
            }).then(function (created) {
                ids.push(created.id);
                return User.find({ where: { id: { inq: ids } } });
            }).then(function (rows) {
                rows.should.have.lengthOf(2);
                rows.map(function (row) { return row.username; }).sort().should.eql(['first', 'second']);
                return User.findById(ids[0]);
            }).then(function (found) {
                found.username.should.equal('first');
            });
        });
    });

    it('must make an integer key itself for a declared integer `id`', function () {
        function numbered(schema) {
            return schema.define('Numbered', {
                id: { type: Number },
                username: { type: schema.String, limit: 25 }
            }, { primaryKeys: ['id'] });
        }
        return using(numbered, function (schema) {
            var User = schema.model('Numbered');
            var next;
            return schema.automigrate().then(function () {
                // the id a record brings is kept
                return User.create({ id: 41, username: 'given' });
            }).then(function (created) {
                created.id.should.equal(41);
                return User.create({ username: 'made' });
            }).then(function (created) {
                next = created.id;
                (typeof next).should.equal('number');
                next.should.not.equal(41);
                return User.find();
            }).then(function (rows) {
                rows.map(function (row) { return row.id; }).sort().should.eql([next, 41].sort());
                return User.findById(41);
            }).then(function (found) {
                found.username.should.equal('given');
            });
        });
    });

    it('must give instances their `id` when primaryKeys names an `id` it does not declare', function () {
        function named(schema) {
            return schema.define('Named', {
                username: { type: schema.String, limit: 25 }
            }, { primaryKeys: ['id'] });
        }
        return using(named, function (schema) {
            var User = schema.model('Named');
            return schema.automigrate().then(function () {
                return User.create({ username: 'one' });
            }).then(function (created) {
                (typeof created.id).should.equal('number');
                return User.findById(created.id);
            }).then(function (found) {
                should(found).not.be.null();
                found.id.should.be.a.Number();
                found.username = 'two';
                return found.save();
            }).then(function () {
                return User.count();
            }).then(function (count) {
                // the instance was updated, not created a second time
                count.should.equal(1);
            });
        });
    });

    it('must bring a later column to the table, and keep its ids', function () {
        return using(keyed, function (schema) {
            return schema.automigrate().then(function () {
                return schema.model('Keyed').create({ id: uuid, username: 'ann' });
            });
        }).then(function () {
            return using(keyedWithEmail, function (schema) {
                var User = schema.model('Keyed');
                return schema.isActual().then(function (actual) {
                    actual.should.be.false();
                    return schema.autoupdate();
                }).then(function () {
                    return schema.isActual();
                }).then(function (actual) {
                    actual.should.be.true();
                    return User.findById(uuid);
                }).then(function (found) {
                    found.id.should.equal(uuid);
                    found.username.should.equal('ann');
                    should(found.email).be.null();
                });
            });
        });
    });

    it('keeps the integer key for a declared `id` that is no primary key', function () {
        function loose(schema) {
            return schema.define('Loose', {
                id: { type: schema.String, limit: 36 },
                username: { type: schema.String, limit: 25 }
            });
        }
        return using(loose, function (schema) {
            var User = schema.model('Loose');
            return schema.automigrate().then(function () {
                schema.adapter.hasDeclaredId('Loose').should.be.false();
                return User.create({ username: 'one' });
            }).then(function (created) {
                created.id.should.be.a.Number();
            });
        });
    });
});
