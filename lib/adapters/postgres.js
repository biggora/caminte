/**
 * Module dependencies
 */
const utils = require('../utils');
const safeRequire = utils.safeRequire;
const pg = safeRequire('pg');
const BaseSQL = require('../sql');

/**
 * Handle dual callback/promise API
 * @param {Promise} promise - The promise to wrap
 * @param {Function} [callback] - Optional callback
 * @returns {Promise} - The original promise
 */
function handleCallback(promise, callback) {
  if (callback && typeof callback === 'function') {
    promise
      .then((result) => { callback(null, result); })
      .catch((err) => { callback(err); });
  }
  return promise;
}

exports.initialize = function initializeSchema(schema, callback) {
  if (!pg) {
    throw new Error('module pg is not defined, try\n  npm install pg');
  }
  const Client = pg.Client;
  const s = schema.settings;

  if (s.url) {
    const uri = new URL(schema.settings.url);
    s.host = uri.hostname;
    s.port = uri.port;
    s.database = uri.pathname.replace(/^\//, '');
    s.username = uri.username;
    s.password = uri.password;
    s.ssl = /(true|require)/.test(uri.searchParams.get('ssl'));
  }
  s.host = s.host || 'localhost';
  s.port = parseInt(s.port || '5432', 10);
  s.database = s.database || 'test';
  s.ssl = s.ssl || false;

  schema.client = new Client(s.url ? s.url : {
    host: s.host || 'localhost',
    port: s.port || 5432,
    user: s.username || process.env.USER,
    password: s.password,
    database: s.database || process.env.USER,
    poolIdleTimeout: s.poolIdleTimeout || 5000,
    poolSize: s.poolSize || s.pool || 25,
    debug: s.debug,
    ssl: s.ssl
  });
  schema.adapter = new PG(s, schema.client);
  schema.adapter.connect(schema, callback);
};

/**
 * PostgreSQL adapter - ES6 class extending BaseSQL
 */
class PG extends BaseSQL {
  /**
   * Create a PostgreSQL adapter instance
   * @param {Object} s - Settings
   * @param {Object} client - PostgreSQL client
   */
  constructor(s, client) {
    super();
    this.name = 'postgres';
    this._models = {};
    this.client = client;
    this.settings = s;
  }

  connect(schema, callback) {
    const self = this;
    createBlankDB(schema, () => {
      self.client.connect((err) => {
        // a refused connection is reported to the schema, which rejects the
        // calls waiting for it; throwing here would escape the driver callback
        callback && callback(err);
      });
    });
  }

  tableEscaped(model) {
    return this.escapeName(this.table(model));
  }

  /**
   * Placeholder for the value that `params.push` adds at `index` (0-based).
   *
   * @param {number} index - Position of the value in the params array
   * @returns {string} - `$n` placeholder
   */
  placeholder(index) {
    return '$' + (index + 1);
  }

  /**
   * Execute a SQL query with Promise and callback support.
   * Values are handed to the driver as bound parameters, never inlined.
   *
   * @param {string} sql - SQL query with `$n` placeholders
   * @param {Array|Function} [vals] - Values to bind, or the callback
   * @param {Function} [callback] - Optional callback
   * @returns {Promise} - Promise resolving to query results
   */
  query(sql, vals, callback) {
    const self = this;
    const time = Date.now();
    const log = self.log;

    if (typeof vals === 'function') {
      callback = vals;
      vals = [];
    }

    const promise = new Promise((resolve, reject) => {
      self.client.query(sql, vals || [], (err, data) => {
        if (log) {
          // the statement first, the time it started second, as sqlite3 does
          log(sql, time);
        }
        if (err) {
          reject(err);
        } else {
          resolve(data ? data.rows : null);
        }
      });
    });

    return handleCallback(promise, callback);
  }

  /**
   * Create a new record
   * @param {String} model - Model name
   * @param {Object} data - Data to insert
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<number>} - Promise resolving to inserted ID
   */
  create(model, data, callback) {
    const self = this;
    const params = [];
    const fields = this.toFields(model, data, params, true);
    let sql = 'INSERT INTO ' + this.tableEscaped(model) + '';
    if (fields) {
      sql += ' ' + fields;
    } else {
      sql += ' VALUES ()';
    }
    sql += ' RETURNING id';

    const promise = self.query(sql, params).then((info) => {
      return info && info[0] && info[0].id;
    });

    return handleCallback(promise, callback);
  }

  /**
   * Update rows
   * @param {String} model
   * @param {Object} filter
   * @param {Object} data
   * @param {Function} [callback]
   * @returns {Promise<number>} - Promise resolving to affected rows count
   */
  update(model, filter, data, callback) {
    const self = this;

    if ('function' === typeof filter) {
      const errFilter = new Error("Get parameters undefined");
      return handleCallback(Promise.reject(errFilter), filter);
    }
    if ('function' === typeof data) {
      const errData = new Error("Set parameters undefined");
      return handleCallback(Promise.reject(errData), data);
    }

    filter = filter.where ? filter.where : filter;
    const props = this._models[model].properties;

    const promise = Promise.resolve().then(() => {
      const params = [];
      const combined = [];
      Object.keys(data).forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(props, key) || key === 'id') {
          combined.push(self.escapeName(key) + ' = ' + self.bind(props[key], data[key], params));
        }
      });
      if (combined.length === 0) {
        throw new Error('Set parameters undefined');
      }

      let sql = 'UPDATE ' + self.tableEscaped(model);
      sql += ' SET ' + combined.join(', ');
      sql += ' ' + self.buildWhere(filter, self, model, params);

      return self.queryResult(sql, params);
    }).then((result) => {
      return (result && result.rowCount) || 0;
    });

    return handleCallback(promise, callback);
  }

  /**
   * Run a statement and resolve with the full driver result, for callers that
   * need more than the rows (`rowCount`).
   *
   * @param {string} sql - SQL query with `$n` placeholders
   * @param {Array} [params] - Values to bind
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<Object>} - Promise resolving to the driver result
   */
  queryResult(sql, params, callback) {
    const self = this;

    const promise = new Promise((resolve, reject) => {
      self.client.query(sql, params || [], (err, data) => {
        if (err) {
          reject(err);
        } else {
          resolve(data);
        }
      });
    });

    return handleCallback(promise, callback);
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
    if ('function' === typeof filter) {
      callback = filter;
      filter = {};
    }
    if (!filter) {
      filter = {};
    }

    const promise = Promise.resolve().then(() => {
      const params = [];
      let sFields;
      if (filter.fields === undefined) {
        sFields = this.getColumns(model);
      } else {
        sFields = this.escapeFields(filter.fields, this._models[model].properties);
      }
      const sql = 'SELECT ' + sFields + ' FROM ' + this.tableEscaped(model) + ' ' +
        this.toFilter(model, filter, params);

      return self.query(sql, params);
    }).then((data) => {
      if (filter && filter.include) {
        return new Promise((resolve, reject) => {
          self._models[model].model.include(data, filter.include, (err, result) => {
            if (err) {reject(err);}
            else {resolve(result);}
          });
        });
      }
      return data || [];
    });

    return handleCallback(promise, callback);
  }

  /**
   * Remove records matching filter
   * @param {String} model - Model name
   * @param {Object} [filter] - Query filter
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<void>} - Promise resolving when records removed
   */
  remove(model, filter, callback) {
    const self = this;
    if ('function' === typeof filter) {
      callback = filter;
      filter = {};
    }
    if (!filter) {
      filter = {};
    }

    const promise = Promise.resolve().then(() => {
      const params = [];
      const sql = 'DELETE FROM ' + this.tableEscaped(model) + ' ' + this.toFilter(model, filter, params);
      return self.query(sql, params);
    }).then(() => {
      return undefined;
    });

    return handleCallback(promise, callback);
  }

  /**
   * Column list and placeholders of an INSERT, or the `column = $n` list of an
   * UPDATE, with the values added to `params`.
   *
   * @param {String} model - Model name
   * @param {Object} data - Record data
   * @param {Array} [params] - Array to collect the bound values
   * @param {Boolean} [forCreate] - Build the INSERT form
   * @returns {string} - SQL fragment
   */
  toFields(model, data, params, forCreate) {
    const fields = [];
    const props = this._models[model].properties;
    // a record of a model that brings its own `id` column is inserted with
    // the id it brings
    const writesId = this.hasDeclaredId(model) && data.id !== null && data.id !== undefined;

    if (forCreate) {
      const columns = [];
      Object.keys(data).forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(props, key) && (key !== 'id' || writesId)) {
          const prop = props[key];
          const val = data[key];
          columns.push(this.escapeName(key));
          if (this.isAutoIncrementDefault(prop, val)) {
            // an auto-increment column takes the sequence value, not NULL
            fields.push('DEFAULT');
            return;
          }
          fields.push(this.bind(prop, val, params));
        }
      });
      if (columns.length === 0) {
        return '';
      }
      return '(' + columns.join(',') + ') VALUES (' + fields.join(',') + ')';
    }
    Object.keys(data).forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(props, key) && key !== 'id') {
        fields.push(this.escapeName(key) + ' = ' + this.bind(props[key], data[key], params));
      }
    });
    return fields.join(',');
  }

  /**
   * Whether a missing value of an auto-increment column must be left to the
   * sequence.
   *
   * @param {Object} prop - Property definition
   * @param {*} val - Value
   * @returns {boolean} - True for `DEFAULT`
   */
  isAutoIncrementDefault(prop, val) {
    return !!prop && !!prop.autoIncrement && (val === null || val === undefined);
  }

  /**
   * Value to bind for a column: dates as the local `timestamp` string
   * PostgreSQL compares them with, JSON as text, a Blob property as bytes,
   * everything else unchanged.
   *
   * @param {Object} prop - Property definition
   * @param {*} val - Value
   * @returns {*} - Value to bind
   */
  toDatabase(prop, val) {
    if (val === null || val === undefined) {
      return null;
    }
    const type = prop && prop.type ? String(prop.type.name).toLowerCase() : '';

    if (type === 'date') {
      if (!val) {
        return null;
      }
      const date = typeof val.toUTCString === 'function' ? val : new Date(val);
      if (isNaN(date.getTime())) {
        throw new Error('Invalid date value: ' + val);
      }
      return dateToPostgres(date);
    }
    if (type === 'json') {
      return typeof val === 'string' ? val : JSON.stringify(val);
    }
    if (type === 'blob') {
      // a bytea column takes bytes: a string would be read by PostgreSQL in
      // the input format of bytea
      return utils.toBytes(val);
    }
    if (typeof val === 'object') {
      // `{gt: 5}` style values are handled by the WHERE builder; a bare object
      // is not a value any column can take
      throw new Error('Invalid value for column "' + (prop ? prop.type.name : '?') + '": ' + val);
    }
    return val;
  }

  /**
   * SQL literal of a value, for statements built without bound parameters.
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
        throw new Error('Invalid number value: ' + value);
      }
      return String(value);
    }
    if (typeof value === 'boolean') {
      return value ? 'true' : 'false';
    }
    return escape(value.toString());
  }

  fromDatabase(model, data) {
    if (!data) {
      return null;
    }

    const props = this._models[model].properties;
    Object.keys(data).forEach((key) => {
      let val = data[key];
      if (Object.prototype.hasOwnProperty.call(props, key)) {
        if ((props[key].type.name || '').toString().toLowerCase() === 'json' && typeof val === "string") {
          try {
            val = JSON.parse(val);
          } catch (err) {
            // ignore parse errors
          }
        }
        data[key] = val;
      }
    });
    return data;
  }

  escapeName(name) {
    // PostgreSQL quotes the whole name, so `a.b` is one identifier; doubled
    // quotes cannot end it
    return '"' + String(name).replace(/"/g, '""') + '"';
  }

  getColumns(model) {
    return Object.keys(this._models[model].properties).map((name) => this.escapeName(name)).join(', ');
  }

  /**
   * WHERE / ORDER BY / GROUP BY / LIMIT part of a SELECT, DELETE or UPDATE.
   *
   * @param {String} model - Model name
   * @param {Object} filter - Query filter
   * @param {Array} [params] - Array to collect the bound values
   * @returns {string} - Filter SQL
   */
  toFilter(model, filter, params) {
    const self = this;
    let out = '';
    if (filter && typeof filter.where === 'function') {
      return filter();
    }
    if (!filter) {
      return '';
    }

    if (filter.where) {
      out = self.buildWhere(filter.where, self, model, params);
    }

    if (filter.order) {
      out += ' ' + self.buildOrderBy(filter.order, model);
    }

    if (filter.group) {
      out += ' ' + self.buildGroupBy(filter.group, model);
    }

    if (filter.limit) {
      out += ' ' + self.buildLimit(filter.limit, (filter.offset || filter.skip || '0'));
    }

    return out;
  }

  /**
   * Update existing database tables
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<void>} - Promise resolving when update complete
   */
  autoupdate(callback) {
    const self = this;
    const models = Object.keys(self._models);

    const promise = (async () => {
      for (let i = 0; i < models.length; i++) {
        const model = models[i];
        const indexes = [];
        const sql = 'SELECT column_name as "Field", udt_name as "Type", ' +
          'is_nullable as "Null", column_default as "Default" ' +
          'FROM information_schema.COLUMNS WHERE table_name = $1';
        try {
          const fields = await self.query(sql, [self.table(model)]);
          if (fields && fields.length) {
            fields.forEach((field) => {
              field.Type = mapPostgresDatatypes(field.Type);
            });
            await self.alterTable(model, fields, indexes);
          } else {
            await self.createTable(model, indexes);
          }
        } catch (err) {
          // only a table that does not exist yet is created; anything else failed
          if (!isMissingTableError(err)) {
            throw err;
          }
          await self.createTable(model, indexes);
        }
      }
    })();

    return handleCallback(promise, callback);
  }

  /**
   * Check whether migrations needed
   * @param {Function} [cb] - Optional callback
   * @returns {Promise<boolean>} - Promise resolving to true if schema is actual
   */
  isActual(cb) {
    const self = this;
    const models = Object.keys(self._models);

    const promise = (async () => {
      const changes = [];
      for (let i = 0; i < models.length; i++) {
        const model = models[i];
        try {
          const fields = await new Promise((resolve, reject) => {
            getTableStatus.call(self, model, (err, data) => {
              if (err) {reject(err);}
              else {resolve(data);}
            });
          });
          changes.push(...getPendingChanges.call(self, model, fields));
        } catch (err) {
          // a table that does not exist needs migrating; anything else failed,
          // and is reported
          if (!isMissingTableError(err)) {
            throw err;
          }
          changes.push('table_missing');
        }
      }
      return changes.length === 0;
    })();

    return handleCallback(promise, cb);
  }

  /**
   * Alter table schema
   * @param {String} model - Model name
   * @param {Array} actualFields - Current fields
   * @param {Array} indexes - Current indexes
   * @param {Function} [done] - Optional callback
   * @returns {Promise<void>} - Promise resolving when table altered
   */
  alterTable(model, actualFields, indexes, done) {
    const self = this;
    const pendingChanges = getPendingChanges.call(self, model, actualFields);

    const promise = new Promise((resolve, reject) => {
      applySqlChanges.call(self, model, pendingChanges, (err) => {
        if (err) {reject(err);}
        else {resolve();}
      });
    });

    return handleCallback(promise, done);
  }

  propertiesSQL(model) {
    const self = this;
    // a model that declares `id` and names it a primary key brings its own
    // `id` column; an integer one is the key caminte makes itself
    const declared = this.hasDeclaredId(model) ? datatype(this._models[model].properties.id) : null;
    const sql = [declared && declared !== 'integer' ?
      '"id" ' + declared + ' NOT NULL PRIMARY KEY' :
      '"id" SERIAL PRIMARY KEY'];
    Object.keys(this._models[model].properties).forEach((prop) => {
      if (prop === 'id') {
        return;
      }
      sql.push(self.escapeName(prop) + ' ' + self.propertySettingsSQL(model, prop));
    });
    return sql.join(',\n  ');
  }

  propertySettingsSQL(model, propName) {
    const self = this;
    const p = self._models[model].properties[propName];
    let result = datatype(p) + ' ';
    if (!propertyCanBeNull.call(self, model, propName)) {
      result = result + 'NOT NULL ';
    }
    return result;
  }

  /**
   * Build LIMIT clause. PostgreSQL always spells the offset out.
   *
   * @param {number|string} limit - Maximum number of rows
   * @param {number|string} [offset] - Rows to skip
   * @returns {string} - LIMIT clause
   */
  buildLimit(limit, offset) {
    const numLimit = parseInt(limit, 10);
    const numOffset = parseInt(offset, 10);

    if (isNaN(numLimit) || numLimit < 0) {
      throw new Error('Invalid LIMIT value: ' + limit);
    }
    if (isNaN(numOffset) || numOffset < 0) {
      throw new Error('Invalid OFFSET value: ' + offset);
    }

    return 'LIMIT ' + numLimit + ' OFFSET ' + numOffset;
  }

  /**
   * PostgreSQL matches a regular expression with `~`, not with `REGEXP`.
   *
   * @param {string} operator - Operator name
   * @returns {string|null} - Operator SQL
   */
  operatorSql(operator) {
    if (operator === 'regex') {
      return ' ~ ';
    }
    return super.operatorSql(operator);
  }

  /**
   * SQL of a condition that never holds. PostgreSQL takes a boolean only,
   * not the 0 the other dialects read as false.
   *
   * @returns {string} - Condition
   */
  falseCondition() {
    return 'FALSE';
  }

  /**
   * SQL of a condition that always holds.
   *
   * @returns {string} - Condition
   */
  trueCondition() {
    return 'TRUE';
  }
}

// exported for tests that run the adapter against a stand-in driver
exports.PG = PG;

// Helper functions

function createBlankDB(schema, callback) {
  const s = schema.settings;
  // Both names are quoted below; refuse anything a quoted identifier cannot hold
  if (!utils.security.isValidDatabaseName(s.database)) {
    return callback(new Error('Invalid database name: ' + s.database));
  }
  if (!s.username || !utils.security.isValidDatabaseName(s.username)) {
    return callback(new Error('Invalid username: ' + s.username));
  }
  // pg v8: use new Client() instead of pg.connect()
  const tempClient = new pg.Client({
    host: s.host || 'localhost',
    port: s.port || 5432,
    user: s.username,
    password: s.password,
    database: 'postgres',
    debug: s.debug,
    ssl: s.ssl
  });
  tempClient.connect((err) => {
    if (err) {
      utils.security.safeErrorLog(err, 'PostgreSQL', false);
      tempClient.end();
      return callback && callback();
    }
    tempClient.query('CREATE DATABASE ' + escapeName(s.database) + ' OWNER ' + escapeName(s.username) + ' ENCODING \'UTF8\'', () => {
      // an existing database answers with an error; the adapter connects to it below
      tempClient.end();
      return callback && callback();
    });
  });
}

/**
 * Tell a "table does not exist" error (SQLSTATE 42P01) from a real failure.
 *
 * @param {Error} err - Error reported by PostgreSQL
 * @returns {boolean} - True when the table merely does not exist
 */
function isMissingTableError(err) {
  return !!err && (err.code === '42P01' || /does not exist/i.test(String(err.message || '')));
}

function dateToPostgres(val) {
  function fz(v) {
    return v < 10 ? '0' + v : v;
  }
  return [
    val.getFullYear(),
    fz(val.getMonth() + 1),
    fz(val.getDate())
  ].join('-') + ' ' + [
    fz(val.getHours()),
    fz(val.getMinutes()),
    fz(val.getSeconds())
  ].join(':');
}

function propertyCanBeNull(model, propName) {
  const p = this._models[model].properties[propName];
  return !(p.allowNull === false || p['null'] === false);
}

function escape(val) {
  if (val === undefined || val === null) {
    return 'NULL';
  }

  switch (typeof val) {
    case 'boolean':
      return (val) ? 'true' : 'false';
    case 'number':
      return val + '';
  }

  if (typeof val === 'object') {
    val = (typeof val.toISOString === 'function')
      ? val.toISOString()
      : val.toString();
  }

  val = val.replace(/[\0\n\r\b\t\\'"\x1a]/g, (s) => { // eslint-disable-line no-control-regex
    switch (s) {
      case "\0":
        return "\\0";
      case "\n":
        return "\\n";
      case "\r":
        return "\\r";
      case "\b":
        return "\\b";
      case "\t":
        return "\\t";
      case "\x1a":
        return "\\Z";
      default:
        return "\\" + s;
    }
  });
  return "E'" + val + "'";
}

function datatype(p) {
  switch ((p.type.name || 'string').toLowerCase()) {
    default:
    case 'string':
    case 'varchar':
      return 'varchar';
    case 'json':
      return 'json';
    case 'text':
      return 'text';
    case 'int':
    case 'integer':
    case 'number':
      return 'integer';
    case 'real':
      return 'real';
    case 'float':
    case 'double':
      return 'double precision';
    case 'date':
      return 'timestamp';
    case 'boolean':
      return 'boolean';
    case 'blob':
      return 'bytea';
  }
}

function mapPostgresDatatypes(typeName) {
  //TODO there are a lot of synonymous type names that should go here-- this is just what i've run into so far
  switch (typeName) {
    case 'int4':
      return 'integer';
    case 'bool':
      return 'boolean';
    default:
      return typeName;
  }
}

/**
 * SQL literal of the default a property declares, when it is a plain value.
 *
 * The model, not the table, holds the defaults: the literal only fills the
 * rows that have no value for a column yet.
 *
 * @param {Object} p - Property definition
 * @returns {string|null} - Literal, or null when there is none to use
 */
function defaultLiteral(p) {
  const value = p['default'];
  if (value === undefined || value === null) {
    return null;
  }
  switch (typeof value) {
    case 'number':
      return isFinite(value) ? String(value) : null;
    case 'boolean':
      return value ? 'true' : 'false';
    case 'string':
      return "'" + value.replace(/'/g, "''") + "'";
    default:
      return null;
  }
}

/**
 * Statements that bring the table of a model to the model's definition, in
 * the order they have to run.
 *
 * @param {string} model - Model name
 * @param {Array} actualFields - Columns the table has now
 * @returns {Array<{sql: string, params: Array}>} - Statements, empty when the table is actual
 */
function getPendingChanges(model, actualFields) {
  const self = this;
  const plan = { before: [], clauses: [], after: [] };
  const table = self.tableEscaped(model);

  addColumns.call(self, model, actualFields, plan);
  modifyColumns.call(self, model, actualFields, plan);
  dropColumns.call(self, model, actualFields, plan);

  const statements = plan.before.slice();
  if (plan.clauses.length) {
    statements.push({ sql: 'ALTER TABLE ' + table + ' ' + plan.clauses.join(', '), params: [] });
  }
  return statements.concat(plan.after);
}

function searchForPropertyInActual(propName, actualFields) {
  return actualFields.filter((f) => f.Field === propName)[0] || false;
}

function addColumns(model, actualFields, plan) {
  const self = this;
  const m = self._models[model];
  const table = self.tableEscaped(model);

  Object.keys(m.properties).forEach((propName) => {
    if (propName === 'id') {
      return;
    }
    if (searchForPropertyInActual(propName, actualFields) || !m.properties[propName]) {
      return;
    }
    const p = m.properties[propName];
    const column = self.escapeName(propName);
    const dflt = defaultLiteral(p);
    let clause = 'ADD COLUMN ' + column + ' ' + datatype(p);

    if (!propertyCanBeNull.call(self, model, propName)) {
      clause += ' NOT NULL';
    }
    if (dflt !== null) {
      // The rows that exist get the model's default, as they do where the
      // column definition carries it. The column itself keeps none, and a
      // required column could not be added to them otherwise.
      clause += ' DEFAULT ' + dflt;
      plan.after.push({
        sql: 'ALTER TABLE ' + table + ' ALTER COLUMN ' + column + ' DROP DEFAULT',
        params: []
      });
    }
    plan.clauses.push(clause);
  });
}

function modifyColumns(model, actualFields, plan) {
  const self = this;
  const m = self._models[model];
  const table = self.tableEscaped(model);

  Object.keys(m.properties).forEach((propName) => {
    if (propName === 'id') {
      return;
    }
    const found = searchForPropertyInActual(propName, actualFields);
    if (!found || !m.properties[propName]) {
      return;
    }
    const newSettings = m.properties[propName];
    const column = self.escapeName(propName);
    const required = newSettings.allowNull === false || newSettings['null'] === false;

    if (String(found.Type).toLowerCase() !== datatype(newSettings)) {
      let change = 'ALTER COLUMN ' + column + ' TYPE ' + datatype(newSettings);
      if (datatype(newSettings) === 'bytea') {
        // PostgreSQL casts a text to bytea only when told how: the rows
        // become the bytes in UTF-8 of what they hold, which is what a Blob
        // property makes of a string
        change += ' USING convert_to(' + column + '::text, \'UTF8\')';
      }
      plan.clauses.push(change);
    }
    if (found.Null === 'YES' && required) {
      // A required column cannot hold the nulls that are in it: the model's
      // default replaces them, when there is one
      const dflt = defaultLiteral(newSettings);
      if (dflt !== null) {
        plan.before.push({
          sql: 'UPDATE ' + table + ' SET ' + column + ' = ' + dflt + ' WHERE ' + column + ' IS NULL',
          params: []
        });
      }
      plan.clauses.push('ALTER COLUMN ' + column + ' SET NOT NULL');
    } else if (found.Null === 'NO' && !required) {
      plan.clauses.push('ALTER COLUMN ' + column + ' DROP NOT NULL');
    }
  });
}

function dropColumns(model, actualFields, plan) {
  const self = this;
  actualFields.forEach((actualField) => {
    if (actualField.Field === 'id') {
      return;
    }
    if (!self._models[model].properties[actualField.Field]) {
      plan.clauses.push('DROP COLUMN ' + self.escapeName(actualField.Field));
    }
  });
}

/**
 * Run the statements of `getPendingChanges`, in order. A failed one is
 * reported: the table was not brought to the model.
 */
function applySqlChanges(model, pendingChanges, done) {
  const self = this;
  const promise = (async () => {
    for (let i = 0; i < pendingChanges.length; i++) {
      await self.query(pendingChanges[i].sql, pendingChanges[i].params || []);
    }
  })();

  return handleCallback(promise, done);
}

function getTableStatus(model, done) {
  function decoratedCallback(err, data) {
    if (err) {
      return done && done(err);
    }
    data.forEach((field) => {
      field.Type = mapPostgresDatatypes(field.Type);
    });
    return done && done(err, data);
  }
  this.query('SELECT column_name as "Field", udt_name as "Type", ' +
    'is_nullable as "Null", column_default as "Default" ' +
    'FROM information_schema.COLUMNS WHERE table_name = $1', [this.table(model)], decoratedCallback);
}


/**
 * Quote a database or user name that `createBlankDB` has already validated.
 *
 * @param {string} name - Name to quote
 * @returns {string} - Quoted identifier
 */
function escapeName(name) {
  // Escape double quotes by doubling them and wrap in quotes (PostgreSQL style)
  return '"' + String(name).replace(/"/g, '""') + '"';
}


