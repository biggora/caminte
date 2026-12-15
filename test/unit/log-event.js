/**
 * What an adapter passes to the `log` function of the schema
 *
 * `schema.adapter.log(query, start)` is what `schema.log(sql, t)` and the
 * `log` event of the schema are made of. No database takes part: the
 * adapters get a stand-in driver.
 */
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

var should = require('should');
var SQLite3 = require('../../lib/adapters/sqlite3').SQLite3;
var PG = require('../../lib/adapters/postgres').PG;

describe('the log of a query', function () {
  'use strict';

  it('sqlite3: the statement, then the time it started', function () {
    var logged = [];
    var adapter = new SQLite3();
    adapter.log = function (query, start) {
      logged.push([query, start]);
    };
    adapter.client = {
      all: function (sql, cb) {
        cb(null, []);
      }
    };
    return adapter.query('SELECT 1').then(function () {
      logged.should.have.length(1);
      logged[0][0].should.equal('SELECT 1');
      logged[0][1].should.be.type('number');
    });
  });

  it('postgres: the statement, then the time it started', function () {
    var logged = [];
    var adapter = new PG();
    adapter.log = function (query, start) {
      logged.push([query, start]);
    };
    adapter.client = {
      query: function (sql, vals, cb) {
        cb(null, { rows: [] });
      }
    };
    return adapter.query('SELECT 1').then(function () {
      logged.should.have.length(1);
      logged[0][0].should.equal('SELECT 1');
      logged[0][1].should.be.type('number');
    });
  });
});
