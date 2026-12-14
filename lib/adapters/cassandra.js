/**
 * Module dependencies
 */
const utils = require('../utils');
const safeRequire = utils.safeRequire;
const cassandra = safeRequire('cassandra-driver');
const driverTypes = cassandra.types || {};
const timeUUID = driverTypes.timeuuid || null;
const BaseSQL = require('../sql');

/**
 * Property types CQL keeps as text
 */
const TEXT_KINDS = ['string', 'text'];

/**
 * Property types CQL compares as numbers
 */
const NUMBER_KINDS = ['number', 'int', 'integer', 'float', 'double', 'real', 'decimal'];

/**
 * Handle dual callback/promise API
 * @param {Promise} promise - The promise to wrap
 * @param {Function} [callback] - Optional callback
 * @returns {Promise} - The original promise
 */
function handleCallback(promise, callback) {
    if (callback && typeof callback === 'function') {
        promise
            .then(function(result) { callback(null, result); })
            .catch(function(err) { callback(err); });
    }
    return promise;
}

/**
 * Keyspace and table names are written into statements as they are, so they
 * can only be the names CQL spells without quotes: lower case letters,
 * digits and underscores.
 *
 * @param {string} name - Name to check
 * @returns {boolean} - True when the name needs no quotes
 */
function isPlainName(name) {
    return typeof name === 'string' && /^[a-z][a-z0-9_]*$/.test(name);
}

/**
 * The name of a keyspace, table or column as CQL spells it, or an error.
 *
 * @param {string} name - Name
 * @param {string} what - What the name is, for the message
 * @returns {string} - The name, in lower case
 * @throws {Error} - When the name cannot be written into a statement
 */
function plainName(name, what) {
    const lowered = typeof name === 'string' ? name.toLowerCase() : '';
    if (!isPlainName(lowered)) {
        throw new Error('Invalid ' + what + ' name: ' + name);
    }
    return lowered;
}

/**
 * Own property of an object, the way a condition or a record is read.
 *
 * @param {Object} obj - Object
 * @param {string} key - Key
 * @returns {boolean} - True when the key is the object's own
 */
function has(obj, key) {
    return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * Tell a condition object (`{gt: 5}`) from a value that happens to be an object.
 *
 * @param {*} value - Condition value
 * @returns {boolean} - True for a plain object
 */
function isPlainObject(value) {
    return value !== null && typeof value === 'object' && value.constructor === Object;
}

/**
 * The type of a property, in lower case; empty for a column the model does not
 * define.
 */
const kindOf = utils.kindOf;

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

exports.initialize = function initializeSchema(schema, callback) {
    const s = schema.settings;
    if (s.url) {
        const uri = new URL(s.url);
        s.host = uri.hostname;
        s.port = uri.port || '9042';
        s.database = uri.pathname.replace(/^\//, '');
        s.username = uri.username;
        s.password = uri.password;
    }
    s.host = s.host || 'localhost';
    s.port = parseInt(s.port || '9042', 10);
    s.database = s.database || s.keyspace || 'test';

    const clientOpts = {
        contactPoints: (Array.isArray(s.host) ? s.host : [s.host]).map(function(host) {
            return host + ':' + s.port;
        }),
        localDataCenter: s.localDataCenter || 'datacenter1'
    };
    if (s.username && s.password) {
        clientOpts.credentials = { username: s.username, password: s.password };
    }

    // The keyspace cannot be checked before a connection is there to report
    // a bad one through
    const keyspace = plainName(s.database, 'keyspace');
    // One replica is enough on a single node; a cluster sets its own factor
    const factor = parseInt(s.replicationFactor, 10) || 1;

    const client = new cassandra.Client(clientOpts);
    schema.client = client;
    schema.adapter = new Cassandra(schema, client);

    client.connect(function(err) {
        if (err) {
            return callback(err);
        }
        client.execute('CREATE KEYSPACE IF NOT EXISTS ' + keyspace +
            " WITH replication = {'class': 'SimpleStrategy', 'replication_factor': " + factor + '}', function(err) {
            if (err) {
                return callback(err);
            }
            client.keyspace = s.database;
            callback();
        });
    });
};

/**
 * Cassandra adapter - ES6 class extending BaseSQL
 *
 * A condition, an order and a window of rows are evaluated by the adapter
 * itself on the rows it reads. CQL has no counterpart of `ne`, `nin`,
 * `between` or `or`, it sorts by the key of the table alone, and it filters
 * on another column only with `ALLOW FILTERING`, which reads the table just
 * the same. What CQL can select the rows by — a value, a list or a range on a
 * number, a date or a boolean, a value or a list on a text — it is given, so
 * that fewer rows travel back.
 */
class Cassandra extends BaseSQL {
    /**
     * Create a Cassandra adapter instance
     * @param {Object} schema - Schema instance
     * @param {Object} client - Cassandra client
     */
    constructor(schema, client) {
        super();
        this.name = 'cassandra';
        this._models = {};
        this.client = client;
        this.schema = schema;
    }

    /**
     * Run a statement.
     *
     * A statement with values is prepared, so the driver binds the values to
     * the placeholders: they never become part of the statement.
     *
     * @param {string} sql - CQL statement with `?` placeholders
     * @param {Array|Function} [params] - Values to bind, or the callback
     * @param {Function} [callback] - Optional callback
     * @returns {Promise<Array>} - Promise resolving to the rows
     */
    query(sql, params, callback) {
        const self = this;
        if (typeof params === 'function') {
            callback = params;
            params = [];
        }
        params = params || [];

        const promise = new Promise((resolve, reject) => {
            self.client.execute(sql, params, params.length ? { prepare: true } : undefined, (err, data) => {
                if (err) {
                    reject(err);
                } else {
                    resolve(data && data.rows ? data.rows : []);
                }
            });
        }).catch((err) => {
            // the keyspace is selected when the connection was made; after a
            // reconnect of the driver it is selected once more
            if (!/no keyspace has been specified/i.test(String(err.message))) {
                throw err;
            }
            self.client.keyspace = self.schema.settings.database;
            return self.query(sql, params);
        });

        return handleCallback(promise, callback);
    }

    /**
     * Name of the table of a model: CQL folds an unquoted name to lower case,
     * and writes no other name without quotes.
     *
     * @param {string} model - Model name
     * @returns {string} - Table name, in lower case
     * @throws {Error} - When the name cannot be written into a statement
     */
    table(model) {
        return plainName(super.table(model), 'table');
    }

    /**
     * The name of a column as CQL spells it
     * @param {string} name - Identifier to escape
     * @returns {string} - Escaped identifier
     * @throws {Error} - When the name cannot be written into a statement
     */
    escapeName(name) {
        return plainName(name, 'identifier');
    }

    /**
     * Value to bind for a column. A prepared statement is strict about the
     * type it is given, so the value is made the type of the column: a JSON
     * document is stored as the text it serializes to.
     *
     * @param {Object} prop - Property definition
     * @param {*} val - Value
     * @returns {*} - Value to bind
     * @throws {Error} - When a date or a number cannot be read from the value
     */
    toDatabase(prop, val) {
        if (val === null || val === undefined) {
            return null;
        }
        const kind = kindOf(prop);
        if (kind === 'json') {
            return typeof val === 'string' ? val : JSON.stringify(val);
        }
        if (kind === 'date') {
            const date = val instanceof Date ? val : new Date(val);
            if (isNaN(date.getTime())) {
                throw new Error('Invalid date value: ' + val);
            }
            return date;
        }
        if (NUMBER_KINDS.indexOf(kind) !== -1) {
            const num = typeof val === 'number' ? val : Number(val);
            if (!isFinite(num)) {
                throw new Error('Invalid number value: ' + val);
            }
            return num;
        }
        if (kind === 'boolean') {
            return !!val;
        }
        if (typeof val !== 'string' && TEXT_KINDS.indexOf(kind) !== -1) {
            return val instanceof Date ? val.toISOString() : String(val);
        }
        return val;
    }

    /**
     * Create a new record
     * @param {String} model - Model name
     * @param {Object} data - Data to insert
     * @param {Function} [callback] - Optional callback
     * @returns {Promise<*>} - Promise resolving to inserted ID
     */
    create(model, data, callback) {
        const self = this;
        const props = self._models[model].properties;
        data = data || {};
        // the key is a time UUID, kept as the text it is read back as
        if (data.id === null || data.id === undefined) {
            data.id = timeUUID().toString();
        }

        const promise = Promise.resolve().then(() => {
            const params = [];
            const columns = [];
            Object.keys(data).forEach((key) => {
                if (data[key] === null || data[key] === undefined || !has(props, key)) {
                    return;
                }
                columns.push(self.escapeName(key));
                // the key column takes the id as it is, whatever type the model gives it
                params.push(key === 'id' ? self.idValue(data[key]) : self.toDatabase(props[key], data[key]));
            });

            let sql = 'INSERT INTO ' + self.tableEscaped(model) + ' (' + columns.join(', ') + ') VALUES (';
            sql += columns.map(() => '?').join(', ') + ')';

            return self.query(sql, params);
        }).then(() => data.id);

        return handleCallback(promise, callback);
    }

    /**
     * `column = ?` fragments of a record, the primary key left out: CQL does
     * not take a key column in the SET part.
     *
     * @param {string} model - Model name
     * @param {Object} data - Record data
     * @param {Array} [params] - Array to collect the bound values
     * @returns {string} - Comma separated fragments
     */
    toFields(model, data, params) {
        const self = this;
        const props = this._models[model].properties;
        return Object.keys(data)
            .filter((key) => has(props, key) && key !== 'id' && data[key] !== undefined)
            .map((key) => self.escapeName(key) + ' = ' + self.bind(props[key], data[key], params))
            .join(',');
    }

    /**
     * Find all records matching filter
     * @param {String} model - Model name
     * @param {Object} [filter] - Query filter
     * @param {Function} [callback] - Optional callback
     * @returns {Promise<Array>} - Promise resolving to array of records
     */
    all(model, filter, callback) {
        const self = this;
        if (typeof filter === 'function') {
            callback = filter;
            filter = {};
        }
        if (!filter) {
            filter = {};
        }
        let order;
        let names;
        let offset;
        let limit;

        const promise = Promise.resolve().then(() => {
            const props = self._models[model].properties;
            if (filter.group) {
                throw new Error('CQL has no GROUP BY');
            }
            // every name and operator the query asks for is checked before a
            // statement runs
            self.checkWhere(filter.where, model);
            order = self.orderBy(filter.order, props);
            names = filter.fields ? self.fieldNames(filter.fields, props) : null;
            offset = self.offsetOf(filter);
            limit = filter.limit ? self.limitOf(filter.limit) : 0;

            const params = [];
            const selected = self.selectBy(filter.where, model, params);
            let sql = 'SELECT * FROM ' + self.tableEscaped(model);
            if (selected) {
                sql += ' WHERE ' + selected + ' ALLOW FILTERING';
            }
            return self.query(sql, params).then((rows) => (rows || []).map((row) => self.fromDatabase(model, row)));
        }).then((rows) => {
            // CQL selected the rows by a part of the condition; the condition
            // itself, the order and the window of rows are the adapter's work
            const where = filter.where;
            const props = self._models[model].properties;
            return rows
                .filter((row) => utils.helpers.matches(row, where, props))
                .sort((a, b) => self.compareRows(a, b, order))
                .slice(offset, limit ? offset + limit : undefined)
                .map((row) => (names ? self.pick(row, names) : row));
        });

        return handleCallback(promise, callback);
    }

    /**
     * Make sure a condition speaks of the model's columns and of the operators
     * caminte knows, and throw otherwise. It runs before any statement does.
     *
     * @param {Object} conds - Conditions
     * @param {string} model - Model name
     * @throws {Error} - When a column name or an operator is not accepted
     */
    checkWhere(conds, model) {
        const self = this;
        const props = self._models[model].properties;
        if (conds === undefined) {
            return;
        }
        if (!conds || typeof conds !== 'object' || Array.isArray(conds)) {
            throw new Error('where must be an object');
        }
        Object.keys(conds).forEach((key) => {
            if (key === 'or') {
                if (!Array.isArray(conds.or)) {
                    throw new Error('where.or must be an array of conditions');
                }
                conds.or.forEach((part) => self.checkWhere(part, model));
                return;
            }
            self.escapeKey(key, props);
            const cond = conds[key];
            // for a JSON column a plain object may be the document to compare with
            if (!isPlainObject(cond) || (kindOf(props[key]) === 'json' && !self.isOperatorObject(cond))) {
                return;
            }
            Object.keys(cond).forEach((operator) => {
                if (!self.isOperator(operator)) {
                    throw new Error('Unsupported where operator "' + operator + '" for column "' + key + '"');
                }
                if (operator === 'between' && (!Array.isArray(cond[operator]) || cond[operator].length !== 2)) {
                    throw new Error('between needs an array of two values for column "' + key + '"');
                }
            });
        });
    }

    /**
     * The part of a condition CQL can select the rows by.
     *
     * Every part of it is one CQL and the adapter judge alike, so the rows it
     * leaves out would not pass the adapter's own check either: the whole
     * condition is checked once more on the rows read. A part CQL cannot run
     * is left out here; `or` is never selected by.
     *
     * @param {Object} conds - Conditions, checked by `checkWhere` already
     * @param {string} model - Model name
     * @param {Array} params - Array to collect the bound values
     * @returns {string} - `column = ? AND ...` fragments, or an empty string
     */
    selectBy(conds, model, params) {
        const self = this;
        const props = self._models[model].properties;
        const parts = [];
        if (!conds) {
            return '';
        }
        Object.keys(conds).forEach((key) => {
            if (key === 'or') {
                return;
            }
            const kind = key === 'id' ? 'id' : (has(props, key) ? kindOf(props[key]) : '');
            const ranged = NUMBER_KINDS.indexOf(kind) !== -1 || kind === 'date' || kind === 'boolean';
            const column = self.escapeName(key);
            const cond = conds[key];
            const entries = [];
            // for a JSON column a plain object may be the document to compare with
            const document = kind === 'json' && isPlainObject(cond) && !self.isOperatorObject(cond);

            if (isPlainObject(cond) && !document) {
                Object.keys(cond).forEach((operator) => entries.push([operator, cond[operator]]));
            } else if (cond !== null && cond !== undefined) {
                entries.push(['eq', cond]);
            }

            entries.forEach((entry) => {
                const operator = entry[0];
                const value = entry[1];
                if (operator === 'in' || operator === 'inq') {
                    const values = (Array.isArray(value) ? value : [value]).map((item) => self.selectValue(kind, item));
                    if (values.length && values.every((item) => item !== undefined)) {
                        parts.push(column + ' IN ?');
                        params.push(values);
                    }
                    return;
                }
                const bound = self.selectValue(kind, value);
                if (bound === undefined) {
                    return;
                }
                if (operator === 'eq') {
                    parts.push(column + ' = ?');
                } else if (ranged && ['gt', 'gte', 'lt', 'lte'].indexOf(operator) !== -1) {
                    parts.push(column + self.operatorSql(operator) + '?');
                } else {
                    return;
                }
                params.push(bound);
            });
        });
        return parts.join(' AND ');
    }

    /**
     * The value CQL can compare a column of a type with, or undefined when it
     * cannot: a text it compares only with a text, a number only with a
     * number it can read, the key only with an id.
     *
     * @param {string} kind - Type of the column
     * @param {*} value - Value of a condition
     * @returns {*} - Value to bind, or undefined
     */
    selectValue(kind, value) {
        if (value === null || value === undefined) {
            return undefined;
        }
        if (kind === 'id') {
            return this.idValue(value);
        }
        if (kind === 'date') {
            const date = value instanceof Date ? value : new Date(value);
            return isNaN(date.getTime()) ? undefined : date;
        }
        if (NUMBER_KINDS.indexOf(kind) !== -1) {
            const num = typeof value === 'number' ? value : Number(value);
            return value !== '' && isFinite(num) ? num : undefined;
        }
        if (kind === 'boolean') {
            return typeof value === 'boolean' ? value : undefined;
        }
        if (TEXT_KINDS.indexOf(kind) !== -1) {
            return typeof value === 'string' ? value : undefined;
        }
        return undefined;
    }

    /**
     * An id as the key column takes it: the text of a UUID, or a plain value.
     *
     * @param {*} value - Id
     * @returns {*} - Value to bind, or undefined
     */
    idValue(value) {
        if (value === null || value === undefined) {
            return undefined;
        }
        if (driverTypes.Uuid && value instanceof driverTypes.Uuid) {
            return String(value);
        }
        return (typeof value === 'string' || typeof value === 'number') ? value : undefined;
    }

    /**
     * Columns to sort by, in the order `order` names them.
     *
     * @param {string|Array} order - Column names with optional ASC/DESC
     * @param {Object} props - Properties of the model the query runs on
     * @returns {Array<{key: string, desc: boolean}>} - Columns, last one first
     * @throws {Error} - When a column name or a direction is not accepted
     */
    orderBy(order, props) {
        const self = this;
        if (!order) {
            return [];
        }
        const clauses = typeof order === 'string' ? [order] : order;
        if (!Array.isArray(clauses)) {
            throw new Error('order must be a string or an array of strings');
        }
        // the first column is the one a later one does not override
        return clauses.map((clause) => {
            const parts = String(clause).trim().split(/\s+/);
            self.escapeKey(parts[0], props);
            const direction = (parts[1] || 'ASC').toUpperCase();
            if (direction !== 'ASC' && direction !== 'DESC') {
                throw new Error('Invalid sort direction: ' + direction);
            }
            return { key: parts[0], desc: direction === 'DESC' };
        }).reverse();
    }

    /**
     * Order of two rows by the columns of `orderBy`, the first column being
     * the one a later one does not override.
     *
     * @param {Object} a - Row
     * @param {Object} b - Row
     * @param {Array<{key: string, desc: boolean}>} order - Columns, last one first
     * @returns {number} - -1, 0 or 1
     */
    compareRows(a, b, order) {
        for (let i = order.length - 1; i >= 0; i--) {
            const result = compareValues(a[order[i].key], b[order[i].key]);
            if (result) {
                return order[i].desc ? -result : result;
            }
        }
        return 0;
    }

    /**
     * Column names a `fields` list asks for.
     *
     * @param {Array<string>|string} fields - Column names, or a comma separated string
     * @param {Object} props - Properties of the model the query runs on
     * @returns {Array<string>} - The names
     * @throws {Error} - When a name is not a column of the model
     */
    fieldNames(fields, props) {
        let names = fields;
        if (typeof names === 'string') {
            names = names.split(',');
        }
        if (!Array.isArray(names)) {
            throw new Error('fields must be an array of column names or a comma separated string');
        }
        return names.map((name) => {
            const column = String(name).trim();
            this.escapeKey(column, props);
            return column;
        });
    }

    /**
     * A row cut down to the columns asked for.
     *
     * @param {Object} row - Row
     * @param {Array<string>} names - Column names
     * @returns {Object} - The columns
     */
    pick(row, names) {
        const picked = {};
        names.forEach((name) => {
            if (has(row, name)) {
                picked[name] = row[name];
            }
        });
        return picked;
    }

    /**
     * Number of rows a filter leaves out in front (`offset` or `skip`), 0 for none.
     *
     * @param {Object} filter - Query filter
     * @returns {number} - Number of rows to skip
     * @throws {Error} - When the number cannot be read
     */
    offsetOf(filter) {
        const offset = parseInt(filter.offset || filter.skip || 0, 10);
        if (isNaN(offset) || offset < 0) {
            throw new Error('Invalid OFFSET value: ' + (filter.offset || filter.skip));
        }
        return offset;
    }

    /**
     * Number of rows a `limit` asks for.
     *
     * @param {number|string} limit - Maximum number of rows
     * @returns {number} - The number
     * @throws {Error} - When the number cannot be read
     */
    limitOf(limit) {
        const num = parseInt(limit, 10);
        if (isNaN(num) || num < 0) {
            throw new Error('Invalid LIMIT value: ' + limit);
        }
        return num;
    }

    /**
     * Ids of the rows a condition matches.
     *
     * @param {string} model - Model name
     * @param {Object} where - Conditions
     * @returns {Promise<Array>} - Promise resolving to the ids
     */
    idsOf(model, where) {
        return this.all(model, where ? { where: where } : {}).then((rows) => rows.map((row) => row.id));
    }

    /**
     * Run a statement once per group of ids: `UPDATE` and `DELETE` take a
     * condition on the key only, as `id IN ?`.
     *
     * @param {string} statement - Statement up to the key condition
     * @param {Array} params - Values bound before the ids
     * @param {Array} ids - Record ids
     * @returns {Promise<void>} - Promise resolving when every group ran
     */
    perKeyGroups(statement, params, ids) {
        const self = this;
        const groups = [];
        for (let i = 0; i < ids.length; i += 100) {
            groups.push(ids.slice(i, i + 100));
        }
        return groups.reduce((done, group) => {
            return done.then(() => self.query(statement + ' WHERE id IN ?', params.concat([group])));
        }, Promise.resolve());
    }

    /**
     * Remove records matching condition
     * @param {String} model - Model name
     * @param {Object} cond - Conditions {where: {...}}
     * @param {Function} [callback] - Optional callback
     * @returns {Promise<void>} - Promise resolving when removed
     */
    remove(model, cond, callback) {
        const self = this;
        const promise = Promise.resolve().then(() => {
            if (!cond || !cond.where) {
                throw new Error('Undefined cond.where');
            }
            return self.idsOf(model, cond.where);
        }).then((ids) => self.perKeyGroups('DELETE FROM ' + self.tableEscaped(model), [], ids))
            .then(() => undefined);

        return handleCallback(promise, callback);
    }

    /**
     * Count records matching condition
     *
     * Without a condition CQL counts; with one the rows are read, the way
     * `all` reads them.
     *
     * @param {String} model - Model name
     * @param {Function} [callback] - Optional callback
     * @param {Object} [cond] - Conditions
     * @returns {Promise<number>} - Promise resolving to count
     */
    count(model, callback, cond) {
        const self = this;
        const promise = Promise.resolve().then(() => {
            // given as it was written or inside a `where`
            const where = utils.conditionOf(cond);
            const whole = where === undefined || where === null ||
                (typeof where === 'object' && !Array.isArray(where) && !Object.keys(where).length);
            if (!whole && (typeof where !== 'object' || Array.isArray(where))) {
                throw new Error('where must be an object');
            }
            if (whole) {
                return self.query('SELECT count(*) FROM ' + self.tableEscaped(model))
                    .then((rows) => parseInt(rows && rows[0] ? rows[0].count : 0, 10) || 0);
            }
            return self.all(model, { where: where }).then((rows) => rows.length);
        });

        return handleCallback(promise, callback);
    }

    /**
     * Update rows
     *
     * `UPDATE` takes a condition on the key only: the rows the condition
     * matches are read first and updated by their ids.
     *
     * @param {String} model - Model name
     * @param {Object} filter - Query filter
     * @param {Object} data - Data to update
     * @param {Function} [callback] - Optional callback
     * @returns {Promise<number>} - Promise resolving to affected rows count
     */
    update(model, filter, data, callback) {
        const self = this;

        if (typeof filter === 'function') {
            return handleCallback(Promise.reject(new Error('Get parameters undefined')), filter);
        }
        if (typeof data === 'function') {
            return handleCallback(Promise.reject(new Error('Set parameters undefined')), data);
        }
        filter = filter && filter.where ? filter.where : filter;

        const promise = Promise.resolve().then(() => {
            if (!data || typeof data !== 'object') {
                throw new Error('Set parameters undefined');
            }
            const params = [];
            const fields = self.toFields(model, data, params);
            if (!fields) {
                throw new Error('Set parameters undefined');
            }
            return self.idsOf(model, filter).then((ids) => {
                return self.perKeyGroups('UPDATE ' + self.tableEscaped(model) + ' SET ' + fields, params, ids)
                    .then(() => ids.length);
            });
        });

        return handleCallback(promise, callback);
    }

    /**
     * Destroy all records
     * @param {String} model - Model name
     * @param {Function} [callback] - Optional callback
     * @returns {Promise<void>} - Promise resolving when all destroyed
     */
    destroyAll(model, callback) {
        const promise = this.query('TRUNCATE ' + this.tableEscaped(model)).then(() => undefined);
        return handleCallback(promise, callback);
    }

    /**
     * Check if record exists. CQL selects no literal: the key column stands in.
     * @param {String} model - Model name
     * @param {*} id - Record ID
     * @param {Function} [callback] - Optional callback
     * @returns {Promise<boolean>} - Promise resolving to existence boolean
     */
    exists(model, id, callback) {
        const self = this;
        const promise = Promise.resolve().then(() => {
            const sql = 'SELECT id FROM ' + self.tableEscaped(model) + ' WHERE id = ? LIMIT 1';
            return self.query(sql, [self.idValue(getInstanceId(id))]);
        }).then((rows) => rows.length === 1);

        return handleCallback(promise, callback);
    }

    /**
     * Disconnect from database
     * @param {Function} [callback] - Optional callback
     * @returns {Promise<void>} - Promise resolving when disconnected
     */
    disconnect(callback) {
        const self = this;
        const promise = new Promise((resolve, reject) => {
            self.client.shutdown((err) => {
                if (err) {
                    reject(err);
                } else {
                    resolve();
                }
            });
        });
        return handleCallback(promise, callback);
    }

    /**
     * Read a row as the model defines it: the columns by the names the model
     * gives them, an id as text, a counter as a number, a JSON document parsed.
     *
     * @param {String} model - Model name
     * @param {Object} data - Row
     * @returns {Object} - The row
     */
    fromDatabase(model, data) {
        if (!data) {
            return null;
        }
        const props = this._models[model].properties;
        const named = Object.create(null);
        Object.keys(props).forEach((name) => {
            named[name.toLowerCase()] = name;
        });
        Object.keys(data).forEach((key) => {
            let val = data[key];
            const name = has(props, key) ? key : named[key];
            if (name && name !== key) {
                // CQL spelled the column in lower case
                delete data[key];
                data[name] = val;
            }
            if (val !== null && typeof val === 'object') {
                if (driverTypes.Uuid && val instanceof driverTypes.Uuid) {
                    val = String(val);
                } else if (driverTypes.Long && val instanceof driverTypes.Long) {
                    val = this.longValue(val);
                }
            }
            if (name && kindOf(props[name]) === 'json' && typeof val === 'string') {
                try {
                    val = JSON.parse(val);
                } catch (e) {
                    // the text is not a JSON document; it is given as it is
                }
            }
            if (name) {
                data[name] = val;
            }
        });
        return data;
    }

    /**
     * A 64 bit integer as JavaScript writes numbers, or as text when the
     * number would not be exact.
     *
     * @param {Object} long - Value the driver read
     * @returns {number|string} - The number
     */
    longValue(long) {
        const num = long.toNumber();
        return isFinite(num) && Math.abs(num) <= Number.MAX_SAFE_INTEGER ? num : long.toString();
    }

    /**
     * Create a multi column index
     * @param {String} model - Model name
     * @param {Object} fields - Fields to index
     * @param {Object} params - Index parameters
     * @param {Function} [callback] - Optional callback
     * @returns {Promise<void>} - Promise resolving when index created
     */
    ensureIndex(model, fields, params, callback) {
        const self = this;
        const promise = Promise.resolve().then(() => {
            const columns = self.indexColumns(fields).map((column) => self.escapeKey(column, self.modelProperties(model)));
            const name = params && params.name ? plainName(params.name, 'index') : model.toLowerCase() + '_' + columns[0] + '_idx';
            return self.query('CREATE INDEX IF NOT EXISTS ' + name + ' ON ' + self.tableEscaped(model) +
                ' (' + columns.join(', ') + ')');
        }).then(() => undefined);

        return handleCallback(promise, callback);
    }

    /**
     * Columns of an index definition, from an array or a comma separated string
     *
     * @param {Array<string>|string|Object} fields - Index definition
     * @returns {Array<string>} - Column names
     */
    indexColumns(fields) {
        if (Array.isArray(fields)) {
            return fields.map(String);
        }
        if (typeof fields === 'string') {
            return fields.split(',').map((field) => field.trim()).filter(Boolean);
        }
        return fields && typeof fields === 'object' ? Object.keys(fields) : [];
    }

    /**
     * Update existing database tables
     * @param {Function} [callback] - Optional callback
     * @returns {Promise<void>} - Promise resolving when update complete
     */
    autoupdate(callback) {
        const self = this;
        const promise = (async() => {
            for (const model of Object.keys(self._models)) {
                const columns = await self.columns(model);
                if (columns.length) {
                    await self.alterTable(model, columns);
                } else {
                    await self.createTable(model);
                }
            }
        })();

        return handleCallback(promise, callback);
    }

    /**
     * Check whether migrations needed
     * @param {Function} [callback] - Optional callback
     * @returns {Promise<boolean>} - Promise resolving to true if schema is actual
     */
    isActual(callback) {
        const self = this;
        const promise = (async() => {
            for (const model of Object.keys(self._models)) {
                const columns = await self.columns(model);
                if (!columns.length) {
                    return false;
                }
                const changes = self.pendingChanges(model, columns);
                if (changes.add.length || changes.alter.length || changes.drop.length) {
                    return false;
                }
            }
            return true;
        })();

        return handleCallback(promise, callback);
    }

    /**
     * The columns the table of a model has now
     *
     * @param {string} model - Model name
     * @returns {Promise<Array<{name: string, type: string}>>} - Columns
     */
    columns(model) {
        return this.query('SELECT column_name, type FROM system_schema.columns ' +
            'WHERE keyspace_name = ? AND table_name = ?', [this.schema.settings.database, this.table(model)]);
    }

    /**
     * Statements that bring the table of a model to the model's definition.
     *
     * @param {string} model - Model name
     * @param {Array} columns - Columns the table has now
     * @returns {Object} - `add`, `drop` and `alter` statement lists
     */
    pendingChanges(model, columns) {
        const self = this;
        const m = self._models[model];
        const table = self.tableEscaped(model);
        const changes = { add: [], drop: [], alter: [] };
        const norm = (type) => String(type).replace(/\s+/g, '').toLowerCase();

        Object.keys(m.properties).forEach((propName) => {
            if (propName === 'id') {
                return;
            }
            const found = columns.filter((column) => column.column_name === propName.toLowerCase())[0];
            if (!found) {
                if (m.properties[propName] !== false) {
                    changes.add.push('ALTER TABLE ' + table + ' ADD ' + self.escapeName(propName) + ' ' +
                        self.propertySettingsSQL(model, propName));
                }
            } else if (norm(found.type) !== norm(datatype(m.properties[propName]))) {
                // only a widening the server accepts succeeds; the error tells
                // when it is not one
                changes.alter.push('ALTER TABLE ' + table + ' ALTER ' + self.escapeName(propName) + ' TYPE ' +
                    self.propertySettingsSQL(model, propName));
            }
        });
        columns.forEach((column) => {
            if (column.column_name !== 'id' && !has(m.properties, column.column_name)) {
                changes.drop.push('ALTER TABLE ' + table + ' DROP ' + self.escapeName(column.column_name));
            }
        });

        return changes;
    }

    /**
     * Alter table schema
     * @param {String} model - Model name
     * @param {Array} columns - Columns the table has now
     * @param {Function} [done] - Optional callback
     * @returns {Promise<void>} - Promise resolving when the table is altered
     */
    alterTable(model, columns, done) {
        const self = this;
        const promise = (async() => {
            const changes = self.pendingChanges(model, columns);
            for (const kind of ['add', 'alter', 'drop']) {
                for (const statement of changes[kind]) {
                    await self.query(statement);
                }
            }
            const indexed = [];
            Object.keys(self._models[model].properties).forEach((propName) => {
                const prop = self._models[model].properties[propName];
                if (propName !== 'id' && prop && prop.index && prop.index !== false) {
                    indexed.push(propName);
                }
            });
            for (const propName of indexed) {
                await self.ensureIndex(model, [propName], {});
            }
        })();

        return handleCallback(promise, done);
    }

    propertiesSQL(model) {
        const self = this;
        const sql = [];

        Object.keys(self._models[model].properties).forEach((prop) => {
            if (prop === 'id') {
                return;
            }
            sql.push(self.escapeName(prop) + ' ' + self.propertySettingsSQL(model, prop));
        });

        const m = self._models[model];
        const primaryKeys = (m.settings.primaryKeys || []).slice(0);
        if (primaryKeys.length) {
            // a key column the model does not define needs a type of its own
            if (primaryKeys.indexOf('id') !== -1 && !has(m.properties, 'id')) {
                sql.push('id int');
            }
            sql.push('PRIMARY KEY (' + primaryKeys.map((key) => plainName(key, 'column')).join(', ') + ')');
        } else {
            sql.push('id timeuuid PRIMARY KEY');
        }
        return sql.join(',\n  ');
    }

    propertySettingsSQL(model, prop) {
        return datatype(this._models[model].properties[prop]);
    }
}

// exported for tests that run the adapter against a stand-in driver
exports.Cassandra = Cassandra;

/**
 * Id of a record, an array of ids having been accepted as well
 *
 * @param {*} id - ID to normalize
 * @returns {*} - Normalized ID
 */
function getInstanceId(id) {
    if (typeof id === 'object' && id !== null && id.constructor === Array) {
        id = id[0];
    }
    return id;
}

/**
 * Get Cassandra datatype for a property
 * @param {Object} prop - Property definition
 * @returns {string} - Cassandra datatype
 */
function datatype(prop) {
    const name = String(prop && prop.type && prop.type.name || 'string').toLowerCase();
    switch (name) {
        case 'json':
            // a document of any shape, stored as the text it serializes to
            return 'text';
        case 'text':
            return 'text';
        case 'int':
        case 'integer':
        case 'number':
            return (parseFloat(prop.limit) > 11) ? 'bigint' : 'int';
        case 'float':
            return 'float';
        case 'double':
        case 'real':
            return 'double';
        case 'timestamp':
        case 'date':
            return 'timestamp';
        case 'boolean':
        case 'bool':
            return 'boolean';
        case 'uuid':
        case 'timeuuid':
            return 'uuid';
        case 'blob':
        case 'bytes':
            return 'blob';
        case 'countercolumn':
            return 'counter';
        default:
            return 'text';
    }
}
