/**
 * Module dependencies
 * mongodb adapter with a few tweaks to run tingodb
 */
const utils = require('../utils');
const safeRequire = utils.safeRequire;
const tingodb = safeRequire('tingodb');
const fs = require('fs');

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
    if (!tingodb) {
        return;
    }
    const s = schema.settings;
    s.database = s.database || './db/data';
    s.nativeObjectID = s.nativeObjectID || false;
    s.cacheSize = s.cacheSize || 1000;
    s.cacheMaxObjSize = s.cacheMaxObjSize || 1024;
    s.searchInArray = s.searchInArray || false;

    if (!fs.existsSync(s.database)) {
        console.log('Database directory not exists ' + s.database + ', please create!');
    }

    schema.adapter = new TingoDB(s, schema, callback);
};

function TingoDB(s, schema, callback) {
    this.name = 'tingodb';
    this._models = {};
    this.collections = {};
    this.settings = s;
    const Db = tingodb().Db;
    this.db = new Db(s.database, s);
    this.db.open(function (err, client) {
        // the schema reports the failure: a throw would escape the driver callback
        if (err) {
            return callback(err);
        }
        if (!client) {
            return callback(new Error('client not loaded'));
        }
        this.client = client;
        schema.client = client;
        callback();
    }.bind(this));
}

TingoDB.prototype.define = function (descr) {
    if (!descr.settings) {
        descr.settings = {};
    }
    const self = this;
    self._models[descr.model.modelName] = descr;
    self.collections[descr.model.modelName] = self.db.collection(descr.model.modelName);
    setTimeout(function () {
        Object.keys(descr.properties).forEach(function (k) {
            if (typeof descr.properties[k].index !== 'undefined' || typeof descr.properties[k].unique !== 'undefined') {
                const fields = {}, params = {};
                fields[k] = 1;
                params['name'] = '_' + k + '_';
                if (typeof descr.properties[k].unique !== 'undefined') {
                    params['unique'] = true;
                }
                self.collection(descr.model.modelName).ensureIndex(fields, params);
            }
        });
    }, 1000);
};

/**
 * Autoupdate schema
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when complete
 */
TingoDB.prototype.autoupdate = function (callback) {
    const self = this;
    const settings = self.settings;
    const promise = new Promise(function(resolve, reject) {
        if (!fs.existsSync(settings.database)) {
            console.log('Database directory not exists ' + settings.database + ', please create!');
            resolve();
        } else {
            setTimeout(function () {
                resolve();
            }, 1000);
        }
    });
    return handleCallback(promise, callback);
};

TingoDB.prototype.defineProperty = function (model, prop, params) {
    this._models[model].properties[prop] = params;
};

TingoDB.prototype.collection = function (name) {
    const self = this;
    if (!self.collections[name]) {
        self.collections[name] = self.client.collection(self.client, name);
    }
    return self.collections[name];
};

/**
 * Ensure index exists
 * @param {String} model - Model name
 * @param {Object} fields - Fields to index
 * @param {Object} params - Index parameters
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when complete
 */
TingoDB.prototype.ensureIndex = function (model, fields, params, callback) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        self.collection(model).ensureIndex(fields, params, function(err) {
            if (err) {return reject(err);}
            resolve();
        });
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
TingoDB.prototype.create = function (model, data, callback) {
    const self = this;
    if (data.id === null) {
        delete data.id;
    }
    const promise = new Promise(function(resolve, reject) {
        self.collection(model).insert(data, {}, function (err, m) {
            if (err) {return reject(err);}
            resolve(m[0]._id);
        });
    });
    return handleCallback(promise, callback);
};

/**
 * Save/update a record
 * @param {String} model - Model name
 * @param {Object} data - Data to save
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when saved
 */
TingoDB.prototype.save = function (model, data, callback) {
    const self = this;
    const id = data.id;
    const promise = new Promise(function(resolve, reject) {
        self.collection(model).update({_id: id}, data, function (err) {
            if (err) {return reject(err);}
            resolve();
        });
    });
    return handleCallback(promise, callback);
};

/**
 * Update records matching filter
 * @param {String} model - Model name
 * @param {Object} filter - Query filter
 * @param {Object} data - Data to update
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when updated
 */
TingoDB.prototype.update = function (model, filter, data, callback) {
    const self = this;
    if ('function' === typeof filter) {
        return handleCallback(Promise.reject(new Error("Get parameters undefined")), filter);
    }
    if ('function' === typeof data) {
        return handleCallback(Promise.reject(new Error("Set parameters undefined")), data);
    }
    filter = filter.where ? filter.where : filter;
    const promise = new Promise(function(resolve, reject) {
        self.collection(model).update(filter, data, function (err) {
            if (err) {return reject(err);}
            resolve();
        });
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
TingoDB.prototype.exists = function (model, id, callback) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        self.collection(model).findOne({_id: id}, function (err, data) {
            if (err) {return reject(err);}
            resolve(!!data);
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
TingoDB.prototype.findById = function findById(model, id, callback) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        self.collection(model).findOne({_id: id}, function (err, data) {
            if (err) {return reject(err);}
            if (data) {
                data.id = id;
            }
            resolve(data);
        });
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
TingoDB.prototype.updateOrCreate = function updateOrCreate(model, data, callback) {
    const adapter = this;
    let promise;
    if (!data.id) {
        promise = adapter.create(model, data).then(function(id) {
            data.id = id;
            return data;
        });
    } else {
        promise = adapter.findById(model, data.id).then(function(inst) {
            if (inst) {
                return adapter.updateAttributes(model, data.id, data);
            } else {
                delete data.id;
                return adapter.create(model, data).then(function(id) {
                    if (id) {
                        data.id = id;
                        delete data._id;
                        return data;
                    }
                    return null;
                });
            }
        });
    }
    return handleCallback(promise, callback);
};

/**
 * Destroy a single record by ID
 * @param {String} model - Model name
 * @param {*} id - Record ID
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when destroyed
 */
TingoDB.prototype.destroy = function destroy(model, id, callback) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        self.collection(model).remove({_id: id}, function(err) {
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
TingoDB.prototype.remove = function remove(model, filter, callback) {
    const self = this;
    const cond = buildWhere(filter.where);
    const promise = new Promise(function(resolve, reject) {
        self.collection(model).remove(cond, function(err) {
            if (err) {return reject(err);}
            resolve();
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
TingoDB.prototype.all = function all(model, filter, callback) {
    const self = this;
    if ('function' === typeof filter) {
        callback = filter;
        filter = {};
    }
    if (!filter) {
        filter = {};
    }
    let query = {};
    if (filter.where) {
        query = buildWhere(filter.where);
    }
    const cursor = this.collection(model).find(query);

    if (filter.order) {
        let keys = filter.order;
        if (typeof keys === 'string') {
            keys = keys.split(',');
        }
        const args = {};
        for (const index in keys) {
            const m = keys[index].match(/\s+(A|DE)SC$/);
            let key = keys[index];
            key = key.replace(/\s+(A|DE)SC$/, '').trim();
            if (m && m[1] === 'DE') {
                args[key] = -1;
            } else {
                args[key] = 1;
            }
        }
        cursor.sort(args);
    }
    if (filter.limit) {
        cursor.limit(filter.limit);
    }
    if (filter.skip) {
        cursor.skip(filter.skip);
    } else if (filter.offset) {
        cursor.skip(filter.offset);
    }
    const promise = new Promise(function(resolve, reject) {
        cursor.toArray(function (err, data) {
            if (err) {return reject(err);}
            resolve(data.map(function (o) {
                o.id = o._id;
                return o;
            }));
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
TingoDB.prototype.destroyAll = function destroyAll(model, callback) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        self.collection(model).remove({}, function(err) {
            if (err) {return reject(err);}
            resolve();
        });
    });
    return handleCallback(promise, callback);
};

/**
 * Count records matching condition
 * @param {String} model - Model name
 * @param {Function} [callback] - Optional callback
 * @param {Object} [filter] - Query filter
 * @returns {Promise<number>} - Promise resolving to count
 */
TingoDB.prototype.count = function count(model, callback, filter) {
    const self = this;
    const cond = buildWhere(utils.conditionOf(filter) || {});
    const promise = new Promise(function(resolve, reject) {
        self.collection(model).count(cond, function(err, count) {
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
 * @returns {Promise<Object>} - Promise resolving to updated record
 */
TingoDB.prototype.updateAttributes = function updateAttrs(model, id, data, callback) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        self.collection(model).findAndModify({_id: id}, [['_id', 'asc']], {$set: data}, {}, function(err, result) {
            if (err) {return reject(err);}
            resolve(result);
        });
    });
    return handleCallback(promise, callback);
};

TingoDB.prototype.disconnect = function () {
    this.client.close();
};

/**
 * The query that holds for no document. An empty `or` is refused by the
 * driver, and dropped by mongoose, so it is stated another way.
 */
const NOTHING = { $expr: false };
/**
 * The MongoDB query of a condition. The keys of the condition hold together,
 * and every part of an `or` is a condition of its own.
 *
 * @param {Object} filter - Condition
 * @returns {Object} - Query
 */
function buildWhere(filter) {
    const query = {};
    if (!filter || typeof filter !== 'object' || Array.isArray(filter)) {
        return query;
    }
    Object.keys(filter).forEach(function (k) {
        const cond = filter[k];
        if (k === 'id') {
            k = '_id';
        }
        if (k === 'or') {
            // nothing meets an empty `or`: the driver refuses an empty `$or`
            const parts = Array.isArray(cond) ? cond : [];
            Object.assign(query, parts.length ? { $or: parts.map(buildWhere) } : NOTHING);
            return;
        }
        query[k] = buildCondition(cond);
    });
    return query;
}

/**
 * The MongoDB query of one condition: a value to be equal to, `null`, or an
 * object of operators, every one of which has to hold.
 *
 * @param {*} cond - Condition
 * @returns {Object} - Query
 */
function buildCondition(cond) {
    if (cond === null || cond === undefined) {
        return {$type: 10};
    }
    if (cond && cond.constructor === Object) {
        const part = {};
        Object.keys(cond).forEach(function (spec) {
            const value = cond[spec];
            if (spec === 'between') {
                part.$gte = value[0];
                part.$lte = value[1];
            } else if (spec === 'inq') {
                part.$in = value;
            } else if (spec === 'like') {
                part.$regex = new RegExp(String(value).replace(/%/g, '.*'), 'i');
            } else if (spec === 'nlike') {
                part.$not = new RegExp(String(value).replace(/%/g, '.*'), 'i');
            } else {
                part['$' + spec] = value;
            }
        });
        return part;
    }
    return cond;
}
