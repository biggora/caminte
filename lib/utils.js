/**
 * CaminteJS Error Classes
 * Custom error types with error codes for programmatic handling
 */

/**
 * Set up inheritance between two classes
 * @param {Function} newClass - Child class
 * @param {Function} baseClass - Parent class
 */
exports.inherits = function(newClass, baseClass) {
    Object.setPrototypeOf(newClass, baseClass);
    Object.setPrototypeOf(newClass.prototype, baseClass.prototype);
};

/**
 * Base CaminteError class
 * @class
 * @param {string} message - Error message
 * @param {string} code - Error code
 * @param {Error} [cause] - Original error that caused this error
 */
function CaminteError(message, code, cause) {
    Error.call(this);
    Error.captureStackTrace(this, this.constructor);
    this.name = this.constructor.name;
    this.message = message || 'An error occurred in CaminteJS';
    this.code = code || 'CAMINTE_ERROR';
    this.cause = cause;
    this.date = new Date();
}

// Inherit from Error
exports.inherits(CaminteError, Error);
CaminteError.prototype = Object.create(Error.prototype);
CaminteError.prototype.constructor = CaminteError;

/**
 * ValidationError - Raised when model validation fails
 * @class
 * @param {string} message - Error message
 * @param {Object} [details] - Validation error details
 */
function ValidationError(message, details) {
    CaminteError.call(this, message, 'VALIDATION_ERROR');
    details = details || {};
    this.details = details;
    this.field = details.field || null;
    this.value = details.value !== undefined ? details.value : null;
    this.constraint = details.constraint || null;
}

ValidationError.prototype = Object.create(CaminteError.prototype);
ValidationError.prototype.constructor = ValidationError;

/**
 * ConnectionError - Raised when database connection fails
 * @class
 * @param {string} message - Error message
 * @param {string} [adapter] - Database adapter name
 * @param {Error} [cause] - Original error
 */
function ConnectionError(message, adapter, cause) {
    CaminteError.call(this, message, 'CONNECTION_ERROR', cause);
    this.adapter = adapter || null;
    this.retryable = true;
}

ConnectionError.prototype = Object.create(CaminteError.prototype);
ConnectionError.prototype.constructor = ConnectionError;

/**
 * QueryError - Raised when database query fails
 * @class
 * @param {string} message - Error message
 * @param {string} [query] - Failed query
 * @param {Object} [params] - Query parameters
 * @param {Error} [cause] - Original error
 */
function QueryError(message, query, params, cause) {
    CaminteError.call(this, message, 'QUERY_ERROR', cause);
    this.query = query || null;
    this.params = params || null;
}

QueryError.prototype = Object.create(CaminteError.prototype);
QueryError.prototype.constructor = QueryError;

/**
 * AdapterError - Raised when adapter-specific error occurs
 * @class
 * @param {string} message - Error message
 * @param {string} [adapter] - Database adapter name
 * @param {Error} [cause] - Original error
 */
function AdapterError(message, adapter, cause) {
    CaminteError.call(this, message, 'ADAPTER_ERROR', cause);
    this.adapter = adapter || null;
}

AdapterError.prototype = Object.create(CaminteError.prototype);
AdapterError.prototype.constructor = AdapterError;

/**
 * NotFoundError - Raised when a record is not found
 * @class
 * @param {string} message - Error message
 * @param {string} [model] - Model name
 * @param {number|string} [id] - Record ID
 */
function NotFoundError(message, model, id) {
    CaminteError.call(this, message, 'NOT_FOUND');
    this.model = model || null;
    this.id = id || null;
}

NotFoundError.prototype = Object.create(CaminteError.prototype);
NotFoundError.prototype.constructor = NotFoundError;

/**
 * DuplicateKeyError - Raised when unique constraint violation occurs
 * @class
 * @param {string} message - Error message
 * @param {string} [field] - Field name
 * @param {*} [value] - Duplicate value
 */
function DuplicateKeyError(message, field, value) {
    CaminteError.call(this, message, 'DUPLICATE_KEY');
    this.field = field || null;
    this.value = value !== undefined ? value : null;
}

DuplicateKeyError.prototype = Object.create(CaminteError.prototype);
DuplicateKeyError.prototype.constructor = DuplicateKeyError;

/**
 * Export error classes
 */
exports.errors = {
    CaminteError: CaminteError,
    ValidationError: ValidationError,
    ConnectionError: ConnectionError,
    QueryError: QueryError,
    AdapterError: AdapterError,
    NotFoundError: NotFoundError,
    DuplicateKeyError: DuplicateKeyError
};

/**
 * Error codes enumeration for programmatic error handling
 */
exports.errorCodes = {
    CAMINTE_ERROR: 'CAMINTE_ERROR',
    VALIDATION_ERROR: 'VALIDATION_ERROR',
    CONNECTION_ERROR: 'CONNECTION_ERROR',
    QUERY_ERROR: 'QUERY_ERROR',
    ADAPTER_ERROR: 'ADAPTER_ERROR',
    NOT_FOUND: 'NOT_FOUND',
    DUPLICATE_KEY: 'DUPLICATE_KEY',
    TIMEOUT: 'TIMEOUT',
    PERMISSION_DENIED: 'PERMISSION_DENIED',
    UNKNOWN_ADAPTER: 'UNKNOWN_ADAPTER',
    DRIVER_NOT_INSTALLED: 'DRIVER_NOT_INSTALLED',
    INVALID_CONFIGURATION: 'INVALID_CONFIGURATION'
};

/**
 * Require a module without disguising failures inside an installed module.
 * @param {string} module - Module name to require
 * @returns {*} - The required module
 * @throws {AdapterError} - If the requested module itself is not installed
 * @throws {Error} - The original error when resolution or evaluation fails otherwise
 */
exports.safeRequire = function safeRequire(module) {
    let filename;
    try {
        filename = require.resolve(module);
    } catch (cause) {
        // A missing entry point in an installed package also has MODULE_NOT_FOUND,
        // but names that entry point rather than the requested package itself.
        if (cause.code !== 'MODULE_NOT_FOUND' || !cause.message.startsWith("Cannot find module '" + module + "'")) {
            throw cause;
        }
        const err = new AdapterError('Database driver ' + module + ' is not installed. Run "npm install ' + module + '".', undefined, cause);
        err.code = exports.errorCodes.DRIVER_NOT_INSTALLED;
        err.module = module;
        throw err;
    }
    return require(filename);
};

/**
 * Copy the own enumerable properties of `source` into `target`.
 *
 * Unlike a `for…in` loop this ignores inherited properties and refuses the
 * keys `__proto__`, `constructor` and `prototype`, so a payload parsed from
 * untrusted JSON (`{"__proto__": {...}}` yields a real own key) cannot change
 * the prototype of the target or inject inherited properties into a model.
 *
 * @param {Object} target - Object to copy into (created when falsy)
 * @param {Object} source - Object to copy from
 * @returns {Object} - The target
 */
exports.extend = function extend(target, source) {
    target = target || {};
    if (!source || typeof source !== 'object') {
        return target;
    }
    Object.keys(source).forEach(function(key) {
        if (UNSAFE_KEYS.indexOf(key) === -1) {
            target[key] = source[key];
        }
    });
    return target;
};

/**
 * Get the connection state of an ORM adapter
 * @param {Object} orm - ORM schema instance
 * @returns {true|Error} - true if connected, Error if fatal error detected
 */
exports.getState = function getState(orm) {
    switch (orm.name) {
        case 'mysql':
        case 'mariadb':
            if (orm.client) {
                if (orm.client._protocol) {
                    if (orm.client._protocol._fatalError) {
                        if (orm.client._protocol._fatalError.fatal) {
                            return orm.client._protocol._fatalError;
                        }
                    }
                }
            }
            break;
    }
    return true;
};

/**
 * One dot-free identifier: ASCII letters, digits, underscores, not starting with a digit.
 * Declared without the `g` flag so `.test()` is stateless.
 */
const IDENTIFIER_PART_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

/**
 * A database or user name as the adapters quote it: up to 64 characters drawn
 * from letters, digits and `_ $ . - @`.
 */
const DATABASE_NAME_PATTERN = /^[a-zA-Z0-9_$][a-zA-Z0-9_$.@-]{0,63}$/;

/**
 * Own keys that must never be copied from one object onto another: assigning
 * them changes the prototype chain or the constructor of the target.
 */
const UNSAFE_KEYS = ['__proto__', 'constructor', 'prototype'];

/**
 * Tell whether a key is one every object answers to. Data parsed from
 * untrusted JSON can hold such a key, and writing it onto an object changes
 * what the object is, so it is left out wherever data is copied.
 *
 * @param {string} key - Key
 * @returns {boolean} - True for `__proto__`, `constructor` and `prototype`
 */
exports.isUnsafeKey = function isUnsafeKey(key) {
    return UNSAFE_KEYS.indexOf(key) !== -1;
};

/**
 * Tell whether `name` may be used as a column taken from a query (a `where`
 * key, `order`, `fields`, `group`): a plain identifier, or a property of the
 * model (those are chosen by the developer when the model is defined).
 *
 * @param {string} name - Column name
 * @param {Object} [props] - Properties of the model the query runs on
 * @returns {boolean} - True when the name is acceptable
 */
exports.isColumnName = function isColumnName(name, props) {
    if (typeof name !== 'string' || name.length === 0 || UNSAFE_KEYS.indexOf(name) !== -1) {
        return false;
    }
    if (exports.security.isValidIdentifier(name)) {
        return true;
    }
    return !!props && Object.prototype.hasOwnProperty.call(props, name);
};

/**
 * Quote an identifier the way the languages with backtick quoting read it
 * (AQL, Cypher, SQL++): a backtick inside the name is doubled.
 *
 * @param {string} name - Identifier, one that `isColumnName` accepted
 * @returns {string} - Quoted identifier
 */
exports.quoteName = function quoteName(name) {
    return '`' + String(name).replace(/`/g, '``') + '`';
};

/**
 * Names of the operators a `where` condition is made of.
 */
const WHERE_OPERATORS = ['gt', 'gte', 'lt', 'lte', 'ne', 'neq', 'like', 'nlike', 'regex', 'between', 'in', 'inq', 'nin'];

/**
 * Tell whether `operator` is one of the `where` operators caminte knows,
 * whichever way an adapter evaluates it.
 *
 * @param {string} operator - Operator name
 * @returns {boolean} - True for a known operator
 */
exports.isWhereOperator = function isWhereOperator(operator) {
    return WHERE_OPERATORS.indexOf(operator) !== -1;
};

/**
 * Whether the primary keys of a model name its `id` column. A key may hold
 * several column names, comma separated, the way older models wrote them.
 *
 * @param {Object} settings - Settings of the model
 * @returns {boolean} - True when `id` is a primary key
 */
exports.primaryKeysNameId = function primaryKeysNameId(settings) {
    const keys = settings && settings.primaryKeys;
    if (!Array.isArray(keys)) {
        return false;
    }
    return keys.some((key) => String(key).split(/\s*,\s*/).indexOf('id') !== -1);
};

/**
 * Whether a model brings its own `id` column: it declares `id` as a property
 * and names it a primary key. The column is created from the property, and a
 * record is written with the id it brings; an integer one is still generated
 * the way caminte's own key is.
 *
 * @param {Object} properties - Properties of the model
 * @param {Object} settings - Settings of the model
 * @returns {boolean} - True for a declared `id` that is a primary key
 */
exports.declaresId = function declaresId(properties, settings) {
    return !!properties && Object.prototype.hasOwnProperty.call(properties, 'id') &&
        exports.primaryKeysNameId(settings);
};

/**
 * The condition a query was given, whichever way it was written: as it is
 * (`count({active: true})`, the way the model hands the condition of `count`
 * and `update` over to an adapter) or inside a `where` (`{where: {active: true}}`,
 * the way a filter holds it).
 *
 * @param {Object} cond - Condition, or the filter holding it
 * @returns {Object|undefined} - The condition, or undefined for none
 */
exports.conditionOf = function conditionOf(cond) {
    if (!cond || typeof cond !== 'object' || Array.isArray(cond)) {
        return undefined;
    }
    return Object.prototype.hasOwnProperty.call(cond, 'where') ? cond.where : cond;
};

/**
 * The filter the adapters take for a condition given as it was written:
 * `remove({name: 'x'})` is `remove({where: {name: 'x'}})`. A filter is given
 * back as it is, and so is anything that is not a plain condition — an empty
 * object included, which an adapter may refuse.
 *
 * @param {Object} cond - Condition or filter
 * @returns {Object} - The filter
 */
exports.filterOf = function filterOf(cond) {
    if (!cond || typeof cond !== 'object' || Array.isArray(cond) ||
        Object.prototype.hasOwnProperty.call(cond, 'where') || Object.keys(cond).length === 0) {
        return cond;
    }
    return { where: cond };
};

/**
 * Security utilities for SQL injection prevention
 */
exports.security = {
    /**
     * Validate SQL identifier (table name, column name, database name).
     *
     * A whitelist check: every dot-separated part must consist of ASCII letters,
     * digits and underscores only and must not start with a digit. That alone
     * excludes quotes, whitespace, comments, statement separators and backslashes,
     * so the result does not depend on any pattern list. Identifiers that would
     * reach `Object.prototype` through a merge are rejected explicitly.
     *
     * The check is stateless: no `g`-flagged regex is reused, so the result for a
     * given identifier never depends on earlier calls.
     *
     * @param {string} identifier - The identifier to validate
     * @returns {boolean} - True if valid, false otherwise
     */
    isValidIdentifier: function(identifier) {
        if (typeof identifier !== 'string') {
            return false;
        }
        if (identifier.length === 0 || identifier.length > 64) {
            return false;
        }
        const parts = identifier.split('.');
        for (let i = 0; i < parts.length; i++) {
            if (!IDENTIFIER_PART_PATTERN.test(parts[i])) {
                return false;
            }
            if (UNSAFE_KEYS.indexOf(parts[i].toLowerCase()) !== -1) {
                return false;
            }
        }
        return true;
    },

    /**
     * Escape SQL identifier using backticks (MySQL-style)
     * @param {string} identifier - The identifier to escape
     * @returns {string} - Escaped identifier
     */
    escapeIdentifier: function(identifier) {
        if (!this.isValidIdentifier(identifier)) {
            throw new Error('Invalid SQL identifier: ' + identifier);
        }
        // Escape backticks by doubling them and wrap in backticks
        return '`' + identifier.replace(/`/g, '``') + '`';
    },

    /**
     * Validate model name
     * @param {string} modelName - The model name to validate
     * @returns {boolean} - True if valid, false otherwise
     */
    isValidModelName: function(modelName) {
        return this.isValidIdentifier(modelName) && modelName.length <= 64;
    },

    /**
     * Validate a database name or user name.
     *
     * The name is quoted by the adapters before it reaches SQL, so letters,
     * digits and `_ $ . - @` are fine (`my-app`, `db.example.com`); a quote, a
     * space, a semicolon or a comment marker is not.
     *
     * @param {string} dbName - The database name to validate
     * @returns {boolean} - True if valid, false otherwise
     */
    isValidDatabaseName: function(dbName) {
        if (typeof dbName !== 'string') {
            return false;
        }
        return DATABASE_NAME_PATTERN.test(dbName);
    },

    /**
     * Sanitize error message to prevent credential exposure
     * @param {Error|string} err - The error object or message
     * @param {string} adapterName - The database adapter name (for context)
     * @returns {string} - Sanitized error message
     */
    sanitizeErrorMessage: function(err, adapterName) {
        let msg = err;
        if (err && typeof err === 'object') {
            msg = err.message || err.toString();
        }
        if (typeof msg !== 'string') {
            msg = String(msg);
        }

        // Patterns that might expose credentials - remove or mask them
        const sensitivePatterns = [
            // Access denied patterns with passwords
            /access denied for\s+['"]?[\w-]+['"]?@['"]?[^'"\s]+['"]?\s+using password:\s*(yes|no)/gi,
            /password['"]?\s*[:=]\s*['"]?[^'"\s]+['"]?/gi,
            // Connection string patterns
            /mongodb:\/\/[^@]+@[^/]+/gi,
            /postgres:\/\/[^@]+@[^/]+/gi,
            /mysql:\/\/[^@]+@[^/]+/gi,
            // Host:port patterns with credentials
            /host[^'\s]*['"]?\s*[:=]\s*['"]?[^'"\s]+[:@][^'"\s]*['"]?/gi,
            // API keys and tokens
            /api[_-]?key['"]?\s*[:=]\s*['"]?[^'"\s]+['"]?/gi,
            /token['"]?\s*[:=]\s*['"]?[^'"\s]+['"]?/gi,
            // Auth patterns
            /authentication failed[^']*username[:\s]+[^'\s]+/gi,
            /login failed[^']*user[:\s]+[^'\s]+/gi,
            // Database connection strings (general)
            /(?:connect|connection)[^'\s]*['"]?\s*[:=]\s*['"]?[^'"\s]+@[^'"\s]+['"]?/gi
        ];

        let sanitized = msg;
        for (let i = 0; i < sensitivePatterns.length; i++) {
            sanitized = sanitized.replace(sensitivePatterns[i], '[REDACTED_CREDENTIAL]');
        }

        // Add adapter context if provided
        if (adapterName && sanitized !== msg) {
            sanitized = '[' + adapterName + '] ' + sanitized;
        }

        return sanitized;
    },

    /**
     * Check if verbose logging is enabled via environment variables
     * @returns {boolean} - True if verbose logging is enabled
     */
    isVerboseLoggingEnabled: function() {
        return process.env.DEBUG === '*' ||
               process.env.DEBUG === 'caminte' ||
               process.env.DEBUG === 'caminte:*' ||
               process.env.VERBOSE === 'true' ||
               process.env.VERBOSE === '1' ||
               process.env.NODE_ENV === 'development';
    },

    /**
     * Safely log error messages, sanitizing credentials unless verbose mode is on
     * @param {Error|string} err - The error object or message
     * @param {string} adapterName - The database adapter name (for context)
     * @param {boolean} forceVerbose - Force verbose output regardless of env
     */
    safeErrorLog: function(err, adapterName, forceVerbose) {
        if (forceVerbose || this.isVerboseLoggingEnabled()) {
            // Verbose mode: log full error
            if (adapterName) {
                console.error('[' + adapterName + '] Error:', err);
            } else {
                console.error('Error:', err);
            }
        } else {
            // Production mode: sanitize error
            const sanitized = this.sanitizeErrorMessage(err, adapterName);
            console.error(sanitized);
        }
    }
};

/**
 * Async/Await Utilities
 * Helper functions for Promise-based operations with callback compatibility
 */
exports.async = {
    /**
     * Promisify a callback-based function
     * @param {Function} fn - Function with callback as last argument
     * @returns {Function} - Promise-returning function
     */
    promisify: function(fn) {
        return function() {
            const args = Array.prototype.slice.call(arguments);
            const self = this;
            return new Promise(function(resolve, reject) {
                args.push(function(err, result) {
                    if (err) {
                        reject(err);
                    } else {
                        resolve(result);
                    }
                });
                fn.apply(self, args);
            });
        };
    },

    /**
     * Wrap an async function to support both Promise and callback APIs
     * Returns a function that returns a Promise but also calls callback if provided
     * @param {Function} asyncFn - Async function to wrap
     * @returns {Function} - Function supporting both Promise and callback
     */
    callbackify: function(asyncFn) {
        return function() {
            const args = Array.prototype.slice.call(arguments);
            let callback = null;

            // Check if last argument is a callback function
            if (args.length > 0 && typeof args[args.length - 1] === 'function') {
                callback = args.pop();
            }

            const promise = asyncFn.apply(this, args);

            if (callback) {
                promise
                    .then(function(result) {
                        callback(null, result);
                    })
                    .catch(function(err) {
                        callback(err);
                    });
            }

            return promise;
        };
    },

    /**
     * Execute multiple async operations in parallel
     * @param {Array<Promise>} promises - Array of promises
     * @returns {Promise<Array>} - Promise resolving to array of results
     */
    parallel: function(promises) {
        return Promise.all(promises);
    },

    /**
     * Execute async operations in series
     * @param {Array<Function>} fns - Array of async functions
     * @returns {Promise<Array>} - Promise resolving to array of results
     */
    series: function(fns) {
        return fns.reduce(function(promise, fn) {
            return promise.then(function(results) {
                return fn().then(function(result) {
                    results.push(result);
                    return results;
                });
            });
        }, Promise.resolve([]));
    },

    /**
     * Wait for a specified time (for retries, delays)
     * @param {number} ms - Milliseconds to wait
     * @returns {Promise} - Promise that resolves after delay
     */
    delay: function(ms) {
        return new Promise(function(resolve) {
            setTimeout(resolve, ms);
        });
    },

    /**
     * Retry an async function with exponential backoff
     * @param {Function} fn - Async function to retry
     * @param {Object} options - Options: maxRetries, initialDelay, maxDelay
     * @returns {Promise} - Promise from successful execution
     */
    retry: function(fn, options) {
        options = options || {};
        const maxRetries = options.maxRetries || 3;
        const initialDelay = options.initialDelay || 100;
        const maxDelay = options.maxDelay || 5000;
        const self = this;

        return new Promise(function(resolve, reject) {
            let attempt = 0;

            function tryExecute() {
                fn()
                    .then(resolve)
                    .catch(function(err) {
                        attempt++;
                        if (attempt >= maxRetries) {
                            reject(err);
                        } else {
                            const delay = Math.min(initialDelay * Math.pow(2, attempt - 1), maxDelay);
                            self.delay(delay).then(tryExecute);
                        }
                    });
            }

            tryExecute();
        });
    },

    /**
     * Wrap a callback-style method to add Promise support while maintaining callback compatibility
     * The returned function will:
     * - Return a Promise if no callback is provided
     * - Call the callback if provided (and still return a Promise)
     * @param {Function} method - The method to wrap
     * @param {Object} context - The 'this' context for the method
     * @returns {Function} - Wrapped function
     */
    wrapMethod: function(method, context) {
        return function() {
            const args = Array.prototype.slice.call(arguments);
            let callback = null;
            const self = context || this;

            // Check if last argument is a callback
            if (args.length > 0 && typeof args[args.length - 1] === 'function') {
                callback = args.pop();
            }

            const promise = new Promise(function(resolve, reject) {
                args.push(function(err, result) {
                    if (err) {
                        reject(err);
                    } else {
                        resolve(result);
                    }
                });
                method.apply(self, args);
            });

            if (callback) {
                promise
                    .then(function(result) { callback(null, result); })
                    .catch(function(err) { callback(err); });
            }

            return promise;
        };
    }
};

/**
 * The type of a property, in lower case; empty for a column the model does
 * not define.
 *
 * @param {Object} prop - Property definition
 * @returns {string} - Type name
 */
exports.kindOf = function kindOf(prop) {
    return prop && prop.type && prop.type.name ? String(prop.type.name).toLowerCase() : '';
};

/**
 * The bytes a `Blob` property stores: a Buffer as it is, a string as its
 * bytes in UTF-8, an ArrayBuffer or a view of one as its bytes, and any
 * other value as its text in UTF-8.
 *
 * @param {*} val - Value
 * @returns {Buffer} - Bytes to store
 */
exports.toBytes = function toBytes(val) {
    if (Buffer.isBuffer(val)) {
        return val;
    }
    if (typeof val === 'string') {
        return Buffer.from(val, 'utf8');
    }
    if (ArrayBuffer.isView(val)) {
        return Buffer.from(val.buffer, val.byteOffset, val.byteLength);
    }
    if (val instanceof ArrayBuffer) {
        return Buffer.from(val);
    }
    return Buffer.from(String(val), 'utf8');
};

/**
 * Tell a condition object (`{gt: 5}`) from a value that happens to be an object.
 *
 * @param {*} value - Condition value
 * @returns {boolean} - True for a plain object
 */
function isPlainObject(value) {
    return value !== null && typeof value === 'object' && value.constructor === Object;
}
exports.isPlainObject = isPlainObject;

/**
 * Tell whether a plain object is made of `where` operators only.
 *
 * @param {Object} cond - Plain object
 * @returns {boolean} - True when every key is an operator and there is one
 */
function isOperatorObject(cond) {
    const keys = Object.keys(cond);
    return keys.length > 0 && keys.every(exports.isWhereOperator);
}
exports.isOperatorObject = isOperatorObject;

/**
 * The regular expression a condition stands for: a `RegExp`, or a
 * `/pattern/flags` string.
 *
 * @param {*} value - Pattern
 * @returns {RegExp|null} - The expression, or null for one that cannot be built
 */
function regexOf(value) {
    let pattern;
    let flags;
    if (typeof value === 'string') {
        const match = value.match(/^\/(.*)\/([a-z]*)$/);
        pattern = match ? match[1] : value;
        flags = match ? match[2] : '';
    } else if (value instanceof RegExp) {
        // the flags of a RegExp are not kept when it is built again
        pattern = value.source;
        flags = value.flags;
    } else {
        return null;
    }
    try {
        return new RegExp(pattern, flags);
    } catch (e) {
        return null;
    }
}
exports.regexOf = regexOf;

/**
 * The regular expression a SQL `LIKE` pattern stands for: `%` for any run of
 * characters, `_` for a single one.
 *
 * @param {string} pattern - LIKE pattern
 * @returns {RegExp} - The expression
 */
function likeRegExp(pattern) {
    const source = String(pattern)
        .replace(/[\\.^$|()[\]{}+*?]/g, '\\$&')
        .replace(/%/g, '.*')
        .replace(/_/g, '.');
    return new RegExp('^' + source + '$');
}

/**
 * -1, 0 or 1 of a difference.
 *
 * @param {number} difference - Difference
 * @returns {number} - Its sign
 */
function sign(difference) {
    return difference < 0 ? -1 : (difference > 0 ? 1 : 0);
}

/**
 * The boolean a condition names.
 *
 * @param {*} value - Value a condition names
 * @returns {boolean} - The boolean
 */
function asBoolean(value) {
    return value === true || value === 1 || value === '1' || value === 'true';
}
exports.asBoolean = asBoolean;

/**
 * The text a JSON document is stored or compared as.
 *
 * @param {*} value - Document, or the text it serializes to
 * @returns {string} - The text
 */
function jsonText(value) {
    return typeof value === 'string' ? value : JSON.stringify(value);
}

/**
 * Whether a value is the one a condition names. The one named is read the
 * way the value is written: a date, a number, a boolean or a text; a JSON
 * document by the text it serializes to.
 *
 * @param {*} actual - Value of a column
 * @param {*} expected - Value a condition names
 * @param {Object} [prop] - Property definition
 * @returns {boolean} - True when they are the same
 */
function alike(actual, expected, prop) {
    if (actual === null || actual === undefined || expected === null || expected === undefined) {
        return false;
    }
    if (exports.kindOf(prop) === 'json') {
        try {
            return jsonText(actual) === jsonText(expected);
        } catch (e) {
            return false;
        }
    }
    if (actual instanceof Date) {
        const date = expected instanceof Date ? expected : new Date(expected);
        return !isNaN(date.getTime()) && actual.getTime() === date.getTime();
    }
    if (typeof actual === 'number') {
        return expected !== '' && Number(expected) === actual;
    }
    if (typeof actual === 'boolean') {
        return asBoolean(expected) === actual;
    }
    if (typeof actual === 'string') {
        return (expected instanceof Date ? expected.toISOString() : String(expected)) === actual;
    }
    if (typeof actual === 'object') {
        try {
            return JSON.stringify(expected) === JSON.stringify(actual);
        } catch (e) {
            return false;
        }
    }
    return actual === expected;
}

/**
 * The order of a value and the one a condition names, or null when they
 * cannot be ordered.
 *
 * @param {*} actual - Value of a column
 * @param {*} expected - Value a condition names
 * @returns {number|null} - -1, 0 or 1, or null
 */
function compare(actual, expected) {
    if (actual === null || actual === undefined || expected === null || expected === undefined) {
        return null;
    }
    if (actual instanceof Date) {
        const date = expected instanceof Date ? expected : new Date(expected);
        return isNaN(date.getTime()) ? null : sign(actual.getTime() - date.getTime());
    }
    if (typeof actual === 'number') {
        const num = typeof expected === 'number' ? expected : Number(expected);
        return expected !== '' && isFinite(num) ? sign(actual - num) : null;
    }
    if (typeof actual === 'boolean') {
        return sign(Number(actual) - Number(asBoolean(expected)));
    }
    if (typeof actual === 'string') {
        const text = expected instanceof Date ? expected.toISOString() : String(expected);
        return actual < text ? -1 : (actual > text ? 1 : 0);
    }
    return null;
}

/**
 * The order of two values of a column, the way `ORDER BY` needs it: a missing
 * value comes first.
 *
 * @param {*} a - Value of the first row
 * @param {*} b - Value of the second row
 * @returns {number} - -1, 0 or 1
 */
function compareValues(a, b) {
    if (a === b) {
        return 0;
    }
    if (a === null || a === undefined) {
        return -1;
    }
    if (b === null || b === undefined) {
        return 1;
    }
    const left = a instanceof Date ? a.getTime() : (typeof a === 'boolean' ? Number(a) : a);
    const right = b instanceof Date ? b.getTime() : (typeof b === 'boolean' ? Number(b) : b);
    if (left < right) {
        return -1;
    }
    return left > right ? 1 : 0;
}

/**
 * Whether the text of a value matches a regular expression.
 *
 * @param {*} actual - Value of the column
 * @param {Object} [prop] - Property definition
 * @param {RegExp|null} pattern - Regular expression
 * @returns {boolean} - True when it matches
 */
function matchText(actual, prop, pattern) {
    if (actual === null || actual === undefined || !pattern) {
        return false;
    }
    let text = actual;
    if (exports.kindOf(prop) === 'json') {
        text = typeof actual === 'string' ? actual : JSON.stringify(actual);
    } else if (actual instanceof Date) {
        text = actual.toISOString();
    }
    return pattern.test(String(text));
}

/**
 * Whether the value of a column meets one operator.
 *
 * @param {*} actual - Value of the column
 * @param {string} operator - Operator name
 * @param {*} value - What the operator compares with
 * @param {Object} [prop] - Property definition
 * @returns {boolean} - True when the operator holds
 */
function matchOperator(actual, operator, value, prop) {
    const present = actual !== null && actual !== undefined;

    if (operator === 'in' || operator === 'inq' || operator === 'nin') {
        const values = Array.isArray(value) ? value : [value];
        const found = present && values.some((item) => alike(actual, item, prop));
        return operator === 'nin' ? (present && !found) : found;
    }
    if (operator === 'ne' || operator === 'neq') {
        return present && !alike(actual, value, prop);
    }
    if (operator === 'between') {
        const order = compare(actual, value[0]);
        return order !== null && order >= 0 && compare(actual, value[1]) <= 0;
    }
    if (operator === 'like' || operator === 'nlike' || operator === 'regex') {
        const pattern = value === null || value === undefined ? null :
            (operator === 'regex' ? regexOf(value) : likeRegExp(value));
        const found = present && matchText(actual, prop, pattern);
        return operator === 'nlike' ? (present && !found) : found;
    }
    const order = compare(actual, value);
    if (order === null) {
        return false;
    }
    if (operator === 'gt') {
        return order > 0;
    }
    if (operator === 'gte') {
        return order >= 0;
    }
    if (operator === 'lt') {
        return order < 0;
    }
    if (operator === 'lte') {
        return order <= 0;
    }
    // an operator that is not one of these matches nothing
    return false;
}

/**
 * Whether the value of a column meets its condition: a value to be equal
 * to, `null`, a regular expression, or an object of operators, every one
 * of which has to hold.
 *
 * @param {*} actual - Value of the column
 * @param {*} cond - Its condition
 * @param {Object} [prop] - Property definition
 * @returns {boolean} - True when the condition holds
 */
function matchCondition(actual, cond, prop) {
    if (cond === null || cond === undefined) {
        return actual === null || actual === undefined;
    }
    if (cond instanceof RegExp ||
        (typeof cond === 'string' && cond.charAt(0) === '/' && cond.lastIndexOf('/') > 0)) {
        return matchText(actual, prop, regexOf(cond));
    }
    // for a JSON column a plain object may be the document to compare with
    if (isPlainObject(cond) && !(exports.kindOf(prop) === 'json' && !isOperatorObject(cond))) {
        return Object.keys(cond).every((operator) => matchOperator(actual, operator, cond[operator], prop));
    }
    return alike(actual, cond, prop);
}

/**
 * Whether a row meets a `where` condition, the way the SQL adapters state
 * it: every part has to hold, the parts of an `or` any of them, and nothing
 * meets an empty `or`.
 *
 * @param {Object} row - Row, read as the model defines it
 * @param {Object} where - Condition
 * @param {Object} [props] - Properties of the model, to tell a JSON document from an operator object
 * @returns {boolean} - True when the row meets the condition
 */
function matches(row, where, props) {
    if (!where) {
        return true;
    }
    return Object.keys(where).every((key) => {
        if (key === 'or') {
            return where.or.some((part) => matches(row, part, props));
        }
        const own = props && Object.prototype.hasOwnProperty.call(props, key);
        return matchCondition(row[key], where[key], own ? props[key] : undefined);
    });
}

/**
 * Helper utilities for data manipulation and filtering
 * @namespace helpers
 */
exports.helpers = {
    /** @type {Function} */
    __slice: [].slice,
    /**
     * Bind a function to a context
     * @param {Function} fn - Function to bind
     * @param {Object} me - Context to bind to
     * @returns {Function} - Bound function
     */
    __bind: function(fn, me) {
        return function() {
            return fn.apply(me, arguments);
        };
    },
    /**
     * Merge update properties into base object
     * @param {Object} base - Base object to merge into
     * @param {Object} update - Object with properties to merge
     * @returns {Object} - Merged object
     */
    merge: function(base, update) {
        if (!base) {
            return update;
        }
        return exports.extend(base, update);
    },
    /**
     * Determine sort direction from order key (e.g. "name ASC" => 1, "name DESC" => -1)
     * @param {string} key - Order key with optional ASC/DESC suffix
     * @returns {number} - 1 for ascending, -1 for descending
     */
    reverse: function(key) {
        const hasOrder = key.match(/\s+(A|DE)SC$/i);
        if (hasOrder) {
            if (hasOrder[1] === 'DE') {
                return -1;
            }
        }
        return 1;
    },
    /**
     * Check if a value exists in an array
     * @param {*} p_val - Value to search for
     * @param {Array} arr - Array to search in
     * @returns {boolean} - True if value found
     */
    inArray: function(p_val, arr) {
        for (let i = 0, l = arr.length; i < l; i++) {
            if (arr[i] === p_val) {
                return true;
            }
        }
        return false;
    },
    /**
     * Strip ASC/DESC suffix from order key
     * @param {string} key - Order key
     * @returns {string} - Key without order suffix
     */
    stripOrder: function(key) {
        return key.replace(/\s+(A|DE)SC/i, '');
    },
    /**
     * Prepare data for saving (convert id to _id for document stores)
     * @param {Object} data - Data object to prepare
     */
    savePrep: function(data) {
        const id = data.id;
        if (id) {
            data._id = id.toString();
        }
        delete data.id;
        if (data._rev === null) {
            return delete data._rev;
        }
    },
    /**
     * Whether a row meets a `where` condition, evaluated here the way the SQL
     * adapters state it in a statement
     * @param {Object} row - Row, read as the model defines it
     * @param {Object} where - Condition
     * @param {Object} [props] - Properties of the model, to tell a JSON document from an operator object
     * @returns {boolean} - True when the row meets the condition
     */
    matches: matches,

    /**
     * Create a filter function from a filter object
     * @param {Object} filter - Filter object with where clause
     * @returns {Function} - Filter function that takes an object and returns boolean
     */
    applyFilter: function(filter) {
        if (filter && filter.where && typeof filter.where === 'function') {
            return filter.where;
        }
        const where = filter ? filter.where : undefined;
        return function(obj) {
            return matches(obj, where);
        };
    },
    /**
     * Test if a value matches an example (supports regex and string comparison)
     * @param {*} example - Expected value or RegExp
     * @param {*} value - Actual value to test
     * @returns {boolean} - True if value matches example
     */
    testString: function(example, value) {
        if (typeof value === 'string' && example && example.constructor.name === 'RegExp') {
            return value.match(example);
        }
        // not strict equality; a record without the property must not throw
        const left = (example !== null && example !== undefined) ? example.toString() : example;
        const right = (value !== null && value !== undefined) ? value.toString() : value;
        return left === right;
    },
    /**
     * Parse and evaluate a condition object against a value
     * @param {*} val - Value to test
     * @param {Object} conds - Condition object with operators (gt, gte, lt, lte, between, in, nin, ne, regex, like, nlike)
     * @returns {boolean} - True if all conditions pass
     */
    parseCond: function(val, conds) {
        let outs = false;
        Object.keys(conds).forEach(function(condType) {
            switch (condType) {
                case 'gt':
                    outs = val > conds[condType] ? true : false;
                    break;
                case 'gte':
                    outs = val >= conds[condType] ? true : false;
                    break;
                case 'lt':
                    outs = val < conds[condType] ? true : false;
                    break;
                case 'lte':
                    outs = val <= conds[condType] ? true : false;
                    break;
                case 'between':
                    var bt = conds[condType];
                    outs = (val >= bt[0] && val <= bt[1]) ? true : false;
                    break;
                case 'inq':
                case 'in':
                    conds[condType].forEach(function(cval) {
                        if (val === cval) {
                            outs = true;
                        }
                    });
                    break;
                case 'nin':
                    outs = true;
                    conds[condType].forEach(function(cval) {
                        if (val === cval) {
                            outs = false;
                        }
                    });
                    break;
                case 'neq':
                case 'ne':
                    outs = val !== conds[condType] ? true : false;
                    break;
                case 'regex':
                case 'like':
                    outs = new RegExp(conds[condType]).test(val);
                    break;
                case 'nlike':
                    outs = !new RegExp(conds[condType]).test(val);
                    break;
                default:
                    outs = val === conds[condType] ? true : false;
                    break;
            }
        });
        return outs;
    }
};
