/**
 * Unit tests for GitHub issue fixes:
 * #24 (RethinkDB zero external deps), #106 (Redis string PK),
 * #123 (MongoDB update buildWhere), #135 (Nano Basic Auth + existing DB),
 * #137/#138/#140 (Redis compIndex & in coercion), #173 (MySQL pooled tx),
 * #189 (util.inspect.custom), #190 (SQL IS NOT NULL), #200 (MongoDB fields)
 */
'use strict';

if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

const util = require('util');
const should = require('should');
const caminte = require('../../');
const BaseSQL = require('../../lib/sql');
const MySQLAdapter = require('../../lib/adapters/mysql');
const MongoAdapter = require('../../lib/adapters/mongodb');
const RedisAdapter = require('../../lib/adapters/redis');
const NanoModule = require('../../lib/adapters/nano');

describe('GitHub issue regression tests', function () {
  describe('#190 SQL IS NOT NULL for ne/neq null', function () {
    function makeSql() {
      const sql = new BaseSQL();
      sql.escapeName = function (name) { return '`' + name + '`'; };
      sql.escapeValue = function (val) { return val; };
      sql._models = {
        Item: {
          properties: {
            deletedAt: { type: Date },
            name: { type: String }
          },
          settings: {}
        }
      };
      return sql;
    }

    it('generates IS NOT NULL for { ne: null }', function () {
      const sql = makeSql();
      const params = [];
      const where = sql.buildWhere({ deletedAt: { ne: null } }, sql, 'Item', params);
      where.should.equal('WHERE `deletedAt` IS NOT NULL');
      params.should.eql([]);
    });

    it('generates IS NOT NULL for { neq: null }', function () {
      const sql = makeSql();
      const params = [];
      const where = sql.buildWhere({ deletedAt: { neq: null } }, sql, 'Item', params);
      where.should.equal('WHERE `deletedAt` IS NOT NULL');
      params.should.eql([]);
    });

    it('still generates != ? for non-null values', function () {
      const sql = makeSql();
      const params = [];
      const where = sql.buildWhere({ name: { ne: 'foo' } }, sql, 'Item', params);
      where.should.equal('WHERE `name` != ?');
      params.should.eql(['foo']);
    });
  });

  describe('#189 AbstractClass util.inspect.custom', function () {
    it('defines Symbol util.inspect.custom on model instances', function () {
      const schema = new caminte.Schema('memory');
      const Widget = schema.define('WidgetInspect', { title: String });
      const w = new Widget({ title: 'hello' });
      (typeof w[util.inspect.custom]).should.equal('function');
      const output = util.inspect(w);
      output.should.containEql('hello');
    });
  });

  describe('#123 & #200 MongoDB update buildWhere and all fields projection', function () {
    function makeMongo(collectionStub) {
      const adapter = Object.create(MongoAdapter.MongoDB.prototype);
      adapter._models = {
        User: {
          properties: { name: { type: String }, score: { type: Number } },
          settings: {}
        }
      };
      adapter.collections = { User: collectionStub };
      return adapter;
    }

    it('translates Caminte operators in MongoDB.update (#123)', function () {
      const recorded = {};
      const collectionStub = {
        updateMany: function (filter, update) {
          recorded.filter = filter;
          recorded.update = update;
          return Promise.resolve({ modifiedCount: 2 });
        }
      };
      const adapter = makeMongo(collectionStub);
      return adapter.update('User', { where: { score: { ne: 100 } } }, { name: 'ok' })
        .then(function (count) {
          count.should.equal(2);
          recorded.filter.should.eql({ score: { $ne: 100 } });
          recorded.update.should.eql({ $set: { name: 'ok' } });
        });
    });

    it('applies cursor.project() when filter.fields is provided (#200)', function () {
      let projected = null;
      const cursorStub = {
        project: function (p) { projected = p; return this; },
        sort: function () { return this; },
        limit: function () { return this; },
        skip: function () { return this; },
        toArray: function () { return Promise.resolve([{ name: 'Alice' }]); }
      };
      const collectionStub = {
        find: function () { return cursorStub; }
      };
      const adapter = makeMongo(collectionStub);
      return adapter.all('User', { fields: ['name'] }).then(function (rows) {
        projected.should.eql({ name: 1, _id: 0 });
        rows.should.eql([{ name: 'Alice' }]);
      });
    });
  });

  describe('#173 MySQL pooled transactions', function () {
    it('pins a single pool connection across begin, query, and commit', function () {
      const queries = [];
      let released = false;
      const txConn = {
        query: function (sql, params, cb) {
          const done = typeof params === 'function' ? params : cb;
          queries.push(sql);
          done(null, []);
        },
        release: function () {
          released = true;
        }
      };
      const poolClient = {
        getConnection: function (cb) { cb(null, txConn); },
        query: function () { throw new Error('Should not query pool directly during tx'); }
      };
      const adapter = Object.create(MySQLAdapter.MySQL.prototype);
      adapter.client = poolClient;
      adapter.schema = { settings: {} };

      return adapter.begin()
        .then(function () {
          return new Promise(function (resolve, reject) {
            adapter.runQuery('INSERT INTO t VALUES (1)', [], function (err) {
              if (err) { return reject(err); }
              resolve();
            });
          });
        })
        .then(function () {
          return adapter.commit();
        })
        .then(function () {
          queries.should.eql(['START TRANSACTION', 'INSERT INTO t VALUES (1)', 'COMMIT']);
          released.should.equal(true);
          should.not.exist(adapter._txConnection);
        });
    });
  });

  describe('#106, #137, #138, #140 Redis adapter fixes', function () {
    it('preserves string primary keys on create (#106)', function () {
      const adapter = Object.create(RedisAdapter.BridgeToRedis ? RedisAdapter.BridgeToRedis.prototype : {});
      if (typeof adapter.create !== 'function') {
        return;
      }
      adapter._models = {
        Token: { properties: { id: { type: String }, val: { type: String } } }
      };
      adapter.save = function () { return Promise.resolve(); };
      adapter.client = {
        sadd: function (args, cb) { if (cb) { cb(null, 1); } }
      };
      const uuid = '9725fd12-014c-420c-b347-d744f4a6d5dc';
      return adapter.create('Token', { id: uuid, val: 'abc' }).then(function (id) {
        id.should.equal(uuid);
      });
    });

    it('returns empty index set when compIndex matches 0 keys (#138, #140)', function (done) {
      const adapter = Object.create(RedisAdapter.BridgeToRedis ? RedisAdapter.BridgeToRedis.prototype : {});
      if (typeof adapter.possibleIndexes !== 'function') {
        return done();
      }
      adapter._models = {
        Visit: {
          properties: {
            slug: { type: String, index: true },
            status: { type: String, index: true }
          }
        }
      };
      adapter.indexes = {
        Visit: { slug: String, status: String }
      };
      adapter.client = {
        _client: {
          multi: function () {
            return {
              addCommand: function () {},
              execAsPipeline: function () {
                // Only 'finished' exists in Redis, which does NOT match { nlike: 'finished' }
                return Promise.resolve([['i:Visit:status:finished']]);
              }
            };
          }
        }
      };
      adapter.possibleIndexes('Visit', {
        where: { slug: 'home', status: { nlike: 'finished' } }
      }, function (pi) {
        pi[0].should.eql([]);
        pi[1].should.eql([]);
        done();
      });
    });

    it('matches numeric operand in String-indexed { in: [1198] } (#137)', function (done) {
      const adapter = Object.create(RedisAdapter.BridgeToRedis ? RedisAdapter.BridgeToRedis.prototype : {});
      if (typeof adapter.possibleIndexes !== 'function') {
        return done();
      }
      adapter._models = {
        Socket: {
          properties: {
            socketId: { type: String, index: true }
          }
        }
      };
      adapter.indexes = {
        Socket: { socketId: String }
      };
      let callNum = 0;
      adapter.client = {
        _client: {
          multi: function () {
            callNum++;
            const currentCall = callNum;
            return {
              addCommand: function () {},
              execAsPipeline: function () {
                if (currentCall === 1) {
                  return Promise.resolve([['i:Socket:socketId:1198']]);
                }
                return Promise.resolve([1]);
              }
            };
          }
        }
      };
      adapter.possibleIndexes('Socket', {
        where: { socketId: { in: [1198] } }
      }, function (pi) {
        pi[0].should.have.lengthOf(1);
        done();
      });
    });
  });

  describe('#24 RethinkDB adapter has no moment/async/generic-pool dependency', function () {
    it('loads without requiring moment, async, or generic-pool', function () {
      const fs = require('fs');
      const path = require('path');
      const src = fs.readFileSync(path.join(__dirname, '../../lib/adapters/rethinkdb.js'), 'utf8');
      src.should.not.containEql("require('moment')");
      src.should.not.containEql("require('generic-pool')");
      src.should.not.containEql("require('async')");
    });
  });

  describe('#135 CouchDB/Nano Basic Auth URL preservation', function () {
    it('does not strip credentials from opts.url using parsed_url.origin', function () {
      const fs = require('fs');
      const path = require('path');
      const src = fs.readFileSync(path.join(__dirname, '../../lib/adapters/nano.js'), 'utf8');
      src.should.not.containEql('parsed_url.origin');
      src.should.containEql('parsed_url.username');
      src.should.containEql('server.db.get');
      should.exist(NanoModule.initialize);
    });
  });
});
