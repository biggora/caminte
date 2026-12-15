# CaminteJS Migration Guide

This guide helps you migrate between versions of CaminteJS.

## Table of Contents

- [Migrating to the current source](#migrating-to-the-current-source)
- [What autoupdate does to the tables of 0.4.1](#what-autoupdate-does-to-the-tables-of-041)
- [Migrating from 0.2.x to 0.3.x](#migrating-from-02x-to-03x)
- [Summary of the breaking changes](#summary-of-the-breaking-changes)
- [Adapter-Specific Notes](#adapter-specific-notes)
- [Testing Your Migration](#testing-your-migration)

---

## Migrating to the current source

### Overview

The source in this repository is not published yet: the `caminte@0.4.1` on
npm is still the code of 2018 (its Redis adapter cannot be loaded with
redis v4, its MongoDB adapter hangs with mongodb v7). What changed since:

- **Native Promises**: no Bluebird dependency
- **No dependency at runtime**: the database driver is installed by the application
- **Modern drivers**: mysql2, pg v8, redis v4 and later, the MongoDB driver v7
- **Error classes**: `ValidationError`, `AdapterError`, `NotFoundError`
- **Security**: values are bound parameters everywhere, identifiers are validated
- **Queries**: `or` is a real OR, an unknown operator is refused
- **TypeScript definitions**

Read [Summary of the breaking changes](#summary-of-the-breaking-changes)
before upgrading.

### Breaking Changes

#### 1. Native Promises

Bluebird has been removed. If you were using Bluebird-specific features:

```javascript
// ❌ No longer works
User.findById(id)
    .bind(User)
    .then(function (user) {
        return user.updateAttributes(data);
    })
    .then(function (updated) {
        console.log(updated);
    });

// ✅ Use native Promises
User.findById(id)
    .then(function (user) {
        return user.updateAttributes(data);
    })
    .then(function (updated) {
        console.log(updated);
    })
    .catch(function (err) {
        console.error(err);
    });
```

Or use async/await:

```javascript
// ✅ Async/await (recommended)
try {
    const user = await User.findById(id);
    const updated = await user.updateAttributes(data);
    console.log(updated);
} catch (err) {
    console.error(err);
}
```

#### 2. MongoDB Adapter

The MongoDB adapter is written for the current driver (v7 is the one the
repository is tested with):

**ObjectId capitalization:**

```javascript
// ❌ Old (v3)
const { ObjectID } = require('mongodb');

// ✅ New (v7)
const { ObjectId } = require('mongodb');
```

**Connection options:**

```javascript
// From separate settings
const fromSettings = new Schema('mongodb', {
    host: 'localhost',
    port: 27017,
    database: 'myapp'
});

// Or from a URL, which is read into host, port, database, username and password
const fromUrl = new Schema('mongodb', {
    url: 'mongodb://localhost:27017/myapp'
});
```

#### 3. PostgreSQL Adapter v8

The PostgreSQL adapter uses pg v8: one `pg.Client` per schema.

```javascript
// ❌ Old (v7)
pg.connect({
    host: 'localhost',
    database: 'myapp'
}, function (err, client, done) {
    // ...
    done();  // Release client
});

// ✅ New (v8)
const { Client } = require('pg');
const client = new Client({
    host: 'localhost',
    database: 'myapp'
});

client.connect(function (err) {
    // ...
    // No need to call done(), just end() when done
    client.end();
});
```

#### 4. Redis Adapter

The Redis adapter is written for redis v4 and later:

```javascript
// ❌ Old (v2/v3)
const client = redis.createClient('redis://localhost:6379');

client.on('connect', function () {
    console.log('Connected');
});

// ✅ New (v4)
const client = redis.createClient({
    socket: {
        host: 'localhost',
        port: 6379
    }
});

// connect() takes no callback and returns a promise
client.connect()
    .then(function () {
        console.log('Connected');
    })
    .catch(function (err) {
        console.error(err);
    });

// Use 'ready' instead of 'connect'
client.on('ready', function () {
    console.log('Redis ready');
});
```

#### 5. Error Handling

The error classes are exported by the main module:

```javascript
const {
    ValidationError,
    NotFoundError,
    AdapterError
} = require('caminte');

// Handle specific errors
try {
    await User.create(data);
} catch (err) {
    if (err instanceof ValidationError) {
        console.error('Validation failed:', err.details.instance.errors);
    }
}
```

A failed connection or a failed statement is the driver's own error, as
before. [ERROR-HANDLING.md](./docs/ERROR-HANDLING.md) says which class is
raised where.

#### 6. Queries

- `or` is a real OR on every adapter that supports it. The SQL adapters
  used to flatten it into ANDed comparisons.
- An unknown `where` operator is refused with
  `Unsupported where operator "..."` instead of being ignored.
- A column named in `where`, `order` or `fields` must be a plain
  identifier or a property of the model.
- `count` and `remove` take a bare conditions object as well as
  `{ where: ... }`. `destroyAll` takes none.

### Configuration Changes

#### MySQL: `mysql2`, and `username`

The MySQL adapter uses `mysql2` instead of `mysql`:

```javascript
// ❌ Old
const schema = new Schema('mysql', {
    host: 'localhost',
    database: 'myapp',
    user: 'root',
    password: 'password'
});

// ✅ New (mysql2)
const schema = new Schema('mysql', {
    host: 'localhost',
    database: 'myapp',
    username: 'root',
    password: 'password'
});
```

The settings of each adapter are in
[configuration.md](./docs/configuration.md).

#### `caminte.test` is gone

The test helper that used to be exported is not there any more. The
tests of the repository have their own helpers under `test/`.

---

## What autoupdate does to the tables of 0.4.1

A database that caminte 0.4.1 made keeps its rows. The next
`schema.autoupdate()` changes these things:

- **A `unique` property.** It is one named `UNIQUE` index now. On MySQL
  and MariaDB a table of 0.4.1 is brought to that; on sqlite3 a table
  that still has both (the `UNIQUE` of the column and the named index) is
  left alone, and has one of them from its next rebuild on.
- **A `Blob` property.** It was a text column (`TEXT`, `VARCHAR(255)`,
  `varchar`); it is a binary one (`BLOB`, `bytea`). On MySQL, MariaDB and
  PostgreSQL the column is changed and the rows are kept: each value
  becomes the bytes in UTF-8 of what it held, and comes back as a Buffer
  from then on. On sqlite3 the value is kept as it is given, as before.
- **The `id` of a model that declares it.** A model with `id` and
  `primaryKeys: ['id']` could not have its table made on sqlite3 and
  MySQL; on PostgreSQL the column caminte made itself was there instead.
  The column comes from the property now.

A failed statement in `autoupdate()` is reported as what it is. It used
to come back as `Table ... already exists` on MySQL and MariaDB.

---

## Migrating from 0.2.x to 0.3.x

### Breaking Changes

#### 1. Schema Definition

Model definition API has changed:

```javascript
// ❌ Old (0.2.x)
const User = schema.define('User', {
    name: String,
    email: String,
    created: Date
});

// ✅ New (0.3.x+)
const User = schema.define('User', {
    name: { type: String },
    email: { type: String },
    created: { type: Date, default: Date.now }
});
```

#### 2. Callbacks

Ensure all callbacks follow Node.js convention `(err, result)`:

```javascript
// ✅ Correct
User.findById(id, function (err, user) {
    if (err) {
        return console.error(err);
    }
    console.log(user);
});
```

---

## Summary of the breaking changes

### Removed Features

The following features have been removed:

1. **Bluebird Promise library** - Use native Promises
2. **`url.parse()`** - Use global `URL` constructor
3. **`path.existsSync`** - Use `fs.existsSync`
4. **`__proto__` assignments** - Use `Object.setPrototypeOf()`
5. **`mkdirp` dependency** - Use native `fs.mkdir({ recursive: true })`
6. **`caminte.test`** - The test helper is no longer exported
7. **Node.js older than 18** - `engines.node` is `>=18.0.0`
8. **The runtime dependencies** - `bluebird` and `uuid` are gone; every
   driver is installed by the application

### Queries

- **`or` conditions**: every part of an `or` is a condition of its own. The
  keys inside one part are combined with AND, the parts with OR; an empty
  `or` matches nothing. On sqlite3, mysql, mariadb, postgres and firebird an
  `or` used to be flattened into one list of ANDed comparisons, which is not
  an OR. redis, rethinkdb and riak do not support `or`.
- **Unknown `where` operators** are refused with
  `Unsupported where operator "..."` by the SQL adapters, cassandra, arango,
  neo4j and couchbase, instead of being ignored.
- **Column names** taken from a query (`where`, `order`, `fields`) must be
  plain identifiers or properties of the model; anything else is refused.
- **`count` and `remove`** accept a bare conditions object as well as
  `{ where: ... }`.
- **mongoose** returns nothing for an empty `or` (it used to return every row).
- **A `RegExp` keeps its flags** in a condition on the memory and couchdb
  adapters (the `i` flag used to be lost).

### Values

- **A `Blob` property holds bytes** on MySQL, MariaDB and PostgreSQL: a
  string is stored as its bytes in UTF-8 and comes back as a Buffer.
- **A value of a type caminte defines** (`schema.UUID`, `schema.Int`,
  `schema.Blob`, ...) is kept as it comes. It used to be read as JSON, so
  `'123'` became the number `123` and `'true'` the boolean. A type of the
  application is read as JSON as before.

### Callback and promise

Callbacks stay supported on every method, and every method answers with a
promise without one. Neither is going away.

### String Prototype Methods

CaminteJS no longer adds methods to `String.prototype`. The helpers are
standalone functions in `lib/inflection.js`:

```javascript
// ⚠️ Gone
var modelName = "user".capitalize();

// ✅ Now
var inflection = require('caminte/lib/inflection');
var modelName = inflection.capitalize("user");
```

---

## Adapter-Specific Notes

### MongoDB

**ObjectId:**

```javascript
// The driver's class is on the schema
const { ObjectId } = require('mongodb');
// or: schema.ObjectId

// Convert a string ID to ObjectId
const id = new ObjectId(stringId);
```

### PostgreSQL

The adapter uses one `pg.Client` per schema and has no connection pool of
its own. The database user is named by `username`, and there has to be
one:

```javascript
const schema = new Schema('postgres', {
    host: 'localhost',
    database: 'myapp',
    username: 'postgres',
    password: 'password'
});
```

### Redis

The adapter is written for redis v4 and passes `options` on to
`redis.createClient()`. It has no setting of its own for a time to live; use
the client for that (`schema.client`).

```javascript
const schema = new Schema('redis', {
    host: 'localhost',
    port: 6379,
    database: 0
});
```

### ArangoDB

The adapter was rewritten. A user name and a password work again: they are
handed to the driver as its `auth` option. Host, port, database, user name
and password can be given in `url` (its protocol is kept). `or` conditions
are supported, and a document id that cannot be a document key is refused.

```javascript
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

### Neo4j

Labels, relationship types and property names are validated and quoted, an
unknown `where` operator is refused, and `like` is a case-insensitive
regular expression. The adapter connects with `bolt://host:port`, default
port 7687.

### Couchbase

Field names are validated and quoted; the operators are `gt`, `gte`, `lt`,
`lte`, `ne`, `neq`, `in`, `inq`, `nin`, `between`, `regex`, `like` and
`nlike`, and any other one is refused.

### SQLite

**File path handling:**

```javascript
// Use absolute paths
const path = require('path');
const dbPath = path.join(__dirname, 'data', 'app.db');

const schema = new Schema('sqlite3', {
    database: dbPath
});
```

With `':memory:'` the tables are made when the adapter connects: define
the models right after the schema.

---

## Testing Your Migration

1. **Point the application at the source of this repository** (a link, or
   a packed `npm pack` of it), and install the driver of your database:
   caminte has no runtime dependency of its own.

2. **Run the tests of the application** against a copy of the database.

3. **Call `schema.isActual()` before the first `autoupdate()`** to see
   whether the tables differ from the models, and read
   [What autoupdate does to the tables of 0.4.1](#what-autoupdate-does-to-the-tables-of-041).

4. **Look at the queries that changed meaning**: an `or`, an operator that
   is not in the list, a column of `order` or `fields` that is not a plain
   identifier. Each of them is refused now, or answers something else.

5. **Test database connections:**

```javascript
// Test script
async function testConnection() {
    const Schema = require('caminte').Schema;

    const schema = new Schema('mysql', {
        host: process.env.DB_HOST,
        database: process.env.DB_NAME,
        username: process.env.DB_USER,
        password: process.env.DB_PASSWORD
    });

    schema.on('connected', function () {
        console.log('Connected successfully!');
        process.exit(0);
    });

    schema.on('connectionError', function (err) {
        console.error('Connection failed:', err.message);
        process.exit(1);
    });
}

testConnection();
```

---

## Rollback Plan

If you encounter issues during migration:

1. **Revert to previous version:**

```bash
npm install caminte@<the version you had before>
```

2. **Check error logs:**

```bash
# Enable verbose logging
DEBUG=caminte:* node app.js
```

3. **Report issues:**

Report migration issues at: https://github.com/biggora/caminte/issues

---

## Need Help?

- **Documentation**: See [README.md](./README.md)
- **Security**: See [SECURITY.md](./SECURITY.md)
- **Error Handling**: See [docs/ERROR-HANDLING.md](./docs/ERROR-HANDLING.md)
- **Issues**: https://github.com/biggora/caminte/issues
- **Discussions**: https://github.com/biggora/caminte/discussions

---

## License

MIT - See [LICENSE](./LICENSE) for details.
