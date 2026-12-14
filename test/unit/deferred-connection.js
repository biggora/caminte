/**
 * Deferred Connection Unit Test
 *
 * Model calls made before the adapter has finished connecting must be queued
 * and settled with the real result, and a failed connection must reject them
 * instead of hanging or throwing out of the adapter callback.
 */
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

var should = require('should');
var caminte = require('../../');
var Schema = caminte.Schema;

/**
 * Build a stub adapter whose `initialize` only reports back when the test
 * calls `state.connect()` or `state.fail(err)`.
 *
 * @returns {{adapter: Object, state: Object, calls: Array}}
 */
function deferredAdapter() {
  var state = { finish: null };
  var calls = [];
  var adapter = {
    name: 'stub',
    initialize: function (schema, callback) {
      // real adapters publish themselves the same way, before the connection is ready
      schema.adapter = adapter;
      state.finish = callback;
    },
    define: function () {},
    autoupdate: function (callback) {
      calls.push({ method: 'autoupdate' });
      process.nextTick(function () {
        callback(null);
      });
    },
    automigrate: function (callback) {
      calls.push({ method: 'automigrate' });
      process.nextTick(function () {
        callback(null);
      });
    },
    isActual: function (callback) {
      calls.push({ method: 'isActual' });
      process.nextTick(function () {
        callback(null, true);
      });
    },
    create: function (model, data, callback) {
      calls.push({ method: 'create', data: data });
      process.nextTick(function () {
        callback(null, 42);
      });
    },
    findById: function (model, id, callback) {
      calls.push({ method: 'findById', id: id });
      process.nextTick(function () {
        callback(null, { id: id, name: 'from-' + id });
      });
    },
    all: function (model, filter, callback) {
      calls.push({ method: 'all', filter: filter });
      process.nextTick(function () {
        callback(null, [{ id: 1, name: 'one' }]);
      });
    },
    count: function (model, callback) {
      process.nextTick(function () {
        callback(null, 7);
      });
    },
    destroyAll: function (model, callback) {
      process.nextTick(callback);
    },
    save: function (model, id, data, callback) {
      process.nextTick(callback);
    },
    updateAttributes: function (model, id, data, callback) {
      process.nextTick(callback);
    },
    destroy: function (model, id, callback) {
      process.nextTick(callback);
    }
  };
  state.connect = function () {
    state.finish();
  };
  state.fail = function (err) {
    state.finish(err);
  };
  return { adapter: adapter, state: state, calls: calls };
}

describe('calls made before the schema is connected', function () {
  'use strict';
  var harness, schema, User;

  beforeEach(function () {
    harness = deferredAdapter();
    schema = new Schema(harness.adapter);
    User = schema.define('User', { name: { type: String } });
    schema.connected.should.be.false();
  });

  it('should resolve create() with the created instance, not null', function (done) {
    var promise = User.create({ name: 'Alice' });
    promise.then(function (user) {
      should.exist(user);
      user.should.be.instanceof(User);
      user.id.should.equal(42);
      user.name.should.equal('Alice');
      done();
    }).catch(done);
    harness.calls.should.have.length(0);
    harness.state.connect();
  });

  it('should not run anything on the adapter before the connection', function (done) {
    User.findById(5, function (err, user) {
      should.not.exist(err);
      user.name.should.equal('from-5');
      harness.calls.map(function (c) { return c.method; }).should.eql(['findById']);
      done();
    });
    harness.state.connect();
  });

  it('should keep the order of queued calls', function (done) {
    var results = [];
    User.findById(1, function (err, user) { results.push(user.name); })
      .then(function () {
        return User.findById(2);
      })
      .then(function (user) {
        results.push(user.name);
        results.should.eql(['from-1', 'from-2']);
        done();
      }).catch(done);
    harness.state.connect();
  });

  it('should deliver the result to a callback given before the connection', function (done) {
    User.create({ name: 'Bob' }, function (err, user) {
      should.not.exist(err);
      should.exist(user);
      user.id.should.equal(42);
      done();
    });
    harness.state.connect();
  });

  it('should queue instance methods (save, destroy) as well', function (done) {
    var user = new User({ name: 'Carol' });
    user.save(function (err) {
      should.not.exist(err);
      should.exist(user.id);
      user.destroy(function (err) {
        should.not.exist(err);
        done();
      });
    });
    harness.state.connect();
  });

  it('should reject queued calls when the connection fails', function (done) {
    var failure = new Error('connection refused');
    var rejection;
    User.create({ name: 'Dan' }).then(function () {
      done(new Error('expected the call to be rejected'));
    }, function (err) {
      rejection = err;
    }).then(function () {
      rejection.should.equal(failure);
      harness.calls.should.have.length(0);
      done();
    }).catch(done);
    harness.state.fail(failure);
  });

  it('should pass a connection failure to a queued callback', function (done) {
    var failure = new Error('connection refused');
    User.count(function (err) {
      err.should.equal(failure);
      done();
    });
    harness.state.fail(failure);
  });

  it('should emit error to listeners and not throw without them', function (done) {
    var failure = new Error('connection refused');
    var received = null;
    schema.on('error', function (err) {
      received = err;
    });
    User.count(function (err) {
      err.should.equal(failure);
      // the 'error' event follows in the same tick, after the queued calls
      setImmediate(function () {
        received.should.equal(failure);
        done();
      });
    });
    harness.state.fail(failure);
  });

  it('should not crash when the connection fails and nobody listens for error', function (done) {
    var failures = 0;
    var originalError = console.error;
    function onUncaught() { failures++; }
    // the failure is logged (sanitized) instead of being thrown; keep the test output clean
    console.error = function () {};
    process.once('uncaughtException', onUncaught);
    harness.state.fail(new Error('password: secret connection refused'));
    setImmediate(function () {
      console.error = originalError;
      process.removeListener('uncaughtException', onUncaught);
      failures.should.equal(0);
      schema.connectError.message.should.equal('password: secret connection refused');
      done();
    });
  });

  it('should reject calls made after a failed connection with the same error', function (done) {
    var failure = new Error('connection refused');
    schema.on('error', function () {});
    harness.state.fail(failure);
    User.findById(1).then(function () {
      done(new Error('expected rejection'));
    }, function (err) {
      err.should.equal(failure);
      done();
    }).catch(done);
  });

  it('should throw at construction when the adapter fails synchronously', function () {
    var adapter = {
      name: 'stub-sync',
      initialize: function (schema, callback) {
        callback(new Error('driver is not installed'));
      },
      define: function () {}
    };
    (function () {
      new Schema(adapter);  
    }).should.throw('driver is not installed');
  });
});

describe('instance data handling', function () {
  'use strict';
  var schema, User;

  before(function (done) {
    schema = new Schema('memory');
    User = schema.define('PlainUser', { name: { type: String }, age: { type: Number } });
    schema.autoupdate(done);
  });

  it('should copy non-schema own properties in toObject()/toJSON()', function (done) {
    User.create({ name: 'Eve' }, function (err, user) {
      should.not.exist(err);
      user.extra = 'kept';
      var plain = user.toObject();
      plain.name.should.equal('Eve');
      plain.extra.should.equal('kept');
      user.toJSON().extra.should.equal('kept');
      // onlySchema keeps the schema properties alone
      user.toObject(true).should.not.have.ownProperty('extra');
      done();
    });
  });

  it('should create a ValidationError without details', function () {
    var err = new caminte.errors.ValidationError('boom');
    err.should.be.instanceof(caminte.errors.CaminteError);
    err.should.be.instanceof(Error);
    err.code.should.equal('VALIDATION_ERROR');
    err.details.should.eql({});
    should(err.field).equal(null);
  });

  it('should expose error classes and codes the adapters actually throw', function () {
    Object.keys(caminte.errors).should.eql([
      'CaminteError', 'ValidationError', 'ConnectionError', 'QueryError',
      'AdapterError', 'NotFoundError', 'DuplicateKeyError'
    ]);
    caminte.errorCodes.NOT_FOUND.should.equal('NOT_FOUND');
    caminte.errorCodes.DUPLICATE_KEY.should.equal('DUPLICATE_KEY');
  });
});

describe('utils.extend / helpers.merge', function () {
  'use strict';
  var utils = require('../../lib/utils');

  it('should copy own enumerable properties', function () {
    utils.extend({ a: 1 }, { b: 2 }).should.eql({ a: 1, b: 2 });
    utils.extend(null, { b: 2 }).should.eql({ b: 2 });
    utils.extend({ a: 1 }, null).should.eql({ a: 1 });
  });

  it('should not copy inherited properties', function () {
    var source = Object.create({ inherited: 'x' });
    source.own = 'y';
    utils.extend({}, source).should.eql({ own: 'y' });
  });

  it('should refuse prototype-changing keys of a JSON payload', function () {
    var payload = JSON.parse('{"__proto__": {"polluted": true}, "ok": 1}');
    var target = {};
    var merged = utils.helpers.merge(target, payload);
    merged.should.eql({ ok: 1 });
    target.should.eql({ ok: 1 });
    should(({}).polluted).equal(undefined);
    Object.getPrototypeOf(target).should.equal(Object.prototype);
  });

  it('should refuse constructor and prototype keys', function () {
    utils.extend({}, JSON.parse('{"constructor": "x", "prototype": "y"}')).should.eql({});
  });
});

/**
 * automigrate, autoupdate and isActual of the schema go to the adapter
 * directly: called before the connection is ready they used to fail
 * inside the adapter, and the error was easy to overlook.
 */
describe('schema methods made before the schema is connected', function () {
  'use strict';
  var harness, schema;

  beforeEach(function () {
    harness = deferredAdapter();
    schema = new Schema(harness.adapter);
    schema.define('User', { name: { type: String } });
  });

  it('should run autoupdate on the adapter only once connected', function (done) {
    schema.autoupdate(function (err) {
      should.not.exist(err);
      harness.calls.map(function (c) { return c.method; }).should.eql(['autoupdate']);
      done();
    });
    harness.calls.should.have.length(0);
    harness.state.connect();
  });

  it('should resolve the promise of autoupdate after the connection', function (done) {
    var settled = false;
    schema.autoupdate().then(function () {
      settled = true;
      schema.connected.should.be.true();
      done();
    }).catch(done);
    setImmediate(function () {
      settled.should.be.false();
      harness.state.connect();
    });
  });

  it('should report the error of a failed connection from autoupdate', function (done) {
    var failure = new Error('connection refused');
    schema.autoupdate(function (err) {
      err.should.equal(failure);
      harness.calls.should.have.length(0);
      done();
    });
    harness.state.fail(failure);
  });

  it('should refuse autoupdate of a schema whose connection failed before', function (done) {
    var failure = new Error('connection refused');
    harness.state.fail(failure);
    schema.autoupdate(function (err) {
      err.should.equal(failure);
      harness.calls.should.have.length(0);
      done();
    });
  });

  it('should wait for the connection in automigrate and isActual as well', function (done) {
    var results = [];
    schema.automigrate(function (err) {
      should.not.exist(err);
      results.push('automigrate');
      schema.isActual(function (err, actual) {
        should.not.exist(err);
        actual.should.be.true();
        results.push('isActual');
        results.should.eql(['automigrate', 'isActual']);
        harness.calls.map(function (c) { return c.method; }).should.eql(['automigrate', 'isActual']);
        done();
      });
    });
    harness.calls.should.have.length(0);
    harness.state.connect();
  });
});
