# CaminteJS Troubleshooting Guide

This guide helps you troubleshoot common issues when using CaminteJS ORM.

## Table of Contents

- [Installation Issues](#installation-issues)
- [Database Connection Issues](#database-connection-issues)
- [Model Definition Issues](#model-definition-issues)
- [Query Issues](#query-issues)
- [Migration Issues](#migration-issues)
- [Performance Issues](#performance-issues)
- [Adapter-Specific Issues](#adapter-specific-issues)

---

## Installation Issues

### Issue: `npm install` fails with `ECONNREFUSED`

**Problem:** Cannot connect to npm registry.

**Solution:**

```bash
# Check npm registry
npm config get registry

# Set to default registry
npm config set registry https://registry.npmjs.org/

# Try again
npm install caminte
```

### Issue: Module not found errors

**Problem:** `Cannot find module 'caminte'` or database drivers.

**Solution:**

```bash
# Verify installation
npm list caminte

# Reinstall if needed
npm install caminte --save

# For specific database drivers
npm install mongodb --save  # For MongoDB
npm install pg --save        # For PostgreSQL
npm install mysql2 --save    # For MySQL
npm install redis --save     # For Redis
```

### Issue: `Adapter ... is not defined`

Check the schema name before installing anything. For example,
`new Schema('postgres', settings)` uses the `pg` driver, and
`new Schema('arango', settings)` uses `arangojs`. `postgresql` and `arangodb`
are also accepted aliases for `postgres` and `arango`.

- `UNKNOWN_ADAPTER`: the name is not a built-in adapter or an installed
  external adapter. Check the [registry](./lib/adapter-registry.json).
  External adapters are resolved as `caminte-<name>`; use the intended
  adapter's documented package rather than guessing from an unknown input.
- `DRIVER_NOT_INSTALLED`: the adapter exists but its driver does not.
  `error.module` names the driver, `error.adapter` identifies the adapter,
  and `error.cause` retains the Node resolution error. The message gives
  the exact driver's installation command.
- An installed module's syntax error, missing transitive dependency or
  native loading failure is passed through unchanged. For example,
  `ERR_DLOPEN_FAILED` can indicate a native ABI or GLIBC mismatch; it does
  not mean the driver package is absent.

Loading errors do not also print an installation message to stdout. Handle
the thrown error at `new Schema(...)`; later connection failures still use
the existing connection events and Promise/callback behavior.

---

## Database Connection Issues

### Issue: `ECONNREFUSED` when connecting to database

**Problem:** Cannot connect to database server.

**Common Causes:**
1. Database server not running
2. Wrong host/port configuration
3. Firewall blocking connection
4. Database not listening on the configured port

**Solutions:**

```javascript
// Check database is running
const schema = new Schema('mysql', {
    host: 'localhost',
    port: 3306,
    database: 'myapp',
    username: 'root',
    password: 'password'
});

schema.on('error', function (err) {
    console.error('Database connection error:', err.message);
    // Common error codes:
    // 'ECONNREFUSED' - Database not running or wrong port
    // 'ER_ACCESS_DENIED_ERROR' - Wrong credentials
    // 'ER_BAD_DB_ERROR' - Database doesn't exist
});

schema.on('connected', function () {
    console.log('Database connected!');
});
```

### Issue: Authentication failures

**Problem:** `ER_ACCESS_DENIED_ERROR` or similar authentication errors.

**Solution:**

```javascript
// Verify credentials
const schema = new Schema('mysql', {
    host: 'localhost',
    port: 3306,
    database: 'myapp',
    username: process.env.DB_USER,      // Use environment variables
    password: process.env.DB_PASSWORD
});

// For PostgreSQL, use 'username' instead of 'user'
const pgSchema = new Schema('postgres', {
    host: 'localhost',
    port: 5432,
    database: 'myapp',
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD
});
```

### Issue: Database doesn't exist

**Problem:** the connection fails because the database is not there.

**Solution:**

MySQL, PostgreSQL, MongoDB, CouchDB, RethinkDB, Cassandra (the keyspace)
and ArangoDB create the database when it is missing. Where they do not, or
where the user may not create one, create it first:

```bash
# MySQL
mysql -u root -p
CREATE DATABASE myapp;

# PostgreSQL
psql -U postgres
CREATE DATABASE myapp;

# MongoDB
mongosh
use myapp
```

The bucket of Couchbase and the directory of TingoDB always have to be
there before the schema connects.

---

## Model Definition Issues

### Issue: Model not found

**Problem:** `schema.models.User` is `undefined`, or a method is called on
`undefined`.

**Cause:** The model is looked up under another name than the one it was
defined with, or it is not defined yet.

**Solution:**

```javascript
// Define models before using them
var User = schema.define('User', {
    name: String,
    email: String
});

// The models of a schema are under the name they were defined with
var User = schema.models.User;
schema.modelNames();         // ['User']
schema.model('User');        // the same

// Or use the class the definition returned
var user = new User({name: 'John'});
```

`caminte.model(name)` (and the `models.js` of caminte-cli) look for the
name in lower case, so they find a model that was defined with a lower-case
name, as the models caminte-cli makes are (`schema.define('user', ...)`);
a model defined as `'User'` is not found by them.

### Issue: Property not recognized

**Problem:** Properties are not being saved.

**Cause:** Property not defined in model schema.

**Solution:**

```javascript
// Define all properties in schema
var User = schema.define('User', {
    name: { type: String, limit: 255 },
    email: { type: String, limit: 255 },
    age: { type: Number },
    active: { type: Boolean, default: true }
});

// Now all properties will be saved
User.create({
    name: 'John',
    email: 'john@example.com',
    age: 30,
    active: true
}, callback);
```

### Issue: Validation errors

**Problem:** `ValidationError` when saving models.

**Solution:**

`create`, `save` and `updateAttributes` refuse an invalid instance. The
messages are on the instance the error carries:

```javascript
const { ValidationError } = require('caminte');

User.create({
    name: '',  // Empty name - violates presence validation
    email: 'invalid-email'  // Invalid format
}, function (err, user) {
    if (err instanceof ValidationError) {
        console.error('Validation failed:', err.details.instance.errors);
        // { name: ["can't be blank"], email: ["is invalid"] }
    }
});
```

To see the errors without a save, `await user.isValid()` and read
`user.errors`.

---

## Query Issues

### Issue: Query returns empty results

**Problem:** Expected records not returned.

**Common Causes:**
1. Case-sensitive field names
2. Wrong query conditions
3. Data not actually in database

**Solutions:**

```javascript
// Check what's actually in the database
User.all(function (err, users) {
    console.log('All users:', users);
});

// Use correct field names (case-sensitive)
User.find({
    where: {
        name: 'John'  // Make sure case matches
    }
}, callback);

// With an order and a limit, in the same object
User.find({
    where: { name: 'John' },
    order: 'created DESC',
    limit: 10
}, callback);

// Or through the query builder, which find() answers with no argument:
// find({ where: ... }) answers a promise, and a promise has no order()
User.find()
    .where('name', 'John')
    .order('created DESC')
    .limit(10)
    .all(function (err, users) {
        console.log('Query result:', users);
    });
```

### Issue: `undefined` where the records should be, or nothing runs

**Problem:** `users.length` is `undefined`, or the query never runs.

**Cause:** `all`, `find` and `findOne` answer the query builder, not the
records, when they get no callback and no condition to run with; `remove`
answers it when it gets no callback.

```javascript
// ❌ Not a query that ran: a Query object, without `length`
var users = User.all();
console.log(users.length);  // undefined

// ✅ Good - a callback
User.all(function (err, users) {
    console.log(users.length);
});

// Or with async/await: `await` runs the builder
const found = await User.all();
console.log(found.length);
```

### Issue: `... .order is not a function`

**Problem:** `TypeError: User.find(...).order is not a function`.

**Cause:** the query builder is what `all`, `find` and `findOne` answer
with no callback and no condition. Given a condition, they answer a
promise, and a promise has no `order`, `limit` or `where`. `where` takes a
key and a value, or one conditions object.

```javascript
// ❌ a promise, which runs the query at once: no order() on it
User.find({ where: { name: 'John' } }).order('created DESC');

// ✅ Good - the order in the same object
User.find({ where: { name: 'John' }, order: 'created DESC' }, callback);

// ✅ Good - or in the builder, which find() answers with no argument
User.find().where('name', 'John').order('created DESC').all(callback);
User.find().where({ name: 'John' }).order('created DESC').all(callback);
```

---

## Migration Issues

### Issue: autoupdate/automigrate fails

**Problem:** Tables not being created or updated.

**Common Causes:**
1. Insufficient database permissions
2. Table already exists with incompatible schema
3. Adapter not properly initialized

**Solutions:**

```javascript
// Check schema initialization
schema.on('connected', function () {
    console.log('Schema connected');

    // Run autoupdate
    schema.autoupdate(function (err) {
        if (err) {
            console.error('Autoupdate failed:', err);
        } else {
            console.log('Autoupdate completed');
        }
    });
});

schema.on('error', function (err) {
    console.error('Schema error:', err);
});
```

### Issue: Migrating from older version

**Problem:** Code breaks after updating CaminteJS.

**Solution:**

See [MIGRATION.md](./MIGRATION.md) for detailed migration guides.

Key changes to check:
- Node.js 18 or newer is required
- `or` is a real OR on the SQL adapters (it used to be flattened into ANDed comparisons)
- An unknown `where` operator fails with `Unsupported where operator "..."` instead of being ignored
- A column named in a query must be a plain identifier or a property of the model
- `count` and `remove` also take a bare conditions object
- The MongoDB driver spells its id class `ObjectId` (not `ObjectID`)
- The PostgreSQL adapter uses one `pg.Client` (not `pg.connect`), and needs `username`
- The MySQL adapter uses `mysql2`, and needs `username`
- A `Blob` property is a binary column on MySQL, MariaDB and PostgreSQL
- Error handling has the error classes of [ERROR-HANDLING.md](./docs/ERROR-HANDLING.md)
- `caminte.test` is no longer exported

---

## Performance Issues

### Issue: Slow queries

**Problem:** Queries taking too long.

**Solutions:**

```javascript
// Add indexes
var User = schema.define('User', {
    email: { type: String, index: true },
    username: { type: String, index: true },
    created: { type: Date, index: true }
});

// Use limit for large datasets
User.find({ limit: 100 }, callback);

// Select only needed fields
User.find({ fields: ['id', 'name'] }, callback);

// Use proper ordering
User.find({ order: 'created DESC' }, callback);
```

### Issue: Memory usage growing

**Problem:** Application memory increases over time.

**Possible Causes:**
1. Not closing database connections
2. Session store not cleaning up expired sessions
3. Event listeners not being removed

**Solutions:**

```javascript
// For session store - call cleanup on shutdown
const store = new CaminteStore({
    driver: 'mongodb',
    db: { host: '127.0.0.1', database: 'sessions' }
});

process.on('SIGTERM', function () {
    store.cleanup(function () {
        console.log('Session store cleaned up');
        process.exit(0);
    });
});

// Close connections when done
schema.disconnect(function () {
    console.log('Disconnected from database');
});
```

---

## Adapter-Specific Issues

### MongoDB

#### Issue: `ObjectId` not found

```javascript
// ❌ Old (v3)
const { ObjectID } = require('mongodb');

// ✅ New (v7)
const { ObjectId } = require('mongodb');
```

#### Issue: Connection URL format

```javascript
// Use connection string format
const schema = new Schema('mongodb', {
    url: 'mongodb://localhost:27017/myapp'
});
```

### PostgreSQL

#### Issue: `password authentication failed`

```javascript
// Use 'username' not 'user'
const schema = new Schema('postgres', {
    host: 'localhost',
    port: 5432,
    database: 'myapp',
    username: 'postgres',  // ✅ Correct
    password: 'password'
});
```

### Redis

#### Issue: Connection never establishes

The adapter connects the client by itself; there is no `connect()` to
call. The `connected` event of the schema comes when the client is ready,
and a server that refuses the connection is reported at once:

```javascript
const schema = new Schema('redis', {
    host: 'localhost',
    port: 6379,
    database: 0
});

schema.on('connected', function () {
    console.log('Redis connected!');
});

schema.on('connectionError', function (err) {
    console.error('Redis error:', err);
});
```

The client is `schema.client`, for everything the adapter does not do
(a time to live, for instance).

### MySQL

#### Issue: `Cannot find module 'mysql2'`

```javascript
// The MySQL adapter uses mysql2, not mysql
// Install it with: npm install mysql2 --save

// The user is named by `username`
const schema = new Schema('mysql', {
    host: 'localhost',
    port: 3306,
    database: 'myapp',
    username: 'root',
    password: 'password'
});
```

### SQLite

#### Issue: Database file not found

The directory of the file has to exist; the file is made by SQLite:

```javascript
const path = require('path');
const dbPath = path.join(__dirname, 'data', 'app.db');

// Create directory if it doesn't exist
const fs = require('fs');
const dir = path.dirname(dbPath);
if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
}

const schema = new Schema('sqlite3', {
    database: dbPath
});
```

With `':memory:'` the tables are made when the adapter connects: define
the models right after the schema, or call `schema.autoupdate()`.

---

## Verbose Logging

`DEBUG`, `VERBOSE` and `NODE_ENV=development` change one thing: the error
an adapter prints when it fails to connect and nobody listens to the
`error` event of the schema. In verbose mode the whole error is printed;
otherwise the message with its credentials taken out.

```bash
# The whole error, credentials included: development only
export DEBUG=caminte:*

# Run your application
node app.js
```

Or in code:

```javascript
process.env.DEBUG = 'caminte:*';
```

The statements themselves are not logged. To see them, listen to the `log`
event of the schema, which the sqlite3 and PostgreSQL adapters emit:

```javascript
schema.on('log', function (sql, start) {
    console.log(sql, '(' + (Date.now() - start) + 'ms)');
});
```

---

## Getting Help

If you're still stuck:

1. **Check the documentation:**
   - [README.md](./README.md)
   - [SECURITY.md](./SECURITY.md)
   - [MIGRATION.md](./MIGRATION.md)
   - [ERROR-HANDLING.md](./docs/ERROR-HANDLING.md)

2. **Search existing issues:**
   - https://github.com/biggora/caminte/issues

3. **Create a minimal reproduction:**
   ```javascript
   const Schema = require('caminte').Schema;

   const schema = new Schema('sqlite3', {
       database: ':memory:'
   });

   var User = schema.define('User', {
       name: String,
       email: String
   });

   User.create({ name: 'Test', email: 'test@example.com' }, function (err, user) {
       if (err) console.error(err);
       else console.log('Created:', user);
   });
   ```

4. **Report the issue:**
   - Include your CaminteJS version
   - Include Node.js version (`node -v`)
   - Include database adapter and version
   - Include minimal reproduction code
   - Include error messages and stack traces

---

## Common Error Messages

| Error | Cause | Solution |
|-------|--------|----------|
| `Cannot find module 'caminte'` | Package not installed | `npm install caminte --save` |
| `Run "npm install pg" command to using pg database engine` | The driver of the adapter is not installed | Install the driver of your adapter (`npm install pg`, `mysql2`, `redis`, ...) |
| `Adapter X is not defined, try npm install X` | No built-in adapter of that name | Check the name of the adapter in [configuration.md](./docs/configuration.md); a custom one is a package `caminte-X` |
| `relation "..." does not exist` (PostgreSQL) with no `username` | A missing database is created only when the schema has a valid `username` | Give the schema a `username`, or create the database |
| `is not a function` on a model | The model is not found under that name | Models are under the name they were defined with (`schema.models.User`); `caminte.model()` lower-cases the name |
| `ECONNREFUSED` | Database not running | Start database server |
| `Unsupported where operator "..."` | Unknown operator in a `where` condition (SQL adapters, cassandra, arango, neo4j, couchbase) | Use a known operator: gt, gte, lt, lte, ne, neq, like, nlike, regex, between, in, inq, nin |
| `Invalid column name in query` / `... in ORDER BY` | A column of `where`, `order` or `fields` that is neither a plain identifier nor a property of the model | Name a property of the model, with a plain name |
| `ER_ACCESS_DENIED_ERROR` | Wrong credentials | Check username/password |
| `ValidationError` | Validation failed | `err.details.instance.errors` has the messages; check validation rules and data |
| `AdapterError` | The adapter has no such method | See [ERROR-HANDLING.md](./docs/ERROR-HANDLING.md) |
| `Model::query not defined for this adapter` | A raw `Model.query()` on an adapter without one | Only the SQL adapters, firebird and cassandra have a raw query |

---

## See Also

- [Error Handling Guide](./docs/ERROR-HANDLING.md)
- [Security Best Practices](./SECURITY.md)
- [Migration Guide](./MIGRATION.md)
- [GitHub Issues](https://github.com/biggora/caminte/issues)
