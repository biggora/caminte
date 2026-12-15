/**
 * Module dependencies
 */
const utils = require('../utils');
const safeRequire = utils.safeRequire;
const mysql = safeRequire('mysql2');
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
  if (!mysql) {
    process.nextTick(function() {
      callback(new Error('The "mysql2" module is not installed. Install it with: npm install mysql2'));
    });
    return;
  }
  const s = schema.settings;
  const conSettings = {
    host: s.host || 'localhost',
    port: s.port || 3306,
    user: s.username || process.env.USER,
    password: s.password,
    debug: s.debug
  };
  const dbName = s.database || process.env.USER;
  conSettings.database = dbName;
  // the driver has no option of that name; it is the keep alive interval here
  const keepAliveInterval = s.acquireTimeout || 10000;
  let keepAlive = null;

  schema.adapter = new MySQL(null, conSettings);
  schema.adapter.schema = schema;

  // An 'error' event nobody listens to would bring the process down
  function reportError(error) {
    if (schema.listenerCount('error') > 0) {
      schema.emit('error', error);
    } else {
      utils.security.safeErrorLog(error, 'MySQL', false);
    }
  }

  function startKeepAlive() {
    if (!s.autoReconnect) {
      return;
    }
    clearInterval(keepAlive);
    keepAlive = setInterval(() => {
      schema.client.query('SELECT 1+1', () => {
        // the answer is not needed, the query keeps the connection up
      });
    }, keepAliveInterval);
    if (typeof keepAlive.unref === 'function') {
      keepAlive.unref();
    }
  }

  // The adapter keeps its models: only the client it talks to is replaced
  function reconnect(client) {
    schema.client = client;
    schema.adapter.client = client;
    handleDisconnect(client);
  }

  function handleDisconnect(client) {
    client.on('error', (error) => {
      if (error.code !== 'PROTOCOL_CONNECTION_LOST') {
        reportError(error);
        return;
      }
      utils.security.safeErrorLog(error, 'MySQL', false);
      if (s.pool) {
        const pool = mysql.createPool(conSettings);
        pool.getConnection((err, connection) => {
          if (err) {
            return reportError(err);
          }
          connection.release();
        });
        reconnect(pool);
        pool.once('connection', () => {
          startAdapter(schema, dbName, callback);
        });
      } else {
        const connection = mysql.createConnection(conSettings);
        reconnect(connection);
        startAdapter(schema, dbName, callback);
      }
      startKeepAlive();
    });
  }

  if (s.pool) {
    conSettings.connectionLimit = s.connectionLimit || 10;
    conSettings.queueLimit = s.queueLimit || 0;
    conSettings.waitForConnections = s.waitForConnections || true;

    const pool = mysql.createPool(conSettings);
    schema.client = pool;
    schema.adapter.client = pool;
    pool.getConnection((err, connection) => {
      if (err) {
        return callback && callback(err);
      }
      connection.release();
    });
    pool.once('connection', () => {
      startAdapter(schema, dbName, callback);
    });
  } else {
    const connection = mysql.createConnection(conSettings);
    schema.client = connection;
    schema.adapter.client = connection;
    startAdapter(schema, dbName, callback);
  }
  handleDisconnect(schema.client);
  startKeepAlive();

  schema.adapter.stopKeepAlive = function stopKeepAlive() {
    clearInterval(keepAlive);
    keepAlive = null;
  };
};

function startAdapter(schema, dbName, callback) {
  // Validate database name to prevent SQL injection
  if (!utils.security.isValidDatabaseName(dbName)) {
    return callback(new Error('Invalid database name: ' + dbName));
  }
  const escapedDbName = utils.security.escapeIdentifier(dbName);
  schema.client.query('USE ' + escapedDbName, (err) => {
    if (err && err.message.match(/unknown database/i)) {
      schema.client.query('CREATE DATABASE ' + escapedDbName, (error) => {
        if (error) {
          // report the failure instead of throwing out of a driver callback
          return callback(error);
        }
        schema.client.query('USE ' + escapedDbName, callback);
      });
    } else if (err) {
      callback(err);
    } else {
      callback();
    }
  });
}

/**
 * MySQL adapter - ES6 class extending BaseSQL
 */
class MySQL extends BaseSQL {
  /**
   * Create a MySQL adapter instance
   * @param {Object} client - MySQL client
   * @param {Object} conSettings - Connection settings
   */
  constructor(client, conSettings) {
    super();
    this.name = 'mysql';
    this._models = {};
    this.log = console.log;
    this.client = client;
    this.settings = conSettings;
  }

  /**
   * Execute a SQL query with Promise and callback support.
   * Values are handed to the driver as bound parameters, never inlined.
   *
   * @param {string} sql - SQL query with `?` placeholders
   * @param {Array|Function} [params] - Values to bind, or the callback
   * @param {Function} [callback] - Optional callback
   * @returns {Promise} - Promise resolving to query results
   */
  query(sql, params, callback) {
    const self = this;

    if (typeof params === 'function') {
      callback = params;
      params = [];
    }
    params = params || [];

    const promise = new Promise((resolve, reject) => {
      self.runQuery(sql, params, (err, data) => {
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
   * Run a statement on the client, retrying once when the database has to be
   * created or selected first.
   *
   * @param {string} sql - SQL query
   * @param {Array} params - Values to bind
   * @param {Function} done - Called with (err, rows)
   * @private
   */
  runQuery(sql, params, done) {
    const self = this;
    const client = self._txConnection || self.client;
    const settings = self.schema ? self.schema.settings : self.settings;

    client.query(sql, params, (err, data) => {
      if (err && err.message && err.message.match(/unknown database/i)) {
        const dbName = err.message.match(/unknown database '(.*?)'/i)[1];
        if (!utils.security.isValidDatabaseName(dbName)) {
          return done(err);
        }
        const escapedDbName = utils.security.escapeIdentifier(dbName);
        client.query('CREATE DATABASE ' + escapedDbName, (error) => {
          if (error) {
            return done(err);
          }
          client.query(sql, params, done);
        });
      } else if (err && err.message && (err.message.match(/No\s+database\s+selected/gi) || parseInt(err.errno) === 1046)) {
        const dbName = settings && settings.database;
        if (!dbName || !utils.security.isValidDatabaseName(dbName)) {
          return done(err);
        }
        client.query('USE ' + utils.security.escapeIdentifier(dbName), (error) => {
          if (error) {
            return done(error);
          }
          client.query(sql, params, done);
        });
      } else {
        done(err, data);
      }
    });
  }

  /**
   * Start transaction
   * @param {Object} [params]
   * @param {Function} [callback]
   * @returns {Promise} - Promise resolving when transaction started
   */
  begin(params, callback) {
    if ('function' === typeof params) {
      callback = params;
    }
    const self = this;
    if (self.client && typeof self.client.getConnection === 'function') {
      const promise = new Promise((resolve, reject) => {
        if (self._txConnection) {
          self._txConnection.query('START TRANSACTION', (err, data) => {
            if (err) {
              return reject(err);
            }
            resolve(data);
          });
          return;
        }
        self.client.getConnection((err, conn) => {
          if (err) {
            return reject(err);
          }
          conn.query('START TRANSACTION', (qErr, data) => {
            if (qErr) {
              conn.release();
              return reject(qErr);
            }
            self._txConnection = conn;
            resolve(data);
          });
        });
      });
      return handleCallback(promise, callback);
    }
    return this.query('START TRANSACTION', callback);
  }

  /**
   * Commit transaction
   * @param {Object} [params]
   * @param {Function} [callback]
   * @returns {Promise} - Promise resolving when transaction committed
   */
  commit(params, callback) {
    if ('function' === typeof params) {
      callback = params;
    }
    const self = this;
    if (self._txConnection) {
      const conn = self._txConnection;
      const promise = new Promise((resolve, reject) => {
        conn.query('COMMIT', (err, data) => {
          self._txConnection = null;
          conn.release();
          if (err) {
            return reject(err);
          }
          resolve(data);
        });
      });
      return handleCallback(promise, callback);
    }
    return this.query('COMMIT', callback);
  }

  /**
   * Rollback transaction
   * @param {Object} [params]
   * @param {Function} [callback]
   * @returns {Promise} - Promise resolving when transaction rolled back
   */
  rollback(params, callback) {
    if ('function' === typeof params) {
      callback = params;
    }
    const self = this;
    if (self._txConnection) {
      const conn = self._txConnection;
      const promise = new Promise((resolve, reject) => {
        conn.query('ROLLBACK', (err, data) => {
          self._txConnection = null;
          conn.release();
          if (err) {
            return reject(err);
          }
          resolve(data);
        });
      });
      return handleCallback(promise, callback);
    }
    return this.query('ROLLBACK', callback);
  }

  /**
   * Disconnect from database. The keep alive queries stop with the connection.
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<void>} - Promise resolving when disconnected
   */
  disconnect(callback) {
    const self = this;
    const promise = new Promise((resolve, reject) => {
      if (typeof self.stopKeepAlive === 'function') {
        self.stopKeepAlive();
      }
      if (self._txConnection) {
        const txConn = self._txConnection;
        self._txConnection = null;
        if (typeof txConn.release === 'function') {
          txConn.release();
        }
      }
      if (self.client && typeof self.client.end === 'function') {
        self.client.end((err) => {
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        });
      } else {
        resolve();
      }
    });

    return handleCallback(promise, callback);
  }

  /**
   * Create multi column index
   * @param {String} model
   * @param {Object} fields
   * @param {Object} params
   * @param {Function} [callback]
   * @returns {Promise} - Promise resolving when index created
   */
  ensureIndex(model, fields, params, callback) {
    const self = this;
    let sql = '';
    let keyName = params.name || null;
    const afld = [];
    const props = self.modelProperties(model);

    self.indexColumns(fields).forEach((field) => {
      afld.push(self.escapeKey(field, props));
      if (!keyName) {
        keyName = 'idx_' + field;
      }
    });

    if (!utils.security.isValidIdentifier(keyName)) {
      return handleCallback(Promise.reject(new Error('Invalid index name: ' + keyName)), callback);
    }

    const kind = params.unique ? 'UNIQUE ' : '';

    sql += 'CREATE ' + kind + 'INDEX ' + self.escapeName(keyName) +
      ' ON ' + self.tableEscaped(model) + ' (' + afld.join(', ') + ')';
    return self.query(sql, callback);
  }

  /**
   * Columns of an index definition, given as an array, a comma separated
   * string or an object keyed by column name.
   *
   * @param {Array|string|Object} fields - Indexed columns
   * @returns {Array<string>} - Column names
   */
  indexColumns(fields) {
    if (Array.isArray(fields)) {
      return fields.map(String);
    }
    if (typeof fields === 'string') {
      return fields.split(',').map((field) => field.trim());
    }
    return fields && typeof fields === 'object' ? Object.keys(fields) : [];
  }

  /**
   * Create indexes for a model
   * @param {String} model
   * @param {Object} props
   * @param {Function} [callback]
   * @returns {Promise} - Promise resolving when indexes created
   */
  createIndexes(model, props, callback) {
    const self = this;
    const sql = [];
    const m = props;

    for (const prop in m.properties) {
      if ('undefined' !== typeof m.properties[prop]['index']
        || 'undefined' !== typeof m.properties[prop]['unique']) {
        const UNIQ = 'undefined' !== typeof m.properties[prop]['unique'] ? ' UNIQUE' : '';
        sql.push(' ADD' + UNIQ + ' INDEX ' + self.escapeName(prop) + ' (' + self.escapeName(prop) + ')');
      }
    }

    if (sql.length) {
      return self.command('ALTER TABLE ' + self.tableEscaped(model) + sql.join(',\n'), callback);
    } else {
      const promise = Promise.resolve();
      return handleCallback(promise, callback);
    }
  }

  /**
   * Create a new record
   * @param {String} model
   * @param {Object} data
   * @param {Function} [callback]
   * @returns {Promise<number>} - Promise resolving to inserted ID
   */
  create(model, data, callback) {
    const self = this;
    const params = [];
    const fields = this.toFields(model, data, params);
    let sql = 'INSERT INTO ' + this.tableEscaped(model);

    if (fields) {
      sql += ' SET ' + fields;
    } else {
      sql += ' VALUES ()';
    }

    const promise = self.query(sql, params).then((info) => {
      const generated = info && info.insertId;
      // a record of a model that brings its own `id` keeps the id it brought
      return self.hasDeclaredId(model) ? self.insertedId(data, generated) : generated;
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
      const errFilter = new Error('Get parametrs undefined');
      return handleCallback(Promise.reject(errFilter), filter);
    }
    if ('function' === typeof data) {
      const errData = new Error('Set parametrs undefined');
      return handleCallback(Promise.reject(errData), data);
    }

    filter = filter.where ? filter.where : filter;
    const props = self._models[model].properties;

    const promise = Promise.resolve().then(() => {
      const params = [];
      const combined = [];
      Object.keys(data).forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(props, key) || key === 'id') {
          combined.push(self.escapeName(key) + ' = ' + self.bind(props[key], data[key], params));
        }
      });
      if (combined.length === 0) {
        throw new Error('Set parametrs undefined');
      }

      let sql = 'UPDATE ' + self.tableEscaped(model);
      sql += ' SET ' + combined.join(', ');
      sql += ' ' + self.buildWhere(filter, self, model, params);

      return self.query(sql, params);
    }).then((affected) => {
      return (affected || {}).affectedRows || affected;
    });

    return handleCallback(promise, callback);
  }

  /**
   * Value to bind for a column: dates as the UTC `DATETIME` string MySQL
   * stores, booleans as 1/0, everything else unchanged.
   *
   * @param {Object} prop - Property definition
   * @param {*} val - Value
   * @returns {*} - Value to bind
   */
  toDatabase(prop, val) {
    if (val === null || val === undefined) {
      return null;
    }
    const type = prop && prop.type ? prop.type.name : '';

    if (type === 'Date') {
      return dateToMysql(toDate(val));
    }
    if (type === 'Boolean') {
      return val ? 1 : 0;
    }
    return val;
  }

  /**
   * SQL literal of a value, for statements built without bound parameters.
   * Strings go through the driver's escaper.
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
    return this.client.escape(value);
  }

  /**
   * Both ends of a `between` on a date column. The bound strings are cast the
   * way MySQL compares `DATETIME` values.
   *
   * @param {string} key - Column name
   * @param {Object} prop - Property definition
   * @param {Array} value - The two values
   * @param {Array} [params] - Array to collect the bound values
   * @returns {string} - `<low> AND <high>`
   */
  betweenValues(key, prop, value, params) {
    const cast = (bound) => 'STR_TO_DATE(' + bound + ', "%Y-%m-%d %H:%i:%s")';
    if (prop && prop.type && prop.type.name === 'Date') {
      return cast(this.bind(prop, value[0], params)) + ' AND ' + cast(this.bind(prop, value[1], params));
    }
    return this.bind(prop, value[0], params) + ' AND ' + this.bind(prop, value[1], params);
  }

  fromDatabase(model, data) {
    if (!data) {
      return null;
    }
    const props = this._models[model].properties;
    Object.keys(data).forEach((key) => {
      let val = data[key];
      if (Object.prototype.hasOwnProperty.call(props, key)) {
        if (props[key].type.name === 'Date' && val !== null) {
          val = new Date(val.toString().replace(/GMT.*$/, 'GMT'));
        }
        if ((props[key].type.name || '').toString().toLowerCase() === 'json' && typeof val === 'string') {
          try {
            val = JSON.parse(val);
          } catch (err) {
            // ignore parse errors
          }
        }
      }
      data[key] = val;
    });
    return data;
  }

  escapeName(name) {
    // `a.b` names a column of a joined table; backticks cannot end the identifier
    return '`' + String(name).replace(/\./g, '`.`').replace(/`/g, '``') + '`';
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

      return self.query(sql, params);
    }).then((data) => {
      return (data || []).map((obj) => {
        return self.fromDatabase(model, obj);
      });
    });

    return handleCallback(promise, callback);
  }

  /**
   * Update existing database tables.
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
          const fields = await self.query('SHOW FIELDS FROM ' + self.tableEscaped(model));
          const indexes = await self.query('SHOW INDEXES FROM ' + self.tableEscaped(model));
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
   * This method makes sense only for SQL adapters.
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
          const fields = await self.query('SHOW FIELDS FROM ' + self.tableEscaped(model));
          const indexes = await self.query('SHOW INDEXES FROM ' + self.tableEscaped(model));
          const result = await self.alterTable(model, fields, indexes, null, true);
          if (result) {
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
   * @param {Array} actualIndexes - Current indexes
   * @param {Function} [done] - Optional callback
   * @param {Boolean} [checkOnly] - If true, only check if alter is needed
   * @returns {Promise<boolean|void>} - Promise resolving to needAlter (if checkOnly) or void
   */
  alterTable(model, actualFields, actualIndexes, done, checkOnly) {
    const self = this;
    const m = this._models[model];
    const propNames = Object.keys(m.properties).filter((name) => {
      return !!m.properties[name];
    });
    const indexNames = m.settings.indexes ? Object.keys(m.settings.indexes).filter((name) => {
      return !!m.settings.indexes[name];
    }) : [];
    const sql = [];
    const ai = {};

    if (actualIndexes) {
      actualIndexes.forEach((i) => {
        const name = i.Key_name;
        if (!ai[name]) {
          ai[name] = {
            info: i,
            columns: []
          };
        }
        ai[name].columns[i.Seq_in_index - 1] = i.Column_name;
      });
    }
    const aiNames = Object.keys(ai);

    function actualize(propName, oldSettings) {
      const newSettings = m.properties[propName];
      if (newSettings && changed(newSettings, oldSettings)) {
        sql.push('CHANGE COLUMN ' + self.escapeName(propName) + ' ' + self.escapeName(propName) + ' ' + self.propertySettingsSQL(model, propName));
      }
    }

    function changed(newSettings, oldSettings) {
      if (oldSettings.Null === 'YES' && (newSettings.allowNull === false || newSettings.null === false)) {
        return true;
      }
      const hasDefault = oldSettings.Default !== undefined && oldSettings.Default !== null;
      const modelDefault = columnDefault(newSettings);
      if (hasDefault !== (modelDefault !== null) ||
        (hasDefault && String(oldSettings.Default) !== modelDefault)) {
        return true;
      }
      if (!sameType(oldSettings.Type, datatype(newSettings))) {
        return true;
      }
      return false;
    }

    // change/add new fields
    propNames.forEach((propName) => {
      if (propName === 'id') {
        return;
      }
      let found;
      actualFields.forEach((f) => {
        if (f.Field === propName) {
          found = f;
        }
      });

      if (found) {
        actualize(propName, found);
      } else {
        sql.push('ADD COLUMN ' + self.escapeName(propName) + ' ' + self.propertySettingsSQL(model, propName));
      }
    });

    // drop columns
    actualFields.forEach((f) => {
      const notFound = !~propNames.indexOf(f.Field);
      if (f.Field === 'id') {
        return;
      }
      if (notFound || !m.properties[f.Field]) {
        sql.push('DROP COLUMN ' + self.escapeName(f.Field));
      }
    });

    // remove indexes
    aiNames.forEach((indexName) => {
      if (indexName === 'id' || indexName === 'PRIMARY') {
        return;
      }
      if ((indexNames.indexOf(indexName) === -1 && !m.properties[indexName]) ||
        ((m.properties[indexName] && !m.properties[indexName].index) &&
          (m.properties[indexName] && !m.properties[indexName].unique))) {
        sql.push('DROP INDEX ' + self.escapeName(indexName));
      } else {
        // first: check single (only type and kind)
        if (m.properties[indexName] && (!m.properties[indexName].index || !m.properties[indexName].unique)) {
          // TODO
          return;
        }
        // second: check multiple indexes
        let orderMatched = true;
        if (indexNames.indexOf(indexName) !== -1) {
          m.settings.indexes[indexName].columns.split(/,\s*/).forEach((columnName, i) => {
            if (ai[indexName].columns[i] !== columnName)
              {orderMatched = false;}
          });
        }
        if (!orderMatched) {
          sql.push('DROP INDEX ' + self.escapeName(indexName));
          delete ai[indexName];
        }
      }
    });

    // add single-column indexes
    propNames.forEach((propName) => {
      const i = m.properties[propName].index || m.properties[propName].unique;
      if (!i) {
        return;
      }
      const found = ai[propName] && ai[propName].info;
      if (!found) {
        const prop = m.properties[propName];
        let type = '';
        let kind = '';
        if (i.type) {
          type = 'USING ' + i.type;
        }
        if (i.kind || prop.unique) {
          kind = i.kind ? i.kind : 'UNIQUE';
        }
        if (kind && type) {
          sql.push('ADD ' + kind + ' INDEX `' + propName + '` (`' + propName + '`) ' + type);
        } else {
          sql.push('ADD ' + kind + ' INDEX `' + propName + '` ' + type + ' (`' + propName + '`) ');
        }
        ai[propName] = {
          info: true
        };
      }
    });

    // add multi-column indexes
    indexNames.forEach((indexName) => {
      const i = m.settings.indexes[indexName];
      const found = ai[indexName] && ai[indexName].info;
      if (!found) {
        let type = '';
        let kind = '';
        if (i.type) {
          type = 'USING ' + i.kind;
        }
        if (i.kind) {
          kind = i.kind;
        }
        const columns = i.columns.split(',').map((c) => {
          return '`' + c.replace(/^\s+|\s+$/, '') + "`";
        }).join(',');
        if (kind && type) {
          sql.push('ADD ' + kind + ' INDEX `' + indexName + '` (' + columns + ') ' + type);
        } else {
          sql.push('ADD ' + kind + ' INDEX ' + type + ' `' + indexName + '` (' + columns + ')');
        }
      }
    });

    let promise;
    if (sql.length) {
      const query = 'ALTER TABLE ' + self.tableEscaped(model) + ' \n' + sql.join(',\n');
      if (checkOnly) {
        promise = Promise.resolve(true);
      } else {
        promise = self.query(query);
      }
    } else {
      promise = Promise.resolve(checkOnly ? false : undefined);
    }

    return handleCallback(promise, done);
  }

  propertiesSQL(model) {
    const self = this;
    const sql = [];
    let primaryKeys = this._models[model].settings.primaryKeys || [];
    let foreignKeys = this._models[model].settings.foreignKeys || [];

    primaryKeys = primaryKeys.slice(0);
    foreignKeys = foreignKeys.slice(0);

    // a model that declares `id` and names it a primary key brings its own
    // `id` column; an integer one is the key caminte makes itself
    let generatedId = false;
    if (this.hasDeclaredId(model)) {
      const declared = datatype(this._models[model].properties.id);
      if (/^INT/i.test(declared)) {
        generatedId = true;
      } else {
        sql.push(self.escapeName('id') + ' ' + declared + ' NOT NULL');
      }
    }

    Object.keys(this._models[model].properties).forEach((prop) => {
      if (prop === 'id') {
        return;
      }
      return sql.push(self.escapeName(prop) + ' ' + self.propertySettingsSQL(model, prop));
    });

    if (generatedId) {
      sql.push('`id` INT(11) NOT NULL AUTO_INCREMENT UNIQUE PRIMARY KEY');
    } else if (primaryKeys.length) {
      for (let i = 0, length = primaryKeys.length; i < length; i++) {
        primaryKeys[i] = "`" + primaryKeys[i].toString().replace(/,\s+|,/, '`,`') + "`";
      }
      sql.push("PRIMARY KEY (" + primaryKeys.join(', ') + ")");
    } else {
      sql.push('`id` INT(11) NOT NULL AUTO_INCREMENT UNIQUE PRIMARY KEY');
    }

    if (foreignKeys.length) {
      for (let i = 0, length = foreignKeys.length; i < length; i++) {
        const foreignKey = foreignKeys[i];
        let str = "FOREIGN KEY (`" + foreignKeys[i].localCol + "`) REFERENCES " + foreignKey.foreignTable + "(`" + foreignKey.foreignCol + "`)";

        if (foreignKey.onDelete) {
          str += " ON DELETE CASCADE";
        }

        if (foreignKey.onUpdate) {
          str += " ON UPDATE CASCADE";
        }
        sql.push(str);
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

    return field.join(" ");
  }
}

// Helper functions

// exported for tests that run the adapter against a stand-in driver
exports.MySQL = MySQL;

/**
 * Date of a value given for a date column. A string is parsed the way MySQL
 * `DATETIME` values are written (`2014-05-01 10:00:00`, `T` accepted), a
 * number is a timestamp in milliseconds.
 *
 * @param {*} val - Value
 * @returns {Date} - Parsed date
 * @throws {Error} - When the value is not a date
 */
function toDate(val) {
  if (typeof val === 'string') {
    val = Date.parse(val.split('.')[0].replace('T', ' '));
  }
  const date = typeof val === 'number' ? new Date(val) : val;
  if (!(date instanceof Date) || isNaN(date.getTime())) {
    throw new Error('Invalid date value: ' + val);
  }
  return date;
}

function dateToMysql(val) {
  return val.getUTCFullYear() + '-' +
    fillZeros(val.getUTCMonth() + 1) + '-' +
    fillZeros(val.getUTCDate()) + ' ' +
    fillZeros(val.getUTCHours()) + ':' +
    fillZeros(val.getUTCMinutes()) + ':' +
    fillZeros(val.getUTCSeconds());

  function fillZeros(v) {
    return v < 10 ? '0' + v : v;
  }
}

function datatype(p) {
  let dt;
  switch ((p.type.name || 'string').toLowerCase()) {
    case 'json':
    case 'text':
      dt = 'TEXT';
      break;
    case 'int':
    case 'integer':
    case 'number': {
      const ftype = (parseFloat(p.limit) > 11) ? "BIGINT" : "INT";
      dt = ftype + '(' + (parseInt(p.limit, 10) || 11) + ')';
      break;
    }
    // a float, a double and a real are all kept as REAL, a double in MySQL:
    // a FLOAT column would not hold a JavaScript number exactly
    case 'float':
    case 'double':
    case 'real':
      dt = 'REAL';
      break;
    case 'timestamp':
    case 'date':
      dt = 'DATETIME';
      break;
    case 'boolean':
    case 'bool':
      dt = 'TINYINT(' + (parseInt(p.limit, 10) || 1) + ')';
      break;
    case 'blob':
      dt = 'BLOB';
      break;
    default:
      dt = 'VARCHAR(' + (parseInt(p.limit, 10) || 255) + ')';
  }
  return dt;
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

/**
 * The default of a column the way SHOW FIELDS reports it (a string literal
 * without its quotes, null for none), for the default the model declares.
 *
 * @param {Object} prop - Property definition
 * @returns {string|null} - Default text
 */
function columnDefault(prop) {
  const declared = typeof prop['default'] !== 'undefined' &&
    typeof prop['default'] !== 'function' && acceptedDefaults(prop);
  if (!declared) {
    return null;
  }
  const dflt = getDefaultValue(prop);
  return typeof dflt === 'string' ? dflt.replace(/^'(.*)'$/, '$1').replace(/''/g, "'") : String(dflt);
}

/**
 * Tell whether a column has the type the model declares. MySQL 8 reports an
 * integer without its display width, so the width of INT and BIGINT is not
 * compared.
 *
 * @param {string} actual - Type SHOW FIELDS reports
 * @param {string} expected - Type the model declares
 * @returns {boolean} - True when they are the same
 */
function sameType(actual, expected) {
  const hasWidth = /^(INT|INTEGER|BIGINT)\(\d+\)$/;
  const normalize = (type) => {
    const upper = String(type).toUpperCase();
    return hasWidth.test(upper) ? upper.replace(/\(\d+\)/, '') : upper;
  };
  return normalize(actual) === normalize(expected);
}

exports.MySQL = MySQL;



