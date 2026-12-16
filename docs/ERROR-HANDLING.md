# CaminteJS Error Handling Guide

This guide explains error handling patterns in CaminteJS and how to work with custom error classes.

## Error Classes

CaminteJS provides custom error classes that extend the base `CaminteError` class.
The examples below construct them by hand, the way an application of your
own would; which of them caminte raises itself is said under
[Error Handling Patterns](#what-the-library-raises-and-what-the-driver-does).

### CaminteError

The base error class for all CaminteJS errors.

```javascript
const { CaminteError } = require('caminte');

throw new CaminteError('Something went wrong', 'CUSTOM_CODE');
```

### ValidationError

Raised when model validation fails.

```javascript
const { ValidationError } = require('caminte');

// Example: Validation failed for a field
const error = new ValidationError('Email is required', {
    field: 'email',
    constraint: 'presence',
    value: null
});

throw error;
```

### ConnectionError

Raised when database connection fails.

```javascript
const { ConnectionError } = require('caminte');

// Example: Database connection failed
const error = new ConnectionError(
    'Failed to connect to database',
    'mysql',
    originalError  // The original Error object
);

throw error;
```

### QueryError

Raised when a database query fails.

```javascript
const { QueryError } = require('caminte');

// Example: Query execution failed
const error = new QueryError(
    'Query execution failed',
    'SELECT * FROM users WHERE id = ?',  // The query
    [123],                               // Query parameters
    originalError                        // The original Error object
);

throw error;
```

### AdapterError

Raised when an adapter-specific error occurs.

```javascript
const { AdapterError } = require('caminte');

// Example: Adapter not found
const error = new AdapterError(
    'Adapter "mongodb" not found',
    'mongodb',
    originalError
);

throw error;
```

### NotFoundError

Raised when a requested record is not found.

```javascript
const { NotFoundError } = require('caminte');

// Example: Record not found
const error = new NotFoundError(
    'User not found',
    'User',
    123  // The ID that was not found
);

throw error;
```

### DuplicateKeyError

Raised when a unique constraint violation occurs.

```javascript
const { DuplicateKeyError } = require('caminte');

// Example: Duplicate email
const error = new DuplicateKeyError(
    'Email already exists',
    'email',
    'user@example.com'  // The duplicate value
);

throw error;
```

## Error Codes

Each error has a `code` property that can be used for programmatic error handling:

```javascript
const { errorCodes } = require('caminte');

// Available error codes:
errorCodes.VALIDATION_ERROR      // Validation failed
errorCodes.CONNECTION_ERROR      // Database connection failed
errorCodes.QUERY_ERROR          // Query execution failed
errorCodes.ADAPTER_ERROR        // Adapter-specific error
errorCodes.NOT_FOUND            // Record not found
errorCodes.DUPLICATE_KEY        // Unique constraint violation
errorCodes.TIMEOUT              // Operation timeout
errorCodes.PERMISSION_DENIED    // Permission denied
errorCodes.UNKNOWN_ADAPTER      // Unknown database adapter
errorCodes.DRIVER_NOT_INSTALLED // Adapter's npm driver is not installed
errorCodes.INVALID_CONFIGURATION // Invalid configuration
```

## Adapter loading errors

The loader distinguishes missing packages from errors inside installed
packages. Loading failures are synchronous and can be caught around
`new Schema(name, settings)`.

| Failure | Error | Details |
|---------|-------|---------|
| Unknown built-in name and no installed external adapter | `AdapterError`, code `UNKNOWN_ADAPTER` | `adapter`, attempted `module`, original resolution `cause`; message lists built-in names |
| The selected adapter's driver is absent | `AdapterError`, code `DRIVER_NOT_INSTALLED` | `adapter`, driver `module`, original resolution `cause`; message names the actual npm driver |
| An installed module has a broken entry point, missing transitive dependency, syntax error or native binary failure | Original error, unchanged | Original code, message, stack and any existing cause |

No package installation command is inferred from an unknown adapter name.
External adapters still load as `caminte-<name>`. Adapter objects and absolute
paths remain supported. All these errors remain `instanceof Error`; existing
`AdapterError` construction still defaults to code `ADAPTER_ERROR`.

```javascript
const { Schema, AdapterError, errorCodes } = require('caminte');

try {
    const schema = new Schema('postgresql', settings);
    // Use schema and close it with schema.disconnect() when finished.
} catch (error) {
    if (error instanceof AdapterError && error.code === errorCodes.DRIVER_NOT_INSTALLED) {
        console.error('Install the driver:', error.module);
    } else {
        // Includes original errors from installed modules, such as ERR_DLOPEN_FAILED.
        console.error(error);
    }
}
```

## Error Handling Patterns

### What the library raises, and what the driver does

Three of the classes are raised by caminte itself:

| Class | Where | What it carries |
|-------|-------|-----------------|
| `ValidationError` | `save`, `create`, `updateAttributes` and `updateAttribute` on an invalid instance | `details.instance`: the instance, whose `errors` holds a message per property |
| `NotFoundError` | `destroyById` when there is no record with that id | `model` and `id` |
| `AdapterError` | A method the adapter does not have: `Model.query()` on memory, `Model.update()` on memory, http and riak, `ensureIndex()` where there is none, a transaction outside MySQL and MariaDB | `adapter` |
| `AdapterError` | Adapter or driver loading, described above | `code`, `adapter`, `module`, `cause` |

```javascript
try {
  await User.create({ name: '', email: 'not-an-email' });
} catch (err) {
  if (err instanceof ValidationError) {
    console.log(err.details.instance.errors);
    // { name: ["can't be blank"], email: ["is invalid"] }
  }
}
```

Everything else is the driver's own error: a duplicate key comes as
`ER_DUP_ENTRY` on MySQL, a refused connection as `ECONNREFUSED`, a failed
statement with the code of the database. `ConnectionError`, `QueryError`
and `DuplicateKeyError` are not raised by caminte; they are there for an
application that wants to wrap a driver's error in one of its own.

### Pattern 1: Try-Catch with Specific Error Types

```javascript
const { ValidationError, NotFoundError } = require('caminte');

try {
  const user = await User.create(data);
  await User.destroyById(user.id);
} catch (err) {
  if (err instanceof ValidationError) {
    // Handle validation errors
    console.error('Validation failed:', err.details.instance.errors);
  } else if (err instanceof NotFoundError) {
    console.error('No such record:', err.model, err.id);
  } else {
    // A driver's error: its code tells what went wrong
    console.error('Unexpected error:', err.code, err.message);
  }
}
```

### Pattern 2: The Code of an Error

```javascript
const { errorCodes } = require('caminte');

User.create(data, function (err, user) {
    if (err) {
        switch (err.code) {
            case errorCodes.VALIDATION_ERROR:
                console.error('Validation failed:', err.details.instance.errors);
                break;
            case 'ER_DUP_ENTRY':
                // MySQL: a unique index refused the record
                console.error('Duplicate field');
                break;
            case 'ECONNREFUSED':
                console.error('Cannot connect to database');
                break;
            default:
                console.error('Unknown error:', err.message);
        }
        return;
    }
    console.log('User created:', user);
});
```

The codes of caminte are the ones listed above. A driver's error keeps the
code of the driver, which is why the other two cases are strings of the
database.

### Pattern 3: Async/Await with Error Handling

```javascript
const { NotFoundError } = require('caminte');

async function deleteUser(userId) {
    try {
        await User.destroyById(userId);
    } catch (err) {
        if (err instanceof NotFoundError) {
            console.error('User not found:', err.id);
            return;
        }
        throw err; // Re-throw for caller to handle
    }
}
```

`findById` is not an error case: it answers `null` for an id that is not
there.

## Best Practices

### 1. Always Handle Errors

```javascript
// Bad - ignoring errors
User.findById(id, function (err, user) {
    console.log(user);  // What if err is set?
});

// Good - handling errors
User.findById(id, function (err, user) {
    if (err) {
        console.error('Error finding user:', err.message);
        return;
    }
    console.log(user);
});
```

### 2. Use Specific Error Types

```javascript
// Bad - generic Error
throw new Error('Invalid email');

// Good - specific ValidationError
throw new ValidationError('Email is required', {
    field: 'email',
    constraint: 'presence'
});
```

### 3. Include Context in Errors

```javascript
// Bad - no context
throw new ValidationError('Validation failed');

// Good - includes field, constraint, and value
throw new ValidationError('Email is required', {
    field: 'email',
    constraint: 'presence',
    value: null
});
```

### 4. Preserve Original Errors

```javascript
// When wrapping errors, preserve the original
try {
    await db.connect();
} catch (dbErr) {
    throw new ConnectionError(
        'Failed to connect to database',
        'mysql',
        dbErr  // Preserve original error
    );
}
```

### 5. Don't Swallow Errors

```javascript
// Bad - swallowing errors
try {
    await User.create(data);
} catch (err) {
    // Error is silently ignored
}

// Good - propagate or handle
try {
    await User.create(data);
} catch (err) {
    console.error('Failed to create user:', err.message);
    throw err;  // Re-throw for caller to handle
}
```

## Security Considerations

The errors caminte logs itself are sanitized: when an adapter fails to
connect and nobody listens to the `error` event of the schema, it prints
the message with credential-looking parts replaced:

```javascript
// Logged by the adapter, through safeErrorLog
// Original:  "Access denied for user 'admin'@'localhost' using password: YES"
// Logged:    "[MySQL] Access denied for user [REDACTED_CREDENTIAL]"

// An error handed to a callback is the driver's own error, as it is
```

Do not log such an error verbatim, and never log the settings of a
schema: they hold the password.

To enable verbose logging (development only):

```bash
# Enable verbose logging
export DEBUG=caminte
# or
export VERBOSE=true
# or
export NODE_ENV=development
```

In verbose mode the adapter logs the whole error.

## Migration Guide

### From Generic Errors to Custom Errors

Before:
```javascript
callback(new Error('Validation failed'));
```

After:
```javascript
const { ValidationError } = require('caminte');
callback(new ValidationError('Email is required', {
    field: 'email',
    constraint: 'presence'
}));
```

### From console.log to Proper Error Handling

Before:
```javascript
if (err) {
    console.log(err);
}
```

After:
```javascript
if (err) {
    return callback(err);
}
```

## See Also

- [Security Best Practices](../SECURITY.md)
- [API Documentation](../README.md)
- [Contributing Guidelines](../CONTRIBUTING.md)
