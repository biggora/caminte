/**
 * A scope declared on a model class
 *
 * `Model.scope(name, params)` and a call of it on the class, whichever way
 * the callback is given. The memory adapter stands in for a database.
 */
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

var should = require('should');
var caminte = require('../../');
var Schema = caminte.Schema;

describe('a scope on a model class', function () {
  'use strict';

  var User;

  before(function (done) {
    var schema = new Schema('memory');
    User = schema.define('User', { name: String, active: Boolean });
    User.scope('active', { where: { active: true } });
    User.create({ name: 'a', active: true }, function () {
      User.create({ name: 'b', active: false }, done);
    });
  });

  it('answers a call with a callback alone', function (done) {
    User.active(function (err, found) {
      should.not.exist(err);
      found.should.have.length(1);
      found[0].name.should.equal('a');
      done();
    });
  });

  it('answers a call with a refresh flag and a callback', function (done) {
    User.active(true, function (err, found) {
      should.not.exist(err);
      found.should.have.length(1);
      done();
    });
  });

  it('adds a condition of its own to the one of the scope', function (done) {
    User.active({ where: { name: 'a' } }, function (err, found) {
      should.not.exist(err);
      found.should.have.length(1);
      found[0].name.should.equal('a');
      done();
    });
  });

  it('adds a condition of its own to the one of the scope: nothing matches both', function (done) {
    // `b` is not active
    User.active({ where: { name: 'b' } }, function (err, found) {
      should.not.exist(err);
      found.should.have.length(0);
      done();
    });
  });

  it('reads the database again on every call', function (done) {
    User.create({ name: 'c', active: true }, function () {
      User.active(function (err, found) {
        should.not.exist(err);
        found.should.have.length(2);
        done();
      });
    });
  });
});
