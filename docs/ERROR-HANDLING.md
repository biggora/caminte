# CaminteJS Error Handling Guide

This guide explains error handling patterns in CaminteJS and how to work with custom error classes.

## Error Classes

CaminteJS provides custom error classes that extend the base `CaminteError` class:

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
errorCodes.INVALID_CONFIGURATION // Invalid configuration
```

## Error Handling Patterns

### Pattern 1: Try-Catch with Specific Error Types

```javascript
const { ValidationError, ConnectionError } = require('caminte');

try {
    const user = await User.create(data);
} catch (err) {
    if (err instanceof ValidationError) {
        // Handle validation errors
        console.error('Validation failed:', err.details);
    } else if (err instanceof ConnectionError) {
        // Handle connection errors
        console.error('Database connection failed');
    } else {
        // Handle other errors
        console.error('Unexpected error:', err.message);
    }
}
```

### Pattern 2: Error Code Checking

```javascript
const { errorCodes } = require('caminte');

User.create(data, function (err, user) {
    if (err) {
        switch (err.code) {
            case errorCodes.VALIDATION_ERROR:
                console.error('Validation failed:', err.details);
                break;
            case errorCodes.DUPLICATE_KEY:
                console.error('Duplicate field:', err.field);
                break;
            case errorCodes.CONNECTION_ERROR:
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

### Pattern 3: Async/Await with Error Handling

```javascript
const { ValidationError, NotFoundError } = require('caminte');

async function findUser(userId) {
    try {
        const user = await User.findById(userId);
        if (!user) {
            throw new NotFoundError('User not found', 'User', userId);
        }
        return user;
    } catch (err) {
        if (err instanceof NotFoundError) {
            console.error('User not found:', err.id);
        } else {
            console.error('Database error:', err.message);
        }
        throw err; // Re-throw for caller to handle
    }
}
```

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

CaminteJS automatically sanitizes error messages to prevent credential exposure:

```javascript
// Error messages are sanitized in production mode
// Credentials are replaced with [REDACTED_CREDENTIAL]
```

To enable verbose error logging (development only):

```bash
# Enable verbose logging
export DEBUG=caminte
# or
export VERBOSE=true
# or
export NODE_ENV=development
```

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
