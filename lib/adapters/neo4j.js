/**
 * Module dependencies
 */
const randomUUID = require('crypto').randomUUID;
const utils = require('../utils');
const safeRequire = utils.safeRequire;
const neo4j = safeRequire('neo4j-driver');

/**
 * Handle dual callback/promise API
 * @param {Promise} promise - The promise to wrap
 * @param {Function} [callback] - Optional callback
 * @returns {Promise} - The original promise
 */
function handleCallback(promise, callback) {
  if (callback && typeof callback === 'function') {
    promise
      .then(function (result) { callback(null, result); })
      .catch(function (err) { callback(err); });
  }
  return promise;
}

/**
 * Convert Neo4j Integer type to JS number
 * @param {*} val - Value that may be a Neo4j Integer
 * @returns {*} - JS number or original value
 */
function toJsNumber(val) {
  if (neo4j && neo4j.isInt && neo4j.isInt(val)) {
    return val.toNumber();
  }
  return val;
}

exports.initialize = function initializeSchema(schema, callback) {
  if (!neo4j) {
    return callback && callback(new Error('neo4j-driver module not installed'));
  }

  const s = schema.settings || {};
  const host = s.host || 'localhost';
  const port = s.port || '7687';
  const database = s.database || 'neo4j';
  const url = s.url || ('bolt://' + host + ':' + port);

  let auth = null;
  if (s.username) {
    auth = neo4j.auth.basic(s.username, s.password || '');
  }

  let driver;
  try {
    driver = neo4j.driver(url, auth, {
      maxConnectionLifetime: 60 * 60 * 1000,
      maxConnectionPoolSize: 50,
      connectionAcquisitionTimeout: 30000
    });
  } catch (err) {
    return callback && callback(err);
  }

  // Create adapter synchronously so schema.define() works immediately
  schema.adapter = new Neo4j(driver, s);
  schema.adapter.database = database;
  schema.client = driver;

  // Verify connectivity asynchronously
  driver.verifyConnectivity({ database: database })
    .then(function () {
      process.nextTick(function () {
        callback && callback();
      });
    })
    .catch(function (err) {
      // Still call back — adapter is assigned, connection may recover
      process.nextTick(function () {
        callback && callback();
      });
    });
};

/**
 * Neo4j adapter using neo4j-driver (Bolt protocol)
 */
function Neo4j(driver, settings) {
  this.name = 'neo4j';
  this.driver = driver;
  this.settings = settings || {};
  this.database = settings.database || 'neo4j';
  this._models = {};
  this.cache = {};
}

/**
 * Create a session with the configured database
 * @param {string} [accessMode] - 'READ' or 'WRITE'
 * @returns {Object} - Neo4j session
 */
Neo4j.prototype._session = function (accessMode) {
  const mode = accessMode === 'READ'
    ? neo4j.session.READ
    : neo4j.session.WRITE;
  return this.driver.session({
    database: this.database,
    defaultAccessMode: mode
  });
};

/**
 * Convert Neo4j node record to plain object
 * @param {String} model - Model name
 * @param {Object} node - Neo4j node properties
 * @returns {Object} - Plain JS object
 */
Neo4j.prototype._nodeToObject = function (model, node) {
  const data = {};
  const props = this._models[model].properties;
  const keys = Object.keys(node);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const val = node[key];
    if (key === '_id' || key === 'nodeType') {continue;}
    data[key] = toJsNumber(val);
  }
  data.id = node._id;
  return this.fromDatabase(model, data);
};

Neo4j.prototype.define = function defineModel(descr) {
  this._models[descr.model.modelName] = descr;
};

/**
 * Define foreign key type — UUIDs stored as strings
 */
Neo4j.prototype.defineForeignKey = function (model, key, cb) {
  cb(null, String);
};

/**
 * Update existing database schema — create unique constraint on _id
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>}
 */
Neo4j.prototype.autoupdate = function (callback) {
  const self = this;
  const models = Object.keys(self._models);
  let promise = Promise.resolve();

  models.forEach(function (model) {
    promise = promise.then(function () {
      const session = self._session('WRITE');
      const query = 'CREATE CONSTRAINT IF NOT EXISTS FOR (n:' + utils.quoteName(model) + 
        ') REQUIRE n._id IS UNIQUE';
      return session.run(query)
        .then(function () { return session.close(); })
        .catch(function () { return session.close(); });
    });
  });

  return handleCallback(promise, callback);
};

/**
 * Disconnect from Neo4j
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>}
 */
Neo4j.prototype.disconnect = function (callback) {
  const self = this;
  let promise = Promise.resolve();
  if (self.driver) {
    promise = self.driver.close().catch(function () {});
  }
  return handleCallback(promise, callback);
};

/**
 * Create a new record
 * @param {String} model - Model name
 * @param {Object} data - Data to insert
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<string>} - Promise resolving to inserted ID (UUID)
 */
Neo4j.prototype.create = function create(model, data, callback) {
  const self = this;
  const props = self._models[model].properties;
  const nodeId = randomUUID();

  const cdata = { nodeType: model, _id: nodeId };
  Object.keys(data).forEach(function (key) {
    if (key === 'id') {return;}
    if (!props[key]) {return;}
    cdata[key] = self.toDatabase(props[key], data[key]);
  });

  const session = self._session('WRITE');
  const query = 'CREATE (n:' + utils.quoteName(model) + ' $props) RETURN n';
  const promise = session.run(query, { props: cdata })
    .then(function (result) {
      return nodeId;
    })
    .finally(function () { return session.close(); });

  return handleCallback(promise, callback);
};

/**
 * Find record by ID
 * @param {String} model - Model name
 * @param {*} id - Record ID (UUID string)
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object|null>}
 */
Neo4j.prototype.findById = function findById(model, id, callback) {
  const self = this;
  if (!id) {
    return handleCallback(Promise.resolve(null), callback);
  }

  const session = self._session('READ');
  const query = 'MATCH (n:' + utils.quoteName(model) + ' {_id: $id}) RETURN n';
  const promise = session.run(query, { id: String(id) })
    .then(function (result) {
      if (!result.records || result.records.length === 0) {
        return null;
      }
      const node = result.records[0].get('n');
      return self._nodeToObject(model, node.properties);
    })
    .finally(function () { return session.close(); });

  return handleCallback(promise, callback);
};

/**
 * Check if record exists
 * @param {String} model - Model name
 * @param {*} id - Record ID
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<boolean>}
 */
Neo4j.prototype.exists = function exists(model, id, callback) {
  const promise = this.findById(model, id).then(function (data) {
    return !!data;
  });
  return handleCallback(promise, callback);
};

/**
 * Find all records matching filter
 * @param {String} model - Model name
 * @param {Object} [filter] - Query filter
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Array>}
 */
Neo4j.prototype.all = function all(model, filter, callback) {
  if (typeof filter === 'function') {
    callback = filter;
    filter = {};
  }
  if (!filter) {
    filter = {};
  }

  const self = this;
  let session;
  // built inside the promise: a refused condition rejects the call instead
  // of throwing out of it
  const promise = Promise.resolve().then(function () {
    const queryParts = ['MATCH (n:' + utils.quoteName(model) + ')'];

    // Always filter by nodeType
    const whereClauses = ['n.nodeType = $nodeType'];
    const params = { nodeType: model };

    if (filter.where) {
      const built = self.buildWhere(filter.where, self, model, 0);
      if (built.clause) {
        whereClauses.push(built.clause);
      }
      Object.assign(params, built.params);
    }

    queryParts.push('WHERE ' + whereClauses.join(' AND '));
    queryParts.push('RETURN n');

    if (filter.order) {
      queryParts.push('ORDER BY ' + self.buildSort(filter.order, model));
    }

    if (filter.skip || filter.offset) {
      queryParts.push('SKIP ' + self.buildLimit(filter.skip || filter.offset, 'SKIP'));
    }

    if (filter.limit) {
      queryParts.push('LIMIT ' + self.buildLimit(filter.limit, 'LIMIT'));
    }

    session = self._session('READ');
    return session.run(queryParts.join(' '), params);
  }).then(function (result) {
    return (result.records || []).map(function (record) {
      const node = record.get('n');
      return self._nodeToObject(model, node.properties);
    });
  }).finally(function () { return session && session.close(); });

  return handleCallback(promise, callback);
};

/**
 * Count records matching condition
 * @param {String} model - Model name
 * @param {Function} [callback] - Optional callback
 * @param {Object} [where] - Query filter
 * @returns {Promise<number>}
 */
Neo4j.prototype.count = function count(model, callback, where) {
  const self = this;
  // the model passes its query parameters: the condition is their `where`
  const cond = utils.conditionOf(where);
  let session;
  const promise = Promise.resolve().then(function () {
    const queryParts = ['MATCH (n:' + utils.quoteName(model) + ')'];
    const params = { nodeType: model };
    // Always filter by nodeType
    const whereClauses = ['n.nodeType = $nodeType'];

    if (cond && typeof cond === 'object' && Object.keys(cond).length > 0) {
      const built = self.buildWhere(cond, self, model, 0);
      if (built.clause) {
        whereClauses.push(built.clause);
      }
      Object.assign(params, built.params);
    }

    queryParts.push('WHERE ' + whereClauses.join(' AND '));
    queryParts.push('RETURN count(n) AS cnt');

    session = self._session('READ');
    return session.run(queryParts.join(' '), params);
  }).then(function (result) {
    if (result.records && result.records.length > 0) {
      return toJsNumber(result.records[0].get('cnt'));
    }
    return 0;
  }).finally(function () { return session && session.close(); });

  return handleCallback(promise, callback);
};

/**
 * Update records matching filter
 * @param {String} model - Model name
 * @param {Object} filter - Query filter, or the condition as it was written
 * @param {Object} data - Data to update
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<number>} - Number of affected records
 */
Neo4j.prototype.update = function update(model, filter, data, callback) {
  if (typeof filter === 'function') {
    return handleCallback(
      Promise.reject(new Error('Get parameters undefined')),
      filter
    );
  }
  if (typeof data === 'function') {
    return handleCallback(
      Promise.reject(new Error('Set parameters undefined')),
      data
    );
  }

  const self = this;
  const props = self._models[model].properties;
  // given as it was written or inside a `where`
  const where = utils.conditionOf(filter);
  let session;

  const promise = Promise.resolve().then(function () {
    const cdata = {};
    Object.keys(data).forEach(function (key) {
      if (key === 'id') {return;}
      cdata[key] = self.toDatabase(props[key], data[key]);
    });

    const queryParts = ['MATCH (n:' + utils.quoteName(model) + ')'];
    const params = { nodeType: model, props: cdata };
    const whereClauses = ['n.nodeType = $nodeType'];

    if (where && typeof where === 'object' && Object.keys(where).length > 0) {
      const built = self.buildWhere(where, self, model, 0);
      if (built.clause) {
        whereClauses.push(built.clause);
      }
      Object.assign(params, built.params);
    }

    queryParts.push('WHERE ' + whereClauses.join(' AND '));
    queryParts.push('SET n += $props RETURN count(n) AS cnt');

    session = self._session('WRITE');
    return session.run(queryParts.join(' '), params);
  }).then(function (result) {
    if (result.records && result.records.length > 0) {
      return toJsNumber(result.records[0].get('cnt'));
    }
    return 0;
  }).finally(function () { return session && session.close(); });

  return handleCallback(promise, callback);
};

/**
 * Remove records matching filter
 * @param {String} model - Model name
 * @param {Object} filter - Query filter
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>}
 */
Neo4j.prototype.remove = function remove(model, filter, callback) {
  const self = this;
  let session;

  const promise = Promise.resolve().then(function () {
    const queryParts = ['MATCH (n:' + utils.quoteName(model) + ')'];
    const params = { nodeType: model };
    // Always filter by nodeType
    const whereClauses = ['n.nodeType = $nodeType'];

    if (filter && filter.where) {
      const built = self.buildWhere(filter.where, self, model, 0);
      if (built.clause) {
        whereClauses.push(built.clause);
      }
      Object.assign(params, built.params);
    }

    queryParts.push('WHERE ' + whereClauses.join(' AND '));
    queryParts.push('DETACH DELETE n');

    session = self._session('WRITE');
    return session.run(queryParts.join(' '), params);
  }).then(function () {
    // success
  }).finally(function () { return session && session.close(); });

  return handleCallback(promise, callback);
};

/**
 * Save/update a record
 * @param {String} model - Model name
 * @param {Object} data - Data to save
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object>}
 */
Neo4j.prototype.save = function save(model, data, callback) {
  const self = this;
  const id = data.id;
  const promise = self.updateAttributes(model, id, data);
  return handleCallback(promise, callback);
};

/**
 * Update attributes of a record
 * @param {String} model - Model name
 * @param {*} id - Record ID
 * @param {Object} data - Data to update
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object>}
 */
Neo4j.prototype.updateAttributes = function updateAttributes(model, id, data, callback) {
  const self = this;
  const props = self._models[model].properties;

  const cdata = {};
  Object.keys(data).forEach(function (key) {
    if (key === 'id') {return;}
    if (!props[key]) {return;}
    cdata[key] = self.toDatabase(props[key], data[key]);
  });

  const session = self._session('WRITE');
  const query = 'MATCH (n:' + utils.quoteName(model) + ' {_id: $id}) SET n += $props RETURN n';
  const promise = session.run(query, { id: String(id), props: cdata })
    .then(function (result) {
      if (!result.records || result.records.length === 0) {
        return data;
      }
      const node = result.records[0].get('n');
      return self._nodeToObject(model, node.properties);
    })
    .finally(function () { return session.close(); });

  return handleCallback(promise, callback);
};

/**
 * Destroy a single record by ID
 * @param {String} model - Model name
 * @param {*} id - Record ID
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>}
 */
Neo4j.prototype.destroy = function destroy(model, id, callback) {
  const self = this;
  const session = self._session('WRITE');
  const query = 'MATCH (n:' + utils.quoteName(model) + ' {_id: $id}) DETACH DELETE n';
  const promise = session.run(query, { id: String(id) })
    .then(function () {
      // success
    })
    .finally(function () { return session.close(); });

  return handleCallback(promise, callback);
};

/**
 * Destroy all records of a model
 * @param {String} model - Model name
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>}
 */
Neo4j.prototype.destroyAll = function destroyAll(model, callback) {
  const self = this;
  const session = self._session('WRITE');
  const query = 'MATCH (n:' + utils.quoteName(model) + ') WHERE n.nodeType = $type DETACH DELETE n';
  const promise = session.run(query, { type: model })
    .then(function () {
      // success
    })
    .finally(function () { return session.close(); });

  return handleCallback(promise, callback);
};

/**
 * Convert JS value to database representation
 */
Neo4j.prototype.toDatabase = function (prop, val) {
  if (val === null || val === undefined) {
    return null;
  }
  if (!prop) {
    return val;
  }
  const type = (prop.type.name || '').toString().toLowerCase();
  if (type === 'number') {
    const num = Number(val);
    if (isNaN(num)) {return val;} // FK string (UUID) — pass through
    return num;
  }
  if (type === 'date') {
    if (!val) {return 0;}
    if (typeof val === 'string') {
      val = Date.parse(val);
    }
    if (val instanceof Date) {
      val = val.getTime();
    }
    return val;
  }
  if (type === 'boolean') {
    return val ? 1 : 0;
  }
  if (type === 'json') {
    if (typeof val === 'object') {
      return JSON.stringify(val);
    }
  }
  return val.toString();
};

/**
 * Convert database value to JS representation
 */
Neo4j.prototype.fromDatabase = function (model, data) {
  if (!data) {
    return null;
  }
  const clean = {};
  const props = this._models[model].properties;
  Object.keys(data).forEach(function (key) {
    let val = data[key];
    if (key === 'id') {
      clean[key] = val;
      return;
    }
    if (!props[key]) {
      return;
    }
    val = toJsNumber(val);
    const type = (props[key].type.name || '').toString().toLowerCase();

    if (type === 'date' && val !== null) {
      if (val !== '' && val !== 0) {
        clean[key] = new Date(val);
      } else {
        clean[key] = '';
      }
    } else if (type === 'boolean') {
      clean[key] = val === 1 || val === true;
    } else if (type === 'json') {
      if (typeof val === 'string') {
        try {
          clean[key] = JSON.parse(val);
        } catch (err) {
          clean[key] = val;
        }
      } else {
        clean[key] = val;
      }
    } else {
      clean[key] = val;
    }
  });
  return clean;
};

/**
 * Build WHERE clause with parameterized values
 *
 * The keys of the condition are ANDed and every part of an `or` is a
 * condition of its own, the parts ORed; nothing meets an empty `or`. A name
 * that is not a property of the model and an operator that is not one of the
 * `where` operators are refused before a query is run.
 *
 * @param {Object} conds - Filter conditions
 * @param {Object} adapter - The adapter instance
 * @param {String} model - Model name
 * @param {number} startIdx - Starting parameter index
 * @returns {{ clause: string, params: Object, paramIdx: number }}
 */
Neo4j.prototype.buildWhere = function buildWhere(conds, adapter, model, startIdx) {
  const self = adapter;
  const props = self._models[model].properties;
  const andParts = [];
  const orParts = [];
  const params = {};
  let idx = startIdx || 0;

  Object.keys(conds).forEach(function (key) {
    if (key === 'or' && Array.isArray(conds[key])) {
      conds[key].forEach(function (oconds) {
        if (!oconds || typeof oconds !== 'object' || Array.isArray(oconds)) {
          throw new Error('where.or must be an array of conditions');
        }
        const subAnd = [];
        Object.keys(oconds).forEach(function (okey) {
          const result = buildCondition(okey, oconds[okey], props, self, idx);
          subAnd.push.apply(subAnd, result.parts);
          Object.assign(params, result.params);
          idx = result.idx;
        });
        // a part without keys holds for every record
        orParts.push(subAnd.length > 1 ? '(' + subAnd.join(' AND ') + ')' : (subAnd[0] || 'true'));
      });
      // nothing meets an empty `or`, like nothing is in an empty `in`
      if (conds[key].length === 0) {
        orParts.push('false');
      }
    } else {
      const result = buildCondition(key, conds[key], props, self, idx);
      andParts.push.apply(andParts, result.parts);
      Object.assign(params, result.params);
      idx = result.idx;
    }
  });

  const parts = orParts.length > 0 ? ['(' + orParts.join(' OR ') + ')'] : [];
  parts.push.apply(parts, andParts);

  return {
    clause: parts.join(' AND '),
    params: params,
    paramIdx: idx
  };
};

/**
 * The terms of an `ORDER BY`: every property quoted, the direction ASC or
 * DESC.
 *
 * @param {string|Array<string>} order - Property names with optional ASC/DESC
 * @param {string} model - Model name
 * @returns {string} - Comma separated terms
 */
Neo4j.prototype.buildSort = function buildSort(order, model) {
  if (typeof order === 'string') {
    order = order.split(',');
  }
  if (!Array.isArray(order)) {
    throw new Error('order must be a string or an array of strings');
  }
  const props = this._models[model] ? this._models[model].properties || {} : {};
  return order.map(function (clause) {
    const parts = String(clause).trim().split(/\s+/);
    const direction = (parts[1] || 'ASC').toUpperCase();
    if (direction !== 'ASC' && direction !== 'DESC') {
      throw new Error('Invalid sort direction: ' + direction);
    }
    return 'n.' + property(parts[0], props) + ' ' + direction;
  }).join(', ');
};

/**
 * A number of rows taken from a query, as a whole number: SKIP and LIMIT
 * take nothing else.
 *
 * @param {number|string} value - Rows
 * @param {string} clause - `SKIP` or `LIMIT`, for the message
 * @returns {number} - The number
 */
Neo4j.prototype.buildLimit = function buildLimit(value, clause) {
  const num = parseInt(value, 10);
  if (isNaN(num) || num < 0) {
    throw new Error('Invalid ' + clause + ' value: ' + value);
  }
  return num;
};

/**
 * Quote a property name taken from a query.
 *
 * @param {string} key - Property name
 * @param {Object} props - Properties of the model the query runs on
 * @returns {string} - Quoted name
 * @throws {Error} - When the name is not a property of the model
 */
function property(key, props) {
  if (!utils.isColumnName(key, props)) {
    throw new Error('Invalid column name in query: ' + key);
  }
  return utils.quoteName(key);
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
 * The text of a regular expression Cypher reads, with a case-insensitive
 * one given as `(?i)`.
 *
 * @param {*} value - `RegExp`, or a `/pattern/flags` string, or the pattern
 * @returns {string} - Pattern
 */
function regexText(value) {
  const pattern = utils.regexOf(value);
  if (!pattern) {
    throw new Error('Invalid regular expression: ' + String(value));
  }
  return (pattern.ignoreCase ? '(?i)' : '') + pattern.source;
}

/**
 * The regular expression a SQL `LIKE` pattern stands for, matched without
 * regard to case the way MySQL and SQLite match it.
 *
 * @param {*} pattern - LIKE pattern
 * @returns {string} - Pattern
 */
function likeText(pattern) {
  if (typeof pattern !== 'string') {return String(pattern);}
  return '(?i)' + pattern
    .replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&')
    .replace(/%/g, '.*')
    .replace(/_/g, '.');
}

/**
 * Build the Cypher of one condition.
 *
 * @param {string} key - Property name
 * @param {*} val - Value, `null`, a regular expression, or an object of operators
 * @param {Object} props - Properties of the model the query runs on
 * @param {Object} self - The adapter instance
 * @param {number} idx - Index the parameter names start at
 * @returns {{ parts: Array, params: Object, idx: number }} - Fragments, bound values, next index
 */
function buildCondition(key, val, props, self, idx) {
  const parts = [];
  const params = {};
  const prop = Object.prototype.hasOwnProperty.call(props, key) ? props[key] : undefined;
  const keyRef = 'n.' + property(key, props);

  if (val === null || val === undefined) {
    parts.push(keyRef + ' IS NULL');
    return { parts: parts, params: params, idx: idx };
  }

  const bind = function (value) {
    const paramName = 'wp' + (idx++);
    params[paramName] = Array.isArray(value) ? value.map(function (item) {
      return self.toDatabase(prop, item);
    }) : self.toDatabase(prop, value);
    return '$' + paramName;
  };
  const regex = function (value) {
    const paramName = 'wp' + (idx++);
    params[paramName] = regexText(value);
    return '$' + paramName;
  };
  const like = function (value) {
    const paramName = 'wp' + (idx++);
    params[paramName] = likeText(value);
    return '$' + paramName;
  };

  if (val instanceof RegExp ||
    (typeof val === 'string' && val.charAt(0) === '/' && val.lastIndexOf('/') > 0)) {
    parts.push(keyRef + ' =~ ' + regex(val));
  } else if (isPlainObject(val) && !(utils.kindOf(prop) === 'json' && !utils.isOperatorObject(val))) {
    // Operator conditions
    Object.keys(val).forEach(function (op) {
      const v = val[op];
      switch (op) {
        case 'gt':
          parts.push(keyRef + ' > ' + bind(v));
          break;
        case 'gte':
          parts.push(keyRef + ' >= ' + bind(v));
          break;
        case 'lt':
          parts.push(keyRef + ' < ' + bind(v));
          break;
        case 'lte':
          parts.push(keyRef + ' <= ' + bind(v));
          break;
        case 'ne':
        case 'neq':
          parts.push(keyRef + ' <> ' + bind(v));
          break;
        case 'inq':
        case 'in':
        case 'nin': {
          // a value that is not a list is a list of one
          const list = Array.isArray(v) ? v : [v];
          if (v !== null && list.length === 0) {
            // nothing is in an empty list, and everything is not in it
            parts.push(op === 'nin' ? 'true' : 'false');
          } else {
            parts.push((op === 'nin' ? 'NOT (' : '') + keyRef + ' IN ' + bind(list) + (op === 'nin' ? ')' : ''));
          }
          break;
        }
        case 'between': {
          if (!Array.isArray(v) || v.length !== 2) {
            throw new Error('between needs an array of two values for column "' + key + '"');
          }
          parts.push(bind(v[0]) + ' <= ' + keyRef + ' <= ' + bind(v[1]));
          break;
        }
        case 'regex':
          parts.push(keyRef + ' =~ ' + regex(v));
          break;
        case 'like':
          parts.push(keyRef + ' =~ ' + like(v));
          break;
        case 'nlike':
          parts.push('NOT (' + keyRef + ' =~ ' + like(v) + ')');
          break;
        default:
          throw new Error('Unsupported where operator "' + op + '" for column "' + key + '"');
      }
    });
  } else {
    // Simple equality
    parts.push(keyRef + ' = ' + bind(val));
  }

  return { parts: parts, params: params, idx: idx };
}

/**
 * Mix class methods onto model (relationship helpers, cypher queries)
 */
Neo4j.prototype.mixClassMethods = function mixClassMethods(cls, properties) {
  const neo = this;

  Object.keys(properties).forEach(function (name) {
    if (properties[name].index) {
      neo.createIndexHelper(cls, name);
    }
  });

  /**
   * Attach a custom Cypher query to the model class
   */
  cls.setupCypherQuery = function (name, queryStr, rowHandler) {
    cls[name] = function cypherQuery(queryParams, cb) {
      if (typeof queryParams === 'function') {
        cb = queryParams;
        queryParams = {};
      }
      const session = neo._session('READ');
      session.run(queryStr, queryParams)
        .then(function (result) {
          const rows = result.records.map(rowHandler);
          cb(null, rows);
        })
        .catch(function (err) {
          cb(err, []);
        })
        .finally(function () {
          return session.close();
        });
    };
  };

  /**
   * Check if relationship exists between two nodes
   * @param {string} from - ID of source node
   * @param {string} to - ID of target node
   * @param {string} type - Relationship type
   * @param {string} direction - 'all', 'incoming', or 'outgoing'
   * @param {Function} cb - Callback (err, boolean)
   */
  cls.relationshipExists = function relationshipExists(from, to, type, direction, cb) {
    const session = neo._session('READ');
    const label = cls.modelName;
    let query;

    if (direction === 'incoming') {
      query = 'MATCH (a:' + utils.quoteName(label) + ' {_id: $from})<-[r:' + utils.quoteName(type) + 
        ']-(b:' + utils.quoteName(label) + ' {_id: $to}) RETURN r LIMIT 1';
    } else if (direction === 'outgoing') {
      query = 'MATCH (a:' + utils.quoteName(label) + ' {_id: $from})-[r:' + utils.quoteName(type) + 
        ']->(b:' + utils.quoteName(label) + ' {_id: $to}) RETURN r LIMIT 1';
    } else {
      query = 'MATCH (a:' + utils.quoteName(label) + ' {_id: $from})-[r:' + utils.quoteName(type) + 
        ']-(b:' + utils.quoteName(label) + ' {_id: $to}) RETURN r LIMIT 1';
    }

    session.run(query, { from: String(from), to: String(to) })
      .then(function (result) {
        cb(null, result.records.length > 0);
      })
      .catch(function (err) {
        if (cb) {cb(err);}
        else {throw err;}
      })
      .finally(function () {
        return session.close();
      });
  };

  /**
   * Create a relationship between two nodes
   */
  cls.createRelationshipTo = function createRelationshipTo(id1, id2, type, data, cb) {
    const session = neo._session('WRITE');
    const label = cls.modelName;
    const relData = data || {};

    const query = 'MATCH (a:' + utils.quoteName(label) + ' {_id: $id1}), (b:' + utils.quoteName(label) + 
      ' {_id: $id2}) CREATE (a)-[r:' + utils.quoteName(type) + ' $props]->(b) RETURN r';

    session.run(query, { id1: String(id1), id2: String(id2), props: relData })
      .then(function (result) {
        cb && cb(null, result.records.length > 0 ? result.records[0].get('r') : null);
      })
      .catch(function (err) {
        if (cb) {cb(err);}
        else {throw err;}
      })
      .finally(function () {
        return session.close();
      });
  };

  /**
   * Create a relationship in the reverse direction
   */
  cls.createRelationshipFrom = function createRelationshipFrom(id1, id2, type, data, cb) {
    cls.createRelationshipTo(id2, id1, type, data, cb);
  };

  /**
   * Create relationship only if it doesn't exist (atomic MERGE)
   */
  cls.ensureRelationshipTo = function ensureRelationshipTo(id1, id2, type, data, cb) {
    const session = neo._session('WRITE');
    const label = cls.modelName;
    const relData = data || {};

    const query = 'MATCH (a:' + utils.quoteName(label) + ' {_id: $id1}), (b:' + utils.quoteName(label) + 
      ' {_id: $id2}) MERGE (a)-[r:' + utils.quoteName(type) + ']->(b) SET r += $props RETURN r';

    session.run(query, { id1: String(id1), id2: String(id2), props: relData })
      .then(function (result) {
        cb && cb(null, result.records.length > 0 ? result.records[0].get('r') : null);
      })
      .catch(function (err) {
        if (cb) {cb(err);}
        else {throw err;}
      })
      .finally(function () {
        return session.close();
      });
  };
};

/**
 * Mix instance methods onto model prototype
 */
Neo4j.prototype.mixInstanceMethods = function mixInstanceMethods(proto) {
  /**
   * Check if this instance is in a relationship with another
   */
  proto.isInRelationWith = function isInRelationWith(obj, type, direction, cb) {
    this.constructor.relationshipExists(this.id, obj.id || obj, type, direction || 'all', cb);
  };
};

/**
 * Create findBy index helper methods
 */
Neo4j.prototype.createIndexHelper = function (cls, indexName) {
  const neo = this;
  const method = 'findBy' + indexName[0].toUpperCase() + indexName.substr(1);
  cls[method] = function (value, cb) {
    const session = neo._session('READ');
    const query = 'MATCH (n:' + utils.quoteName(cls.modelName) + ' {' + utils.quoteName(indexName) + ': $val}) RETURN n LIMIT 1';
    session.run(query, { val: value })
      .then(function (result) {
        if (result.records.length === 0) {
          return cb(null, null);
        }
        const node = result.records[0].get('n');
        const data = neo._nodeToObject(cls.modelName, node.properties);
        cb(null, new cls(data));
      })
      .catch(function (err) {
        cb(err);
      })
      .finally(function () {
        return session.close();
      });
  };
};

/**
 * The adapter class, for a test that gives it a stand-in driver.
 */
exports.Neo4j = Neo4j;
