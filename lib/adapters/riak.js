/**
 * Module dependencies
 */
const utils = require('../utils');
const safeRequire = utils.safeRequire;
const riak = safeRequire('riak-js');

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
    schema.client = riak.getClient({
        host: schema.settings.host || '127.0.0.1',
        port: schema.settings.port || 8098
    });

    const instrument = {
        'riak.request.start': function (event) {
            console.log('[riak-js] ' + event.method.toUpperCase() + ' ' + event.path);
        }
    }

    schema.client.registerListener(instrument);
    schema.adapter = new Riak(schema.settings, schema, callback);
};

function Riak(s, schema, callback) {
    this.name = 'riak';
    this._models = {};
    this._secondaryIndexes = {};
    this.collections = {};
    this.client = schema.client;
    this.schema = schema;
    this.s = s;
    this.database = s.database || '';
    process.nextTick(callback);
}

Riak.prototype.define = function (descr) {
    const self = this;
    const prop = descr.properties || {};
    for (const key in prop) {
        if (typeof this._secondaryIndexes[descr.model.modelName] === 'undefined') {
            this._secondaryIndexes[descr.model.modelName] = {};
        }
        if (prop[key].index || prop[key].unique) {
            this._secondaryIndexes[descr.model.modelName][key] = prop[key].type.name;
        }
    }
    self.client.getBucket(descr.model.modelName, function (err, properties) {
        self.client.saveBucket(descr.model.modelName, {
            allow_mult: false,
            search: true
        });
    });
    self._models[descr.model.modelName] = descr;
};

/**
 * Save/update a record
 * @param {String} model - Model name
 * @param {Object} data - Data to save
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object>} - Promise resolving to saved data
 */
Riak.prototype.save = function (model, data, callback) {
    const self = this;
    const opts = self.buildIndexes(model, data);
    const promise = new Promise(function(resolve, reject) {
        if (data.id) {
            self.client.save(model, data.id, data, opts, function(err, obj, meta) {
                if (err) {return reject(err);}
                resolve(data);
            });
        } else {
            self.client.save(model, null, data, function (err, obj, meta) {
                if (err) {return reject(err);}
                data.id = meta.key;
                self.client.save(model, data.id, data, opts, function(err2) {
                    if (err2) {return reject(err2);}
                    resolve(data);
                });
            });
        }
    });
    return handleCallback(promise, callback);
};

/**
 * Create a new record
 * @param {String} model - Model name
 * @param {Object} data - Data to insert
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<*>} - Promise resolving to inserted ID
 */
Riak.prototype.create = function (model, data, callback) {
    const promise = this.save(model, data).then(function() {
        return data.id;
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
Riak.prototype.exists = function (model, id, callback) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        self.client.exists(model, id, function (err, exists, meta) {
            if (err) {return reject(err);}
            resolve(exists);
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
Riak.prototype.findById = function findById(model, id, callback) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        self.client.get(model, id, function(err, data, meta) {
            if (err) {return reject(err);}
            resolve(data);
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
Riak.prototype.destroy = function destroy(model, id, callback) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        self.client.remove(model, id, function(err) {
            if (err) {return reject(err);}
            resolve();
        });
    });
    return handleCallback(promise, callback);
};

/**
 * Remove records matching filter
 * @param {String} model - Model name
 * @param {Object} filter - Query filter
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when records removed
 */
Riak.prototype.remove = function (model, filter, callback) {
    const self = this;
    const promise = self.all(model, filter).then(function(docs) {
        if (!docs || docs.length === 0) {
            return;
        }
        return new Promise(function(resolve, reject) {
            const docsCopy = docs.slice();
            function removeOne(error) {
                if (error && error.statusCode !== '404') {
                    return reject(error);
                }
                const rec = docsCopy.pop();
                if (!rec) {
                    return resolve();
                }
                self.client.remove(model, rec.id, removeOne);
            }
            removeOne();
        });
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
Riak.prototype.all = function all(model, filter, callback) {
    let self = this, where;
    if ('function' === typeof filter) {
        callback = filter;
        filter = {};
    }
    if (!filter) {
        filter = {};
    }
    const opts = {
        start: 0
    };
    if (filter && filter.where) {
        where = self.buildWhere(model, filter.where);
    }
    if (filter && filter.limit) {
        opts.rows = filter.limit;
    }
    if (filter && filter.skip) {
        opts.start = filter.skip;
    }
    if (filter && filter.order && filter.order !== "") {
        const orderOpts = (filter.order || "").split(' ');
        const orderFields = (orderOpts[0] || "").split(',');
        opts.sort = orderFields[0];
    }
    const promise = new Promise(function(resolve, reject) {
        self.client.getAll(model, {}, opts, function (err, result, meta) {
            if (err) {
                return reject(err);
            }
            resolve(result || []);
        });
    });
    return handleCallback(promise, callback);
};

/**
 * Destroy all records
 * @param {String} model - Model name
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when all destroyed
 */
Riak.prototype.destroyAll = function destroyAll(model, callback) {
    const self = this;
    const promise = self.all(model, {}).then(function(recs) {
        if (!recs || recs.length === 0) {
            return;
        }
        return new Promise(function(resolve, reject) {
            const recsCopy = recs.slice();
            function removeOne(error) {
                if (error && error.statusCode !== '404') {
                    return reject(error);
                }
                const rec = recsCopy.pop();
                if (!rec) {
                    return resolve();
                }
                self.client.remove(model, rec.id, removeOne);
            }
            removeOne();
        });
    });
    return handleCallback(promise, callback);
};

/**
 * Count records
 * @param {String} model - Model name
 * @param {Function} [callback] - Optional callback
 * @param {Object} [where] - Query filter (unused in Riak)
 * @returns {Promise<number>} - Promise resolving to count
 */
Riak.prototype.count = function count(model, callback, where) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        self.client.count(model, function(err, count) {
            if (err) {return reject(err);}
            resolve(count);
        });
    });
    return handleCallback(promise, callback);
};

/**
 * Update attributes of a record
 * @param {String} model - Model name
 * @param {*} id - Record ID
 * @param {Object} data - Data to update
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object>} - Promise resolving to updated data
 */
Riak.prototype.updateAttributes = function updateAttrs(model, id, data, callback) {
    data.id = id;
    return this.save(model, data, callback);
};

Riak.prototype.buildIndexes = function buildIndexes(model, data) {
    const idx = this._secondaryIndexes[model], opts = {};
    for (const key in data) {
        if (typeof idx[key] !== 'undefined') {
            let val = data[key];
            if (idx[key] === 'Number' || idx[key] === 'Date') {
                val = parseInt(val);
                if (!isNaN(val)) {
                    opts[key] = val;
                }
            } else {
                if (val !== null) {
                    opts[key] = val;
                }
            }
        }
    }
    return Object.keys(opts).length ? {index: opts} : {};
};

Riak.prototype.buildWhere = function buildWhere(model, data) {
    const idx = this._secondaryIndexes[model], opts = {};
    for (const key in data) {
        if (typeof idx[key] !== 'undefined') {
            let val = data[key];
            if (idx[key] === 'Number' || idx[key] === 'Date') {
                if (typeof val === 'object') {
                    const cond = this.buildCond(key, val);
                    if (cond[key]) {
                        opts[key] = cond[key];
                    }
                } else {
                    val = parseInt(val);
                    if (!isNaN(val)) {
                        opts[key] = val;
                    }
                }
            } else {
                if (val !== null) {
                    opts[key] = val;
                }
            }
        }
    }
    return Object.keys(opts).length ? opts : {};
};

Riak.prototype.buildCond = function buildCond(key, conds) {
    const outs = {};
    console.log(conds)
    Object.keys(conds).forEach(function (condType) {
        let val = conds[condType];
        val = (val.getTime) ? val.getTime() : val;
        switch (condType) {
            case 'gt':
                outs[key] = [parseInt(val) + 1, -1];
                break;
            case 'gte':
                outs[key] = [parseInt(val), -1];
                break;
            case 'lt':
                outs[key] = [-1, parseInt(val)];
                break;
            case 'lte':
                outs[key] = [-1, parseInt(val) - 1];
                break;
            case 'between':
                outs[key] = conds[condType];
                break;
            case 'inq':
            case 'in':

                break;
            case 'nin':

                break;
            case 'neq':
            case 'ne':

                break;
            case 'regex':
            case 'like':

                break;
            case 'nlike':

                break;
            default:

                break;
        }
    });
    return outs;
};

Riak.prototype.fullModelName = function fullModelName(name) {
    return this.database + '_' + name;
};
