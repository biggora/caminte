/**
 * Module dependencies
 */
const utils = require('./utils');

/**
 * SQL text of the `where` operators. An operator that is missing here is
 * rejected instead of being spliced into the statement.
 */
const OPERATORS = {
  gt: ' > ',
  gte: ' >= ',
  lt: ' < ',
  lte: ' <= ',
  ne: ' != ',
  neq: ' != ',
  like: ' LIKE ',
  nlike: ' NOT LIKE ',
  regex: ' REGEXP ',
  between: ' BETWEEN ',
  in: ' IN ',
  inq: ' IN ',
  nin: ' NOT IN '
};

/**
 * Operators whose value is a list.
 */
const LIST_OPERATORS = ['in', 'inq', 'nin'];

/**
 * Quote a string as a standard SQL literal (single quotes doubled).
 *
 * @param {string} str - Value to quote
 * @returns {string} - Quoted literal
 */
function quoteString(str) {
  return "'" + String(str).replace(/'/g, "''") + "'";
}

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
 * Normalise the `(params, callback)` pair used by every statement method.
 *
 * @param {Array|Function} [params] - Bound values, or the callback
 * @param {Function} [callback] - Optional callback
 * @returns {{params: Array, callback: Function}} - Normalised arguments
 */
function statementArgs(params, callback) {
  if (typeof params === 'function') {
    callback = params;
    params = [];
  }
  return { params: Array.isArray(params) ? params : [], callback: callback };
}

/**
 * Tell a condition object (`{gt: 5}`) from a value that happens to be an object.
 *
 * @param {*} cond - Condition value
 * @returns {boolean} - True for a plain object
 */
function isPlainObject(cond) {
  return cond !== null && typeof cond === 'object' && cond.constructor === Object;
}

/**
 * Source of a `/pattern/flags` string, without the slashes.
 *
 * @param {string} cond - Regex-like string
 * @returns {string} - Pattern source
 */
function regexSource(cond) {
  return cond.slice(1, cond.lastIndexOf('/'));
}

/**
 * Base SQL class. Every statement it builds passes values to the adapter as
 * bound parameters (`query(sql, params, callback)`); identifiers are quoted
 * and, when they come from a query (`where` keys, `fields`, `order`), checked.
 *
 * @api abstract
 * @class BaseSQL
 */
class BaseSQL {
  /**
   * Create a BaseSQL adapter instance
   */
  constructor() {
  }

  // ---------------------------------------------------------------------
  // Statement execution
  // ---------------------------------------------------------------------

  /**
   * Execute a query - must be implemented by adapter
   *
   * @abstract
   * @param {string} sql - SQL statement with placeholders
   * @param {Array} [params] - Values bound to the placeholders
   * @param {Function} [callback] - Called with (err, rows)
   * @throws {Error} - Not implemented in base class
   */
  query() {
    throw new Error('query method should be declared in adapter');
  }

  /**
   * Call `query` or `command` with the bound values.
   *
   * Adapters written before bound parameters take `(sql, callback)`; they are
   * still called that way for statements without values.
   *
   * @param {string} method - `query` or `command`
   * @param {string} sql - SQL statement
   * @param {Array} params - Bound values
   * @param {Function} callback - Called with (err, result)
   * @returns {Promise} - Promise resolving to the statement result
   * @private
   */
  _exec(method, sql, params, callback) {
    const fn = this[method];
    if (params.length === 0 && fn.length < 3) {
      return fn.call(this, sql, callback);
    }
    return fn.call(this, sql, params, callback);
  }

  /**
   * Execute a command (alias for query)
   *
   * @param {string} sql - SQL command to execute
   * @param {Array|Function} [params] - Values to bind, or the callback
   * @param {Function} [callback] - optional callback
   * @returns {Promise} - Promise resolving to result
   */
  command(sql, params, callback) {
    const args = statementArgs(params, callback);
    return this._exec('query', sql, args.params, args.callback);
  }

  /**
   * Execute a query and return first row
   *
   * @param {string} sql - SQL query
   * @param {Array|Function} [params] - Values to bind, or the callback
   * @param {Function} [callback] - optional callback
   * @returns {Promise<Object|null>} - Promise resolving to first row or null
   */
  queryOne(sql, params, callback) {
    const self = this;
    const args = statementArgs(params, callback);

    const promise = new Promise(function(resolve, reject) {
      self._exec('query', sql, args.params, function(err, data) {
        if (err) {
          reject(err);
        } else {
          resolve(data && data[0] ? data[0] : null);
        }
      });
    });

    return handleCallback(promise, args.callback);
  }

  // ---------------------------------------------------------------------
  // Identifiers and values
  // ---------------------------------------------------------------------

  /**
   * Get table name for model
   * @param {string} model - Model name
   * @returns {string} - Table name
   */
  table(model) {
    return this._models[model].model.schema.tableName(model);
  }

  /**
   * Escape a database identifier (table/column name)
   * Must be implemented by adapter
   * @abstract
   * @throws {Error} - Not implemented in base class
   */
  escapeName() {
    throw new Error('escapeName method should be declared in adapter');
  }

  /**
   * Get escaped table name
   * @param {string} model - Model name
   * @returns {string} - Escaped table name
   */
  tableEscaped(model) {
    return this.escapeName(this.table(model));
  }

  /**
   * Whether the model brings its own `id` column: it declares `id` as a
   * property and names it a primary key. The column is created from the
   * property; an integer one is generated the way caminte's own key is, any
   * other one is written with the record.
   *
   * @param {string} model - Model name
   * @returns {boolean} - True for a declared `id` that is a primary key
   */
  hasDeclaredId(model) {
    const m = this._models[model] || {};
    return utils.declaresId(m.properties, m.settings);
  }

  /**
   * Tell a "table does not exist" error from a real failure.
   *
   * @param {Error} err - Error a statement reported
   * @returns {boolean} - True when the table merely does not exist
   */
  static isMissingTableError(err) {
    return isMissingTableError(err);
  }

  /**
   * Tell whether `name` may be used as a column taken from a query. It must be
   * a plain identifier, or a property of the model (those are chosen by the
   * developer when the model is defined).
   *
   * @param {string} name - Column name
   * @param {Object} props - Properties of the model the query runs on
   * @returns {boolean} - True when the name is acceptable
   */
  isColumnName(name, props) {
    return utils.isColumnName(name, props);
  }

  /**
   * Quote a column name taken from a query.
   *
   * @param {string} name - Column name
   * @param {Object} props - Properties of the model the query runs on
   * @returns {string} - Quoted column name
   * @throws {Error} - When the name is not a column of the model
   */
  escapeKey(name, props) {
    if (!this.isColumnName(name, props)) {
      throw new Error('Invalid column name in query: ' + name);
    }
    return this.escapeName(name);
  }

  /**
   * Quote a list of column names taken from a query (`fields`).
   *
   * @param {Array<string>|string} fields - Column names, or a comma separated string
   * @param {Object} props - Properties of the model the query runs on
   * @returns {string} - Quoted, comma separated column names
   */
  escapeFields(fields, props) {
    const self = this;
    let names = fields;
    if (typeof names === 'string') {
      names = names.split(',');
    }
    if (!Array.isArray(names)) {
      throw new Error('fields must be an array of column names or a comma separated string');
    }
    return names.map((name) => self.escapeKey(String(name).trim(), props)).join(', ');
  }

  /**
   * Placeholder for the value that `params.push` adds at `index` (0-based).
   * PostgreSQL overrides it with `$n`.
   *
   * @param {number} index - Position of the value in the params array
   * @returns {string} - Placeholder
   */
  placeholder(index) {
    return '?';
  }

  /**
   * Turn a value into what the driver binds for column `prop`: a plain
   * JavaScript value, never SQL text. Adapters override it to normalise dates,
   * booleans and JSON the way their dialect stores them.
   *
   * @param {Object} prop - Property definition, or undefined for an unknown column
   * @param {*} val - Value
   * @returns {*} - Value to bind
   */
  toDatabase(prop, val) {
    return val;
  }

  /**
   * SQL literal of a value, for callers that build a statement without bound
   * parameters. Adapters override it with their dialect's escaping.
   *
   * @param {Object} prop - Property definition
   * @param {*} val - Value
   * @returns {string} - SQL literal
   */
  toDatabaseLiteral(prop, val) {
    const value = this.toDatabase(prop, val);
    if (value === null || value === undefined) {
      return 'NULL';
    }
    if (typeof value === 'number') {
      if (!isFinite(value)) {
        throw new Error('Invalid number value for column "' + (prop && prop.name) + '": ' + value);
      }
      return String(value);
    }
    if (typeof value === 'boolean') {
      return value ? 'TRUE' : 'FALSE';
    }
    return quoteString(value instanceof Date ? value.toISOString() : value);
  }

  /**
   * Bind one comparison value: add it to `params` and return its placeholder,
   * or return an inlined literal when no params array is given.
   *
   * @param {Object} prop - Property definition
   * @param {*} val - Value
   * @param {Array} [params] - Bound values
   * @returns {string} - Placeholder or literal
   */
  bind(prop, val, params) {
    if (params) {
      const value = this.toDatabase(prop, val);
      params.push(value);
      return this.placeholder(params.length - 1);
    }
    return this.toDatabaseLiteral(prop, val);
  }

  /**
   * The id of a record that was inserted: the one it brought, or the key the
   * database made for it.
   *
   * @param {Object} data - The record that was inserted
   * @param {*} generated - The id the database reports
   * @returns {*} - The id
   */
  insertedId(data, generated) {
    const given = data && data.id;
    return given === undefined || given === null ? generated : given;
  }

  /**
   * `column = placeholder` fragments for the data of a record, with the values
   * added to `params`. Only the columns of the model are written.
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
      .filter((key) => Object.prototype.hasOwnProperty.call(props, key))
      .map((key) => self.escapeName(key) + ' = ' + self.bind(props[key], data[key], params))
      .join(',');
  }

  /**
   * SQL text of a `where` operator, or null when the dialect has no such
   * operator. Adapters override it where the spelling differs.
   *
   * @param {string} operator - Operator name
   * @returns {string|null} - Operator SQL
   */
  operatorSql(operator) {
    return Object.prototype.hasOwnProperty.call(OPERATORS, operator) ? OPERATORS[operator] : null;
  }

  /**
   * Tell whether `operator` is one of the `where` operators caminte knows,
   * whichever way an adapter evaluates it.
   *
   * @param {string} operator - Operator name
   * @returns {boolean} - True for a known operator
   */
  isOperator(operator) {
    return utils.isWhereOperator(operator);
  }

  /**
   * Tell whether a plain object is made of `where` operators only.
   *
   * @param {Object} cond - Plain object
   * @returns {boolean} - True when every key is an operator and there is one
   */
  isOperatorObject(cond) {
    const keys = Object.keys(cond);
    return keys.length > 0 && keys.every((key) => this.isOperator(key));
  }

  // ---------------------------------------------------------------------
  // Model definitions
  // ---------------------------------------------------------------------

  /**
   * Define a model
   * @param {Object} descr - Model description
   */
  define(descr) {
    if (!descr.settings) {
      descr.settings = {};
    }
    this._models[descr.model.modelName] = descr;
  }

  /**
   * Define a property for a model
   * @param {string} model - Model name
   * @param {string} prop - Property name
   * @param {Object} params - Property parameters
   */
  defineProperty(model, prop, params) {
    this._models[model].properties[prop] = params;
  }

  // ---------------------------------------------------------------------
  // Records
  // ---------------------------------------------------------------------

  /**
   * Save/update a record
   *
   * @param {string} model - Model name
   * @param {Object} data - Data to save (`data.id` identifies the record)
   * @param {Function} [callback] - optional callback
   * @returns {Promise<void>} - Promise resolving when saved
   */
  save(model, data, callback) {
    const self = this;
    const params = [];
    let sql = 'UPDATE ' + this.tableEscaped(model) + ' SET ' + this.toFields(model, data, params);
    sql += ' WHERE ' + this.escapeName('id') + ' = ' + this.placeholder(params.length);
    params.push(getInstanceId(data.id));

    const promise = new Promise(function(resolve, reject) {
      self._exec('query', sql, params, function(err) {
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
   * Check if record exists
   *
   * @param {string} model - Model name
   * @param {*} id - Record ID
   * @param {Function} [callback] - optional callback
   * @returns {Promise<boolean>} - Promise resolving to existence boolean
   */
  exists(model, id, callback) {
    const self = this;
    id = getInstanceId(id);
    const sql = 'SELECT 1 FROM ' + this.tableEscaped(model) +
      ' WHERE ' + this.escapeName('id') + ' = ' + this.placeholder(0) + ' LIMIT 1';

    const promise = new Promise(function(resolve, reject) {
      self._exec('query', sql, [id], function(err, data) {
        if (err) {
          reject(err);
        } else {
          resolve(!!data && data.length === 1);
        }
      });
    });

    return handleCallback(promise, callback);
  }

  /**
   * Find record by ID
   *
   * @param {string} model - Model name
   * @param {*} id - Record ID
   * @param {Function} [callback] - optional callback
   * @returns {Promise<Object|null>} - Promise resolving to record or null
   */
  findById(model, id, callback) {
    const self = this;
    id = getInstanceId(id);
    const sql = 'SELECT * FROM ' + this.tableEscaped(model) +
      ' WHERE ' + this.escapeName('id') + ' = ' + this.placeholder(0) + ' LIMIT 1';

    const promise = new Promise(function(resolve, reject) {
      self._exec('query', sql, [id], function(err, data) {
        if (err) {
          reject(err);
          return;
        }

        if (data && data.length === 1) {
          data[0].id = id;
          resolve(self.fromDatabase(model, data[0]));
        } else {
          resolve(null);
        }
      });
    });

    return handleCallback(promise, callback);
  }

  /**
   * Remove records matching condition
   *
   * An empty `where` removes every record, as `destroyAll` does; a condition
   * that cannot match anything (`in: []`, `or: []`) removes nothing.
   *
   * @param {string} model - Model name
   * @param {Object} cond - Conditions {where: {...}}
   * @param {Function} [callback] - optional callback
   * @returns {Promise<void>} - Promise resolving when removed
   */
  remove(model, cond, callback) {
    const self = this;
    let sql = 'DELETE FROM ' + this.tableEscaped(model) + ' ';

    if (!cond) {
      cond = {};
    }

    const promise = new Promise(function(resolve, reject) {
      if (!cond.where) {
        reject(new Error('Undefined cond.where'));
        return;
      }

      const params = [];
      sql += self.buildWhere(cond.where, self, model, params);
      self._exec('command', sql, params, function(err) {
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
   * Destroy a single record by ID
   *
   * @param {string} model - Model name
   * @param {*} id - Record ID
   * @param {Function} [callback] - optional callback
   * @returns {Promise<void>} - Promise resolving when destroyed
   */
  destroy(model, id, callback) {
    const self = this;
    const sql = 'DELETE FROM ' + this.tableEscaped(model) +
      ' WHERE ' + this.escapeName('id') + ' = ' + this.placeholder(0);

    const promise = new Promise(function(resolve, reject) {
      self._exec('command', sql, [getInstanceId(id)], function(err) {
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
   * Destroy all records
   *
   * @param {string} model - Model name
   * @param {Function} [callback] - optional callback
   * @returns {Promise<void>} - Promise resolving when all destroyed
   */
  destroyAll(model, callback) {
    const self = this;

    const promise = new Promise(function(resolve, reject) {
      self._exec('command', 'DELETE FROM ' + self.tableEscaped(model), [], function(err) {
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
   * Count records matching condition
   *
   * @param {string} model - Model name
   * @param {Function} [callback] - optional callback
   * @param {Object} [cond] - Conditions
   * @returns {Promise<number>} - Promise resolving to count
   */
  count(model, callback, cond) {
    const self = this;
    // built inside the promise: a refused condition rejects the call instead
    // of throwing out of it
    const promise = Promise.resolve().then(function() {
      const params = [];
      let sql = 'SELECT count(*) as cnt FROM ' + self.tableEscaped(model) + ' ';

      // given as it was written or inside a `where`
      const where = utils.conditionOf(cond);
      if (where) {
        sql += self.buildWhere(where, self, model, params);
      }

      return self.queryOne(sql, params);
    }).then(function(res) {
      // `count(*)` is the only column of the row; its alias may come back in
      // another case, as Firebird does
      const value = res ? (res.cnt !== undefined ? res.cnt : res[Object.keys(res)[0]]) : 0;
      return parseInt(value || 0, 10);
    });

    return handleCallback(promise, callback);
  }

  /**
   * Update attributes of a record
   *
   * @param {string} model - Model name
   * @param {*} id - Record ID
   * @param {Object} data - Data to update
   * @param {Function} [callback] - optional callback
   * @returns {Promise<void>} - Promise resolving when updated
   */
  updateAttributes(model, id, data, callback) {
    data.id = getInstanceId(id);
    return this.save(model, data, callback);
  }

  /**
   * Disconnect from database
   *
   * @param {Function} [callback] - optional callback
   * @returns {Promise<void>} - Promise resolving when disconnected
   */
  disconnect(callback) {
    const self = this;

    const promise = new Promise(function(resolve) {
      if (self.client && typeof self.client.end === 'function') {
        self.client.end();
      }
      resolve();
    });

    return handleCallback(promise, callback);
  }

  // ---------------------------------------------------------------------
  // Schema
  // ---------------------------------------------------------------------

  /**
   * Re-create existing database tables.
   *
   * @param {Function} [cb] - optional callback
   * @returns {Promise<void>} - Promise resolving when migration complete
   */
  automigrate(cb) {
    const self = this;
    const models = Object.keys(this._models);

    const promise = (async function() {
      for (let i = 0; i < models.length; i++) {
        const model = models[i];
        try {
          await self.dropTable(model);
        } catch (err) {
          // A table that does not exist yet cannot be dropped; anything
          // else is a real failure and must not be reported as success
          if (!isMissingTableError(err)) {
            throw err;
          }
        }
        await self.createTable(model);
      }
    })();

    return handleCallback(promise, cb);
  }

  /**
   * Drop a table
   *
   * @param {string} model - Model name
   * @param {Function} [cb] - optional callback
   * @returns {Promise<void>} - Promise resolving when table dropped
   */
  dropTable(model, cb) {
    return this.command('DROP TABLE IF EXISTS ' + this.tableEscaped(model), [], cb);
  }

  /**
   * Create a table
   *
   * @param {string} model - Model name
   * @param {Object|Function} [indexes] - Indexes or callback
   * @param {Function} [cb] - optional callback
   * @returns {Promise<void>} - Promise resolving when table created
   */
  createTable(model, indexes, cb) {
    const self = this;
    const m = self._models[model];

    if ('function' === typeof indexes) {
      cb = indexes;
    }

    let sql = 'CREATE TABLE ' + self.tableEscaped(model) +
      ' (\n  ' + self.propertiesSQL(model) + '\n)';

    if (self.name === 'mysql') {
      sql += ' CHARSET=utf8;';
    } else if (self.name === 'cassandra') {
      if (m.settings.orderBy && m.settings.orderBy.columns) {
        const oda = m.settings.orderBy;
        const odd = oda.direction ? oda.direction.toUpperCase() : 'ASC';
        sql += ' WITH CLUSTERING ORDER BY (' + oda.columns + ' ' + odd + ')';
      }
    }

    const promise = new Promise(function(resolve, reject) {
      self.command(sql, [], function(err) {
        if (err) {
          // a table that was not created must not be reported as created
          reject(err);
          return;
        }

        // Create indexes for SQLite and MySQL
        if (self.name === 'sqlite3' || self.name === 'mysql') {
          if (typeof self.createIndexes === 'function') {
            self.createIndexes(model, self._models[model], function(indexErr) {
              if (indexErr) {
                reject(indexErr);
              } else {
                resolve();
              }
            });
          } else {
            resolve();
          }
        } else {
          resolve();
        }
      });
    });

    return handleCallback(promise, cb);
  }

  // ---------------------------------------------------------------------
  // WHERE
  // ---------------------------------------------------------------------

  /**
   * Build the WHERE clause of a condition hash.
   *
   * The keys of the condition are ANDed. Every part of an `or` is a condition
   * of its own, and the parts are ORed, the way the adapters that evaluate a
   * condition themselves read it.
   *
   * With a `params` array the values are appended to it and referenced by
   * placeholders; without one they are inlined as escaped literals.
   *
   * @param {Object} conds - Conditions, e.g. `{name: 'x', age: {gt: 18}, or: [...]}`
   * @param {Object} adapter - Adapter to build with (defaults to this)
   * @param {string} model - Model name
   * @param {Array} [params] - Array to collect the bound values
   * @returns {string} - `WHERE ...` clause, or an empty string for no condition
   */
  buildWhere(conds, adapter, model, params) {
    const self = adapter || this;
    const cs = [];
    const or = [];
    const props = (self._models[model] || {}).properties || {};

    if (!conds || typeof conds !== 'object' || Array.isArray(conds)) {
      throw new Error('where must be an object');
    }

    Object.keys(conds).forEach((key) => {
      if (key !== 'or') {
        self.parseCond(cs, key, props, conds, params);
        return;
      }
      if (!Array.isArray(conds.or)) {
        throw new Error('where.or must be an array of conditions');
      }
      // Every part of the `or` is a condition of its own: its keys have to
      // hold together. A part without keys holds for every record.
      conds.or.forEach((oconds) => {
        if (!oconds || typeof oconds !== 'object' || Array.isArray(oconds)) {
          throw new Error('where.or must be an array of conditions');
        }
        const group = [];
        Object.keys(oconds).forEach((okey) => {
          self.parseCond(group, okey, props, oconds, params);
        });
        or.push(group.length > 1 ? '(' + group.join(' AND ') + ')' : (group[0] || self.trueCondition()));
      });
      // an empty `or` matches nothing, like an empty `in` does
      if (conds.or.length === 0) {
        or.push(self.falseCondition());
      }
    });

    if (cs.length === 0 && or.length === 0) {
      return '';
    }
    let out = '';
    if (or.length) {
      out += ' (' + or.join(' OR ') + ') ';
      if (cs.length > 0) {
        out += ' AND ';
      }
    }
    out += cs.join(' AND ');
    return 'WHERE ' + out;
  }

  /**
   * Append the SQL of one condition to `cs`.
   *
   * @param {Array} cs - SQL fragments collected so far
   * @param {string} key - Column name
   * @param {Object} props - Properties of the model the query runs on
   * @param {Object} conds - Condition hash that holds the value
   * @param {Array} [params] - Array to collect the bound values
   * @returns {Array} - `cs`
   */
  parseCond(cs, key, props, conds, params) {
    const self = this;
    const keyEscaped = self.escapeKey(key, props);
    const prop = Object.prototype.hasOwnProperty.call(props, key) ? props[key] : undefined;
    const cond = conds[key];

    if (cond === null || cond === undefined) {
      cs.push(keyEscaped + ' IS NULL');
      return cs;
    }

    // `/pattern/flags` shorthand
    if (typeof cond === 'string' && cond.charAt(0) === '/' && cond.lastIndexOf('/') > 0) {
      cs.push(keyEscaped + self.op('regex', key) + self.bind(prop, regexSource(cond), params));
      return cs;
    }

    const json = !!prop && prop.type && String(prop.type.name).toLowerCase() === 'json';
    if (isPlainObject(cond) && (!json || self.isOperatorObject(cond))) {
      Object.keys(cond).forEach((condType) => {
        const opSql = self.op(condType, key);
        let value = cond[condType];

        if ((condType === 'ne' || condType === 'neq') && (value === null || value === undefined)) {
          cs.push(keyEscaped + ' IS NOT NULL');
          return;
        }
        if (condType === 'like' || condType === 'nlike') {
          value = self.likePattern(value);
        }
        if (condType === 'between') {
          if (!Array.isArray(value) || value.length !== 2) {
            throw new Error('between needs an array of two values for column "' + key + '"');
          }
          cs.push(keyEscaped + opSql + self.betweenValues(key, prop, value, params));
          return;
        }
        if (LIST_OPERATORS.indexOf(condType) !== -1) {
          const values = Array.isArray(value) ? value : [value];
          if (values.length === 0) {
            // nothing is in an empty list, and everything is not in it
            cs.push(condType === 'nin' ? self.trueCondition() : self.falseCondition());
            return;
          }
          cs.push(keyEscaped + opSql + '(' + values.map((item) => self.bind(prop, item, params)).join(', ') + ')');
          return;
        }
        cs.push(keyEscaped + opSql + self.bind(prop, value, params));
      });
      return cs;
    }

    cs.push(keyEscaped + ' = ' + self.bind(prop, cond, params));
    return cs;
  }

  /**
   * Value of a `like`/`nlike` condition. Adapters override it where they
   * read the pattern in a way of their own.
   *
   * @param {*} value - Pattern
   * @returns {*} - Pattern to compare with
   */
  likePattern(value) {
    return value;
  }

  /**
   * SQL of a condition that never holds (`in: []`, `or: []`). Adapters
   * override it where a bare 0 is not a condition of its own.
   *
   * @returns {string} - Condition
   */
  falseCondition() {
    return '0';
  }

  /**
   * SQL of a condition that always holds (`nin: []`).
   *
   * @returns {string} - Condition
   */
  trueCondition() {
    return '1';
  }

  /**
   * SQL of both ends of a `between` condition. Adapters override it where a
   * date has to be cast for the comparison.
   *
   * @param {string} key - Column name
   * @param {Object} prop - Property definition
   * @param {Array} value - The two values
   * @param {Array} [params] - Array to collect the bound values
   * @returns {string} - `<low> AND <high>`
   */
  betweenValues(key, prop, value, params) {
    return this.bind(prop, value[0], params) + ' AND ' + this.bind(prop, value[1], params);
  }

  /**
   * SQL of an operator, or an error for one the dialect does not have.
   *
   * @param {string} operator - Operator name
   * @param {string} key - Column the operator is applied to (for the message)
   * @returns {string} - Operator SQL
   */
  op(operator, key) {
    const sql = this.operatorSql(operator);
    if (sql === null) {
      throw new Error('Unsupported where operator "' + operator + '" for column "' + key + '"');
    }
    return sql;
  }

  /**
   * Build ORDER BY clause
   *
   * @param {string|Array} order - Column names with optional ASC/DESC
   * @param {string} [model] - Model the query runs on (lets its property names be used)
   * @returns {string} - ORDER BY clause
   */
  buildOrderBy(order, model) {
    const self = this;
    if (typeof order === 'string') {
      order = [order];
    }
    if (!Array.isArray(order)) {
      throw new Error('order must be a string or an array of strings');
    }
    const props = this.modelProperties(model);
    const safeOrder = order.map((clause) => {
      const parts = String(clause).trim().split(/\s+/);
      const column = parts[0];
      const direction = (parts[1] || 'ASC').toUpperCase();

      if (!self.isColumnName(column, props)) {
        throw new Error('Invalid column name in ORDER BY: ' + column);
      }
      if (direction !== 'ASC' && direction !== 'DESC') {
        throw new Error('Invalid sort direction: ' + direction);
      }

      return self.escapeName(column) + ' ' + direction;
    });
    return 'ORDER BY ' + safeOrder.join(', ');
  }

  /**
   * Build LIMIT clause
   *
   * @param {number|string} limit - Maximum number of rows
   * @param {number|string} [offset] - Rows to skip
   * @returns {string} - LIMIT clause
   */
  buildLimit(limit, offset) {
    const numLimit = parseInt(limit, 10);
    const numOffset = offset ? parseInt(offset, 10) : 0;

    if (isNaN(numLimit) || numLimit < 0) {
      throw new Error('Invalid LIMIT value: ' + limit);
    }
    if (offset && (isNaN(numOffset) || numOffset < 0)) {
      throw new Error('Invalid OFFSET value: ' + offset);
    }

    return 'LIMIT ' + (numOffset ? (numOffset + ', ' + numLimit) : numLimit);
  }

  /**
   * Build GROUP BY clause
   *
   * @param {string|Array} group - Column names
   * @param {string} [model] - Model the query runs on (lets its property names be used)
   * @returns {string} - GROUP BY clause
   */
  buildGroupBy(group, model) {
    const self = this;
    if (typeof group === 'string') {
      group = [group];
    }
    if (!Array.isArray(group)) {
      throw new Error('group must be a string or an array of strings');
    }
    const props = this.modelProperties(model);
    const safeGroup = group.map((column) => self.escapeKey(String(column).trim(), props));
    return 'GROUP BY ' + safeGroup.join(', ');
  }

  /**
   * Properties of a model known to this adapter.
   *
   * @param {string} [model] - Model name
   * @returns {Object} - Properties, empty for an unknown model
   */
  modelProperties(model) {
    return model && this._models[model] ? this._models[model].properties || {} : {};
  }
}

/**
 * Normalize id
 *
 * @private
 * @param {Mixed} id - ID to normalize
 * @returns {*} - Normalized ID
 */
function getInstanceId(id) {
  if (typeof id === 'object' && id.constructor === Array) {
    id = id[0];
  }
  return id;
}

/**
 * Tell a "table does not exist" error from a real failure.
 *
 * @param {Error} err - Error reported by a statement on the table
 * @returns {boolean} - True when the table merely does not exist
 */
function isMissingTableError(err) {
  if (!err) {
    return false;
  }
  if (err.code === 'ER_NO_SUCH_TABLE') {
    return true;
  }
  const message = String(err.message || err);
  return message.indexOf('no such table') !== -1 ||
    message.indexOf('does not exist') !== -1 ||
    message.indexOf('Unknown table') !== -1 ||
    message.indexOf("doesn't exist") !== -1;
}

module.exports = BaseSQL;
