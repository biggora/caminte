# CaminteJS Database Adapter Guide

CaminteJS reaches each database through an adapter with one common API.
This guide covers how to connect to each of them, and what is specific to
it. The options are listed in [configuration.md](./configuration.md).

## Adapter names and driver packages

Pass the adapter name to `new Schema(name, settings)` and install its npm
driver separately. PostgreSQL accepts `postgres` and `postgresql`, with the
`pg` driver. ArangoDB accepts `arango` and `arangodb`, with `arangojs`.
Names and aliases are case-insensitive; `schema.name` holds the canonical
name after normalization. Existing aliases such as `sqlite`, `mongo` and
`couchdb` continue to work.

The [static adapter registry](../lib/adapter-registry.json) is the source for
canonical names, all aliases and npm driver packages. It is included in the
npm archive and can be read without loading drivers or opening connections:

```javascript
const registry = require('caminte/lib/adapter-registry.json');
console.log(registry.postgres.driver); // pg
console.log(registry.postgres.capabilities.rawQuery); // true
```

Each key is a built-in adapter name. `aliases` lists accepted alternatives;
`driver` is the npm driver package, or `null` when no npm database driver is
needed (`memory` and the browser-only `http` adapter). `capabilities` describes
the adapter's Caminte operations; its fields are explained below. The JSON is
descriptive metadata: it does not change dispatch or enforce permissions.

Adapter objects, absolute file paths and external `caminte-<name>` packages
remain supported. Absolute paths preserve their case, including on Windows.
For unknown names, the loader lists built-in adapters rather than suggesting
an installation command derived from a typo. An absent driver reports its
actual npm package; failures inside installed packages retain the original
error. See [the error guide](./ERROR-HANDLING.md#adapter-loading-errors).

The CLI packages have their own accepted inputs; use their README rather
than assuming all names are interchangeable. Driver versions in the core's
development dependencies describe its test environment, not a guarantee of
compatibility with every version of that driver.

## Table of Contents

- [Adapter names and driver packages](#adapter-names-and-driver-packages)
- [What every adapter has](#what-every-adapter-has)
- [Memory (Testing)](#memory)
- [MySQL / MariaDB](#mysql--mariadb)
- [PostgreSQL](#postgresql)
- [SQLite3](#sqlite3)
- [MongoDB](#mongodb)
- [Redis](#redis)
- [Neo4j](#neo4j)
- [RethinkDB](#rethinkdb)
- [CouchDB (Nano)](#couchdb-nano)
- [Cassandra](#cassandra)
- [ArangoDB](#arangodb)
- [Firebird](#firebird)
- [Mongoose](#mongoose)
- [TingoDB](#tingodb)
- [Couchbase](#couchbase)
- [Riak](#riak)
- [HTTP](#http)
- [Common Patterns](#common-patterns)

---

## What every adapter has

Models share validation, hooks and the callback/Promise API, but not every
adapter implements every operation or condition. The table below is generated
from the registry. It describes current adapter behavior, including inherited
methods, rather than everything the underlying database or driver can do:

<!-- adapter-capabilities:start -->
| Adapter | Runtime | `autoupdate()` | `automigrate()` | `isActual()` check | Transactions | Raw `Model.query()` |
|---|---|---|---|---|---|---|
| `memory` | node | `noop` | `noop` | no | no | no |
| `mysql` | node | `tables` | `drop-and-recreate-tables` | yes | yes | yes |
| `postgres` | node | `tables` | `drop-and-recreate-tables` | yes | no | yes |
| `sqlite3` | node | `tables` | `drop-and-recreate-tables` | yes | no | yes |
| `firebird` | node | `tables` | `drop-and-recreate-tables` | no | no | yes |
| `mongodb` | node | `noop` | `noop` | no | no | no |
| `mongoose` | node | `noop` | `noop` | no | no | no |
| `redis` | node | `noop` | `noop` | no | no | no |
| `nano` | node | `design-documents` | `noop` | no | no | no |
| `couchbase` | node | `primary-index` | `delete-all-documents` | no | no | no |
| `rethinkdb` | node | `tables-and-indexes` | `autoupdate` | yes | no | no |
| `neo4j` | node | `constraints` | `noop` | no | no | no |
| `arango` | node | `collections-and-indexes` | `drop-and-recreate-collections` | no | no | no |
| `cassandra` | node | `tables` | `drop-and-recreate-tables` | yes | no | yes |
| `tingodb` | node | `directory-check` | `noop` | no | no | no |
| `riak` | node | `noop` | `noop` | no | no | no |
| `http` | browser | `noop` | `noop` | no | no | no |
<!-- adapter-capabilities:end -->

`runtime` names the adapter's intended environment. `http` requires browser
globals such as jQuery's `$`; it is not a Node database backend. This field
does not promise a browser build of the ORM or its drivers.

`transactions` describes the complete `Schema.begin/commit/rollback` API.
For example, PostgreSQL and Redis drivers have their own transaction features,
but their Caminte adapters do not expose this API. `rawQuery` refers only to
`Model.query()`, not to internal driver requests.

`autoupdate` describes the work requested by `Schema.autoupdate()`:

- `noop`: no adapter method; the Schema call succeeds without migration work.
- `directory-check`: TingoDB checks that its directory exists; it creates no indexes here.
- `tables`: creates missing tables or changes columns; index handling varies by adapter.
- `tables-and-indexes`: RethinkDB creates missing tables and ensures indexes.
- `collections-and-indexes`: ArangoDB creates collections and requests indexes.
- `constraints`: Neo4j requests a uniqueness constraint on `_id` per model.
- `design-documents`: Nano writes each model's CouchDB design document.
- `primary-index`: Couchbase requests its bucket's primary index.

`automigrate` describes the work requested by `Schema.automigrate()`:

- `noop`: no adapter method; the Schema call succeeds without migration work.
- `drop-and-recreate-tables`: deletes the model tables and recreates them,
  including Cassandra's inherited SQL implementation and Firebird's `RECREATE TABLE`.
- `drop-and-recreate-collections`: ArangoDB deletes and recreates model collections.
- `delete-all-documents`: Couchbase deletes every document in the bucket,
  including documents outside the declared models, then requests the primary index.
- `autoupdate`: RethinkDB delegates to its update operation, without dropping tables.

`isActual: true` means the adapter checks for schema changes. `false` means
there is no adapter check: the connected Schema fallback resolves to `true`,
which is not proof that the database matches the models.

These are descriptions of operations, not data-preservation or error-reporting
guarantees. Even `autoupdate()` can change or drop columns. Some adapters catch
index/constraint errors; read their notes and use dedicated migration databases.
MongoDB, Mongoose and TingoDB declare or create indexes while defining models,
separately from `Schema.autoupdate()`.

`Model.update(filter, data)` exists on every adapter but http and
riak. `Model.ensureIndex(fields, params)` on mysql, sqlite3, mongodb,
arango, cassandra, neo4j, rethinkdb and tingodb.

A driver that is not installed makes `new Schema(name, settings)` throw
before anything else happens.

---

## Memory

Keeps the records in the process. It is made for tests: the data is gone
when the process ends.

**Installation:** Built-in, no additional packages needed.

```javascript
const schema = new Schema('memory');
```

**Features:**
- No configuration
- The same conditions, `or`, `limit`, `skip` and `order` as the SQL adapters
- No connection to wait for

**Notes:**
- Nothing is stored: `autoupdate()` and `automigrate()` do nothing
- The raw `Model.query()` is not there; it answers with an `AdapterError`

---

## MySQL / MariaDB

The adapter of MySQL and of MariaDB, on the `mysql2` driver. It is the
only one with transactions.

**Installation:**
```bash
npm install mysql2
```

**Configuration:**
```javascript
const schema = new Schema('mysql', {
  host: '127.0.0.1',
  port: 3306,
  username: 'root',
  password: '',
  database: 'myapp',
  pool: true,              // a pool of connections
  connectionLimit: 10
});
```

**Features:**
- Values are bound parameters
- A pool of connections (`pool`, `connectionLimit`, `queueLimit`, `waitForConnections`) or one connection
- The database is created when it is missing
- `automigrate()` and `autoupdate()`; `isActual()` says whether the tables match the models
- Indexes: `index` and `unique` on a property, `indexes` in the settings of a model, `Model.ensureIndex()`
- Transactions: `schema.begin()`, `schema.commit()`, `schema.rollback()`
- A raw statement: `Model.query(sql)`

**Notes:**
- The settings of the driver itself (`charset`, `timezone`, ...) are not
  read by the adapter; it passes `host`, `port`, `user`, `password` and
  `debug` to `mysql2`.
- `autoReconnect` (off by default) sends a `SELECT 1+1` every
  `acquireTimeout` milliseconds (10000). A connection the server lost is
  reopened with or without it.
- A unique property is one named `UNIQUE` index. A table that caminte
  0.4.1 left, with the column declared `UNIQUE` as well, is left alone.
- A `Blob` property is a `BLOB` column: 65535 bytes at the most.

MariaDB uses the same adapter: `new Schema('mariadb', settings)`.

---

## PostgreSQL

**Installation:**
```bash
npm install pg
```

**Configuration:**
```javascript
const schema = new Schema('postgres', {
  host: '127.0.0.1',
  port: 5432,
  username: 'postgres',    // needed to create a missing database
  password: '',
  database: 'myapp',
  ssl: false
});
```

**Connection string:**
```javascript
const schema = new Schema('postgres', {
  url: 'postgres://user:pass@host:5432/dbname'
});
```

**Features:**
- Values are bound parameters (`$1`, `$2`, ...)
- The database is created when it is missing
- `automigrate()` and `autoupdate()`; `isActual()`
- A `JSON` property is a `json` column; a `Blob` property is `bytea`
- A raw statement: `Model.query(sql)`

**Notes:**
- One `pg.Client` serves the whole schema; there is no connection pool.
- A missing database is created only when the schema has a valid
  `username`; without one the adapter connects as the user of the
  operating system, and the database has to exist.
- The `id` caminte makes is a `SERIAL` column.
- `autoupdate()` changes a text column of caminte 0.4.1 into the `bytea`
  column of a `Blob` property, and keeps the rows: each value becomes the
  bytes in UTF-8 of what it held.

---

## SQLite3

A file, or memory. It needs no server.

**Installation:**
```bash
npm install sqlite3
```

**Configuration:**
```javascript
const schema = new Schema('sqlite3', {
  database: './data/myapp.sqlite'
});
```

**In-memory database:**
```javascript
const schema = new Schema('sqlite3', {
  database: ':memory:'
});
const User = schema.define('User', { name: String });   // right after the schema
```

**Features:**
- Values are bound parameters
- `automigrate()` and `autoupdate()`; `isActual()`
- Indexes as on MySQL
- A raw statement: `Model.query(sql)`

**Notes:**
- With `':memory:'` the adapter creates the tables when it connects, so
  the models have to be defined right after the schema.
- One connection serves the whole schema.
- A unique property is one named unique index, as on MySQL and MariaDB.
  A table that has two of them is left alone.
- A `Blob` property keeps the value as it is given: a string is stored as
  text and comes back as a string, a Buffer as bytes.
- When `autoupdate()` has to rebuild a table (a column changed its type
  or its default, or one was dropped), the rebuilt table gets its indexes
  at once.

---

## MongoDB

The official MongoDB driver.

**Installation:**
```bash
npm install mongodb
```

**Configuration:**
```javascript
const schema = new Schema('mongodb', {
  host: '127.0.0.1',
  port: 27017,
  database: 'myapp'
});
```

**Connection string:**
```javascript
const schema = new Schema('mongodb', {
  url: 'mongodb://localhost:27017/myapp'
});
```

**With authentication:**
```javascript
const schema = new Schema('mongodb', {
  host: '127.0.0.1',
  port: 27017,
  database: 'myapp',
  username: 'admin',
  password: 'secret'
});
```

**Features:**
- `ObjectId` ids; the class is `schema.ObjectId`
- An index for every property with `index` or `unique`, made when the model is defined; `Model.ensureIndex(fields, params)` hands `params` to the driver's `createIndex` (a `expireAfterSeconds` makes a TTL index)
- `or` conditions and regular expressions

**Notes:**
- A model is the collection of its own name, or the one its settings name
  (`collection`). The name is not changed: `User` is the collection `User`.
- There are no tables to bring up to date: `autoupdate()` does nothing.

`mongo` is another name of the adapter.

---

## Redis

Stores a record as a hash, and the ids of a model in a set.

**Installation:**
```bash
npm install redis
```

**Configuration:**
```javascript
const schema = new Schema('redis', {
  host: '127.0.0.1',
  port: 6379,
  password: '',
  database: 0              // Redis DB index
});
```

**Features:**
- Fast reads and writes by id
- A `where` is evaluated on the records the adapter reads

**Notes:**
- The adapter is written for redis v4 and later; `options` are merged into
  the options of `redis.createClient()`, a `url` is given to it as it is
- The keys of a `where` are combined with AND; `or` is not supported, and
  there is no `JOIN`
- The adapter has no setting for a time to live; the client is `schema.client`
- `destroyAll()` of a model removes the keys of that model in the database
  it is connected to

---

## Neo4j

A node per record, a label per model.

**Installation:**
```bash
npm install neo4j-driver
```

**Configuration:**
```javascript
const schema = new Schema('neo4j', {
  host: '127.0.0.1',
  port: 7687,               // Bolt; the adapter connects with bolt://host:port
  database: 'neo4j',
  username: 'neo4j',
  password: 'password'
});
```

**Features:**
- Labels, relationship types and property names are validated and quoted; values are parameters
- An unknown `where` operator is refused with `Unsupported where operator "..."`
- `like` is a case-insensitive regular expression
- `or` conditions
- `autoupdate()` creates a uniqueness constraint on `_id` for every model
- Relationships: a model gets `createRelationshipTo(id1, id2, type, data, cb)`,
  `createRelationshipFrom`, `ensureRelationshipTo`, `relationshipExists(from, to, type, direction, cb)`,
  and `setupCypherQuery(name, query, rowHandler)` for a Cypher statement of its own

**Notes:**
- The adapter is connected once the driver is created; a server that
  does not answer shows on the first query, not on `new Schema(...)`
- Every query runs in a session of its own, which is closed afterwards

---

## RethinkDB

**Installation:**
```bash
npm install rethinkdb
```

**Configuration:**
```javascript
const schema = new Schema('rethinkdb', {
  host: '127.0.0.1',
  port: 28015,
  database: 'myapp'
});
```

**Features:**
- The database is created when it is missing
- `autoupdate()` creates the tables and the indexes; `isActual()`.
  `automigrate()` does the same: it drops nothing, whatever its comment says
- A pool of connections (`poolMax`, `poolMin`)

**Notes:**
- `or` conditions are not supported
- A user name and a password read from `url` do not reach the server: the
  adapter connects with the host and the port alone

---

## CouchDB (Nano)

**Installation:**
```bash
npm install nano
```

The adapter is written for nano 10, the last version with a callback API.

**Configuration:**
```javascript
const schema = new Schema('nano', {
  host: '127.0.0.1',
  port: 5984,
  database: 'myapp'
});
```

**Features:**
- A document per record, with a view per model
- `or` conditions
- The database is created when it is missing

**Notes:**
- Call `schema.autoupdate()` before the first query: it writes the design
  document every model needs for its queries. Without it the adapter tries
  to write the document when the model is defined, and that request can
  come too early.
- `couchdb` and `couch` are other names of the adapter.

---

## Cassandra

**Installation:**
```bash
npm install cassandra-driver
```

**Configuration:**
```javascript
const schema = new Schema('cassandra', {
  host: '127.0.0.1',       // or an array of contact points
  port: 9042,
  database: 'myapp',       // keyspace
  localDataCenter: 'datacenter1'
});
```

**Features:**
- CQL with bound values
- The keyspace is created when it is missing (`replicationFactor`, 1 by default)
- `autoupdate()` creates the tables; `isActual()`
- `automigrate()` inherits the SQL implementation: it drops and recreates model tables
- Counter columns and TimeUUID ids: a model that names no primary key gets `id timeuuid PRIMARY KEY`
- A raw statement: `Model.query(cql)`

**Notes:**
- An unknown `where` operator is refused with `Unsupported where operator "..."`.
  CQL has no counterpart of `ne` and `nin` on some column types: the
  adapter filters such a condition on the rows it reads.

---

## ArangoDB

**Installation:**
```bash
npm install arangojs
```

**Configuration:**
```javascript
// host, port, database, username and password are read from `url`
// (its protocol is kept)
const fromUrl = new Schema('arango', {
  url: 'http://root:secret@127.0.0.1:8529/myapp'
});

// Or without a url
const fromSettings = new Schema('arango', {
  host: '127.0.0.1',
  port: 8529,
  database: 'myapp',
  username: 'root',
  password: 'secret'
});
```

**Features:**
- AQL with bound values
- `autoupdate()` creates the collections and the indexes; `automigrate()`
  drops and recreates the collections
- `or` conditions

**Notes:**
- The user name and the password are handed to the driver as its `auth` option; the URL given to arangojs never carries them
- Without a `url`, `host` defaults to `localhost`, `port` to 8529 and `database` to `test`
- Collection and property names are validated and quoted
- An unknown `where` operator is refused with `Unsupported where operator "..."`
- A document id that cannot be a document key is refused
- The database is created when it is missing; several schemas created
  together on one server take turns to create it

---

## Firebird

**Installation:**
```bash
npm install node-firebird
```

**Configuration:**
```javascript
const schema = new Schema('firebird', {
  host: '127.0.0.1',
  port: 3050,
  database: '/path/to/database.fdb',
  username: 'SYSDBA',
  password: 'masterkey'
});
```

**Features:**
- Values are bound parameters
- The database file is attached to, or created
- `automigrate()` and `autoupdate()`
- A raw statement: `Model.query(sql)`

**Notes:**
- The adapter was verified with node-firebird 1.1.9 and 2.27.1
- A statement runs on a connection of its own: the driver does not
  support concurrent operations on one connection. `pool` gives a number
  of connections to use.
- The types are coarser than elsewhere: `String` is a `Varchar`, `Number`
  a `Double precision`, `Date` a `Timestamp`, `Boolean` a `Smallint`, and
  every other type a `Blob sub_type 1`. The `id` caminte makes comes from
  a generator and a trigger of the table.
- `firebird` keeps its integer `id` even when a model declares `id` as a
  primary key of another type.

---

## Mongoose

MongoDB through Mongoose, for a project that already uses it.

**Installation:**
```bash
npm install mongoose
```

**Configuration:**
```javascript
const schema = new Schema('mongoose', {
  host: '127.0.0.1',
  port: 27017,
  database: 'myapp'
});
```

**Notes:**
- `url` is built from `host`, `port`, `username`, `password` and
  `database` when it is not given; `rs` makes the adapter use a
  connection of its own (`createConnection`) instead of the default one
- `or` conditions; an empty `or` matches nothing
- A property with `index` is declared indexed in the Mongoose schema, and
  Mongoose builds the index

---

## TingoDB

An embedded database with the API of MongoDB. The project is not
maintained any more; SQLite3 is the embedded database to prefer.

**Installation:**
```bash
npm install tingodb
```

**Configuration:**
```javascript
const schema = new Schema('tingodb', {
  database: './data/tingo'   // the directory has to exist
});
```

**Notes:**
- No separate server needed
- `autoupdate()` only checks the database directory; indexes are requested when models are defined
- The adapter is not covered by the integration suite: the driver is not
  installed with the repository

---

## Couchbase

**Installation:**
```bash
npm install couchbase
```

**Configuration:**
```javascript
const schema = new Schema('couchbase', {
  host: '127.0.0.1',
  port: 8091,
  database: 'default',    // bucket name
  username: 'Administrator',
  password: 'password'
});
```

**Features:**
- Documents in a bucket, queried with SQL++ and bound values
- Operators: `gt`, `gte`, `lt`, `lte`, `ne`, `neq`, `in`, `inq`, `nin`, `between`, `regex`, `like`, `nlike`
- `or` conditions
- `autoupdate()` makes sure the primary index of the bucket exists;
  `automigrate()` deletes every document of the bucket first. Neither
  makes an index of a property: the primary index is what a query needs

**Notes:**
- The bucket has to exist; the adapter needs the data, query and index services
- Field names are validated and quoted; an unknown operator is refused with `Unsupported where operator "..."`
- The integration suite runs against Couchbase Community 7.6; see "Running tests" in the README for how the test server is prepared

---

## Riak

Riak KV through `riak-js`. The driver is not maintained; consider a
maintained database.

**Installation:**
```bash
npm install riak-js
```

**Configuration:**
```javascript
const schema = new Schema('riak', {
  host: '127.0.0.1',
  port: 8098
});
```

**Notes:**
- `or` conditions are not supported
- `Model.update()` is not there
- The adapter is not covered by the integration suite: the driver is not
  installed with the repository

---

## HTTP

An adapter for a browser: it talks to the REST API of an application made
with caminte-generator, through jQuery (`$.get`, `$.post`). It does not
run in Node.js.

**Configuration:** the schema takes no settings. Every model names the
URL of its resource:

```javascript
const schema = new Schema('http');
const User = schema.define('User', { name: String }, {
  restPath: '/api/users'
});
```

**Notes:**
- `create`, `save`, `findById`, `exists`, `all`, `updateAttributes` and
  `updateOrCreate` are requests to that URL
- `destroy` only forgets the record; `destroyAll()` and `count()` answer `Not supported`
- The adapter is not covered by an integration suite: it needs a browser

---

## Common Patterns

### Auto-migration vs Auto-update

```javascript
// Drop and recreate all tables (DESTROYS DATA)
schema.automigrate(function (err) {
  console.log('Tables recreated');
});

// Update tables to match models (preserves data)
schema.autoupdate(function (err) {
  console.log('Tables updated');
});
```

Both wait for the connection of the schema. A failed connection, a failed
`ALTER TABLE` or a failed index is reported as an error: on MySQL, MariaDB,
sqlite3 and PostgreSQL it used to come back as `Table ... already exists`,
or not at all.

### Where conditions

The keys of a `where` are combined with AND. `or` is an array of conditions:
the keys inside one part are combined with AND, the parts with OR; an empty
`or` matches nothing, a part without keys matches everything.

```javascript
// active and older than 18, or active and younger than 65
{ or: [{ active: true, age: { gt: 18 } }, { active: true, age: { lt: 65 } }] }
```

`or` is supported by sqlite3, mysql, mariadb, postgres, firebird, cassandra,
memory, nano (couchdb), arango, neo4j, couchbase, mongo, mongoose and
tingodb. It is not supported by redis, rethinkdb and riak.

An unknown operator is refused with `Unsupported where operator "..."` by
the SQL adapters (sqlite3, mysql, mariadb, postgres, firebird), cassandra,
arango, neo4j and couchbase. A column named in a query must be a plain
identifier or a property of the model.

### Transactions (MySQL and MariaDB only)

Only the MySQL adapter has `begin`, `commit` and `rollback`. Elsewhere the
three answer with an `AdapterError`.

```javascript
schema.begin(null, function (err) {
  User.create({ name: 'Test' }, function (err) {
    if (err) {
      schema.rollback(null, function () {
        console.log('Rolled back');
      });
    } else {
      schema.commit(null, function () {
        console.log('Committed');
      });
    }
  });
});
```

### Connection Events

```javascript
schema.on('connected', function () {
  console.log('Database connected');
});

// always emitted when the connection failed; every call that waited for
// the connection is rejected with the same error
schema.on('connectionError', function (err) {
  console.error('Connection failed:', err);
});

// emitted as well, but only when somebody listens: without a listener
// the adapter logs the error itself, with the credentials taken out
schema.on('error', function (err) {
  console.error('Database error:', err);
});

// sqlite3 and PostgreSQL: every statement, and the time it started
schema.on('log', function (sql, start) {
  console.log(sql, '(' + (Date.now() - start) + 'ms)');
});
```

### Disconnecting

```javascript
// Graceful shutdown
process.on('SIGTERM', function () {
  schema.disconnect(function () {
    process.exit(0);
  });
});
```

`schema.disconnect()` closes the client of the adapters that have one
(mysql, postgres, sqlite3, firebird, mongodb, mongoose, redis, neo4j,
cassandra, couchbase, rethinkdb, tingodb) and does nothing on the others.
