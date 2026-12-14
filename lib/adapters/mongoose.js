/**
 * Module dependencies
 */
const utils = require('../utils');
const safeRequire = utils.safeRequire;
const mongoose = safeRequire('mongoose');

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
 * The query that holds for no document. An empty `or` is refused by the
 * driver, and dropped by mongoose, so it is stated another way.
 */
const NOTHING = { $expr: false };
/**
 * The MongoDB query a `where` condition stands for: an operator gets the
 * `$` the driver spells it with, a `like` pattern its `%` wildcards. Every
 * part of an `or` is a condition of its own.
 *
 * @param {Object} where - Condition
 * @returns {Object} - Query for the driver
 */
function toQuery(where) {
    const query = {};
    if (!where || typeof where !== 'object' || Array.isArray(where)) {
        return query;
    }
    Object.keys(where).forEach(function (k) {
        const cond = where[k];
        if (k === 'or' && Array.isArray(cond)) {
            // nothing meets an empty `or`; the driver would drop an empty `$or`
            Object.assign(query, cond.length ? { $or: cond.map(toQuery) } : NOTHING);
            return;
        }
        if (!cond || cond.constructor.name !== 'Object') {
            query[k] = cond;
            return;
        }
        const part = {};
        Object.keys(cond).forEach(function (spec) {
            const value = cond[spec];
            switch (spec) {
                case "between":
                    part.$gte = value[0];
                    part.$lte = value[1];
                    break;
                case "regex": {
                    const pattern = utils.regexOf(value);
                    part.$regex = pattern || new RegExp(String(value));
                    break;
                }
                case "like":
                    part.$regex = new RegExp(String(value).replace(/%/g, '.*'), 'i');
                    break;
                case "nlike":
                    part.$not = new RegExp(String(value).replace(/%/g, '.*'), 'i');
                    break;
                case "inq":
                case "in":
                    part.$in = value;
                    break;
                default:
                    part['$' + spec] = value;
            }
        });
        query[k] = part;
    });
    return query;
}

exports.initialize = function initializeSchema(schema, callback) {
    if (!mongoose) {
        return;
    }

    if (!schema.settings.url) {
        let url = schema.settings.host || 'localhost';
        if (schema.settings.port) {url += ':' + schema.settings.port;}
        let auth = '';
        if (schema.settings.username) {
            auth = schema.settings.username;
            if (schema.settings.password) {
                auth += ':' + schema.settings.password;
            }
        }
        if (auth) {
            url = auth + '@' + url;
        }
        if (schema.settings.database) {
            url += '/' + schema.settings.database;
        } else {
            url += '/';
        }
        url = 'mongodb://' + url;
        schema.settings.url = url;
    }
    if (!schema.settings.rs) {
        schema.client = mongoose.connect(schema.settings.url);
    } else {
        schema.client = mongoose.createConnection(schema.settings.url, {
            rs_name: schema.settings.rs
        });
    }

    schema.adapter = new MongooseAdapter(schema.client);
    process.nextTick(callback);
};

function MongooseAdapter(client) {
    this.name = 'mongoose';
    this._models = {};
    this.client = client;
    this.cache = {};
}

MongooseAdapter.prototype.define = function (descr) {
    const props = {};
    Object.keys(descr.properties).forEach(function (key) {
        props[key] = {};
        props[key].type = descr.properties[key].type;
        const typeName = props[key].type.name;
        if (typeName === 'Text') {
            props[key].type = String;
        }
        if (typeName === 'Real' || typeName === 'Float' || typeName === 'Double') {
            props[key].type = Number;
        }
        if (typeName === 'Object' || typeName === 'JSON') {
            props[key].type = mongoose.Schema.Types.Mixed;
        }
        // Foreign key fields: use Mixed type since Mongoose IDs are ObjectId strings
        if (typeName === 'Number' && key.match(/_id$/)) {
            props[key].type = mongoose.Schema.Types.Mixed;
        }
        if (descr.properties[key].index) {
            props[key].index = descr.properties[key].index;
        }
    });
    const mSchema = new mongoose.Schema(props);
    const modelName = descr.model.modelName;
    if (mongoose.models[modelName]) {
        this._models[modelName] = mongoose.models[modelName];
    } else {
        this._models[modelName] = mongoose.model(modelName, mSchema, descr.settings.table || null);
    }
    this.cache[descr.model.modelName] = {};
};

MongooseAdapter.prototype.defineForeignKey = function (model, key, cb) {
    const piece = {};
    piece[key] = {
        type: mongoose.Schema.Types.Mixed,
        index: true
    };
    this._models[model].schema.add(piece);
    cb(null, String);
};

MongooseAdapter.prototype.setCache = function (model, instance) {
    this.cache[model][instance.id] = instance;
};

// Mongoose v8: returns a promise (no callback)
MongooseAdapter.prototype.getCached = function (model, id) {
    const self = this;
    if (self.cache[model][id]) {
        return Promise.resolve(self.cache[model][id]);
    }
    // Note: Mongoose query .exec() is Mongoose's query execution, not child_process
    return self._models[model].findById(id).exec().then(function(instance) {
        if (instance) {
            self.cache[model][id] = instance;
        }
        return instance;
    });
};

/**
 * Create a new record
 * @param {String} model - Model name
 * @param {Object} data - Data to insert
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<*>} - Promise resolving to inserted ID
 */
MongooseAdapter.prototype.create = function (model, data, callback) {
    const m = new this._models[model](data);
    const promise = m.save().then(function() {
        return m.id;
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
MongooseAdapter.prototype.save = function (model, data, callback) {
    const self = this;
    const promise = self.getCached(model, data.id).then(function(inst) {
        merge(inst, data);
        return inst.save();
    }).then(function() {});
    return handleCallback(promise, callback);
};

/**
 * Check if record exists
 * @param {String} model - Model name
 * @param {*} id - Record ID
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<boolean>} - Promise resolving to existence boolean
 */
MongooseAdapter.prototype.exists = function (model, id, callback) {
    const self = this;
    delete this.cache[model][id];
    const promise = self.getCached(model, id).then(function(data) {
        return !!data;
    });
    return handleCallback(promise, callback);
};

/**
 * Find one record matching filter
 * @param {String} model - Model name
 * @param {Object} [filter] - Query filter
 * @param {Object} [fields] - Fields to select
 * @param {Object} [options] - Query options
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object|null>} - Promise resolving to record or null
 */
MongooseAdapter.prototype.findOne = function findOne(model, filter, fields, options, callback) {
    if ('function' === typeof options) {
        callback = options;
    } else if ('function' === typeof fields) {
        callback = fields;
        fields = null;
    } else if ('function' === typeof filter) {
        callback = filter;
        filter = {};
        fields = null;
    }
    if (!filter) {
        filter = {};
    }
    const query = this._models[model].findOne({});
    if (fields) {
        query.select(fields);
    }
    if (filter.where) {
        Object.keys(filter.where).forEach(function (k) {
            let cond = filter.where[k];
            let spec = false;
            if (cond && cond.constructor.name === 'Object') {
                spec = Object.keys(cond)[0];
                cond = cond[spec];
            }
            if (spec) {
                if (spec === 'between') {
                    query.where(k).gte(cond[0]).lte(cond[1]);
                } else {
                    query.where(k)[spec](cond);
                }
            } else {
                query.where(k, cond);
            }
        });
    }

    // Note: Mongoose query .exec() is Mongoose's query runner, not child_process
    const promise = query.exec().then(function(data) {
        return data || null;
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
MongooseAdapter.prototype.findById = function find(model, id, callback) {
    const self = this;
    delete this.cache[model][id];
    const promise = self.getCached(model, id).then(function(data) {
        return data ? data.toObject() : null;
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
MongooseAdapter.prototype.all = function all(model, filter, callback) {
    if ('function' === typeof filter) {
        callback = filter;
        filter = {};
    }
    if (!filter) {
        filter = {};
    }

    const query = this._models[model].find(toQuery(filter.where));
    if (filter.fields) {
        query.select(filter.fields);
    }
    if (filter.order) {
        let keys = filter.order;
        if (typeof(keys) === "string") {
            keys = keys.split(',');
        }
        for (const index in keys) {
            const m = keys[index].match(/\s+(A|DE)SC$/);
            keys[index] = keys[index].replace(/\s+(A|DE)SC$/, '');
            if (m && m[1] === 'DE') {
                query.sort('-' + keys[index].trim());
            } else {
                query.sort(keys[index].trim());
            }
        }
    }
    if (filter.limit) {
        query.limit(filter.limit);
    }
    if (filter.skip) {
        query.skip(filter.skip);
    } else if (filter.offset) {
        query.skip(filter.offset);
    }
    // Note: Mongoose query .exec() is Mongoose's query runner, not child_process
    const promise = query.exec().then(function(data) {
        return data || [];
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
MongooseAdapter.prototype.remove = function remove(model, filter, callback) {
    var self = this;
    if ('function' === typeof filter) {
        callback = filter;
        filter = {};
    }
    if (!filter) {
        filter = {};
    }

    // Note: Mongoose query .exec() is Mongoose's query runner, not child_process
    const promise = self._models[model].deleteMany(toQuery(filter.where)).exec().then(function() {});
    return handleCallback(promise, callback);
};

/**
 * Destroy a single record by ID
 * @param {String} model - Model name
 * @param {*} id - Record ID
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when destroyed
 */
MongooseAdapter.prototype.destroy = function destroy(model, id, callback) {
    const self = this;
    delete self.cache[model][id];
    // Note: Mongoose query .exec() is Mongoose's query runner, not child_process
    const promise = self._models[model].deleteOne({ _id: id }).exec().then(function() {});
    return handleCallback(promise, callback);
};

/**
 * Destroy all records
 * @param {String} model - Model name
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when all destroyed
 */
MongooseAdapter.prototype.destroyAll = function destroyAll(model, callback) {
    const self = this;
    self.cache[model] = {};
    // Note: Mongoose query .exec() is Mongoose's query runner, not child_process
    const promise = self._models[model].deleteMany({}).exec().then(function() {});
    return handleCallback(promise, callback);
};

/**
 * Count records matching condition
 * @param {String} model - Model name
 * @param {Function} [callback] - Optional callback
 * @param {Object} [where] - Query filter
 * @returns {Promise<number>} - Promise resolving to count
 */
MongooseAdapter.prototype.count = function count(model, callback, where) {
    const self = this;
    // Note: Mongoose query .exec() is Mongoose's query runner, not child_process
    const promise = self._models[model].countDocuments(toQuery(utils.conditionOf(where))).exec().then(function(count) {
        return count || 0;
    });
    return handleCallback(promise, callback);
};

/**
 * Update attributes of a record
 * @param {String} model - Model name
 * @param {*} id - Record ID
 * @param {Object} data - Data to update
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when updated
 */
MongooseAdapter.prototype.updateAttributes = function updateAttrs(model, id, data, callback) {
    const self = this;
    const promise = self.getCached(model, id).then(function(inst) {
        if (inst) {
            merge(inst, data);
            return inst.save().then(function() {});
        }
    });
    return handleCallback(promise, callback);
};

/**
 * Update or create a record
 * @param {String} model - Model name
 * @param {Object} data - Data to update/create
 * @param {String} [field] - Field to match on
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<*>} - Promise resolving to ID or document
 */
MongooseAdapter.prototype.updateOrCreate = function (model, data, field, callback) {
    if ('function' === typeof field) {
        callback = field;
        field = "id";
    }
    const self = this;
    const props = {};
    Object.keys(data).forEach(function (key) {
        if (props[key] || key === field) {
            props[field] = data[key];
        }
    });
    // Note: Mongoose query .exec() is Mongoose's query runner, not child_process
    const promise = self._models[model].findOne(props).exec().then(function(doc) {
        if (!doc) {
            const m = new self._models[model](data);
            return m.save().then(function() {
                return m.id;
            });
        } else {
            merge(doc, data);
            return doc.save().then(function() {
                return doc;
            });
        }
    });
    return handleCallback(promise, callback);
};

/**
 * Update rows
 * @param {String} model - Model name
 * @param {Object} filter - Query filter
 * @param {Object} update - Data to update
 * @param {Object} [options] - Update options
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object>} - Promise resolving to update result
 */
MongooseAdapter.prototype.update = function (model, filter, update, options, callback) {
    if ('function' === typeof options) {
        callback = options;
    } else if ('function' === typeof update) {
        callback = update;
        update = filter;
        filter = {};
    }
    if (!filter) {
        filter = {};
    }
    const updateDoc = { $set: update };
    const self = this;
    // Note: Mongoose query .exec() is Mongoose's query runner, not child_process
    const promise = self._models[model].updateMany(toQuery(utils.conditionOf(filter)), updateDoc).exec();
    return handleCallback(promise, callback);
};

/**
 * Disconnect from database
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when disconnected
 */
MongooseAdapter.prototype.disconnect = function (callback) {
    const promise = mongoose.disconnect().then(function() {});
    return handleCallback(promise, callback);
};

function merge(base, update) {
    Object.keys(update).forEach(function (key) {
        base[key] = update[key];
    });
    return base;
}
