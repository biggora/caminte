/**
 * Module dependencies
 */
const utils = require('../utils');
const safeRequire = utils.safeRequire;
const fb = safeRequire('node-firebird');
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

/**
 * Quote/escape a SQL identifier (Firebird uses double quotes)
 * @param {string} value - Identifier to quote
 * @returns {string} - Quoted identifier
 */
function quote(value) {
  // Validate identifier before quoting (Firebird uses double quotes)
  if (!utils.security.isValidIdentifier(value)) {
    throw new Error('Invalid SQL identifier: ' + value);
  }
  // Escape double quotes by doubling them and wrap in quotes (Firebird style)
  return '"' + value.replace(/"/g, '""') + '"';
}

exports.initialize = function initializeSchema(schema, callback) {
  'use strict';
  if (!fb) {
    process.nextTick(() => {
      callback(new Error('The "node-firebird" module is not installed. Install it with: npm install node-firebird'));
    });
    return;
  }
  const options = {};
  const s = schema.settings;

  options.host = s.host;
  options.port = s.port;
  options.database = s.database || 'test.fdb';
  options.user = s.username || 'sysdba';
  options.password = s.password || 'masterkey';
  schema.adapter = new Firebird(schema, s);

  if (s.pool) {
    fb.pool(s.pool, options)
      .get((err, client) => {
        if (!err) {
          schema.adapter.client = client;
          process.nextTick(() => {
            callback();
          });
        } else {
          utils.security.safeErrorLog(err, 'Firebird', false);
          return callback(err);
        }
      });
  } else {
    fb.attachOrCreate(options, (err, client) => {
      if (!err) {
        schema.adapter.client = client;
        process.nextTick(() => {
          callback();
        });
      } else {
        utils.security.safeErrorLog(err, 'Firebird', false);
        return callback(err);
      }
    });
  }
};

/**
 * Firebird adapter - ES6 class extending BaseSQL
 */
class Firebird extends BaseSQL {
  /**
   * Create a Firebird adapter instance
   * @param {Object} schema - Schema instance
   * @param {Object} settings - Connection settings
   */
  constructor(schema, settings) {
    super();
    this.name = 'firebird';
    this._models = {};
    this.collections = {};
    this.client = {};
    this.schema = schema;
    this.settings = settings;
    // Operation queue for serializing concurrent requests
    // node-firebird does not support concurrent operations on a single connection
    this._queue = [];
    this._busy = false;
  }

  /**
   * Process the next operation in the queue
   */
  _processQueue() {
    if (this._busy || this._queue.length === 0) {return;}
    this._busy = true;
    const { fn, resolve, reject } = this._queue.shift();
    fn().then((result) => {
      this._busy = false;
      resolve(result);
      this._processQueue();
    }).catch((err) => {
      this._busy = false;
      reject(err);
      this._processQueue();
    });
  }

  /**
   * Enqueue an operation for serialized execution
   * @param {Function} fn - Async function to execute
   * @returns {Promise} - Promise resolving to the operation result
   */
  _enqueue(fn) {
    return new Promise((resolve, reject) => {
      this._queue.push({ fn, resolve, reject });
      this._processQueue();
    });
  }

  /**
   * Execute a query with Promise and callback support
   * @param {string} sql - SQL query to execute
   * @param {Array|Function} [params] - Query parameters or callback
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<Array>} - Promise resolving to query results
   */
  query(sql, params, callback) {
    const self = this;

    if (typeof params === 'function') {
      callback = params;
      params = [];
    }

    const promise = self._enqueue(() => new Promise((resolve, reject) => {
      self.client.query(sql, params || [], (err, result) => {
        if (err) {return reject(err);}
        resolve(result || []);
      });
    }));

    return handleCallback(promise, callback);
  }

  /**
   * Execute a command with Promise and callback support
   * @param {string} sql - SQL command to execute
   * @param {Array|Function} [params] - Command parameters or callback
   * @param {Function} [callback] - Optional callback
   * @returns {Promise} - Promise resolving when command completes
   */
  command(sql, params, callback) {
    const self = this;

    if (typeof params === 'function') {
      callback = params;
      params = [];
    }

    const promise = self._enqueue(() => new Promise((resolve, reject) => {
      self.client.execute(sql, params || [], (err, result) => {
        if (err) {return reject(err);}
        resolve(result);
      });
    }));

    return handleCallback(promise, callback);
  }

  /**
   * Escape a database identifier (table/column name)
   * @param {string} name - Identifier to escape
   * @returns {string} - Escaped identifier
   */
  escapeName(name) {
    return quote(name);
  }

  /**
   * Get table name for model
   * @param {string} model - Model name
   * @returns {string} - Table name
   */
  table(model) {
    return this.schema.tableName(model);
  }

  /**
   * Create table SQL with generator and trigger for a model
   * @param {Object} tr - Firebird transaction
   * @param {string} table - Table name
   * @param {Object} model - Model definition
   * @param {Function} callback - Callback(err)
   */
  _createTableWithSeq(tr, table, model, callback) {
    let sql = 'CREATE TABLE ' + quote(table) + '(\n' +
      ' "id" INTEGER NOT NULL,\n';

    Object.keys(model.properties).forEach((field) => {
      if (field === 'id') {return;}
      const f = model.properties[field];
      const str = firebirdDatatype(f);
      sql += ' ' + quote(field) + ' ' + str + (f.allowNull === false || f['null'] === false ? ' NOT NULL,' : ',') + '\n';
    });

    sql += ' PRIMARY KEY ("id"))';

    const sequence = quote(table + '_SEQ');
    tr.execute(sql, (err) => {
      if (err) {return callback(err);}
      tr.execute('CREATE GENERATOR ' + sequence, () => {
        // Ignore error if generator already exists
        tr.execute('SET GENERATOR ' + sequence + ' TO 0', () => {
          tr.execute(
            'CREATE OR ALTER TRIGGER ' + quote(table + '_BI') + ' FOR ' + quote(table) + '\n' +
            'ACTIVE BEFORE INSERT POSITION 0\n' +
            'AS\n' +
            'BEGIN\n' +
            '  IF (NEW."id" IS NULL) THEN\n' +
            '    NEW."id" = GEN_ID(' + sequence + ', 1);\n' +
            'END', (err) => {
              callback(err || null);
            });
        });
      });
    });
  }

  /**
   * Update existing database tables
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<void>} - Promise resolving when update complete
   */
  autoupdate(callback) {
    const self = this;

    const promise = (async () => {
      const tables = await new Promise((resolve, reject) => {
        self.client.query('SELECT a.RDB$RELATION_NAME FROM RDB$RELATIONS a' +
          ' WHERE RDB$SYSTEM_FLAG = 0 AND RDB$RELATION_TYPE = 0', (err, rows) => {
          if (err) {return reject(err);}
          resolve((rows || []).map((r) => {
            const name = r.RDB$RELATION_NAME || r['RDB$RELATION_NAME'] || '';
            return name.replace(/^\s+|\s+$/g, '');
          }));
        });
      });

      const models = Object.keys(self._models);
      for (const name of models) {
        const table = self.table(name);
        const upperTable = table.toUpperCase();
        const storedName = tables.find((t) => t.toUpperCase() === upperTable);
        if (!storedName) {
          const model = self._models[name];
          await new Promise((resolve, reject) => {
            self.client.startTransaction((err, tr) => {
              if (err) {return reject(err);}
              self._createTableWithSeq(tr, table, model, (err) => {
                if (err) {
                  tr.rollback(() => reject(err));
                } else {
                  tr.commit((err) => {
                    if (err) {reject(err);}
                    else {resolve();}
                  });
                }
              });
            });
          });
        } else {
          // Table exists — check for missing columns and add them
          const model = self._models[name];
          const existingCols = await new Promise((resolve, reject) => {
            self.client.query(
              'SELECT RDB$FIELD_NAME FROM RDB$RELATION_FIELDS WHERE RDB$RELATION_NAME = ?',
              [storedName], (err, rows) => {
                if (err) {return reject(err);}
                resolve((rows || []).map((r) =>
                  (r.RDB$FIELD_NAME || '').trim().toUpperCase()
                ));
              }
            );
          });

          const missingFields = Object.keys(model.properties).filter((field) => {
            return existingCols.indexOf(field.toUpperCase()) < 0;
          });

          if (missingFields.length > 0) {
            await new Promise((resolve, reject) => {
              self.client.startTransaction((err, tr) => {
                if (err) {return reject(err);}
                let idx = 0;
                const addNext = () => {
                  if (idx >= missingFields.length) {
                    return tr.commit((err) => {
                      if (err) {reject(err);}
                      else {resolve();}
                    });
                  }
                  const field = missingFields[idx++];
                  const f = model.properties[field];
                  const dtype = firebirdDatatype(f);
                  const sql = 'ALTER TABLE ' + quote(storedName) + ' ADD ' + quote(field) + ' ' + dtype;
                  tr.execute(sql, (err) => {
                    if (err) {return tr.rollback(() => reject(err));}
                    addNext();
                  });
                };
                addNext();
              });
            });
          }
        }
      }
    })();

    return handleCallback(promise, callback);
  }

  /**
   * Re-create existing database tables
   * @param {Function} [cb] - Optional callback
   * @returns {Promise<void>} - Promise resolving when migration complete
   */
  automigrate(cb) {
    const self = this;

    const promise = (async () => {
      // Check which generators already exist
      const existingGens = await new Promise((resolve, reject) => {
        self.client.query(
          'SELECT RDB$GENERATOR_NAME FROM RDB$GENERATORS WHERE RDB$SYSTEM_FLAG = 0',
          (err, rows) => {
            if (err) {return reject(err);}
            resolve((rows || []).map((r) => (r.RDB$GENERATOR_NAME || '').trim().toUpperCase()));
          }
        );
      });

      const models = Object.keys(self._models);
      for (const name of models) {
        const table = self.table(name);
        const model = self._models[name];
        const seqName = table + '_SEQ';
        const sequence = quote(seqName);
        const genExists = existingGens.indexOf(seqName.toUpperCase()) >= 0;

        await new Promise((resolve, reject) => {
          self.client.startTransaction((err, tr) => {
            if (err) {return reject(err);}

            let sql = 'RECREATE TABLE ' + quote(table) + '(\n' +
              ' "id" INTEGER NOT NULL,\n';

            Object.keys(model.properties).forEach((field) => {
              if (field === 'id') {return;}
              const f = model.properties[field];
              const str = firebirdDatatype(f);
              sql += ' ' + quote(field) + ' ' + str + (f.allowNull === false || f['null'] === false ? ' NOT NULL,' : ',') + '\n';
            });

            sql += ' PRIMARY KEY ("id"))';

            // RECREATE TABLE drops old table + triggers, then creates fresh
            tr.execute(sql, (err) => {
              if (err) {
                return tr.rollback(() => reject(err));
              }

              const afterGen = () => {
                // Reset generator to 0
                tr.execute('SET GENERATOR ' + sequence + ' TO 0', () => {
                  // Create auto-increment trigger
                  tr.execute(
                    'CREATE OR ALTER TRIGGER ' + quote(table + '_BI') + ' FOR ' + quote(table) + '\n' +
                    'ACTIVE BEFORE INSERT POSITION 0\n' +
                    'AS\n' +
                    'BEGIN\n' +
                    '  IF (NEW."id" IS NULL) THEN\n' +
                    '    NEW."id" = GEN_ID(' + sequence + ', 1);\n' +
                    'END', (err) => {
                      if (err) {
                        tr.rollback(() => reject(err));
                      } else {
                        tr.commit((err) => {
                          if (err) {reject(err);}
                          else {resolve();}
                        });
                      }
                    });
                });
              };

              if (genExists) {
                // Generator already exists, just reset it
                afterGen();
              } else {
                // Generator doesn't exist, create it
                tr.execute('CREATE GENERATOR ' + sequence, (err) => {
                  if (err) {
                    return tr.rollback(() => reject(err));
                  }
                  afterGen();
                });
              }
            });
          });
        });
      }
    })();

    return handleCallback(promise, cb);
  }

  /**
   * Disconnect from database
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<void>} - Promise resolving when disconnected
   */
  disconnect(callback) {
    const self = this;

    const promise = new Promise((resolve) => {
      if (self.client && typeof self.client.detach === 'function') {
        self.client.detach(() => resolve());
      } else {
        resolve();
      }
    });

    return handleCallback(promise, callback);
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
    const table = this.table(model);
    const modelDef = this._models[model];
    let sql = 'INSERT INTO ' + quote(table);

    const fields = [];
    const values = [];
    const params = [];

    Object.keys(data).forEach((key) => {
      const props = (modelDef && modelDef.properties) || {};
      // only the columns of the model are written
      if (key === 'id' || !Object.prototype.hasOwnProperty.call(props, key)) {return;}
      fields.push(quote(key));
      values.push('?');
      params.push(self._serializeValue(data[key], props[key]));
    });

    if (fields.length) {
      sql += ' (' + fields.join(',') + ') VALUES (' + values.join(',') + ')';
    } else {
      sql += ' VALUES ()';
    }

    sql += ' RETURNING "id"';

    const promise = self._enqueue(() => new Promise((resolve, reject) => {
      self.client.execute(sql, params, (err, result) => {
        if (err) {return reject(err);}
        // node-firebird returns RETURNING values as result[0] (the id value)
        resolve(result ? result[0] : undefined);
      });
    }));

    return handleCallback(promise, callback);
  }

  /**
   * Destroy a single record by ID
   * @param {String} model - Model name
   * @param {*} id - Record ID
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<void>} - Promise resolving when destroyed
   */
  destroy(model, id, callback) {
    const self = this;

    if (!id) {
      return handleCallback(Promise.reject(new Error('nothing to destroy')), callback);
    }

    const table = this.table(model);
    const sql = 'DELETE FROM ' + quote(table) + ' WHERE "id" = ?';

    const promise = self._enqueue(() => new Promise((resolve, reject) => {
      self.client.execute(sql, [id], (err) => {
        if (err) {return reject(err);}
        resolve();
      });
    }));

    return handleCallback(promise, callback);
  }

  /**
   * Serialize a value for Firebird storage
   * @param {*} val - Value to serialize
   * @param {Object} prop - Property definition
   * @returns {*} - Serialized value
   */
  _serializeValue(val, prop) {
    // a value that is not there is NULL: the driver cannot bind `undefined` to a BLOB column
    if (val === null || val === undefined) {return null;}
    if (prop && prop.type.name === 'Date') {
      return new Date(val);
    }
    if (prop && prop.type.name === 'JSON' && typeof val === 'object' && !(val instanceof Date)) {
      return JSON.stringify(val);
    }
    if (prop && prop.type.name === 'Boolean') {
      return val ? 1 : 0;
    }
    if (typeof val === 'boolean') {
      return val ? 1 : 0;
    }
    return val;
  }

  /**
   * Read a BLOB field value returned as a callback function by node-firebird
   * @param {Function} fn - BLOB reader function
   * @returns {Promise<string>} - Promise resolving to the BLOB text content
   */
  _readBlobField(fn) {
    return new Promise((resolve, reject) => {
      fn((err, name, emitter) => {
        if (err) {return reject(err);}
        const chunks = [];
        emitter.on('data', (chunk) => chunks.push(chunk));
        emitter.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        emitter.on('error', (e) => reject(e));
      });
    });
  }

  /**
   * Read all BLOB fields in a row, converting callback functions to string values
   * @param {Object} row - Raw database row
   * @returns {Promise<Object>} - Row with BLOB fields resolved
   */
  async _readBlobs(row) {
    if (!row) {return row;}
    const keys = Object.keys(row);
    for (const key of keys) {
      if (typeof row[key] === 'function') {
        try {
          row[key] = await this._readBlobField(row[key]);
        } catch (e) {
          row[key] = null;
        }
      }
    }
    return row;
  }

  /**
   * Deserialize a row from Firebird into model format
   * Must be called AFTER _readBlobs resolves BLOB fields
   * @param {string} model - Model name
   * @param {Object} row - Raw database row (BLOBs already resolved)
   * @returns {Object} - Deserialized row
   */
  _deserializeRow(model, row) {
    if (!row) {return row;}
    const modelDef = this._models[model];
    if (!modelDef) {return row;}

    Object.keys(row).forEach((key) => {
      const prop = modelDef.properties[key];
      if (!prop) {return;}

      if (prop.type.name === 'JSON' && typeof row[key] === 'string') {
        try {
          row[key] = JSON.parse(row[key]);
        } catch (e) {
          // Leave as string if not valid JSON
        }
      } else if (prop.type.name === 'Boolean') {
        row[key] = !!row[key];
      }
    });

    return row;
  }

  /**
   * Save/update a record
   * @param {String} model - Model name
   * @param {Object} data - Data to save
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<void>} - Promise resolving when saved
   */
  save(model, data, callback) {
    const self = this;
    const table = this.table(model);
    const modelDef = this._models[model];
    let sql = 'UPDATE ' + quote(table) + ' SET ';

    const fields = [];
    const params = [];

    Object.keys(data).forEach((key) => {
      if (key === 'id') {return;}
      fields.push(quote(key) + ' = ?');
      const prop = modelDef.properties[key];
      params.push(self._serializeValue(data[key], prop));
    });

    sql += fields.join(',') + ' WHERE "id"=?';
    params.push(data.id);

    const promise = self._enqueue(() => new Promise((resolve, reject) => {
      self.client.execute(sql, params, (err) => {
        if (err) {return reject(err);}
        resolve();
      });
    }));

    return handleCallback(promise, callback);
  }

  /**
   * Find record by ID
   * @param {String} model - Model name
   * @param {*} id - Record ID
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<Object|null>} - Promise resolving to record or null
   */
  findById(model, id, callback) {
    const self = this;
    const table = this.table(model);
    const sql = 'SELECT FIRST 1 * FROM ' + quote(table) + ' WHERE "id" = ?';

    const promise = self._enqueue(() => new Promise((resolve, reject) => {
      self.client.query(sql, [id], async (err, result) => {
        if (err) {return reject(err);}
        if (result && result.length === 1) {
          const row = await self._readBlobs(result[0]);
          resolve(self._deserializeRow(model, row));
        } else {
          resolve(null);
        }
      });
    }));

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
    if (typeof filter === 'function') {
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

      let sql = sFields + ' FROM ' + self.tableEscaped(model);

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
        // Firebird takes the limit in front of the column list
        sql = self.buildLimit(filter.limit, filter.offset || filter.skip || 0) + ' ' + sql;
      }

      // the rows are read, BLOBs included, before the connection runs the
      // next statement of the queue
      return self._enqueue(() => new Promise((resolve, reject) => {
        self.client.query('SELECT ' + sql, params, async (err, result) => {
          if (err) {return reject(err);}
          const rows = [];
          for (const row of (result || [])) {
            const resolved = await self._readBlobs(row);
            rows.push(self._deserializeRow(model, resolved));
          }
          resolve(rows);
        });
      }));
    });

    return handleCallback(promise, callback);
  }

  /**
   * Value to bind for a column: a date as a Date, JSON as text, booleans as
   * 1/0.
   *
   * @param {Object} prop - Property definition
   * @param {*} val - Value
   * @returns {*} - Value to bind
   */
  toDatabase(prop, val) {
    if (val === null || val === undefined) {
      return null;
    }
    if (prop && prop.type && prop.type.name === 'Date') {
      const date = val instanceof Date ? val : new Date(val);
      return isNaN(date.getTime()) ? null : date;
    }
    if (prop && prop.type && prop.type.name === 'JSON' && typeof val === 'object') {
      return JSON.stringify(val);
    }
    if (typeof val === 'boolean') {
      return val ? 1 : 0;
    }
    return val;
  }

  /**
   * Firebird has no regular expression operator.
   *
   * @param {string} operator - Operator name
   * @returns {string|null} - Operator SQL
   */
  operatorSql(operator) {
    if (operator === 'regex') {
      return null;
    }
    return super.operatorSql(operator);
  }

  /**
   * @returns {string} - Condition that never holds
   */
  falseCondition() {
    return '1=0';
  }

  /**
   * @returns {string} - Condition that always holds
   */
  trueCondition() {
    return '1=1';
  }

  /**

   * Build LIMIT clause (Firebird syntax: FIRST n SKIP m)
   * @param {number} limit - Limit value
   * @param {number} offset - Offset value
   * @returns {string} - LIMIT clause
   */
  buildLimit(limit, offset) {
    // Validate limit
    const numLimit = parseInt(limit, 10);
    if (isNaN(numLimit) || numLimit < 0) {
      throw new Error('Invalid LIMIT value: ' + limit);
    }

    // Validate offset
    let numOffset = 0;
    if (offset) {
      numOffset = parseInt(offset, 10);
      if (isNaN(numOffset) || numOffset < 0) {
        throw new Error('Invalid OFFSET value: ' + offset);
      }
    }

    let ret = 'FIRST ' + numLimit;
    if (numOffset > 0) {
      ret += ' SKIP ' + numOffset;
    }
    return ret;
  }

  /**
   * Destroy all records
   * @param {String} model - Model name
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<void>} - Promise resolving when all destroyed
   */
  destroyAll(model, callback) {
    const self = this;
    const table = this.table(model);
    const sql = 'DELETE FROM ' + quote(table);

    const promise = self._enqueue(() => new Promise((resolve, reject) => {
      self.client.execute(sql, (err) => {
        if (err) {return reject(err);}
        resolve();
      });
    }));

    return handleCallback(promise, callback);
  }

  /**
   * Check if record exists
   * @param {String} model - Model name
   * @param {*} id - Record ID
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<boolean>} - Promise resolving to existence boolean
   */
  exists(model, id, callback) {
    const self = this;
    const table = this.table(model);
    const sql = 'SELECT FIRST 1 "id" FROM ' + quote(table) + ' WHERE "id" = ?';

    const promise = self._enqueue(() => new Promise((resolve, reject) => {
      // `query` returns rows, `execute` does not
      self.client.query(sql, [id], (err, rows) => {
        if (err) {return reject(err);}
        resolve(!!rows && rows.length === 1);
      });
    }));

    return handleCallback(promise, callback);
  }

  /**
   * Update attributes of a record
   * @param {String} model - Model name
   * @param {*} id - Record ID
   * @param {Object} data - Data to update
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<void>} - Promise resolving when updated
   */
  updateAttributes(model, id, data, callback) {
    data.id = id;
    return this.save(model, data, callback);
  }

  /**
   * Update or create a record
   * @param {String} model - Model name
   * @param {Object} data - Data to update/create
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<Object>} - Promise resolving to the record
   */
  updateOrCreate(model, data, callback) {
    const self = this;
    const table = this.table(model);
    const modelDef = this._models[model];
    let sql = 'UPDATE OR INSERT INTO ' + quote(table);

    const fields = [];
    const values = [];
    const params = [];

    Object.keys(data).forEach((key) => {
      fields.push(quote(key));
      values.push('?');
      const prop = modelDef ? modelDef.properties[key] : null;
      params.push(self._serializeValue(data[key], prop));
    });

    if (fields.length) {
      sql += ' (' + fields.join(',') + ') VALUES (' + values.join(',') + ')';
    } else {
      sql += ' VALUES ()';
    }

    const promise = self._enqueue(() => new Promise((resolve, reject) => {
      self.client.execute(sql, params, (err) => {
        if (err) {return reject(err);}
        resolve(data);
      });
    }));

    return handleCallback(promise, callback);
  }

  /**
   * Update rows matching filter
   * @param {String} model - Model name
   * @param {Object} filter - Query filter
   * @param {Object} data - Data to update
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<number>} - Promise resolving to affected rows count
   */
  update(model, filter, data, callback) {
    const self = this;

    if (typeof filter === 'function') {
      const errFilter = new Error('Get parameters undefined');
      return handleCallback(Promise.reject(errFilter), filter);
    }
    if (typeof data === 'function') {
      const errData = new Error('Set parameters undefined');
      return handleCallback(Promise.reject(errData), data);
    }

    filter = filter.where ? filter.where : filter;
    const props = this._models[model].properties;

    const promise = Promise.resolve().then(() => {
      const setParams = [];
      const whereParams = [];
      const fields = [];
      Object.keys(data).forEach((key) => {
        if (key !== 'id' && Object.prototype.hasOwnProperty.call(props, key)) {
          fields.push(self.escapeKey(key, props) + ' = ' + self.bind(props[key], data[key], setParams));
        }
      });
      if (fields.length === 0) {
        throw new Error('Set parameters undefined');
      }

      const table = self.tableEscaped(model);
      const whereSql = self.buildWhere(filter, self, model, whereParams);
      const sql = 'UPDATE ' + table + ' SET ' + fields.join(', ') + ' ' + whereSql;
      const params = setParams.concat(whereParams);

      return self._enqueue(() => new Promise((resolve, reject) => {
        // `execute` reports no number of affected rows: the rows the
        // condition matches are counted just before the update
        self.client.query('SELECT count(*) as "cnt" FROM ' + table + ' ' + whereSql, whereParams, (err, rows) => {
          if (err) {return reject(err);}
          const affected = rows && rows[0] ? parseInt(rows[0].cnt, 10) || 0 : 0;
          self.client.execute(sql, params, (err) => {
            if (err) {return reject(err);}
            resolve(affected);
          });
        });
      }));
    });

    return handleCallback(promise, callback);
  }
}

// exported for tests that run the adapter against a stand-in driver
exports.Firebird = Firebird;

/**
 * Get Firebird datatype for a property
 * @param {Object} prop - Property definition
 * @returns {string} - Firebird datatype
 */
function firebirdDatatype(prop) {
  switch ((prop.type.name || 'String').toString()) {
    case 'String':
      return 'Varchar(' + (prop.length || prop.limit || 255) + ')';
    case 'Number':
      return 'Double precision';
    case 'Date':
      return 'Timestamp';
    case 'Boolean':
      return 'Smallint';
    default:
      return 'Blob sub_type 1';
  }
}


