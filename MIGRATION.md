# CaminteJS Migration Guide

This guide helps you migrate between versions of CaminteJS.

## Table of Contents

- [Migrating to the current source](#migrating-to-the-current-source)
- [Migrating from 0.2.x to 0.3.x](#migrating-from-02x-to-03x)
- [Summary of the breaking changes](#summary-of-the-breaking-changes)
- [Deprecated Features](#deprecated-features)
- [Adapter-Specific Notes](#adapter-specific-notes)

---

## Migrating to the current source

### Overview

The current source includes several breaking changes and improvements. They
are not in the `caminte@0.4.1` on npm, which is still the code of 2018 (its
Redis adapter cannot be loaded with redis v4, its MongoDB adapter hangs with
mongodb v7):

- **Native Promises**: no Bluebird dependency
- **Modern URL API**: Replaced deprecated `url.parse()`
- **Error Handling**: New custom error classes
- **Security**: Values are bound parameters everywhere, identifiers are validated
- **Dependencies**: None at runtime; the database drivers are the current ones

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

#### 2. MongoDB Adapter v7

The MongoDB adapter has been updated to use the MongoDB v7 driver:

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

The PostgreSQL adapter now uses pg v8:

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

#### 4. Redis Adapter v4

The Redis adapter now uses redis v4:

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

New custom error classes are now available:

```javascript
const {
    ValidationError,
    ConnectionError,
    QueryError,
    NotFoundError
} = require('caminte');

// Handle specific errors
try {
    await User.create(data);
} catch (err) {
    if (err instanceof ValidationError) {
        console.error('Validation failed:', err.details);
    } else if (err instanceof ConnectionError) {
        console.error('Connection failed');
    }
}
```

### Configuration Changes

#### MySQL to MySQL2

MySQL adapter now uses `mysql2` instead of `mysql`:

```javascript
// ❌ Old
const schema = new Schema('mysql', {
    host: 'localhost',
    database: 'myapp',
    user: 'root',
    password: 'password'
});

// ✅ New (mysql2 - mostly compatible)
const schema = new Schema('mysql', {
    host: 'localhost',
    database: 'myapp',
    username: 'root',  // Changed from 'user' to 'username'
    password: 'password'
});
```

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
- **`count` and `remove` / `destroyAll`** accept a bare conditions object as
  well as `{ where: ... }`.
- **mongoose** returns nothing for an empty `or` (it used to return every row).
- **A `RegExp` keeps its flags** in a condition on the memory and couchdb
  adapters (the `i` flag used to be lost).

### Deprecated APIs

The following APIs are deprecated and will be removed in future versions:

1. **Direct adapter access** - Use Schema methods instead
2. **Synchronous database operations** - Use async/await
3. **Callback-only patterns** - Consider Promise-based API

---

## Deprecated Features

### Callback-Only API

While callbacks are still supported, new code should use async/await:

```javascript
// ⚠️ Legacy (still supported)
User.findById(id, function (err, user) {
    if (err) throw err;
    console.log(user);
});

// ✅ Modern (recommended)
const user = await User.findById(id);
console.log(user);
```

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
its own. The database user is named by `username`:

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

---

## Testing Your Migration

1. **Update dependencies:**

```bash
npm update caminte
```

2. **Run tests:**

```bash
npm test
```

3. **Check for deprecated API usage:**

```bash
# Use ESLint with no-console and deprecation warnings
npm run lint
```

4. **Test database connections:**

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

    schema.on('error', function (err) {
        console.error('Connection failed:', err);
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
