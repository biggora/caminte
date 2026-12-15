/**
 * Calls made before the schema is connected
 *
 * Every one of them waits for the `connected` event of the schema. More
 * than ten at once used to make Node print a MaxListenersExceededWarning.
 */
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

var should = require('should');
var caminte = require('../../');
var Schema = caminte.Schema;

describe('calls that wait for the connection', function () {
  'use strict';

  it('more than ten of them raise no MaxListenersExceededWarning', function (done) {
    var warnings = [];
    function onWarning(warning) {
      warnings.push(warning);
    }
    process.on('warning', onWarning);

    var schema = new Schema('memory');
    var M = schema.define('M', { name: String });
    var calls = [];
    for (var i = 0; i < 15; i++) {
      calls.push(M.create({ name: 'n' + i }));
    }

    Promise.all(calls).then(function (created) {
      created.should.have.length(15);
      // Node emits a warning on the next tick after it was raised
      return new Promise(function (resolve) {
        setImmediate(resolve);
      });
    }).then(function () {
      process.removeListener('warning', onWarning);
      warnings.filter(function (warning) {
        return warning.name === 'MaxListenersExceededWarning';
      }).should.have.length(0);
      done();
    }).catch(done);
  });
});
