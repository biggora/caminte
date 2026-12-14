/**
 * Module dependencies
 */
const randomUUID = require('crypto').randomUUID;
const utils = require('../utils');
const safeRequire = utils.safeRequire;
const helpers = utils.helpers;
const couchbase = safeRequire('couchbase');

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

exports.initialize = function initializeSchema(schema, callback) {
  if (!couchbase) {
    return callback && callback(new Error('couchbase module not installed'));
  }

  const s = schema.settings || {};
  const host = s.host || 'localhost';
  const port = s.port || '8091';
  const database = s.database || 'test';
  const proto = s.ssl ? 'couchbases' : 'couchbase';
  const url = s.url || (proto + '://' + host + (port !== '8091' ? ':' + port : ''));
  const username = s.username || 'Administrator';
  const password = s.password || 'password';

  // Create adapter synchronously so schema.define() works immediately
  schema.adapter = new CouchBase(null, null, s);
  schema.adapter.bucketName = database;

  // Connect asynchronously
  couchbase.connect(url, {
    username: username,
    password: password,
  }).then(function (cluster) {
    const bucket = cluster.bucket(database);
    const collection = bucket.defaultCollection();

    schema.client = cluster;
    schema.adapter.cluster = cluster;
    schema.adapter.collection = collection;

    process.nextTick(function () {
      callback && callback();
    });
  }).catch(function (err) {
    utils.security.safeErrorLog(err, 'Couchbase', false);
    callback && callback(err);
  });
};

/**
 * Couchbase adapter for SDK v4
 */
function CouchBase(cluster, collection, settings) {
  this.name = 'couchbase';
  this.cluster = cluster;
  this.collection = collection;
  this.settings = settings || {};
  this.bucketName = settings.database || 'test';
  this._models = {};
}

CouchBase.prototype.define = function (descr) {
  this._models[descr.model.modelName] = descr;
};

/**
 * Generate next unique ID for a model using UUID
 * UUID avoids race conditions with parallel creates (unlike N1QL MAX)
 */
CouchBase.prototype._nextId = function (model) {
  return Promise.resolve(randomUUID());
};

/**
 * Create a new record
 * @param {String} model - Model name
 * @param {Object} data - Data to insert
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<*>} - Promise resolving to inserted ID
 */
CouchBase.prototype.create = function (model, data, callback) {
  const self = this;
  const type = model.toLowerCase();
  helpers.savePrep(data);
  delete data._id; // savePrep renames id→_id; Couchbase uses META().id, not _id field

  const promise = self._nextId(model).then(function (numId) {
    const key = type + '_' + numId;
    data.id = key;
    data._type = type;
    const doc = self.forDB(model, data);
    return self.collection.upsert(key, doc).then(function () {
      return key;
    });
  });

  return handleCallback(promise, callback);
};

/**
 * Save/update a record
 * @param {String} model - Model name
 * @param {Object} data - Data to save
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<*>} - Promise resolving to saved ID
 */
CouchBase.prototype.save = function (model, data, callback) {
  const self = this;
  const type = model.toLowerCase();
  let key = data.id; // capture key BEFORE savePrep renames id→_id
  helpers.savePrep(data);
  if (!key) {key = data._id;} // fallback to _id if savePrep moved it
  delete data._id; // Couchbase uses META().id, not _id field
  if (!key) {
    return self.create(model, data, callback);
  }
  data.id = key; // restore id field
  data._type = type;
  const doc = self.forDB(model, data);

  const promise = self.collection.upsert(key, doc).then(function () {
    return key;
  });

  return handleCallback(promise, callback);
};

/**
 * Update or create a record
 * @param {String} model - Model name
 * @param {Object} data - Data to update/create
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object>} - Promise resolving to the record
 */
CouchBase.prototype.updateOrCreate = function (model, data, callback) {
  const self = this;
  const promise = self.exists(model, data.id).then(function (exists) {
    if (exists) {
      return self.save(model, data).then(function () {
        return data;
      });
    } else {
      return self.create(model, data).then(function (id) {
        data.id = id;
        return data;
      });
    }
  });
  return handleCallback(promise, callback);
};

/**
 * Check if record exists
 * @param {String} model - Model name
 * @param {*} id - Record ID
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<boolean>}
 */
CouchBase.prototype.exists = function (model, id, callback) {
  const self = this;
  if (!id) {
    return handleCallback(Promise.resolve(false), callback);
  }
  var promise = self.collection.exists(String(id)).then(function (result) {
    return result.exists;
  }).catch(function () {
    return false;
  });
  return handleCallback(promise, callback);
};

/**
 * Find record by ID
 * @param {String} model - Model name
 * @param {*} id - Record ID
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object|null>}
 */
CouchBase.prototype.findById = function (model, id, callback) {
  const self = this;
  if (!id) {
    return handleCallback(Promise.resolve(null), callback);
  }
  var promise = self.collection.get(String(id)).then(function (result) {
    let doc = result.content;
    if (doc && doc._type) {
      delete doc._type;
    }
    doc = self.fromDB(model, doc);
    doc.id = String(id);
    return doc;
  }).catch(function (err) {
    if (err.constructor && err.constructor.name === 'DocumentNotFoundError') {
      return null;
    }
    throw err;
  });
  return handleCallback(promise, callback);
};

/**
 * Destroy a single record by ID
 * @param {String} model - Model name
 * @param {*} id - Record ID
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>}
 */
CouchBase.prototype.destroy = function (model, id, callback) {
  const self = this;
  const promise = self.collection.remove(String(id)).then(function () {
    // success
  }).catch(function (err) {
    if (err.constructor && err.constructor.name === 'DocumentNotFoundError') {
      return; // already gone
    }
    throw err;
  });
  return handleCallback(promise, callback);
};

/**
 * Update attributes of a record
 * @param {String} model - Model name
 * @param {*} id - Record ID
 * @param {Object} data - Data to update
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<*>}
 */
CouchBase.prototype.updateAttributes = function (model, id, data, callback) {
  const self = this;
  const promise = self.findById(model, id).then(function (base) {
    if (base) {
      data = helpers.merge(base, data);
      data.id = id;
    }
    return self.save(model, data);
  });
  return handleCallback(promise, callback);
};

/**
 * Update records matching filter
 * @param {String} model - Model name
 * @param {Object} filter - Query filter with where clause
 * @param {Object} data - Data to update
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object>}
 */
CouchBase.prototype.update = function (model, filter, data, callback) {
  const self = this;
  // abstract-class passes flat filter like {alias:'x'}, wrap in {where:...} for all()
  let query = filter;
  if (filter && !filter.where) {
    query = { where: filter };
  }
  const promise = self.all(model, query).then(function (docs) {
    const updates = docs.map(function (doc) {
      const merged = helpers.merge(doc, data);
      merged.id = doc.id;
      return self.save(model, merged);
    });
    return Promise.all(updates).then(function () {
      return docs.length; // abstract-class wraps this in {affected: N}
    });
  });
  return handleCallback(promise, callback);
};

/**
 * Count records matching condition
 * @param {String} model - Model name
 * @param {Function} [callback] - Optional callback
 * @param {Object} [where] - Query filter
 * @returns {Promise<number>}
 */
CouchBase.prototype.count = function (model, callback, where) {
  const self = this;
  // built inside the promise: a refused condition rejects the call instead
  // of throwing out of it
  const promise = Promise.resolve().then(function () {
    const params = { type: model.toLowerCase() };
    let sql = 'SELECT COUNT(*) AS cnt FROM ' + utils.quoteName(self.bucketName) + ' WHERE _type = $type';

    // given as it was written or inside a `where`
    const cond = utils.conditionOf(where);
    if (cond) {
      const extra = self._buildWhere(cond, model);
      sql += extra.sql;
      Object.assign(params, extra.params);
    }

    return self.cluster.query(sql, {
      parameters: params,
      scanConsistency: couchbase.QueryScanConsistency.RequestPlus
    });
  }).then(function (result) {
    return (result.rows && result.rows[0] && result.rows[0].cnt) || 0;
  });

  return handleCallback(promise, callback);
};

/**
 * Destroy all records of a model
 * @param {String} model - Model name
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>}
 */
CouchBase.prototype.destroyAll = function (model, callback) {
  const self = this;
  const type = model.toLowerCase();

  const promise = self.cluster.query(
    'DELETE FROM ' + utils.quoteName(self.bucketName) + ' WHERE _type = $type',
    {
      parameters: { type: type },
      scanConsistency: couchbase.QueryScanConsistency.RequestPlus
    }
  );

  return handleCallback(promise, callback);
};

/**
 * Find all records matching filter
 * @param {String} model - Model name
 * @param {Object} [filter] - Query filter
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Array>}
 */
CouchBase.prototype.all = function (model, filter, callback) {
  if (typeof filter === 'function') {
    callback = filter;
    filter = {};
  }
  if (!filter) {
    filter = {};
  }

  const self = this;
  // built inside the promise: a refused condition rejects the call instead
  // of throwing out of it
  const promise = Promise.resolve().then(function () {
    let sql = 'SELECT META().id AS _docid, t.* FROM ' + utils.quoteName(self.bucketName) +
      ' t WHERE t._type = $type';
    const params = { type: model.toLowerCase() };

    if (filter.where) {
      const extra = self._buildWhere(filter.where, model);
      sql += extra.sql;
      Object.assign(params, extra.params);
    }

    if (filter.order) {
      sql += ' ORDER BY ' + self.buildSort(filter.order, model);
    }

    if (filter.limit) {
      sql += ' LIMIT ' + self.buildLimit(filter.limit, 'LIMIT');
    }
    if (filter.skip || filter.offset) {
      sql += ' OFFSET ' + self.buildLimit(filter.skip || filter.offset, 'OFFSET');
    }

    return self.cluster.query(sql, {
      parameters: params,
      scanConsistency: couchbase.QueryScanConsistency.RequestPlus
    });
  }).then(function (result) {
    return (result.rows || []).map(function (row) {
      const doc = Object.assign({}, row);
      doc.id = doc._docid;
      delete doc._docid;
      delete doc._type;
      return self.fromDB(model, doc);
    });
  });

  return handleCallback(promise, callback);
};

/**
 * Remove records matching filter
 * @param {String} model - Model name
 * @param {Object} filter - Query filter
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>}
 */
CouchBase.prototype.remove = function (model, filter, callback) {
  const self = this;
  // built inside the promise: a refused condition rejects the call instead
  // of throwing out of it
  const promise = Promise.resolve().then(function () {
    const params = { type: model.toLowerCase() };
    let sql = 'DELETE FROM ' + utils.quoteName(self.bucketName) + ' WHERE _type = $type';

    if (filter && filter.where) {
      const extra = self._buildWhere(filter.where, model);
      sql += extra.sql;
      Object.assign(params, extra.params);
    }

    return self.cluster.query(sql, {
      parameters: params,
      scanConsistency: couchbase.QueryScanConsistency.RequestPlus
    });
  }).then(function () {
    // success
  });

  return handleCallback(promise, callback);
};

/**
 * The rest of a WHERE clause for a condition: `sql` is the text, every part
 * starting with `AND`, and `params` holds the values, bound as `$pN`.
 *
 * The keys of the condition are ANDed, every part of an `or` is a condition
 * of its own and the parts are ORed; nothing meets an empty `or`. A name
 * that is not a field of the model and an operator that is not one of the
 * `where` operators are refused before a query is run.
 *
 * @param {Object} where - Filter conditions
 * @param {string} model - Model name
 * @returns {{ sql: string, params: Object }}
 */
CouchBase.prototype._buildWhere = function (where, model) {
  const self = this;
  const props = self._models[model] ? self._models[model].properties || {} : {};
  const state = { params: {}, count: 0 };

  const bind = function (prop, value) {
    const name = 'p' + state.count++;
    state.params[name] = Array.isArray(value) ? value.map(function (item) {
      return self.toCompare(prop, item);
    }) : self.toCompare(prop, value);
    return '$' + name;
  };

  // the parts one level of the condition is made of
  const partsOf = function (cond) {
    if (!cond || typeof cond !== 'object' || Array.isArray(cond)) {
      throw new Error('where must be an object');
    }
    const parts = [];
    Object.keys(cond).forEach(function (key) {
      if (key === 'or') {
        if (!Array.isArray(cond.or)) {
          throw new Error('where.or must be an array of conditions');
        }
        const groups = cond.or.map(function (part) {
          const inner = partsOf(part);
          return inner.length > 1 ? '(' + inner.join(' AND ') + ')' : (inner[0] || 'true');
        });
        parts.push(groups.length ? '(' + groups.join(' OR ') + ')' : 'false');
        return;
      }
      parts.push.apply(parts, attribute(key, cond[key]));
    });
    return parts;
  };

  // the parts one field of the condition is made of
  const attribute = function (key, cond) {
    const name = field(key, props);
    const prop = Object.prototype.hasOwnProperty.call(props, key) ? props[key] : undefined;

    if (cond === null || cond === undefined) {
      // a field that was never set is missing, not null
      return ['(' + name + ' IS NULL OR ' + name + ' IS MISSING)'];
    }
    if (isRegex(cond)) {
      return ['REGEXP_CONTAINS(' + name + ', ' + bind(prop, cond) + ')'];
    }
    if (isPlainObject(cond) && !(utils.kindOf(prop) === 'json' && !utils.isOperatorObject(cond))) {
      return Object.keys(cond).map(function (operator) {
        const value = cond[operator];
        switch (operator) {
          case 'gt': return name + ' > ' + bind(prop, value);
          case 'gte': return name + ' >= ' + bind(prop, value);
          case 'lt': return name + ' < ' + bind(prop, value);
          case 'lte': return name + ' <= ' + bind(prop, value);
          case 'ne':
          case 'neq': return name + ' != ' + bind(prop, value);
          case 'in':
          case 'inq':
          case 'nin': {
            // a value that is not a list is a list of one
            const list = Array.isArray(value) ? value : [value];
            // nothing is in an empty list, and everything is not in it
            if (value !== null && list.length === 0) {
              return operator === 'nin' ? 'true' : 'false';
            }
            return name + (operator === 'nin' ? ' NOT IN ' : ' IN ') + bind(prop, list);
          }
          case 'between':
            if (!Array.isArray(value) || value.length !== 2) {
              throw new Error('between needs an array of two values for field "' + key + '"');
            }
            return name + ' BETWEEN ' + bind(prop, value[0]) + ' AND ' + bind(prop, value[1]);
          case 'like': return name + ' LIKE ' + bind(prop, value);
          case 'nlike': return name + ' NOT LIKE ' + bind(prop, value);
          case 'regex': return 'REGEXP_CONTAINS(' + name + ', ' + bind(prop, value) + ')';
          default:
            throw new Error('Unsupported where operator "' + operator + '" for field "' + key + '"');
        }
      });
    }
    return [name + ' = ' + bind(prop, cond)];
  };

  const parts = partsOf(where);
  return {
    sql: parts.length ? ' AND ' + parts.join(' AND ') : '',
    params: state.params
  };
};

/**
 * Turn a value into what compares with a field as it is kept (`forDB`): a
 * date as the number of its milliseconds, a boolean as a boolean, a number
 * as a number. A regular expression becomes its text.
 *
 * @param {Object} prop - Property definition, or undefined for an unknown field
 * @param {*} value - Value
 * @returns {*} - Value to bind
 */
CouchBase.prototype.toCompare = function (prop, value) {
  const kind = utils.kindOf(prop);
  if (value === null || value === undefined) {
    return null;
  }
  if (isRegex(value)) {
    const pattern = utils.regexOf(value);
    if (!pattern) {
      throw new Error('Invalid regular expression: ' + String(value));
    }
    // the pattern is text: its flags are given in front of it
    return (pattern.ignoreCase ? '(?i)' : '') + pattern.source;
  }
  if (kind === 'date') {
    const time = value instanceof Date ? value.getTime() : Date.parse(value);
    return isNaN(time) ? value : time;
  }
  if (kind === 'boolean') {
    return utils.asBoolean(value);
  }
  if (kind === 'number' && typeof value !== 'number') {
    const num = Number(value);
    return value !== '' && !isNaN(num) ? num : value;
  }
  return value;
};

/**
 * The terms of an `ORDER BY`: every field quoted, the direction ASC or DESC.
 *
 * @param {string|Array<string>} order - Field names with optional ASC/DESC
 * @param {string} model - Model name
 * @returns {string} - Comma separated terms
 */
CouchBase.prototype.buildSort = function buildSort(order, model) {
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
    return 't.' + field(parts[0], props) + ' ' + direction;
  }).join(', ');
};

/**
 * A number of rows taken from a query, as a whole number: LIMIT and OFFSET
 * take nothing else.
 *
 * @param {number|string} value - Rows
 * @param {string} clause - `LIMIT` or `OFFSET`, for the message
 * @returns {number} - The number
 */
CouchBase.prototype.buildLimit = function buildLimit(value, clause) {
  const num = parseInt(value, 10);
  if (isNaN(num) || num < 0) {
    throw new Error('Invalid ' + clause + ' value: ' + value);
  }
  return num;
};

/**
 * Quote a field name taken from a query (a `where` key, `order`).
 *
 * @param {string} name - Field name
 * @param {Object} props - Properties of the model the query runs on
 * @returns {string} - Quoted name
 * @throws {Error} - When the name is not a field of the model
 */
function field(name, props) {
  if (!utils.isColumnName(name, props)) {
    throw new Error('Invalid field name in query: ' + name);
  }
  return utils.quoteName(name);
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
 * Tell a regular expression: a `RegExp`, or a `/pattern/flags` string.
 *
 * @param {*} value - Value
 * @returns {boolean} - True for a regular expression
 */
function isRegex(value) {
  return value instanceof RegExp ||
    (typeof value === 'string' && value.charAt(0) === '/' && value.lastIndexOf('/') > 0);
}

CouchBase.prototype.forDB = function (model, data) {
  if (data === null) {
    data = {};
  }
  const props = this._models[model].properties;
  for (const k in props) {
    if (data[k] && props[k].type.name === 'Date'
      && data[k].getTime !== null
      && typeof data[k].getTime === 'function') {
      data[k] = data[k].getTime();
    }
  }
  return data;
};

CouchBase.prototype.fromDB = function (model, data) {
  if (!data) {
    return data;
  }
  const props = this._models[model].properties;
  for (const k in props) {
    if (data[k] !== null && data[k] !== undefined && props[k].type.name === 'Date') {
      const date = new Date(data[k]);
      data[k] = date;
    }
  }
  return data;
};

/**
 * Autoupdate schema - ensure primary index exists
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>}
 */
CouchBase.prototype.autoupdate = function (callback) {
  const self = this;
  const promise = self.cluster.query(
    'CREATE PRIMARY INDEX IF NOT EXISTS ON ' + utils.quoteName(self.bucketName)
  ).then(function () {
    // success
  }).catch(function () {
    // ignore - index may already exist
  });
  return handleCallback(promise, callback);
};

/**
 * Automigrate - flush bucket and recreate indexes
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>}
 */
CouchBase.prototype.automigrate = function (callback) {
  const self = this;
  // Delete all documents then ensure primary index
  const promise = self.cluster.query(
    'DELETE FROM ' + utils.quoteName(self.bucketName),
    { scanConsistency: couchbase.QueryScanConsistency.RequestPlus }
  ).then(function () {
    return self.cluster.query(
      'CREATE PRIMARY INDEX IF NOT EXISTS ON ' + utils.quoteName(self.bucketName)
    );
  }).then(function () {
    // success
  }).catch(function () {
    // ignore errors
  });
  return handleCallback(promise, callback);
};

/**
 * Disconnect from Couchbase
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>}
 */
CouchBase.prototype.disconnect = function (callback) {
  const self = this;
  let promise = Promise.resolve();
  if (self.cluster) {
    promise = self.cluster.close().catch(function () {});
  }
  return handleCallback(promise, callback);
};

/**
 * The adapter class, for a test that gives it a stand-in driver.
 */
exports.CouchBase = CouchBase;
