/**
 * Performance Benchmark Suite for CaminteJS Core ORM
 *
 * Measures CRUD operation performance using the memory adapter.
 * Uses process.hrtime.bigint() for nanosecond-precision timing.
 *
 * Run with: npm run test:bench
 */
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

var should = require('should');
var caminte = require('../../');
var Schema = caminte.Schema;

/**
 * Format nanoseconds into a human-readable string.
 * @param {BigInt} ns - Duration in nanoseconds
 * @returns {string} Formatted duration
 */
function formatDuration(ns) {
  var microseconds = Number(ns) / 1000;
  if (microseconds < 1000) {
    return microseconds.toFixed(2) + ' us';
  }
  var milliseconds = microseconds / 1000;
  if (milliseconds < 1000) {
    return milliseconds.toFixed(2) + ' ms';
  }
  var seconds = milliseconds / 1000;
  return seconds.toFixed(3) + ' s';
}

/**
 * Calculate operations per second.
 * @param {number} count - Number of operations
 * @param {BigInt} ns - Duration in nanoseconds
 * @returns {string} Formatted ops/sec
 */
function opsPerSec(count, ns) {
  var seconds = Number(ns) / 1e9;
  if (seconds === 0) {return 'Infinity';}
  return (count / seconds).toFixed(0);
}

/**
 * Log a benchmark result line.
 * @param {string} label - Description of the operation
 * @param {number} count - Number of operations
 * @param {BigInt} elapsed - Duration in nanoseconds
 */
function reportBenchmark(label, count, elapsed) {
  console.log(
    '      [BENCH] ' + label + ': ' +
    count + ' ops in ' + formatDuration(elapsed) +
    ' (' + opsPerSec(count, elapsed) + ' ops/sec)'
  );
}

describe('Performance Benchmarks', function () {
  'use strict';
  var schema, User;

  before(function (done) {
    schema = new Schema('memory');
    User = schema.define('User', {
      name: { type: String },
      email: { type: String },
      age: { type: Number, default: 0 },
      active: { type: Boolean, default: true }
    });
    schema.autoupdate(done);
  });

  afterEach(function (done) {
    User.destroyAll(function () {
      done();
    });
  });

  // =========================================================================
  // 1. Bulk Create Benchmarks
  // =========================================================================
  describe('Bulk Create', function () {

    it('should create 100 records', function (done) {
      var count = 100;
      var created = 0;
      var start = process.hrtime.bigint();

      for (var i = 0; i < count; i++) {
        User.create({
          name: 'User_' + i,
          email: 'user' + i + '@bench.test',
          age: 20 + (i % 50),
          active: i % 2 === 0
        }, function (err) {
          should.not.exist(err);
          created++;
          if (created === count) {
            var elapsed = process.hrtime.bigint() - start;
            reportBenchmark('Create 100 records', count, elapsed);

            User.count(function (err, total) {
              should.not.exist(err);
              total.should.equal(count);
              done();
            });
          }
        });
      }
    });

    it('should create 1000 records', function (done) {
      var count = 1000;
      var created = 0;
      var start = process.hrtime.bigint();

      for (var i = 0; i < count; i++) {
        User.create({
          name: 'User_' + i,
          email: 'user' + i + '@bench.test',
          age: 20 + (i % 50),
          active: i % 2 === 0
        }, function (err) {
          should.not.exist(err);
          created++;
          if (created === count) {
            var elapsed = process.hrtime.bigint() - start;
            reportBenchmark('Create 1000 records', count, elapsed);

            User.count(function (err, total) {
              should.not.exist(err);
              total.should.equal(count);
              done();
            });
          }
        });
      }
    });

    it('should create 100 records using promises', function (done) {
      var count = 100;
      var promises = [];
      var start = process.hrtime.bigint();

      for (var i = 0; i < count; i++) {
        promises.push(User.create({
          name: 'PromiseUser_' + i,
          email: 'promise' + i + '@bench.test',
          age: 20 + (i % 50),
          active: i % 2 === 0
        }));
      }

      Promise.all(promises).then(function (users) {
        var elapsed = process.hrtime.bigint() - start;
        reportBenchmark('Create 100 records (promises)', count, elapsed);
        users.length.should.equal(count);
        done();
      }).catch(done);
    });
  });

  // =========================================================================
  // 2. Find / FindAll Benchmarks
  // =========================================================================
  describe('Find Operations', function () {

    beforeEach(function (done) {
      var count = 500;
      var created = 0;
      for (var i = 0; i < count; i++) {
        User.create({
          name: 'FindUser_' + i,
          email: 'find' + i + '@bench.test',
          age: 18 + (i % 60),
          active: i % 3 !== 0
        }, function () {
          created++;
          if (created === count) {done();}
        });
      }
    });

    it('should findAll (500 records)', function (done) {
      var iterations = 10;
      var completed = 0;
      var start = process.hrtime.bigint();

      for (var i = 0; i < iterations; i++) {
        User.all(function (err, users) {
          should.not.exist(err);
          users.length.should.equal(500);
          completed++;
          if (completed === iterations) {
            var elapsed = process.hrtime.bigint() - start;
            reportBenchmark('findAll x' + iterations + ' (500 records each)', iterations, elapsed);
            done();
          }
        });
      }
    });

    it('should findAll with where filter', function (done) {
      var iterations = 10;
      var completed = 0;
      var start = process.hrtime.bigint();

      for (var i = 0; i < iterations; i++) {
        User.all({ where: { active: true } }, function (err, users) {
          should.not.exist(err);
          users.length.should.be.above(0);
          completed++;
          if (completed === iterations) {
            var elapsed = process.hrtime.bigint() - start;
            reportBenchmark('findAll with where x' + iterations, iterations, elapsed);
            done();
          }
        });
      }
    });

    it('should findById', function (done) {
      // First create a known record
      User.create({ name: 'TargetUser', email: 'target@bench.test', age: 30 }, function (err, target) {
        should.not.exist(err);
        var targetId = target.id;
        var iterations = 100;
        var completed = 0;
        var start = process.hrtime.bigint();

        for (var i = 0; i < iterations; i++) {
          User.findById(targetId, function (err, user) {
            should.not.exist(err);
            should.exist(user);
            completed++;
            if (completed === iterations) {
              var elapsed = process.hrtime.bigint() - start;
              reportBenchmark('findById x' + iterations, iterations, elapsed);
              done();
            }
          });
        }
      });
    });

    it('should findOne', function (done) {
      var iterations = 50;
      var completed = 0;
      var start = process.hrtime.bigint();

      for (var i = 0; i < iterations; i++) {
        User.findOne({ where: { name: 'FindUser_42' } }, function (err, user) {
          should.not.exist(err);
          completed++;
          if (completed === iterations) {
            var elapsed = process.hrtime.bigint() - start;
            reportBenchmark('findOne x' + iterations, iterations, elapsed);
            done();
          }
        });
      }
    });

    it('should count records', function (done) {
      var iterations = 50;
      var completed = 0;
      var start = process.hrtime.bigint();

      for (var i = 0; i < iterations; i++) {
        User.count(function (err, count) {
          should.not.exist(err);
          count.should.equal(500);
          completed++;
          if (completed === iterations) {
            var elapsed = process.hrtime.bigint() - start;
            reportBenchmark('count x' + iterations, iterations, elapsed);
            done();
          }
        });
      }
    });

    it('should count with where clause', function (done) {
      var iterations = 50;
      var completed = 0;
      var start = process.hrtime.bigint();

      for (var i = 0; i < iterations; i++) {
        User.count({ active: true }, function (err, count) {
          should.not.exist(err);
          count.should.be.above(0);
          completed++;
          if (completed === iterations) {
            var elapsed = process.hrtime.bigint() - start;
            reportBenchmark('count with where x' + iterations, iterations, elapsed);
            done();
          }
        });
      }
    });
  });

  // =========================================================================
  // 3. Update Benchmarks
  // =========================================================================
  describe('Update Operations', function () {

    var userIds = [];

    beforeEach(function (done) {
      userIds = [];
      var count = 200;
      var created = 0;
      for (var i = 0; i < count; i++) {
        User.create({
          name: 'UpdateUser_' + i,
          email: 'update' + i + '@bench.test',
          age: 20 + (i % 40),
          active: true
        }, function (err, user) {
          userIds.push(user.id);
          created++;
          if (created === count) {done();}
        });
      }
    });

    it('should updateAttributes on 100 records', function (done) {
      var count = 100;
      var completed = 0;
      var start = process.hrtime.bigint();

      for (var i = 0; i < count; i++) {
        (function (idx) {
          User.findById(userIds[idx], function (err, user) {
            should.not.exist(err);
            user.updateAttributes({ name: 'Updated_' + idx, age: 99 }, function (err) {
              should.not.exist(err);
              completed++;
              if (completed === count) {
                var elapsed = process.hrtime.bigint() - start;
                reportBenchmark('updateAttributes x' + count + ' (find + update)', count, elapsed);
                done();
              }
            });
          });
        })(i);
      }
    });

    it('should save updated records (100 records)', function (done) {
      var count = 100;
      var completed = 0;
      var start = process.hrtime.bigint();

      for (var i = 0; i < count; i++) {
        (function (idx) {
          User.findById(userIds[idx], function (err, user) {
            should.not.exist(err);
            user.name = 'Saved_' + idx;
            user.age = 50;
            user.save(function (err) {
              should.not.exist(err);
              completed++;
              if (completed === count) {
                var elapsed = process.hrtime.bigint() - start;
                reportBenchmark('save (update) x' + count + ' (find + save)', count, elapsed);
                done();
              }
            });
          });
        })(i);
      }
    });
  });

  // =========================================================================
  // 4. Destroy Benchmarks
  // =========================================================================
  describe('Destroy Operations', function () {

    it('should destroy 100 records individually', function (done) {
      var count = 100;
      var created = 0;
      var userIds = [];

      // First, create the records
      for (var i = 0; i < count; i++) {
        User.create({
          name: 'DestroyUser_' + i,
          email: 'destroy' + i + '@bench.test',
          age: 25
        }, function (err, user) {
          should.not.exist(err);
          userIds.push(user.id);
          created++;
          if (created === count) {
            // Now destroy them one by one
            var destroyed = 0;
            var start = process.hrtime.bigint();

            for (var j = 0; j < count; j++) {
              (function (idx) {
                User.findById(userIds[idx], function (err, user) {
                  should.not.exist(err);
                  user.destroy(function (err) {
                    should.not.exist(err);
                    destroyed++;
                    if (destroyed === count) {
                      var elapsed = process.hrtime.bigint() - start;
                      reportBenchmark('destroy x' + count + ' (find + destroy)', count, elapsed);

                      User.count(function (err, remaining) {
                        should.not.exist(err);
                        remaining.should.equal(0);
                        done();
                      });
                    }
                  });
                });
              })(j);
            }
          }
        });
      }
    });

    it('should destroyAll (500 records)', function (done) {
      var count = 500;
      var created = 0;

      for (var i = 0; i < count; i++) {
        User.create({
          name: 'BulkDestroy_' + i,
          email: 'bulkdestroy' + i + '@bench.test',
          age: 30
        }, function () {
          created++;
          if (created === count) {
            var start = process.hrtime.bigint();

            User.destroyAll(function (err) {
              should.not.exist(err);
              var elapsed = process.hrtime.bigint() - start;
              reportBenchmark('destroyAll (' + count + ' records)', 1, elapsed);

              User.count(function (err, remaining) {
                should.not.exist(err);
                remaining.should.equal(0);
                done();
              });
            });
          }
        });
      }
    });

    it('should destroyAll (1000 records)', function (done) {
      var count = 1000;
      var created = 0;

      for (var i = 0; i < count; i++) {
        User.create({
          name: 'BulkDestroy_' + i,
          email: 'bulkdestroy' + i + '@bench.test',
          age: 30
        }, function () {
          created++;
          if (created === count) {
            var start = process.hrtime.bigint();

            User.destroyAll(function (err) {
              should.not.exist(err);
              var elapsed = process.hrtime.bigint() - start;
              reportBenchmark('destroyAll (' + count + ' records)', 1, elapsed);

              User.count(function (err, remaining) {
                should.not.exist(err);
                remaining.should.equal(0);
                done();
              });
            });
          }
        });
      }
    });
  });

  // =========================================================================
  // 5. Query Builder Benchmarks
  // =========================================================================
  describe('Query Builder', function () {

    before(function (done) {
      var count = 500;
      var created = 0;
      for (var i = 0; i < count; i++) {
        User.create({
          name: 'QueryUser_' + i,
          email: 'query' + i + '@bench.test',
          age: 18 + (i % 60),
          active: i % 2 === 0
        }, function () {
          created++;
          if (created === count) {done();}
        });
      }
    });

    after(function (done) {
      User.destroyAll(function () {
        done();
      });
    });

    it('should chain .where().limit().order() and execute', function (done) {
      var iterations = 50;
      var completed = 0;
      var start = process.hrtime.bigint();

      for (var i = 0; i < iterations; i++) {
        User.find()
          .where('active', true)
          .limit(10)
          .order('age', 'DESC')
          .all(function (err, users) {
            should.not.exist(err);
            users.should.be.Array;
            completed++;
            if (completed === iterations) {
              var elapsed = process.hrtime.bigint() - start;
              reportBenchmark('Query chain (where+limit+order) x' + iterations, iterations, elapsed);
              done();
            }
          });
      }
    });

    it('should chain .where().skip().limit() and execute', function (done) {
      var iterations = 50;
      var completed = 0;
      var start = process.hrtime.bigint();

      for (var i = 0; i < iterations; i++) {
        User.find()
          .where('active', false)
          .skip(5)
          .limit(20)
          .all(function (err, users) {
            should.not.exist(err);
            users.should.be.Array;
            completed++;
            if (completed === iterations) {
              var elapsed = process.hrtime.bigint() - start;
              reportBenchmark('Query chain (where+skip+limit) x' + iterations, iterations, elapsed);
              done();
            }
          });
      }
    });

    it('should build complex query chains', function (done) {
      var iterations = 50;
      var completed = 0;
      var start = process.hrtime.bigint();

      for (var i = 0; i < iterations; i++) {
        User.find()
          .where('age').gt('age', 25)
          .where('active', true)
          .limit(15)
          .order('name', 'ASC')
          .all(function (err, users) {
            should.not.exist(err);
            users.should.be.Array;
            completed++;
            if (completed === iterations) {
              var elapsed = process.hrtime.bigint() - start;
              reportBenchmark('Complex query chain (where+gt+where+limit+order) x' + iterations, iterations, elapsed);
              done();
            }
          });
      }
    });

    it('should measure query builder instantiation overhead', function (done) {
      var iterations = 1000;
      var start = process.hrtime.bigint();

      for (var i = 0; i < iterations; i++) {
        User.find()
          .where('active', true)
          .where('age').gt('age', 20)
          .limit(10)
          .skip(5)
          .order('name', 'DESC');
      }

      var elapsed = process.hrtime.bigint() - start;
      reportBenchmark('Query chain build only (no exec) x' + iterations, iterations, elapsed);
      elapsed.should.be.a.BigInt;
      done();
    });
  });

  // =========================================================================
  // 6. Mixed Workload (CRUD cycle)
  // =========================================================================
  describe('Mixed CRUD Workload', function () {

    it('should complete a full CRUD cycle on 100 records', function (done) {
      var count = 100;
      var start = process.hrtime.bigint();
      var totalOps = 0;

      // Phase 1: Create
      var createPromises = [];
      for (var i = 0; i < count; i++) {
        createPromises.push(User.create({
          name: 'CRUDUser_' + i,
          email: 'crud' + i + '@bench.test',
          age: 20 + (i % 40),
          active: true
        }));
      }
      totalOps += count;

      Promise.all(createPromises).then(function (users) {
        // Phase 2: Read all
        return User.all().then(function (allUsers) {
          totalOps++;
          allUsers.length.should.equal(count);

          // Phase 3: Update half
          var updatePromises = [];
          for (var j = 0; j < Math.floor(count / 2); j++) {
            updatePromises.push(
              User.findById(users[j].id).then(function (user) {
                return new Promise(function (resolve, reject) {
                  user.updateAttributes({ name: 'Modified', active: false }, function (err, updated) {
                    if (err) {return reject(err);}
                    resolve(updated);
                  });
                });
              })
            );
          }
          totalOps += Math.floor(count / 2);

          return Promise.all(updatePromises);
        });
      }).then(function () {
        // Phase 4: Count
        return User.count().then(function (total) {
          totalOps++;
          total.should.equal(count);
        });
      }).then(function () {
        // Phase 5: Destroy all
        return new Promise(function (resolve, reject) {
          User.destroyAll(function (err) {
            if (err) {return reject(err);}
            totalOps++;
            resolve();
          });
        });
      }).then(function () {
        // Phase 6: Verify empty
        return User.count().then(function (total) {
          totalOps++;
          total.should.equal(0);
        });
      }).then(function () {
        var elapsed = process.hrtime.bigint() - start;
        reportBenchmark('Full CRUD cycle (' + count + ' records)', totalOps, elapsed);
        done();
      }).catch(done);
    });
  });

  // =========================================================================
  // Summary
  // =========================================================================
  after(function () {
    console.log('');
    console.log('      -----------------------------------------------');
    console.log('      Performance benchmark suite complete.');
    console.log('      Adapter: memory (in-process, no I/O)');
    console.log('      Timing: process.hrtime.bigint() (nanoseconds)');
    console.log('      -----------------------------------------------');
    console.log('');
  });
});
