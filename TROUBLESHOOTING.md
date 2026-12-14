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

**Problem:** `ER_BAD_DB_ERROR` or similar errors.

**Solution:**

Create the database first:

```bash
# MySQL
mysql -u root -p
CREATE DATABASE myapp;

# PostgreSQL
psql -U postgres
CREATE DATABASE myapp;

# MongoDB
mongo
use myapp
```

---

## Model Definition Issues

### Issue: Model not found

**Problem:** `Schema has no model for 'User'`

**Cause:** Model name case sensitivity or model not defined.

**Solution:**

```javascript
// Define models before using them
var User = schema.define('User', {
    name: String,
    email: String
});

// Access through the schema, under the name the model was defined with
var User = schema.models.User;

// Or use the class the definition returned
var user = new User({name: 'John'});
```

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

```javascript
const { ValidationError } = require('caminte');

User.create({
    name: '',  // Empty name - violates presence validation
    email: 'invalid-email'  // Invalid format
}, function (err, user) {
    if (err instanceof ValidationError) {
        console.error('Validation failed:', err.details);
        // {
        //   field: 'email',
        //   constraint: 'email',
        //   value: 'invalid-email'
        // }
    }
});
```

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

// Debug the query
User.find({ where: { name: 'John' }})
    .order('created DESC')
    .limit(10)
    .all(function (err, users) {
        console.log('Query result:', users);
    });
```

### Issue: `undefined is not a function`

**Problem:** Calling methods on undefined results.

**Cause:** Not waiting for async operations.

**Solution:**

```javascript
// ❌ Bad - Synchronous call to async operation
var users = User.all();  // Returns undefined
console.log(users.length);  // Error

// ✅ Good - Use callback or async/await
User.all(function (err, users) {
    console.log(users.length);
});

// Or with async/await
const found = await User.all();
console.log(found.length);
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
- MongoDB adapter now uses `ObjectId` (not `ObjectID`)
- PostgreSQL adapter uses `Client` API (not `pg.connect`)
- Redis adapter requires explicit `connect()` call
- Error handling uses new custom error classes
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

```javascript
// Redis v4 requires explicit connect()
const schema = new Schema('redis', {
    host: 'localhost',
    port: 6379,
    database: 0
});

schema.on('connected', function () {
    console.log('Redis connected!');
});

schema.on('error', function (err) {
    console.error('Redis error:', err);
});
```

### MySQL

#### Issue: `mysql` package not found

```javascript
// MySQL adapter now uses mysql2
// Install it with: npm install mysql2 --save

// Configuration remains the same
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

```javascript
// Make sure directory exists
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

---

## Debug Mode

Enable debug logging to troubleshoot issues:

```bash
# Enable verbose logging
export DEBUG=caminte:*

# Run your application
node app.js
```

Or in code:

```javascript
process.env.DEBUG = 'caminte:*';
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
| `Adapter not defined` | Adapter not installed | Install adapter package (e.g., `npm install pg`) |
| `Schema has no model for 'User'` | Model not defined or wrong case | Define model with `schema.define('User', ...)` |
| `ECONNREFUSED` | Database not running | Start database server |
| `Unsupported where operator "..."` | Unknown operator in a `where` condition (SQL adapters, cassandra, arango, neo4j, couchbase) | Use a known operator: gt, gte, lt, lte, ne, neq, like, nlike, regex, between, in, inq, nin |
| `ER_ACCESS_DENIED_ERROR` | Wrong credentials | Check username/password |
| `Invalid session ID format` | Session ID malformed | Session IDs must be 16-128 chars, alphanumeric |
| `ValidationError` | Validation failed | Check validation rules and data |

---

## See Also

- [Error Handling Guide](./docs/ERROR-HANDLING.md)
- [Security Best Practices](./SECURITY.md)
- [Migration Guide](./MIGRATION.md)
- [GitHub Issues](https://github.com/biggora/caminte/issues)
