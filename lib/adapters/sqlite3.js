/**
 * Module dependencies
 */
const utils = require('../utils');
const safeRequire = utils.safeRequire;
const sqlite3 = safeRequire('sqlite3');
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
  if (!sqlite3) {
    process.nextTick(function() {
      callback(new Error('The "sqlite3" module is not installed. Install it with: npm install sqlite3'));
    });
    return;
  }
  const s = schema.settings;
  const Database = sqlite3.verbose().Database;
  const db = new Database(s.database);

  schema.client = db;
  schema.adapter = new SQLite3(schema, schema.client);
  // an 'error' event nobody listens to would bring the process down
  db.on('error', function(err) {
    if (schema.listenerCount('error') > 0) {
      schema.emit('error', err);
    } else {
      utils.security.safeErrorLog(err, 'sqlite3', false);
    }
  });
  schema.client.run('PRAGMA encoding = "UTF-8"', function(err) {
    if (err) {
      callback(err);
      return;
    }
    if (s.database === ':memory:') {
      schema.adapter.automigrate(callback);
    } else {
      process.nextTick(callback);
    }
  });
};

/**
 * SQLite3 adapter - ES6 class extending BaseSQL
 */
class SQLite3 extends BaseSQL {
  /**
   * Create a SQLite3 adapter instance
   * @param {Object} schema - Schema instance
   * @param {Object} client - SQLite3 client
   */
  constructor(schema, client) {
    super();
    this.name = 'sqlite3';
    this._models = {};
    this.client = client;
    this.schema = schema;
  }

  /**
   * Execute a SQL query.
   * Values are handed to the driver as bound parameters, never inlined.
   *
   * @param {string} sql - SQL query with `?` placeholders
   * @param {Array|Function} [params] - Values to bind, or the callback
   * @param {Function} [callback] - Optional callback
   * @returns {Promise} - Promise resolving to query results
   */
  query(sql, params, callback) {
    return this.queryAll(sql, params, callback);
  }

  /**
   * Execute a SQL command (run)
   * @param {string} sql - SQL command
   * @param {Array|Function} [params] - Query params or callback
   * @param {Function} [callback] - Optional callback
   * @returns {Promise} - Promise resolving when command completes
   */
  command(sql, params, callback) {
    if (typeof params === 'function') {
      callback = params;
      params = [];
    }
    return this.run('run', [sql].concat(params || []), callback);
  }

  /**
   * Execute SQL (exec method)
   * @param {string} sql - SQL to execute
   * @param {Function} [callback] - Optional callback
   * @returns {Promise} - Promise resolving when exec completes
   */
  execSql(sql, callback) {
    return this.run('exec', [sql], callback);
  }

  /**
   * Query all rows
   * @param {string} sql - SQL query
   * @param {Array|Function} [params] - Values to bind, or the callback
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<Array>} - Promise resolving to array of rows
   */
  queryAll(sql, params, callback) {
    if (typeof params === 'function') {
      callback = params;
      params = [];
    }
    return this.run('all', [sql].concat(params || []), callback);
  }

  /**
   * Query single row
   * @param {string} sql - SQL query
   * @param {Array|Function} [params] - Values to bind, or the callback
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<Object|null>} - Promise resolving to single row or null
   */
  queryOne(sql, params, callback) {
    if (typeof params === 'function') {
      callback = params;
      params = [];
    }
    return this.run('get', [sql].concat(params || []), callback);
  }

  /**
   * Internal run method with Promise support
   * @param {string} method - SQLite method name (run, all, get, exec)
   * @param {Array} args - Method arguments
   * @param {Function} [callback] - Optional callback
   * @returns {Promise} - Promise resolving to result
   */
  run(method, args, callback) {
    const self = this;
    const time = Date.now();
    const log = this.log;

    const promise = new Promise((resolve, reject) => {
      args.push(function(err, data) {
        if (log) {
          log(args[0], time);
        }
        if (err) {
          reject(err);
        } else {
          // For 'run' method, include lastID from 'this' context
          if (method === 'run') {
            resolve({ lastID: this.lastID, changes: this.changes });
          } else {
            resolve(data);
          }
        }
      });
      self.client[method].apply(self.client, args);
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
    data = data || {};
    const questions = [];
    const columns = [];
    // values are bound as given, as they always were on INSERT
    const values = Object.keys(data).map((key) => {
      questions.push('?');
      columns.push(self.escapeName(key));
      return data[key];
    });
    let sql = 'INSERT INTO ' + this.tableEscaped(model) + ' (' + columns.join(',') + ') VALUES (';
    sql += questions.join(',');
    sql += ')';

    const promise = self.command(sql, values).then((result) => {
      const generated = result && result.lastID;
      // a record of a model that brings its own `id` keeps the id it brought
      return self.hasDeclaredId(model) ? self.insertedId(data, generated) : generated;
    });

    return handleCallback(promise, callback);
  }

  /**
   * Update or create a record
   * @param {String} model - Model name
   * @param {Object} filter - Filter conditions
   * @param {Object} data - Data to update/create
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<Object>} - Promise resolving to the updated/created object
   */
  updateOrCreate(model, filter, data, callback) {
    filter = filter || {};
    const self = this;
    const Model = self._models[model].model;

    const promise = self.all(model, { where: filter }).then((found) => {
      if (found && found.length > 1) {
        throw new Error("Found multiple instances");
      }
      if (found && found.length === 1) {
        const inst = self.fromDatabase(model, found[0]);
        const obj = new Model();
        obj._initProperties(inst, false);
        return new Promise((resolve, reject) => {
          obj.updateAttributes(data, (err) => {
            if (err) {reject(err);}
            else {resolve(obj);}
          });
        });
      } else {
        Object.keys(filter).forEach((key) => {
          data[key] = filter[key];
        });
        return self.create(model, data);
      }
    });

    return handleCallback(promise, callback);
  }

  /**
   * Update rows
   * @param {String} model - Model name
   * @param {Object} filter - Query filter
   * @param {Object} data - Data to update
   * @param {Function} [callback] - Optional callback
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
    const props = self._models[model].properties;

    const promise = Promise.resolve().then(() => {
      const params = [];
      const combined = [];
      Object.keys(data).forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(props, key) || key === 'id') {
          combined.push(self.escapeKey(key, props) + ' = ' + self.bind(props[key], data[key], params));
        }
      });
      if (combined.length === 0) {
        throw new Error('Set parameters undefined');
      }

      let sql = 'UPDATE ' + self.tableEscaped(model);
      sql += ' SET ' + combined.join(', ');
      sql += ' ' + self.buildWhere(filter, self, model, params);

      return self.command(sql, params);
    }).then((result) => {
      return (result && result.changes) || 0;
    });

    return handleCallback(promise, callback);
  }

  /**
   * Value to bind for a column: dates as epoch milliseconds (how SQLite
   * stores a Date), booleans as 1/0, JSON properties as JSON text.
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
      const date = val instanceof Date ? val : new Date(val);
      return isNaN(date.getTime()) ? null : date.getTime();
    }
    if (type === 'boolean') {
      return val ? 1 : 0;
    }
    if (type === 'json' && typeof val === 'object') {
      return JSON.stringify(val);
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
      return value ? 1 : 0;
    }
    return "'" + String(value).replace(/'/g, "''") + "'";
  }

  /**
   * Pattern of a `like`/`nlike` condition: a URL encoded `%25` is read as
   * `%`, as it always was here.
   *
   * @param {*} value - Pattern
   * @returns {*} - Pattern to compare with
   */
  likePattern(value) {
    return typeof value === 'string' ? value.replace(/%25/gi, '%') : value;
  }

  fromDatabase(model, data) {
    const self = this;
    if (!data) {
      return null;
    }
    const props = self._models[model].properties;
    Object.keys(data).forEach((key) => {
      let val = data[key];
      if (!Object.prototype.hasOwnProperty.call(props, key)) {
        return;
      }
      const type = (props[key].type && props[key].type.name || '').toString().toLowerCase();
      if (type === 'json' && typeof val === "string") {
        try {
          data[key] = JSON.parse(val);
        } catch (err) {
          data[key] = val;
        }
      } else if (type === 'date') {
        if (!val) {
          val = null;
        }
        if (typeof val === 'string') {
          // an ISO timestamp keeps its zone, other formats are parsed as
          // they always were
          val = /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(val) ?
            Date.parse(val) :
            Date.parse(val.split('.')[0].replace('T', ' '));
        }
        if (typeof val === 'number') {
          val = new Date(val);
        }

        data[key] = val;
      }
    });
    return data;
  }

  escapeName(name) {
    // backticks cannot end the identifier; names taken from a query are
    // checked by `escapeKey` before they get here
    return '`' + String(name).replace(/`/g, '``') + '`';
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
      const props = self._models[model].properties;
      let sFields = '*';

      if (filter.fields) {
        sFields = self.escapeFields(filter.fields, props);
      }

      let sql = 'SELECT ' + sFields + ' FROM ' + self.tableEscaped(model);

      if (filter.where) {
        sql += ' ' + self.buildWhere(filter.where, self, model, params);
      }
      if (filter.order) {
        sql += ' ' + self.buildOrderBy(filter.order, model);
      }
      if (filter.group) {
        sql += ' ' + self.buildGroupBy(filter.group, model);
      }
      if (filter.limit) {
        sql += ' ' + self.buildLimit(filter.limit, filter.offset || filter.skip || 0);
      }

      return self.queryAll(sql, params);
    }).then((data) => {
      return (data || []).map((obj) => {
        return self.fromDatabase(model, obj);
      });
    });

    return handleCallback(promise, callback);
  }

  /**
   * Disconnect from database
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<void>} - Promise resolving when disconnected
   */
  disconnect(callback) {
    const self = this;

    const promise = new Promise((resolve) => {
      self.client.close();
      resolve();
    });

    return handleCallback(promise, callback);
  }

  /**
   * Update existing database tables
   * @param {Function} [cb] - Optional callback
   * @returns {Promise<void>} - Promise resolving when update complete
   */
  autoupdate(cb) {
    const self = this;
    const models = Object.keys(this._models);

    const promise = (async () => {
      for (let i = 0; i < models.length; i++) {
        const model = models[i];
        try {
          const fields = await self.queryAll('PRAGMA TABLE_INFO(' + self.tableEscaped(model) + ');');
          const indexes = await self.queryAll('PRAGMA INDEX_LIST(' + self.tableEscaped(model) + ');');
          if (fields && fields.length) {
            await self.alterTable(model, fields, indexes);
          } else {
            await self.createTable(model, indexes);
          }
        } catch (err) {
          // only a table that does not exist yet is created; anything else
          // failed, and is reported
          if (!BaseSQL.isMissingTableError(err)) {
            throw err;
          }
          await self.createTable(model);
        }
      }
    })();

    return handleCallback(promise, cb);
  }

  /**
   * Check whether migrations needed
   * @param {Function} [cb] - Optional callback
   * @returns {Promise<boolean>} - Promise resolving to true if schema is actual
   */
  isActual(cb) {
    const self = this;
    const models = Object.keys(this._models);

    const promise = (async () => {
      let needAlter = false;
      for (let i = 0; i < models.length; i++) {
        const model = models[i];
        try {
          const fields = await self.queryAll('PRAGMA TABLE_INFO(' + self.tableEscaped(model) + ')');
          const indexes = await self.queryAll('PRAGMA INDEX_LIST(' + self.tableEscaped(model) + ')');
          if (fields && fields.length) {
            const result = await self.alterTable(model, fields, indexes, null, true);
            if (result) {
              needAlter = true;
            }
          } else {
            needAlter = true;
          }
        } catch (err) {
          // a table that does not exist needs migrating; anything else failed,
          // and is reported
          if (!BaseSQL.isMissingTableError(err)) {
            throw err;
          }
          needAlter = true;
        }
      }
      return !needAlter;
    })();

    return handleCallback(promise, cb);
  }

  /**
   * Alter table schema
   * @param {String} model - Model name
   * @param {Array} actualFields - Current fields
   * @param {Array} indexes - Current indexes
   * @param {Function} [done] - Optional callback
   * @param {Boolean} [checkOnly] - If true, only check if alter is needed
   * @returns {Promise<boolean|void>} - Promise resolving to needAlter (if checkOnly) or void
   */
  alterTable(model, actualFields, indexes, done, checkOnly) {
    const self = this;
    const m = self._models[model];
    const defIndexes = m.settings.indexes;
    const propNames = Object.keys(m.properties);
    const statements = [];
    const indexStatements = [];
    let reBuild = false;

    function actualize(propName, oldSettings) {
      const newSettings = m.properties[propName];
      if (newSettings && changed(newSettings, oldSettings)) {
        reBuild = true;
      }
    }

    // The definition `propertySettingsSQL` writes, the way PRAGMA TABLE_INFO
    // reports it, so that an unchanged column is not rebuilt
    function changed(newSettings, oldSettings) {
      const declaredDefault = typeof newSettings['default'] !== 'undefined' && acceptedDefaults(newSettings);
      const notnull = newSettings.allowNull === false || declaredDefault ? 1 : 0;
      const dfltValue = declaredDefault && typeof newSettings['default'] !== 'function' ?
        String(getDefaultValue(newSettings)) : null;
      if (oldSettings.notnull !== notnull
        || oldSettings.dflt_value !== dfltValue) {
        return true;
      }
      return oldSettings.type.toUpperCase() !== datatype(newSettings);
    }

    // Re-create the table: the old one is renamed, the new one is created
    // with its indexes, and the rows are copied over. The rows stay in the
    // renamed table until the new table holds them, so a failed step is
    // reported instead of passed over.
    async function rebuild(modelName, oldIndexes) {
      const table = self.tableEscaped(modelName);
      const tmpTable = self.escapeName('tmp_' + self.table(modelName));
      const columns = propNames
        .filter((propName) => m.properties[propName] !== false)
        .map((propName) => self.escapeName(propName));

      await self.command('ALTER TABLE ' + table + ' RENAME TO ' + tmpTable + ';');
      for (let i = 0; i < (oldIndexes || []).length; i++) {
        // the index of a UNIQUE or PRIMARY KEY constraint is renamed with
        // the table and cannot be dropped
        if (!/^sqlite_/i.test(oldIndexes[i].name)) {
          await self.command('DROP INDEX IF EXISTS ' + self.escapeName(oldIndexes[i].name) + ';');
        }
      }
      await self.createTable(modelName);
      await self.command('INSERT INTO ' + table + ' (' + columns.join(',') + ') ' +
        'SELECT ' + columns.join(',') + ' FROM ' + tmpTable + ';');
      await self.command('DROP TABLE ' + tmpTable + ';');
    }

    // change/add new fields
    propNames.forEach((propName) => {
      if (propName === 'id') {
        return;
      }
      const found = actualFields.filter((f) => f.name === propName)[0];
      if (found) {
        actualize(propName, found);
      } else if (m.properties[propName] !== false) {
        // SQLite takes one ADD COLUMN per statement
        statements.push('ALTER TABLE ' + self.tableEscaped(model) +
          ' ADD COLUMN ' + self.escapeName(propName) + ' ' + self.propertySettingsSQL(model, propName));
      }
    });

    // drop columns
    actualFields.forEach((f) => {
      if (f.name === 'id') {
        return;
      }
      if (propNames.indexOf(f.name) === -1 || !m.properties[f.name]) {
        reBuild = true;
      }
    });

    Object.keys(m.properties).forEach((fieldName) => {
      const prop = m.properties[fieldName];
      if (typeof prop['index'] === 'undefined' && typeof prop['unique'] === 'undefined') {
        return;
      }
      if (prop['index'] === false) {
        // the index is gone from the model; the rebuilt table has only the
        // indexes the model defines
        reBuild = true;
        return;
      }
      const name = model + '_' + fieldName;
      const found = indexes.filter((index) => index.name === name)[0];
      if (!found) {
        indexStatements.push(self.indexSql(model, name, [fieldName], prop['unique']) + ';');
      } else if (Number(found.unique) !== (prop['unique'] ? 1 : 0)) {
        // created when the table is rebuilt
        indexStatements.push('DROP INDEX ' + self.escapeName(name) + ';');
        reBuild = true;
      }
    });

    if (defIndexes) {
      Object.keys(defIndexes).forEach((fieldName) => {
        const name = model + '_' + fieldName;
        if (indexes.some((index) => index.name === name)) {
          return;
        }
        const columns = indexColumns(defIndexes[fieldName].columns);
        if (columns.length) {
          indexStatements.push(self.indexSql(model, name, columns, defIndexes[fieldName]['unique']) + ';');
        }
      });
    }

    // A rebuilt table gets its indexes from `createTable`. An index made
    // before the rebuild would be renamed with the old table, and the name
    // would keep `createIndexes` from making it on the new one; it would go
    // with the old table then.
    const queue = reBuild ? statements : statements.concat(indexStatements);

    const promise = (async () => {
      if (queue.length || reBuild) {
        if (checkOnly) {
          return true;
        }
      }
      for (let i = 0; i < queue.length; i++) {
        try {
          await self.command(queue[i]);
        } catch (err) {
          // a column or an index another process has just added is no
          // reason to fail
          if (!isAlreadyThere(err)) {
            throw err;
          }
        }
      }
      if (reBuild) {
        await rebuild(model, indexes);
      }
      return false;
    })();

    return handleCallback(promise, done);
  }

  /**
   * Create multi column index
   * @param {String} model - Model name
   * @param {Object} fields - Fields to index
   * @param {Object} params - Index parameters
   * @param {Function} [done] - Optional callback
   * @returns {Promise<void>} - Promise resolving when index created
   */
  ensureIndex(model, fields, params, done) {
    params = params || {};
    const columns = Object.keys(fields || {});
    const name = params.name || model + '_' + columns[0];
    return this.command(this.indexSql(model, name, columns, params.unique), [], done);
  }

  /**
   * `CREATE [UNIQUE] INDEX` statement for columns of a model
   *
   * @param {String} model - Model name
   * @param {String} name - Index name
   * @param {Array<String>} columns - Indexed columns
   * @param {Boolean} unique - Whether the index is unique
   * @returns {string} - SQL statement
   */
  indexSql(model, name, columns, unique) {
    const props = this._models[model].properties;
    return 'CREATE ' + (unique ? 'UNIQUE ' : '') + 'INDEX ' + this.escapeName(name) +
      ' ON ' + this.tableEscaped(model) +
      ' (' + columns.map((column) => this.escapeKey(String(column), props) + ' ASC').join(', ') + ')';
  }

  /**
   * Create indexes for a model
   * @param {String} model - Model name
   * @param {Object} props - Model properties
   * @param {Function} [done] - Optional callback
   * @returns {Promise<void>} - Promise resolving when indexes created
   */
  createIndexes(model, props, done) {
    const self = this;
    const m = props;
    const statements = [];

    Object.keys(m.properties).forEach((fprop) => {
      const prop = m.properties[fprop];
      if ((typeof prop['index'] !== 'undefined' || typeof prop['unique'] !== 'undefined') && prop['index'] !== false) {
        statements.push(self.indexSql(model, model + '_' + fprop, [fprop], prop['unique']));
      }
    });

    if (m.settings && m.settings.indexes) {
      Object.keys(m.settings.indexes).forEach((fieldName) => {
        const columns = indexColumns(m.settings.indexes[fieldName].columns);
        if (columns.length) {
          statements.push(self.indexSql(model, model + '_' + fieldName, columns, m.settings.indexes[fieldName]['unique']));
        }
      });
    }

    const promise = (async () => {
      for (let i = 0; i < statements.length; i++) {
        try {
          await self.command(statements[i]);
        } catch (err) {
          // an index another process has just created is no reason to fail
          if (!isAlreadyThere(err)) {
            throw err;
          }
        }
      }
    })();

    return handleCallback(promise, done);
  }

  propertiesSQL(model) {
    let id = false;
    const sql = [];
    const props = Object.keys(this._models[model].properties);
    let primaryKeys = this._models[model].settings.primaryKeys || [];
    primaryKeys = primaryKeys.slice(0);

    props.forEach((prop) => {
      if (prop === 'id') {
        return;
      }
      if (this._models[model].properties[prop] !== false) {
        sql.push(this.escapeName(prop) + ' ' + this.propertySettingsSQL(model, prop));
      }
    });

    // a model that declares `id` and names it a primary key brings its own
    // `id` column, and it is the one primary key; an integer one is the key
    // caminte makes itself
    if (this.hasDeclaredId(model)) {
      const declared = datatype(this._models[model].properties.id);
      id = true;
      sql.push(/^INT/i.test(declared) ?
        '`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL' :
        '`id` ' + declared + ' NOT NULL PRIMARY KEY');
    }

    if (primaryKeys.length) {
      for (let i = 0, length = primaryKeys.length; i < length; i++) {
        if (props.indexOf(primaryKeys[i]) === -1) {
          if (primaryKeys[i] === 'id') {
            id = true;
            sql.push('`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL');
          } else {
            sql.push(this.escapeName(primaryKeys[i]) + ' ' + this.propertySettingsSQL(model, primaryKeys[i]));
          }
        }
      }
      if (!id) {
        sql.push('PRIMARY KEY (' + primaryKeys.map((key) => this.escapeName(key)).join(',') + ')');
      }
    } else {
      if (!id) {
        sql.push('`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL');
      }
    }
    return sql.join(',\n  ');
  }

  propertySettingsSQL(model, prop) {
    const p = this._models[model].properties[prop];
    const field = [];

    field.push(datatype(p));
    field.push(p.allowNull === false || (typeof p['default'] !== 'undefined' && acceptedDefaults(p)) ? 'NOT NULL' : 'NULL');
    if (typeof p['default'] !== 'undefined' && acceptedDefaults(p) && typeof p['default'] !== 'function') {
      field.push('DEFAULT ' + getDefaultValue(p));
    }
    // a `unique` property is the named UNIQUE index `createIndexes` makes;
    // declared `UNIQUE` here as well, the column had two of them

    return field.join(" ");
  }
}

// exported for tests that run the adapter against a stand-in driver
exports.SQLite3 = SQLite3;

// Helper functions

/**
 * Tell an "already added" error of a migration statement from a real failure.
 *
 * @param {Error} err - Error reported by the statement
 * @returns {boolean} - True when the column or index is already there
 */
function isAlreadyThere(err) {
  return /duplicate column name|already exists/i.test(String(err && err.message || err));
}

/**
 * Columns of an index definition, from an array or a comma separated string.
 *
 * @param {Array<String>|String} columns - Index definition
 * @returns {Array<String>} - Column names
 */
function indexColumns(columns) {
  if (Object.prototype.toString.call(columns) === '[object Array]') {
    return columns;
  }
  if (typeof columns === 'string') {
    return columns.replace(/,/g, ' ').split(/\s+/).filter((column) => column.length > 0);
  }
  return [];
}

function acceptedDefaults(prop) {
  if (/^INT|^BIGINT|^VAR|^TINY/i.test(datatype(prop))) {
    return true;
  } else {
    return false;
  }
}

function getDefaultValue(prop) {
  if (/^INT|^BIGINT/i.test(prop.Type || datatype(prop))) {
    return parseInt(prop['default'] || prop['Default'] || 0, 10);
  } else if (/^TINY/i.test(prop.Type || datatype(prop))) {
    return prop['default'] || prop['Default'] ? 1 : 0;
  } else {
    return "'" + String(prop['default'] || prop['Default'] || '').replace(/'/g, "''") + "'";
  }
}

function datatype(p) {
  switch ((p.type.name || 'string').toLowerCase()) {
    case 'string':
    case 'varchar':
      return 'VARCHAR(' + (parseInt(p.limit, 10) || 255) + ')';
    case 'int':
    case 'integer':
    case 'number':
      return 'INTEGER(' + (parseInt(p.limit, 10) || 11) + ')';
    case 'real':
    case 'float':
    case 'double':
      return 'REAL';
    case 'date':
    case 'timestamp':
      return 'DATETIME';
    case 'boolean':
    case 'bool':
      return 'BOOL';
    case 'blob':
      return 'BLOB';
    default:
      return 'TEXT';
  }
}
