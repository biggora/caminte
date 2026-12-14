# CaminteJS Database Adapter Guide

CaminteJS supports 16+ database adapters through a unified API. This guide covers configuration and usage specifics for each adapter.

## Table of Contents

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

---

## Memory

In-memory adapter for testing and prototyping. Data is lost when the process exits.

**Installation:** Built-in, no additional packages needed.

```javascript
const schema = new Schema('memory');
```

**Features:**
- Zero configuration
- Full CRUD support
- Suitable for unit tests
- No persistence

**Notes:**
- Data resets on process restart
- No limit/offset support in query chains (use params instead)
- Ideal for CI/CD test pipelines

---

## MySQL / MariaDB

Full-featured MySQL/MariaDB adapter with connection pooling and prepared statements.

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
  pool: true,              // Enable connection pooling
  connectionLimit: 10,     // Max pool connections
  charset: 'utf8mb4'       // Recommended for emoji support
});
```

**Environment variables:**
```bash
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASS=secret
DB_NAME=myapp
```

**Features:**
- Parameterized queries (SQL injection prevention)
- Connection pooling via `mysql2`
- Auto-migration and auto-update
- Transaction support (`schema.begin`, `schema.commit`, `schema.rollback`)
- Index management

**MariaDB:** Use the same `mysql` adapter. MariaDB is wire-compatible with MySQL.

---

## PostgreSQL

PostgreSQL adapter with parameterized queries and advanced type support.

**Installation:**
```bash
npm install pg
```

**Configuration:**
```javascript
const schema = new Schema('postgres', {
  host: '127.0.0.1',
  port: 5432,
  username: 'postgres',
  password: '',
  database: 'myapp',
  pool: true,
  ssl: false               // Set to true for SSL connections
});
```

**Connection string:**
```javascript
const schema = new Schema('postgres', {
  url: 'postgres://user:pass@host:5432/dbname'
});
```

**Features:**
- Parameterized queries
- Connection pooling via `pg`
- Auto-migration and auto-update
- Transaction support
- JSON/JSONB field support
- Array field support

---

## SQLite3

Lightweight file-based database. Perfect for development, embedded apps, and small deployments.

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
```

**Features:**
- Zero-configuration setup
- File-based storage
- Parameterized queries
- Auto-migration and auto-update
- No separate server process needed

**Notes:**
- Single-writer limitation (use WAL mode for better concurrency)
- No connection pooling (single connection)
- File must be writable by the application

---

## MongoDB

Document store adapter using the official MongoDB Node.js driver v7.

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
  password: 'secret',
  authSource: 'admin'
});
```

**Features:**
- Native ObjectId support
- Regex queries
- Index management via `ensureIndex()`
- No schema migration needed (schemaless)
- TTL index support

**Notes:**
- Uses MongoDB driver v7 (modern async API)
- Model names become collection names (lowercased)

---

## Redis

Key-value store adapter for Redis. Stores model instances as JSON strings.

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
- Fast read/write operations
- Key-based lookups by ID
- A `where` is evaluated on the records the adapter reads
- Suitable for caching layers

**Notes:**
- Uses Redis v4+ client (async API)
- Limited query capabilities: the keys of a `where` are combined with AND, `or` is not supported, and there is no JOIN
- Best for simple key-value lookups and caching
- All data stored as JSON strings
- The adapter has no setting for a time to live; the client is `schema.client`

---

## Neo4j

Graph database adapter for Neo4j.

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
- Node-based storage (each record is a node)
- Label-based model mapping
- Cypher query support
- Relationship traversal

**Notes:**
- Models map to Neo4j labels
- Relationships modeled via CaminteJS `hasMany`/`belongsTo`
- Labels, relationship types and property names are validated and quoted; values are parameters
- An unknown `where` operator is refused with `Unsupported where operator "..."`
- `like` is a case-insensitive regular expression
- `or` conditions are supported

---

## RethinkDB

Real-time document database adapter.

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
- Real-time change feeds
- Table auto-creation
- Index management
- JSON document storage

**Notes:**
- `or` conditions are not supported

---

## CouchDB (Nano)

CouchDB adapter using the Nano client library.

**Installation:**
```bash
npm install nano
```

**Configuration:**
```javascript
const schema = new Schema('nano', {
  host: '127.0.0.1',
  port: 5984,
  database: 'myapp'
});
```

**Features:**
- Document-based storage
- View-based queries
- Conflict resolution
- Replication support

**Notes:**
- Call `schema.autoupdate()` before the first query: it writes the design document every model needs for its queries
- The database is created when the schema connects; `schema.autoupdate()` waits for that connection

---

## Cassandra

Apache Cassandra distributed database adapter.

**Installation:**
```bash
npm install cassandra-driver
```

**Configuration:**
```javascript
const schema = new Schema('cassandra', {
  host: '127.0.0.1',
  port: 9042,
  database: 'myapp'       // keyspace name
});
```

**Features:**
- Distributed, highly available
- CQL (Cassandra Query Language) support
- Partition key and clustering key support
- Counter columns
- TimeUUID support

---

## ArangoDB

Multi-model database adapter (document, graph, key-value).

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
- Document and graph storage
- AQL query support
- Collection auto-creation
- Index management
- `or` conditions

**Notes:**
- The user name and the password are handed to the driver as its `auth` option; the URL given to arangojs never carries them
- Without a `url`, `host` defaults to `localhost`, `port` to 8529 and `database` to `test`
- Collection and property names are validated and quoted; values are bound parameters
- An unknown `where` operator is refused with `Unsupported where operator "..."`
- A document id that cannot be a document key is refused
- The database is created when it is missing

---

## Firebird

Firebird SQL database adapter.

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
- Parameterized queries
- Auto-migration

**Notes:**
- The adapter was verified with node-firebird 1.1.9 and 2.27.1
- A statement runs on a connection of its own: the driver does not support concurrent operations on one connection

---

## Mongoose

MongoDB adapter via Mongoose ODM (alternative to direct MongoDB driver).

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
- Uses Mongoose's schema system internally
- Better for projects already using Mongoose
- Supports Mongoose middleware/plugins

---

## TingoDB

Embedded MongoDB-compatible database (deprecated).

**Installation:**
```bash
npm install tingodb
```

**Configuration:**
```javascript
const schema = new Schema('tingodb', {
  database: './data/tingo'
});
```

**Notes:**
- MongoDB-compatible API
- File-based storage
- No separate server needed
- Project is deprecated; consider SQLite3 for embedded use

---

## Couchbase

Couchbase NoSQL database adapter.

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

**Notes:**
- The bucket has to exist; the adapter needs the data, query and index services
- Field names are validated and quoted; an unknown operator is refused with `Unsupported where operator "..."`
- The integration suite runs against Couchbase Community 7.6; see "Running tests" in the README for how the test server is prepared

---

## Riak

Riak KV distributed database adapter (deprecated).

**Installation:**
```bash
npm install riak-js
```

**Notes:**
- `riak-js` package is unmaintained
- Consider migrating to a maintained alternative
- `or` conditions are not supported
- The adapter is not covered by the integration suite: the driver is not installed with the repository

---

## HTTP

HTTP adapter for connecting to remote CaminteJS-based REST APIs.

**Configuration:**
```javascript
const schema = new Schema('http', {
  host: 'api.example.com',
  port: 443,
  ssl: true
});
```

**Notes:**
- Maps CRUD operations to HTTP verbs (GET, POST, PUT, DELETE)
- Useful for microservice architectures
- Requires a CaminteJS-compatible REST endpoint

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

Only the MySQL adapter has `begin`, `commit` and `rollback`:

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

schema.on('error', function (err) {
  console.error('Database error:', err);
});

schema.on('log', function (sql, duration) {
  console.log(sql, '(' + duration + 'ms)');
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
