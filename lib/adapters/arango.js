/**
 * Module dependencies
 */
const utils = require('../utils');
const util = require('util');
const safeRequire = utils.safeRequire;
const arango = safeRequire('arangojs');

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

exports.initialize = function initializeSchema(schema, callback) {
    if (!arango) {return;}
    const s = schema.settings;
    let protocol = 'http:';

    if (s.url) {
        const uri = new URL(s.url);
        protocol = uri.protocol;
        s.host = uri.hostname;
        s.port = uri.port || '8529';
        s.database = uri.pathname.replace(/^\//, '');
        s.username = uri.username;
        s.password = uri.password;
    }
    s.host = s.host || 'localhost';
    s.port = parseInt(s.port || '8529', 10);
    s.database = s.database || 'test';

    // The credentials are not part of the URL: arangojs 10 hands the URL to
    // fetch, which refuses a URL holding a user name and a password. They
    // are given to the driver as its `auth` option instead.
    schema.settings.url = protocol + '//' + s.host + ':' + s.port;
    schema.adapter = new Arango(s, schema, callback);
};

const ArangoId = function (fullId) {
    const parts = fullId.split('/');
    this._id = parts[0];
    this._rev = parts[1];
};

ArangoId.prototype.id = function () {
    return this._id;
};

ArangoId.prototype.rev = function () {
    return this._rev;
};

ArangoId.prototype.fullId = function () {
    return this._id + '/' + this._rev;
};

ArangoId.prototype.setRev = function (rev) {
    this._rev = rev;
};

function Arango(s, schema, callback) {
    const self = this;
    self.name = 'arango';
    self._models = {};
    self.settings = s;
    self.collections = {};

    const options = {
        url: schema.settings.url,
        databaseName: s.database
    };
    if (s.username) {
        options.auth = {
            username: s.username,
            password: s.password || ''
        };
    }

    self.client = new arango.Database(options);
    schema.client = self.client;

    // The database is created when it is missing, from the system database.
    // `ready` resolves once it is there; a failure to reach or to create it
    // is reported to the schema, as any other failed connection is.
    const ready = booting.then(function () {
        return self.client.exists().then(function (exists) {
            if (exists) {
                return;
            }
            return self.client.database('_system').createDatabase(s.database).catch(function (err) {
                if (!alreadyExists(err)) {
                    throw err;
                }
            });
        });
    });
    // the check of the next schema waits for this one, also when it failed;
    // the failure itself is reported through `ready`
    booting = ready.catch(function () {});
    self.ready = ready;
    self.ready.then(function () {
        callback();
    }, callback);
}

// Several schemas of one process are often created together. On a server
// without the database each of them would see it as missing and try to
// create it, and all but the first would fail. So the schemas take turns.
let booting = Promise.resolve();

// ArangoDB answers ERROR_ARANGO_DUPLICATE_NAME (407) for a database that
// exists already
function alreadyExists(err) {
    const message = (err && (err.message || err.errorMessage)) || '';
    return !!err && (err.errorNum === 407 || /duplicate/i.test(String(message)));
}

Arango.prototype.define = function (descr) {
    const self = this;
    if (!descr.settings) {descr.settings = {};}
    const name = descr.model.modelName;
    self._models[name] = descr;
    self.collections[name] = self.client.collection(name);

    // The collection is created once the database is there; one that exists
    // already is left as it is, and its indexes are ensured either way.
    self.ready.then(function () {
        return self.collections[name].create().catch(function () {});
    }).then(function () {
        const keys = self.getModelIndexes(name);
        return self.ensureIndex(name, keys.indexes, false).then(function () {
            return self.ensureIndex(name, keys.uniques, true);
        });
    }).catch(function (err) {
        utils.security.safeErrorLog(err, 'arango', false);
    });
};

Arango.prototype.getModelIndexes = function (name) {
    const model = this._models[name], indexes = [], uniques = [];
    Object.keys(model.properties).forEach(function (k) {
        if (typeof model.properties[k].unique !== 'undefined') {
            uniques.push(k);
        }
        if (typeof model.properties[k].index !== 'undefined') {
            indexes.push(k);
        }
    });
    return {
        indexes: indexes,
        uniques: uniques
    };
};

Arango.prototype.collection = function (name) {
    return this.client.collection(name);
};

/**
 * Update existing database collections
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when update complete
 */
Arango.prototype.autoupdate = function (callback) {
    const self = this;
    const models = Object.keys(self._models);
    if (!models.length) {
        return handleCallback(Promise.resolve(), callback);
    }
    const promise = new Promise(function(resolve, reject) {
        let pending = models.length;
        const lastModel = models[models.length - 1];
        models.forEach(function (model) {
            const col = self.collection(model);
            col.create().catch(function() {}).then(function() {
                return col.properties({ waitForSync: true }).catch(function() {});
            }).then(function() {
                if (--pending === 0) {
                    setTimeout(function () {
                        const keys = self.getModelIndexes(lastModel);
                        self.ensureIndex(lastModel, keys.indexes, false).then(function() {
                            return self.ensureIndex(lastModel, keys.uniques, true);
                        }).then(resolve).catch(reject);
                    }, 100);
                }
            }).catch(reject);
        });
    });
    return handleCallback(promise, callback);
};

/**
 * Re-create existing database collections
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when migration complete
 */
Arango.prototype.automigrate = function (callback) {
    const self = this;
    const models = Object.keys(self._models);
    if (!models.length) {
        return handleCallback(Promise.resolve(), callback);
    }
    const promise = new Promise(function(resolve, reject) {
        let pending = models.length;
        let hasError = false;

        function collectionCreated() {
            if (--pending === 0 && !hasError) {
                resolve();
            }
        }

        models.forEach(function (model) {
            const col = self.collection(model);
            col.drop().catch(function() {}).then(function() {
                return col.create({ waitForSync: true });
            }).then(function() {
                collectionCreated();
            }).catch(function(err) {
                if (!hasError) {
                    hasError = true;
                    reject(err);
                }
            });
        });
    });
    return handleCallback(promise, callback);
};

Arango.prototype.defineForeignKey = function (model, key, cb) {
    cb(null, String);
};

Arango.prototype.fromDatabase = function (model, data) {
    if (!data) {
        return null;
    }
    const props = this._models[model].properties;
    Object.keys(data).forEach(function (key) {
        if (/^_/.test(key)) {
            delete data[key];
            return;
        }
        let val = data[key];
        if (props[key]) {
            if (props[key].type.name === 'Date' && val !== null) {
                val = new Date(val);
            }
        }
        data[key] = val;
    });
    return data;
};

/**
 * Create a new record
 * @param {String} model - Model name
 * @param {Object} data - Data to insert
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<*>} - Promise resolving to inserted ID
 */
Arango.prototype.create = function (model, data, callback) {
    return this.save(model, data, callback);
};

/**
 * Save/update a record
 * @param {String} model - Model name
 * @param {Object} data - Data to save
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<*>} - Promise resolving to saved ID
 */
Arango.prototype.save = function (model, data, callback) {
    const self = this;
    const promise = self.collection(model).save(data, { returnNew: true }).then(function(res) {
        data.id = parseInt(res._key);
        return self.collection(model).update(res._key, { id: data.id }).then(function() {
            return data.id;
        });
    });
    return handleCallback(promise, callback);
};

/**
 * Find record by ID
 * @param {String} model - Model name
 * @param {*} id - Record ID
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object|null>} - Promise resolving to record or null
 */
Arango.prototype.findById = function (model, id, callback) {
    const self = this;
    // the id is checked inside the promise: one that cannot be a document
    // key rejects the call instead of throwing out of it
    const promise = Promise.resolve().then(function () {
        return self.collection(model).document(documentKey(id));
    }).then(function(res) {
        if (res && res._key) {
            res.id = parseInt(res._key);
            return self.fromDatabase(model, res);
        }
        return undefined;
    }).catch(function(err) {
        if (err.code === 404 || err.errorNum === 1202) {return undefined;}
        throw err;
    });
    return handleCallback(promise, callback);
};

/**
 * Check if record exists
 * @param {String} model - Model name
 * @param {*} id - Record ID
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<boolean>} - Promise resolving to existence boolean
 */
Arango.prototype.exists = function (model, id, callback) {
    const self = this;
    // the id is checked inside the promise: one that cannot be a document
    // key rejects the call instead of throwing out of it
    const promise = Promise.resolve().then(function () {
        return self.collection(model).documentExists(documentKey(id));
    }).then(function(exists) {
        return !!exists;
    }).catch(function(err) {
        if (err.code === 404 || err.errorNum === 1202) {return false;}
        throw err;
    });
    return handleCallback(promise, callback);
};

/**
 * Find all records matching filter
 * @param {String} model - Model name
 * @param {Object} [filter] - Query filter
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Array>} - Promise resolving to array of records
 */
Arango.prototype.all = Arango.prototype.find = function (model, filter, callback) {
    const self = this;
    // built inside the promise: a refused condition rejects the call instead
    // of throwing out of it
    const promise = Promise.resolve().then(function () {
        const queryParts = ['FOR x IN @@collection'];
        const bindVars = { '@collection': model };

        if (filter) {
            const cond = self.buildWhere(filter.where, self, model);
            if (cond.query) {
                queryParts.push('FILTER ' + cond.query);
                Object.assign(bindVars, cond.bindVars);
            }
            if (filter.order) {
                const sort = self.buildSort(filter.order, model);
                if (sort) {
                    queryParts.push('SORT ' + sort);
                }
            }
            if (filter.limit) {
                queryParts.push(self.buildLimit(filter.limit, filter.offset || filter.skip || 0));
            }
        }
        queryParts.push('RETURN x');

        return self.client.query({ query: queryParts.join(' '), bindVars: bindVars });
    }).then(function (cursor) {
        return cursor.all();
    }).then(function (docs) {
        return (docs || []).map(function (doc) {
            doc.id = parseInt(doc._key, 10);
            return self.fromDatabase(model, doc);
        });
    });

    return handleCallback(promise, callback);
};

/**
 * Destroy a single record by ID
 * @param {String} model - Model name
 * @param {*} id - Record ID
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when destroyed
 */
Arango.prototype.destroy = function (model, id, callback) {
    const self = this;
    // the id is checked inside the promise: one that cannot be a document
    // key rejects the call instead of throwing out of it
    const promise = Promise.resolve().then(function () {
        return self.collection(model).remove(documentKey(id));
    }).then(function() {}).catch(function(err) {
        if (err.code === 404 || err.errorNum === 1202) {return;}
        throw err;
    });
    return handleCallback(promise, callback);
};

/**
 * Update attributes of a record
 * @param {String} model - Model name
 * @param {*} id - Record ID
 * @param {Object} newData - Data to update
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object>} - Promise resolving to updated data
 */
Arango.prototype.updateAttributes = function (model, id, newData, callback) {
    const self = this;
    // the id is checked inside the promise: one that cannot be a document
    // key rejects the call instead of throwing out of it
    const promise = Promise.resolve().then(function () {
        return self.collection(model).update(documentKey(id), newData);
    }).then(function(res) {
        return newData;
    });
    return handleCallback(promise, callback);
};

/**
 * Count records matching condition
 * @param {String} model - Model name
 * @param {Function} [callback] - Optional callback
 * @param {Object} [where] - Query filter
 * @returns {Promise<number>} - Promise resolving to count
 */
Arango.prototype.count = function (model, callback, where) {
    const self = this;
    // the condition, given as it was written or inside a `where`, is the one `all` filters by
    const cond = utils.conditionOf(where);
    let promise;
    if (cond && Object.keys(cond).length) {
        promise = self.all(model, { where: cond }).then(function (rows) {
            return rows.length;
        });
    } else {
        promise = self.collection(model).count().then(function(res) {
            return res.count || 0;
        });
    }
    return handleCallback(promise, callback);
};

/**
 * Update records matching filter
 * @param {String} model - Model name
 * @param {Object} filter - Query filter, or the condition as it was written
 * @param {Object} data - Data to update
 * @param {Function} [callback] - Optional callback
 * @returns {Promise} - Promise resolving to the cursor of the statement
 */
Arango.prototype.update = function (model, filter, data, callback) {
    if ('function' === typeof filter) {
        return handleCallback(Promise.reject(new Error('Get parameters undefined')), filter);
    }
    if ('function' === typeof data) {
        return handleCallback(Promise.reject(new Error('Set parameters undefined')), data);
    }
    return this._byFilter('UPDATE x WITH @data IN @@collection', model, filter, { data: data }, callback);
};

/**
 * Remove records matching filter
 * @param {String} model - Model name
 * @param {Object} filter - Query filter
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when records removed
 */
Arango.prototype.remove = function remove(model, filter, callback) {
    return this._byFilter('REMOVE x IN @@collection', model, { where: filter && filter.where }, null, callback);
};

/**
 * Run `statement` on the records a filter selects. The condition is the one
 * `all` filters by: every value is a bind variable.
 *
 * @param {string} statement - AQL that changes or removes `x`
 * @param {string} model - Model name
 * @param {Object} filter - Query filter
 * @param {Object} [extra] - Bind variables the statement needs
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when the statement ran
 */
Arango.prototype._byFilter = function (statement, model, filter, extra, callback) {
    const self = this;
    const promise = Promise.resolve().then(function () {
        // given as it was written or inside a `where`
        const cond = self.buildWhere(utils.conditionOf(filter), self, model);
        const bindVars = Object.assign({ '@collection': model }, extra);
        let query = 'FOR x IN @@collection';
        if (cond.query) {
            query += ' FILTER ' + cond.query;
            Object.assign(bindVars, cond.bindVars);
        }
        return self.client.query({ query: query + ' ' + statement, bindVars: bindVars });
    }).then(function () {});
    return handleCallback(promise, callback);
};

/**
 * Destroy all records
 * @param {String} model - Model name
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when all destroyed
 */
Arango.prototype.destroyAll = function (model, callback) {
    const self = this;
    const promise = self.collection(model).truncate().then(function() {});
    return handleCallback(promise, callback);
};

/**
 * Ensure index exists
 * @param {String} model - Model name
 * @param {Array} fields - Fields to index
 * @param {Boolean} unique - Whether index is unique
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when index ensured
 */
Arango.prototype.ensureIndex = function ensureIndex(model, fields, unique, callback) {
    if (!fields || !fields.length) {
        return handleCallback(Promise.resolve(), callback);
    }
    if (typeof unique === 'function') {
        callback = unique;
        unique = false;
    }
    const self = this;
    const promise = self.collection(model).ensureIndex({
        type: 'persistent',
        fields: fields,
        unique: !!unique
    }).then(function() {});
    return handleCallback(promise, callback);
};

/**
 * The operators a condition is made of, with their AQL spelling.
 */
const OPERATORS = { gt: '>', gte: '>=', lt: '<', lte: '<=', ne: '!=', neq: '!=' };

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
 * The key of the document an id names. An id goes into the path of a
 * request, so it has to be a key: a slash in it would lead the request to
 * another document.
 *
 * @param {*} id - Record id
 * @returns {string} - The key
 * @throws {Error} - When the id cannot be a document key
 */
function documentKey(id) {
    const key = String(id);
    if (!key || key === '.' || key === '..' || /[/\\?#\s]/.test(key)) {
        throw new Error('Invalid document id: ' + key);
    }
    return key;
}

/**
 * Quote an attribute name taken from a query (a `where` key, `order`).
 *
 * @param {string} name - Attribute name
 * @param {Object} props - Properties of the model the query runs on
 * @returns {string} - Quoted name
 * @throws {Error} - When the name is not an attribute of the model
 */
function column(name, props) {
    if (!utils.isColumnName(name, props)) {
        throw new Error('Invalid column name in query: ' + name);
    }
    return utils.quoteName(name);
}

/**
 * The condition of a query as AQL. `query` is the text of a condition with
 * every value a bind variable in `bindVars`; both are empty for no condition.
 *
 * The keys of the condition are ANDed and the parts of an `or` are ORed, the
 * way the SQL adapters state it; nothing meets an empty `or`.
 *
 * @param {Object} conds - Conditions, e.g. `{name: 'x', age: {gt: 18}, or: [...]}`
 * @param {Object} [adapter] - Adapter to build with (defaults to this)
 * @param {string} model - Model name
 * @returns {{ query: string, bindVars: Object }} - The condition
 */
Arango.prototype.buildWhere = function buildWhere(conds, adapter, model) {
    const self = adapter || this;
    const props = self._models[model] ? self._models[model].properties || {} : {};
    const state = { bindVars: {}, count: 0 };
    const cs = [];
    const or = [];

    if (conds === undefined || conds === null) {
        conds = {};
    }
    if (typeof conds !== 'object' || Array.isArray(conds)) {
        throw new Error('where must be an object');
    }

    Object.keys(conds).forEach(function (key) {
        if (key !== 'or') {
            parseCond(cs, key, props, conds, self, state);
            return;
        }
        if (!Array.isArray(conds.or)) {
            throw new Error('where.or must be an array of conditions');
        }
        // every part of the `or` is a condition of its own, and a part
        // without keys holds for every record
        const parts = conds.or.map(function (oconds) {
            if (!oconds || typeof oconds !== 'object' || Array.isArray(oconds)) {
                throw new Error('where.or must be an array of conditions');
            }
            const group = [];
            Object.keys(oconds).forEach(function (okey) {
                parseCond(group, okey, props, oconds, self, state);
            });
            return group.length > 1 ? '(' + group.join(' AND ') + ')' : (group[0] || 'true');
        });
        // nothing meets an empty `or`, like nothing is in an empty `in`
        or.push(parts.length ? parts.join(' OR ') : 'false');
    });

    if (or.length) {
        cs.unshift('(' + or.join(' OR ') + ')');
    }
    return { query: cs.join(' AND '), bindVars: state.bindVars };
};

/**
 * Append the AQL of one condition to `cs`.
 *
 * @param {Array} cs - Fragments collected so far
 * @param {string} key - Attribute name
 * @param {Object} props - Properties of the model the query runs on
 * @param {Object} conds - Condition object that holds the value
 * @param {Object} adapter - Adapter to build with
 * @param {Object} state - `{bindVars, count}`: the bind variables made so far
 * @returns {Array} - `cs`
 */
function parseCond(cs, key, props, conds, adapter, state) {
    const keyQuoted = 'x.' + column(key, props);
    const prop = Object.prototype.hasOwnProperty.call(props, key) ? props[key] : undefined;
    const cond = conds[key];

    if (cond === null || cond === undefined) {
        cs.push(keyQuoted + ' == null');
        return cs;
    }

    // a regular expression given as `/pattern/flags`
    if (cond instanceof RegExp || (typeof cond === 'string' && cond.charAt(0) === '/' && cond.lastIndexOf('/') > 0)) {
        cs.push(keyQuoted + ' =~ ' + adapter.bind(prop, cond, state));
        return cs;
    }

    // for a JSON attribute a plain object may be the document to compare with
    if (isPlainObject(cond) && !(utils.kindOf(prop) === 'json' && !utils.isOperatorObject(cond))) {
        Object.keys(cond).forEach(function (operator) {
            const value = cond[operator];
            switch (operator) {
                case 'gt':
                case 'gte':
                case 'lt':
                case 'lte':
                case 'ne':
                case 'neq': {
                    // AQL puts a missing attribute below every value; the SQL
                    // adapters leave it out of a comparison, and nothing meets
                    // a comparison with null
                    const bound = adapter.bind(prop, value, state);
                    cs.push('(' + keyQuoted + ' != null AND ' + keyQuoted + ' ' + OPERATORS[operator] +
                        ' ' + bound + ' AND ' + bound + ' != null)');
                    break;
                }
                case 'between': {
                    if (!Array.isArray(value) || value.length !== 2) {
                        throw new Error('between needs an array of two values for column "' + key + '"');
                    }
                    cs.push('(' + keyQuoted + ' >= ' + adapter.bind(prop, value[0], state) +
                        ' AND ' + keyQuoted + ' <= ' + adapter.bind(prop, value[1], state) + ')');
                    break;
                }
                case 'in':
                case 'inq':
                case 'nin': {
                    const values = Array.isArray(value) ? value : [value];
                    if (values.length === 0) {
                        // nothing is in an empty list, and everything is not in it
                        cs.push(operator === 'nin' ? '(' + keyQuoted + ' != null)' : 'false');
                        break;
                    }
                    const listed = keyQuoted + (operator === 'nin' ? ' NOT IN ' : ' IN ') +
                        adapter.bind(prop, values, state);
                    // a missing attribute is in no list, and not outside of one either
                    cs.push('(' + keyQuoted + ' != null AND ' + listed + ')');
                    break;
                }
                case 'like':
                    cs.push(keyQuoted + ' LIKE ' + adapter.bind(prop, value, state));
                    break;
                case 'nlike':
                    // a missing attribute is not text that does not match
                    cs.push('(' + keyQuoted + ' != null AND NOT (' + keyQuoted + ' LIKE ' +
                        adapter.bind(prop, value, state) + '))');
                    break;
                case 'regex':
                    cs.push(keyQuoted + ' =~ ' + adapter.bind(prop, value, state));
                    break;
                default:
                    throw new Error('Unsupported where operator "' + operator + '" for column "' + key + '"');
            }
        });
        return cs;
    }

    cs.push(keyQuoted + ' == ' + adapter.bind(prop, cond, state));
    return cs;
}

/**
 * Add `value` to the bind variables of `state` and return its placeholder.
 * Every value of a list is read the way a single one is.
 *
 * @param {Object} prop - Property definition, or undefined for an unknown attribute
 * @param {*} value - Value
 * @param {Object} state - `{bindVars, count}`: the bind variables made so far
 * @returns {string} - `@whereN`
 */
Arango.prototype.bind = function bind(prop, value, state) {
    const self = this;
    const name = 'where' + state.count++;
    state.bindVars[name] = Array.isArray(value) ? value.map(function (item) {
        return self.toDatabase(prop, item);
    }) : self.toDatabase(prop, value);
    return '@' + name;
};

/**
 * Turn a value into what compares with the attribute as it is kept: a date
 * as a date, a boolean as a boolean, a number as a number. A regular
 * expression becomes its text, with a case-insensitive one given as `(?i)`.
 *
 * @param {Object} prop - Property definition, or undefined for an unknown attribute
 * @param {*} val - Value
 * @returns {*} - Value to bind
 */
Arango.prototype.toDatabase = function (prop, val) {
    const kind = utils.kindOf(prop);
    if (val === null || val === undefined) {
        return null;
    }
    if (val instanceof RegExp || (typeof val === 'string' && val.charAt(0) === '/' && val.lastIndexOf('/') > 0)) {
        const pattern = utils.regexOf(val);
        if (!pattern) {
            throw new Error('Invalid regular expression: ' + String(val));
        }
        // AQL reads flags only in front of the pattern
        return (pattern.ignoreCase ? '(?i)' : '') + pattern.source;
    }
    if (kind === 'date') {
        if (val instanceof Date) {
            return isNaN(val.getTime()) ? null : val;
        }
        const date = new Date(val);
        return isNaN(date.getTime()) ? val : date;
    }
    if (kind === 'boolean') {
        return utils.asBoolean(val);
    }
    if (kind === 'number' && typeof val !== 'number') {
        const num = Number(val);
        return val !== '' && !isNaN(num) ? num : val;
    }
    return val;
};

/**
 * The terms of a `SORT`: every attribute quoted, the direction ASC or DESC.
 *
 * @param {string|Array<string>} order - Attribute names with optional ASC/DESC
 * @param {string} model - Model name
 * @returns {string} - Comma separated terms, empty for none
 */
Arango.prototype.buildSort = function buildSort(order, model) {
    if (typeof order === 'string') {
        order = order.split(',');
    }
    if (!Array.isArray(order)) {
        throw new Error('order must be a string or an array of strings');
    }
    const props = this._models[model] ? this._models[model].properties || {} : {};
    const terms = order.map(function (clause) {
        const parts = String(clause).trim().split(/\s+/);
        const direction = (parts[1] || 'ASC').toUpperCase();
        if (direction !== 'ASC' && direction !== 'DESC') {
            throw new Error('Invalid sort direction: ' + direction);
        }
        return 'x.' + column(parts[0], props) + ' ' + direction;
    });
    return terms.join(', ');
};

/**
 * The `LIMIT` of a query, from whole numbers: `LIMIT count` or
 * `LIMIT offset, count`.
 *
 * @param {number|string} limit - Number of records at most
 * @param {number|string} [offset] - Records to skip
 * @returns {string} - LIMIT clause
 */
Arango.prototype.buildLimit = function buildLimit(limit, offset) {
    const numLimit = parseInt(limit, 10);
    const numOffset = offset ? parseInt(offset, 10) : 0;

    if (isNaN(numLimit) || numLimit < 0) {
        throw new Error('Invalid LIMIT value: ' + limit);
    }
    if (offset && (isNaN(numOffset) || numOffset < 0)) {
        throw new Error('Invalid OFFSET value: ' + offset);
    }
    return 'LIMIT ' + (numOffset ? numOffset + ', ' + numLimit : numLimit);
};

/**
 * The adapter class, for a test that gives it a stand-in driver.
 */
exports.Arango = Arango;
