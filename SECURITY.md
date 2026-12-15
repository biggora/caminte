# CaminteJS Security Best Practices

This guide covers security best practices when using CaminteJS ORM in your applications.

## Table of Contents

- [SQL Injection Prevention](#sql-injection-prevention)
- [Credential Management](#credential-management)
- [Input Validation](#input-validation)
- [Session Security](#session-security)
- [Error Handling](#error-handling)
- [Configuration Security](#configuration-security)
- [Dependencies](#dependencies)

---

## SQL Injection Prevention

CaminteJS provides built-in protection against SQL injection through parameterized queries and input validation.

### Use Parameterized Queries

Always use CaminteJS's query builder instead of raw SQL:

```javascript
// ✅ Good - Parameterized query
User.find({
    where: {
        email: userInput
    }
}, callback);

// ❌ Bad - Raw SQL with user input
User.query('SELECT * FROM users WHERE email = "' + userInput + '"', callback);
```

### Validate Identifiers

A query built by CaminteJS validates the identifiers it takes from the
query itself: a column named in `where`, `order` or `fields` has to be a
plain identifier or a property of the model, and anything else is refused.
When you build an identifier of your own, the same check is available from
the utilities module (an internal module, not part of the public API):

```javascript
const { security } = require('caminte/lib/utils');

// Validate SQL identifiers
if (!security.isValidIdentifier(tableName)) {
    throw new Error('Invalid table name');
}

// Escape identifiers when needed
const escapedName = security.escapeIdentifier(tableName);
```

### What is not checked

CaminteJS does not look for dangerous patterns in the values of a query.
It does not have to: a value is never written into the text of a query. It
is sent to the database as a bound parameter, so SQL comments, keywords,
statement separators and quotes in a value are just data.

The names of models and properties are checked instead: they must be plain
identifiers (letters, digits and underscores, not starting with a digit),
and the names `__proto__`, `constructor` and `prototype` are refused.

---

## Credential Management

### Environment Variables

Never hardcode database credentials in your code:

```javascript
// ❌ Bad - Hardcoded credentials
const schema = new Schema('mysql', {
    host: 'localhost',
    database: 'myapp',
    username: 'admin',        // Don't do this!
    password: 'password123'   // Don't do this!
});
```

Instead, use environment variables:

```javascript
// ✅ Good - Environment variables
require('dotenv').config();

const schema = new Schema('mysql', {
    host: process.env.DB_HOST || 'localhost',
    database: process.env.DB_NAME || 'myapp',
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD
});
```

### .env File Pattern

Create a `.env` file in your project root:

```env
# Database Configuration
DB_HOST=localhost
DB_NAME=myapp
DB_USER=app_user
DB_PASSWORD=your_secure_password

# Environment
NODE_ENV=production
```

Add `.env` to your `.gitignore`:

```
# .gitignore
.env
.env.local
.env.production
```

### Connection String Security

When using connection strings, be careful about logging:

```javascript
// Connection strings are automatically sanitized in error logs
const schema = new Schema('mongodb', {
    url: process.env.MONGODB_URI
});
```

---

## Input Validation

### Validate Model Names

The command line tools (`caminte-cli`, `caminte-generator`) validate every
name they receive before it reaches a file path or generated code:

```javascript
const validator = require('caminte-cli/lib/validator');

// Validate model name
const validation = validator.validateModelName(userInput);
if (!validation.valid) {
    throw new Error(validation.error);
}

// Validate field name
const fieldValidation = validator.validateFieldName(userField);
if (!fieldValidation.valid) {
    throw new Error(fieldValidation.error);
}

// Validate file path
const pathValidation = validator.validateFilePath(userPath);
if (!pathValidation.valid) {
    throw new Error(pathValidation.error);
}
```

### Reserved Keywords

The command line tools refuse SQL reserved keywords (`SELECT`, `INSERT`,
`DROP`, `UNION`, ...) as names of models and fields when they generate code.
The ORM itself keeps no keyword list: it checks that a name is a plain
identifier, and it quotes the identifiers where the query language needs it.

### Values are Bound Parameters

Values are never concatenated into a query. Every value of a `where`, a
`create` or an `update` is sent to the database as a bound parameter, so a
string like the one below is stored as data and cannot end the statement.
No value is rejected for its characters: validate input for your own
reasons, not for the safety of the query.

```javascript
User.create({
    name: 'John',
    role: 'admin',
    status: 1
});
```

---

## Session Security

When using `connect-caminte` for session storage:

### Secure Session Configuration

```javascript
const session = require('express-session');
const CaminteStore = require('connect-caminte')(session);

app.use(session({
    secret: process.env.SESSION_SECRET,  // Use strong random secret
    resave: false,
    saveUninitialized: false,
    store: new CaminteStore({
        driver: 'mongodb',
        db: {
            host: process.env.DB_HOST,
            database: 'sessions'
        },
        maxAge: 24 * 60 * 60 * 1000,  // 24 hours
        clear_interval: 3600          // Cleanup every hour (in seconds)
    }),
    cookie: {
        secure: process.env.NODE_ENV === 'production',  // HTTPS only in production
        httpOnly: true,   // Prevent JavaScript access
        sameSite: 'lax',  // CSRF protection
        maxAge: 24 * 60 * 60 * 1000
    }
}));
```

### Session Cleanup

Always implement cleanup to prevent memory leaks:

```javascript
const store = new CaminteStore({
    driver: 'mongodb',
    db: { host: '127.0.0.1', database: 'sessions' }
});

// On shutdown
process.on('SIGTERM', () => {
    store.cleanup(() => {
        console.log('Session store cleaned up');
        process.exit(0);
    });
});
```

---

## Error Handling

### Credential Sanitization

The messages CaminteJS logs itself have credential-looking parts replaced:

```javascript
// Logged by the adapter, through safeErrorLog, when nobody listens to
// the `error` event of the schema
// Original:  "Access denied for user 'admin'@'localhost' using password: YES"
// Logged:    "[MySQL] Access denied for user 'admin'@'localhost' using [REDACTED_CREDENTIAL]"
```

An error handed to your callback is the driver's own error. Do not log it
verbatim, and never log the settings of a schema: they hold the password.

### Verbose Logging

Only enable verbose logging in development:

```bash
# Development
export DEBUG=caminte
export NODE_ENV=development

# Production
export NODE_ENV=production
```

### Custom Error Handling

```javascript
const { ValidationError, ConnectionError } = require('caminte');

try {
    const user = await User.create(data);
} catch (err) {
    if (err instanceof ValidationError) {
        // Validation errors are safe to log
        console.error('Validation failed:', err.details);
    } else if (err instanceof ConnectionError) {
        // one the application wrapped itself: a driver's error is not
        // sanitized, and should not be logged as it is
        console.error('Database error:', err.message);
    }
}
```

---

## Configuration Security

### File Permissions

Ensure configuration files have proper permissions:

```bash
# Restrict file permissions
chmod 600 .env
chmod 600 config/database.js
```

### Production Checklist

- [ ] Use strong passwords (16+ characters, mixed case, numbers, symbols)
- [ ] Enable SSL/TLS for database connections
- [ ] Set `NODE_ENV=production`
- [ ] Disable verbose logging
- [ ] Use connection pooling
- [ ] Enable rate limiting
- [ ] Implement request validation
- [ ] Use HTTPS in production
- [ ] Set secure cookie flags
- [ ] Implement CORS correctly
- [ ] Keep dependencies updated

---

## Dependencies

### Regular Updates

Keep dependencies updated to get security patches:

```bash
# Check for vulnerabilities
npm audit

# Fix vulnerabilities
npm audit fix

# Update dependencies
npm update
```

### Security Scanning

Integrate security scanning in your CI pipeline. The workflow of this
repository (`.github/workflows/ci.yml`) has an audit job that runs on
every push; caminte has no runtime dependency, so it audits only those:

```yaml
  audit:
    name: Dependency audit
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - run: npm ci
      - run: npm audit --omit=dev --audit-level=high
```

The development dependencies are what `npm audit` without `--omit=dev`
looks at; Dependabot keeps them current and opens an alert for each advisory.

---

## Common Security Pitfalls

### 1. Trusting Client-Side Input

```javascript
// ❌ Bad - Trusting client input
app.post('/users', (req, res) => {
    User.create(req.body, callback);  // User could send anything!
});

// ✅ Good - Validating and whitelisting
app.post('/users', (req, res) => {
    const allowedFields = ['name', 'email', 'password'];
    const userData = {};

    allowedFields.forEach(field => {
        if (req.body[field]) {
            userData[field] = req.body[field];
        }
    });

    User.create(userData, callback);
});
```

### 2. Exposing Sensitive Data in Logs

```javascript
// ❌ Bad - Logging full user object
console.log('User created:', user);

// ✅ Good - Logging only safe data
console.log('User created:', {
    id: user.id,
    name: user.name
    // Don't log password, email, etc.
});
```

### 3. Ignoring Validation Errors

```javascript
// ❌ Bad - no await: the function returns before the query ran, and the
// catch block never sees an error
try {
    User.create(data);
} catch (err) {
    // Error ignored
}

// ✅ Good - Handling validation
try {
    const user = await User.create(data);
} catch (err) {
    if (err instanceof ValidationError) {
        return res.status(400).json({
            error: 'Validation failed',
            details: err.details
        });
    }
    throw err;
}
```

---

## Security Resources

- [Node.js Security Best Practices](https://nodejs.org/en/docs/guides/security/)
- [OWASP Node.js Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Nodejs_Security_Cheat_Sheet.html)
- [npm Security](https://docs.npmjs.com/cli/audit)

---

## Reporting Security Issues

If you discover a security vulnerability in CaminteJS, do not open a public
issue. Send an email to **aleksej@gordejev.lv** instead.

---

## License

MIT - See [LICENSE](./LICENSE) for details.
