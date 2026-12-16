#!/usr/bin/env node
'use strict';

/**
 * Waits until the servers of an integration leg answer real requests.
 *
 * `docker compose up --wait` reports a container healthy as soon as one
 * healthcheck probe passes, and a server may still be starting then: the
 * Firebird, MySQL and MariaDB images kill and start their server again
 * after they set up their data, Couchbase restarts its services while a
 * new bucket comes up. The suites that start too early lose connections,
 * and node-firebird never calls back for a connection that the server
 * accepted but did not answer.
 *
 * Every server is asked with the protocol its adapter uses, until it
 * answered several times in a row.
 *
 * Usage: CAMINTE_DOCKER=1 node docker/wait-ready.js firebird couchbase
 */

const config = require('../test/lib/database');
const profiles = require('../test/lib/adapter-profiles');
const registry = require('../lib/adapter-registry.json');

// a connection that the server accepted but does not answer
const ATTEMPT_TIMEOUT = 10000;
// between two attempts: long enough for a server that is being restarted
// to go down and come back in between
const PAUSE = 2000;
// successful attempts in a row that mean the server is up to stay
const STREAK = 3;
// for all the attempts to one server
const DEADLINE = 120000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function basicAuth(username, password) {
  return 'Basic ' + Buffer.from(username + ':' + password, 'utf8').toString('base64');
}

function request(base, authorization, method, path, body, form) {
  const headers = { authorization: authorization };
  if (form) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
  } else {
    headers['content-type'] = 'application/json';
  }
  return fetch(base + path, {
    method: method,
    headers: headers,
    body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(ATTEMPT_TIMEOUT),
  }).then(function (response) {
    if (!response.ok) {
      throw new Error(method + ' ' + path + ' answered ' + response.status);
    }
    return response.json();
  });
}

// a statement to the Couchbase query service, which reports its errors in
// a successful answer
function run(query, authorization, statement) {
  return request(query, authorization, 'POST', '', 'statement=' + encodeURIComponent(statement), true).then(function (answer) {
    if (answer.status !== 'success') {
      const error = answer.errors && answer.errors[0];
      throw new Error(error ? error.msg : 'the query did not succeed');
    }
    return answer;
  });
}

// a statement on a connection of its own, with the driver of the adapter
function statement(module) {
  return function (conf) {
    const driver = require(module);
    const options = {
      host: conf.host,
      port: Number(conf.port),
      user: conf.username,
      password: conf.password,
      database: conf.database,
    };
    return new Promise(function (resolve, reject) {
      const client = typeof driver.createConnection === 'function' ? driver.createConnection(options) : new driver.Client(options);
      // a failure of the connection after it answered is not the answer
      client.on('error', function () {});
      client.connect(function (err) {
        if (err) {
          return reject(err);
        }
        client.query('SELECT 1', function (err) {
          client.end();
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        });
      });
    });
  };
}

const probes = {
  // the MySQL and MariaDB images start their server twice as well, and the
  // first one does not listen on the network
  mysql: statement(registry.mysql.driver),
  postgres: statement(registry.postgres.driver),

  // a statement on a connection of its own: every schema of the suites
  // attaches to the server separately
  firebird(conf) {
    const fb = require(registry.firebird.driver);
    return new Promise(function (resolve, reject) {
      const options = {
        host: conf.host,
        port: conf.port,
        database: conf.database,
        user: conf.username,
        password: conf.password,
      };
      fb.attachOrCreate(options, function (err, db) {
        if (err) {
          reject(err);
          return;
        }
        db.query('SELECT 1 FROM RDB$DATABASE', [], function (err) {
          db.detach();
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        });
      });
    });
  },

  // a document is written and read back in a database of its own
  async nano(conf) {
    const base = 'http://' + conf.host + ':' + conf.port;
    const authorization = basicAuth(conf.username, conf.password);
    const database = '/caminte-ready';
    await request(base, authorization, 'PUT', database);
    try {
      await request(base, authorization, 'PUT', database + '/probe', { ok: true });
      const document = await request(base, authorization, 'GET', database + '/probe');
      if (!document.ok) {
        throw new Error('the document was not read back');
      }
    } finally {
      await request(base, authorization, 'DELETE', database);
    }
  },

  // the bucket over the REST API and a query that needs its primary index:
  // the query and index services come up after the bucket, and the suites
  // wait for them
  async couchbase(conf) {
    const authorization = basicAuth(conf.username, conf.password);
    const rest = 'http://' + conf.host + ':' + conf.port;
    const query = 'http://' + conf.host + ':' + (process.env.COUCHBASE_QUERY_PORT || '8093') + '/query/service';
    const bucket = await request(rest, authorization, 'GET', '/pools/default/buckets/' + conf.database);
    const node = bucket.nodes && bucket.nodes[0];
    if (!node || node.status !== 'healthy') {
      throw new Error('the bucket ' + conf.database + ' is ' + (node ? node.status : 'unknown'));
    }
    await run(query, authorization, 'CREATE PRIMARY INDEX IF NOT EXISTS ON `' + conf.database + '`');
    await run(query, authorization, 'SELECT RAW META().id FROM `' + conf.database + '` LIMIT 1');
  },
};

async function wait(name, adapter) {
  const conf = config[name];
  const address = name + ' at ' + conf.host + ':' + conf.port;
  const started = Date.now();
  let streak = 0;
  let lastError = null;
  for (;;) {
    if (Date.now() - started > DEADLINE) {
      throw new Error(address + ' is not ready: ' + (lastError ? lastError.message : 'no answer'));
    }
    try {
      const timeout = sleep(ATTEMPT_TIMEOUT).then(function () {
        throw new Error('no answer within ' + ATTEMPT_TIMEOUT + ' ms');
      });
      await Promise.race([probes[adapter](conf), timeout]);
      streak += 1;
      if (streak >= STREAK) {
        console.log(address + ' answered ' + STREAK + ' times in a row (' + ((Date.now() - started) / 1000).toFixed(1) + 's)');
        return;
      }
    } catch (err) {
      streak = 0;
      lastError = err;
      console.error(address + ': ' + err.message + ', trying again');
    }
    await sleep(PAUSE);
  }
}

async function main() {
  for (const name of process.argv.slice(2)) {
    const profile = profiles.resolve(name);
    const adapter = profiles.profiles[profile].adapter;
    if (probes[adapter]) {
      await wait(profile, adapter);
    }
  }
}

main().then(
  function () {
    process.exit(0);
  },
  function (err) {
    console.error(err.message);
    process.exit(1);
  }
);
