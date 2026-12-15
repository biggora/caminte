/**
 * Module dependencies
 */
const utils = require('../utils');
const safeRequire = utils.safeRequire;
const mongodb = safeRequire('mongodb');
const mongoClient = mongodb.MongoClient;
const ObjectId = mongodb.ObjectId;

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
    'use strict';
    if (!mongodb) {
        return;
    }
    const s = schema.settings;

    // Build connection URL with credentials for MongoDB v6
    if (schema.settings.rs) {
        s.rs = schema.settings.rs;
        if (schema.settings.url) {
            const uris = schema.settings.url.split(',');
            s.hosts = [];
            s.ports = [];
            uris.forEach(function (uri) {
                const durl = new URL(uri);

                s.hosts.push(durl.hostname || 'localhost');
                s.ports.push(parseInt(durl.port || '27017', 10));

                if (!s.database)
                    {s.database = durl.pathname.replace(/^\//, '');}
                if (!s.username)
                    {s.username = durl.username;}
                if (!s.password)
                    {s.password = durl.password;}
            });
        }
        s.database = s.database || 'test';
    } else {
        if (schema.settings.url) {
            const durl = new URL(schema.settings.url);
            s.host = durl.hostname;
            s.port = durl.port;
            s.database = durl.pathname.replace(/^\//, '');
            s.username = durl.username;
            s.password = durl.password;
        }
        s.host = s.host || 'localhost';
        s.port = parseInt(s.port || '27017', 10);
        s.database = s.database || process.env.USER || 'test';
        if (!s.url) {
            // Build connection URL with credentials for v6
            let auth = '';
            if (s.username && s.password) {
                auth = s.username + ':' + s.password + '@';
            }
            s.url = 'mongodb://' + auth + s.host + ':' + s.port + '/' + s.database;
        }
    }

    s.safe = s.safe || false;
    schema.adapter = new MongoDB(s, schema, callback);
    schema.ObjectId = ObjectId;
};

function MongoDB(s, schema, callback) {
    const self = this;
    self.name = 'mongodb';
    self._models = {};
    self._db = null;
    self.collections = {};
    self.schema = schema;
    self.s = s;

    // MongoDB v6 uses Promise-based connect
    const options = {
        // Use modern MongoDB connection options
        maxPoolSize: s.poolSize || 10,
        minPoolSize: s.minPoolSize || 0,
        serverSelectionTimeoutMS: s.serverSelectionTimeoutMS || 30000,
        socketTimeoutMS: s.socketTimeoutMS || 45000,
    };

    mongoClient.connect(s.url, options)
        .then(function (client) {
            self.client = client;
            self.db = client.db(s.database);
            self.schema.client = client;
            self.schema.adapter = self;
            callback && callback(null, self);
        })
        .catch(function (err) {
            utils.security.safeErrorLog(err, 'MongoDB', false);
            callback && callback(err);
        });
}

MongoDB.prototype.connection = function () {
    const t = this;
    return new Promise(function (resolve, reject) {
        // In MongoDB v6, authentication is handled via connection string
        // No separate authenticate() call needed
        t.schema.client = t.client;
        resolve(t.db);
    });
};

MongoDB.prototype.define = function (descr) {
    const self = this;
    if (!descr.settings) {
        descr.settings = {};
    }
    self._models[descr.model.modelName] = descr;
    self.connection().then(function (db) {
        Object.keys(descr.properties).forEach(function (k) {
            if (typeof descr.properties[k].index !== 'undefined' || typeof descr.properties[k].unique !== 'undefined') {
                const fields = {}, params = {};
                fields[k] = 1;
                params['name'] = '_' + k + '_';
                if (typeof descr.properties[k].unique !== 'undefined') {
                    params['unique'] = true;
                }
                if (db) {
                    self.db = db;
                }
                self.ensureIndex(descr.model.modelName, fields, params);
            }
        });
    })
        .catch(function (err) {
            utils.security.safeErrorLog(err, 'MongoDB', false);
        });
};

MongoDB.prototype.defineProperty = function (model, prop, params) {
    this._models[model].properties[prop] = params;
};

MongoDB.prototype.collection = function (name) {
    const collection = this._models[name].settings.collection || name;
    if (!this.collections[collection] && this.db) {
        this.collections[collection] = this.db.collection(collection);
    }
    return this.collections[collection];
};

/**
 * Ensure index exists
 * @param {String} model - Model name
 * @param {Object} fields - Fields to index
 * @param {Object} params - Index parameters
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when index ensured
 */
MongoDB.prototype.ensureIndex = function (model, fields, params, callback) {
    const collection = this.collection(model);
    let promise;
    if (collection && collection.createIndex) {
        promise = collection.createIndex(fields, params).then(function() {
            return undefined;
        });
    } else {
        promise = Promise.resolve();
    }
    return handleCallback(promise, callback);
};

/**
 * Create a new record
 * @param {String} model - Model name
 * @param {Object} data - Data to insert
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<ObjectId>} - Promise resolving to inserted ID
 */
MongoDB.prototype.create = function (model, data, callback) {
    if (data.id === null) {
        delete data.id;
    }
    const promise = this.collection(model).insertOne(data, {}).then(function(result) {
        return result.insertedId;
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
MongoDB.prototype.save = function (model, data, callback) {
    let id = data.id;
    id = getObjectId(id);
    // Use updateOne with $set for save operation
    const promise = this.collection(model).updateOne({ _id: id }, { $set: data }).then(function() {
        return undefined;
    });
    return handleCallback(promise, callback);
};

/**
 * Update rows
 * @param {String} model - Model name
 * @param {Object} filter - Query filter
 * @param {Object} data - Data to update
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<number>} - Promise resolving to modified count
 */
MongoDB.prototype.update = function (model, filter, data, callback) {
    if ('function' === typeof filter) {
        const errFilter = new Error("Get parameters undefined");
        return handleCallback(Promise.reject(errFilter), filter);
    }
    if ('function' === typeof data) {
        const errData = new Error("Set parameters undefined");
        return handleCallback(Promise.reject(errData), data);
    }
    filter = filter && filter.where ? filter.where : filter;
    const cond = buildWhere(filter);
    if (cond._id && (typeof cond._id === 'string' || Array.isArray(cond._id))) {
        cond._id = getObjectId(cond._id);
    }
    // Use updateMany for multi-document updates
    const promise = this.collection(model).updateMany(cond, { '$set': data }).then(function(result) {
        return result.modifiedCount;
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
MongoDB.prototype.exists = function (model, id, callback) {
    id = getObjectId(id);
    const promise = this.collection(model).findOne({ _id: id }).then(function(data) {
        return !!(data);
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
MongoDB.prototype.findById = function findById(model, id, callback) {
    const self = this;
    id = getObjectId(id);
    const promise = self.collection(model).findOne({ _id: id }).then(function(data) {
        if (data) {
            data.id = id;
            data = self.fromDatabase(model, data);
        }
        return data;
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
MongoDB.prototype.updateOrCreate = function updateOrCreate(model, data, callback) {
    const self = this;
    if (!data.id) {
        return self.create(model, data, callback);
    }

    const promise = self.find(model, data.id).then(function(inst) {
        if (inst) {
            return self.updateAttributes(model, data.id, data);
        } else {
            delete data.id;
            return self.create(model, data).then(function(id) {
                if (id) {
                    data.id = id;
                    delete data._id;
                    return data;
                }
                return null;
            });
        }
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
MongoDB.prototype.destroy = function destroy(model, id, callback) {
    id = getObjectId(id);
    const promise = this.collection(model).deleteOne({ _id: id }).then(function() {
        return undefined;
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
MongoDB.prototype.remove = function remove(model, filter, callback) {
    const cond = buildWhere(filter.where);
    const promise = this.collection(model).deleteMany(cond).then(function() {
        return undefined;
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
MongoDB.prototype.all = MongoDB.prototype.find = function all(model, filter, callback) {
    const self = this;
    if (!filter) {
        filter = {};
    }
    let query = {};
    if (filter.where) {
        query = buildWhere(filter.where);
    }
    const cursor = self.collection(model).find(query);

    if (filter.fields) {
        let projection;
        if (Array.isArray(filter.fields)) {
            projection = {};
            filter.fields.forEach(function (field) {
                const name = String(field).trim();
                if (name) {
                    projection[name === 'id' ? '_id' : name] = 1;
                }
            });
            if (!Object.prototype.hasOwnProperty.call(projection, '_id')) {
                projection._id = 0;
            }
        } else if (typeof filter.fields === 'string') {
            projection = {};
            filter.fields.split(',').forEach(function (field) {
                const name = field.trim();
                if (name) {
                    projection[name === 'id' ? '_id' : name] = 1;
                }
            });
            if (!Object.prototype.hasOwnProperty.call(projection, '_id')) {
                projection._id = 0;
            }
        } else if (typeof filter.fields === 'object') {
            projection = {};
            Object.keys(filter.fields).forEach(function (key) {
                projection[key === 'id' ? '_id' : key] = filter.fields[key] ? 1 : 0;
            });
        }
        if (projection && Object.keys(projection).length > 0 && typeof cursor.project === 'function') {
            cursor.project(projection);
        }
    }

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
    if (filter.skip || filter.offset) {
        cursor.skip(filter.skip || filter.offset);
    }

    const promise = cursor.toArray().then(function(data) {
        return data.map(function (o) {
            return self.fromDatabase(model, o);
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
MongoDB.prototype.destroyAll = function destroyAll(model, callback) {
    const promise = this.collection(model).deleteMany({}).then(function() {
        return undefined;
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
MongoDB.prototype.count = function count(model, callback, filter) {
    // given as it was written or inside a `where`
    const cond = buildWhere(utils.conditionOf(filter) || {});
    const promise = this.collection(model).countDocuments(cond);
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
MongoDB.prototype.updateAttributes = function updateAttrs(model, id, data, callback) {
    id = getObjectId(id);
    // Use findOneAndUpdate for v6
    const promise = this.collection(model).findOneAndUpdate(
        { _id: id },
        { $set: data },
        { returnDocument: 'after' }
    ).then(function(result) {
        return result.value;
    });
    return handleCallback(promise, callback);
};

MongoDB.prototype.fromDatabase = function (model, data) {
    const props = this._models[model].properties;
    const clean = {};
    Object.keys(data).forEach(function (key) {
        if (!props[key]) {
            return;
        }
        if (props[key].type.name.toString().toLowerCase() === 'date') {
            if (data[key]) {
                clean[key] = new Date(data[key]);
            } else {
                clean[key] = data[key];
            }
        } else {
            clean[key] = data[key];
        }
    });
    if (data._id !== undefined) {
        clean.id = data._id;
    }
    return clean;
};

/**
 * Disconnect from database
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when disconnected
 */
MongoDB.prototype.disconnect = function (callback) {
    const self = this;
    // the client closes asynchronously: the call answers when it is closed
    const promise = Promise.resolve().then(function () {
        return self.client ? self.client.close() : undefined;
    }).then(function () {
        return undefined;
    });
    return handleCallback(promise, callback);
};

function getObjectId(id) {
    if (typeof id === 'string') {
        id = new ObjectId(id);
    } else if (typeof id === 'object' && id.constructor === Array) {
        id = new ObjectId(id[0]);
    }
    return id;
}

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

exports.MongoDB = MongoDB;
