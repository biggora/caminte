/**
 * Module dependencies
 */
const utils = require('../utils');
const safeRequire = utils.safeRequire;
const helpers = utils.helpers;
const nano = safeRequire('nano');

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

exports.initialize = function (schema, callback) {
    let db, server, opts, srvuri, database;
    opts = schema.settings || {};

    if (!opts.url) {
        const host = opts.host || 'localhost';
        const port = opts.port || '5984';
        const proto = opts.ssl ? 'https' : 'http';
        database = opts.database || 'test';
        let auth = '';
        if (opts.username) {
            auth = encodeURIComponent(opts.username);
            if (opts.password) {auth += ':' + encodeURIComponent(opts.password);}
            auth += '@';
        }
        srvuri = proto + '://' + auth + host + ':' + port;
    } else {
        const parsed_url = new URL(opts.url);
        database = (parsed_url.pathname || '').replace(/\//g, '');
        const auth = parsed_url.username ?
            parsed_url.username + (parsed_url.password ? ':' + parsed_url.password : '') + '@' :
            '';
        srvuri = parsed_url.protocol + '//' + auth + parsed_url.host;
    }
    server = nano(srvuri);
    db = server.use(database);
    schema.adapter = new NanoAdapter(db);

    // the schema is connected once its database exists
    server.db.create(database, function (err) {
        if (!err || err.statusCode === 412) {
            return callback();
        }
        // Non-admin accounts (e.g. Cloudant API keys) may lack server_admin
        // rights to create databases even when the target database already exists.
        if ((err.statusCode === 401 || err.statusCode === 403) && server.db && typeof server.db.get === 'function') {
            return server.db.get(database, function (getErr) {
                if (!getErr) {
                    return callback();
                }
                utils.security.safeErrorLog(err, 'CouchDB', false);
                callback(err);
            });
        }
        utils.security.safeErrorLog(err, 'CouchDB', false);
        return callback(err);
    });

};

/**
 * The design document of a model: a view of all its documents and an
 * update handler
 *
 * @param {string} model - Model name
 * @returns {Object} - Design document
 */
function designOf(model) {
    return {
        views: {
            all: {
                map: 'function (doc) { if (doc.model === "' + model + '") { return emit(doc.model, doc); } }'
            }
        },
        updates: {
            modify: "function (doc, req) { var fields = JSON.parse(req.body); for (var i in fields) { doc[i] = fields[i]; } return [doc, toJSON(doc)];}"
        }
    };
}

function NanoAdapter(db, callback) {
    this.name = 'nano';
    this.db = db;
    this.all = helpers.__bind(this.all, this);
    this.fromDB = helpers.__bind(this.fromDB, this);
    this.forDB = helpers.__bind(this.forDB, this);
    this.destroyAll = helpers.__bind(this.destroyAll, this);
    this.count = helpers.__bind(this.count, this);
    this.update = helpers.__bind(this.update, this);
    this.updateAttributes = helpers.__bind(this.updateAttributes, this);
    this.destroy = helpers.__bind(this.destroy, this);
    this.findById = helpers.__bind(this.findById, this);
    this.findOne = helpers.__bind(this.findOne, this);
    this.exists = helpers.__bind(this.exists, this);
    this.updateOrCreate = helpers.__bind(this.updateOrCreate, this);
    this.save = helpers.__bind(this.save, this);
    this.create = helpers.__bind(this.create, this);
    this.remove = helpers.__bind(this.remove, this);
    this.define = helpers.__bind(this.define, this);
    this.autoupdate = helpers.__bind(this.autoupdate, this);
    this._models = {};
    if (callback) {
        process.nextTick(function () {
            callback();
        });
    }
}

NanoAdapter.prototype.define = function (descr) {
    let m, self = this;
    m = descr.model.modelName;
    descr.properties._rev = {
        type: String
    };
    // every method needs the model from now on, and the design document is
    // asked for in a request of its own
    self._models[m] = descr;
    return self.db.insert(designOf(m), '_design/caminte_' + m, function () {
        // an error is not reported here: `autoupdate` writes it again
    });
};

/**
 * Write the design document of every model. One is asked for when its
 * model is defined, and that request can come too early: the database of
 * the schema is created at the same moment.
 *
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when the design documents are written
 */
NanoAdapter.prototype.autoupdate = function (callback) {
    const _this = this;
    const promise = Promise.all(Object.keys(this._models).map(function (model) {
        return new Promise(function (resolve, reject) {
            _this.db.get('_design/caminte_' + model, function (err, existing) {
                const design = designOf(model);
                if (existing && existing._rev) {
                    design._rev = existing._rev;
                }
                _this.db.insert(design, '_design/caminte_' + model, function (err) {
                    if (err && err.statusCode !== 409) {
                        return reject(err);
                    }
                    resolve();
                });
            });
        });
    })).then(function () {
        return undefined;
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
NanoAdapter.prototype.create = function (model, data, callback) {
    const _this = this;
    data.model = model;
    helpers.savePrep(data);
    const promise = new Promise(function(resolve, reject) {
        _this.db.insert(_this.forDB(model, data), function (err, doc) {
            if (err) {
                return reject(err);
            }
            resolve(doc.id);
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
NanoAdapter.prototype.save = function (model, data, callback) {
    let _this = this, id;
    data.model = model;
    helpers.savePrep(data);
    const item = this.forDB(model, data);
    id = item._id;
    item.up = Date.now();
    const promise = new Promise(function(resolve, reject) {
        _this.db.insert(item, id, function (err, doc) {
            if (err && err.statusCode !== 409) {
                return reject(err);
            } else if (err && err.statusCode === 409) {
                doc = item;
            }
            resolve(doc.id);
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
NanoAdapter.prototype.updateOrCreate = function (model, data, callback) {
    const _this = this;
    const promise = _this.exists(model, data.id).then(function(exists) {
        if (exists) {
            return _this.save(model, data);
        } else {
            return _this.create(model, data).then(function(id) {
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
 * @returns {Promise<boolean>} - Promise resolving to existence boolean
 */
NanoAdapter.prototype.exists = function (model, id, callback) {
    const _this = this;
    const promise = new Promise(function(resolve, reject) {
        _this.db.head(id, function (err, _, headers) {
            if (err) {
                return resolve(false);
            }
            resolve(headers !== null);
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
NanoAdapter.prototype.findById = function (model, id, callback) {
    const _this = this;
    const promise = new Promise(function(resolve, reject) {
        _this.db.get(id, function (err, doc) {
            if (err) {
                // Document not found or deleted - return null
                if (err.statusCode === 404) {
                    return resolve(null);
                }
                return reject(err);
            }
            resolve(_this.fromDB(model, doc));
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
NanoAdapter.prototype.destroy = function (model, id, callback) {
    const _this = this;
    const promise = new Promise(function(resolve, reject) {
        _this.db.get(id, function (err, doc) {
            if (err) {return reject(err);}
            _this.db.destroy(id, doc._rev, function (err, doc) {
                if (err) {return reject(err);}
                resolve();
            });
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
 * @returns {Promise<*>} - Promise resolving to saved ID
 */
NanoAdapter.prototype.updateAttributes = function (model, id, data, callback) {
    const _this = this;
    const promise = new Promise(function(resolve, reject) {
        _this.db.get(id, function (err, base) {
            if (err) {return reject(err);}
            _this.save(model, helpers.merge(base, data)).then(resolve).catch(reject);
        });
    });
    return handleCallback(promise, callback);
};

/**
 * Update records matching filter
 * @param {String} model - Model name
 * @param {Object} filter - Query filter (where conditions)
 * @param {Object} data - Data to update
 * @param {Object} [options] - Update options
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object>} - Promise resolving to update result
 */
NanoAdapter.prototype.update = function (model, filter, data, options, callback) {
    if ('function' === typeof options) {
        callback = options;
    } else if ('function' === typeof data) {
        callback = data;
        data = filter;
        filter = {};
    }
    if (!filter) {
        filter = {};
    }
    const _this = this;
    // given as it was written or inside a `where`
    const queryFilter = { where: utils.conditionOf(filter) || {} };
    const promise = _this.all(model, queryFilter).then(function(docs) {
        if (!docs || docs.length === 0) {
            return { count: 0 };
        }
        const updatePromises = docs.map(function(doc) {
            return new Promise(function(resolve, reject) {
                _this.db.get(doc.id, function(err, current) {
                    if (err) {return reject(err);}
                    const updated = helpers.merge(current, data);
                    _this.db.insert(updated, doc.id, function(err, result) {
                        if (err) {return reject(err);}
                        resolve(result);
                    });
                });
            });
        });
        return Promise.all(updatePromises).then(function(results) {
            return { count: results.length };
        });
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
NanoAdapter.prototype.count = function (model, callback, where) {
    const _this = this;
    const promise = _this.all(model, { where: utils.conditionOf(where) || {} }).then(function(docs) {
        return docs.length;
    });
    return handleCallback(promise, callback);
};

/**
 * Destroy all records
 * @param {String} model - Model name
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object>} - Promise resolving when all destroyed
 */
NanoAdapter.prototype.destroyAll = function (model, callback) {
    const _this = this;
    const promise = _this.all(model, {}).then(function(docs) {
        const bulkDocs = docs.map(function(doc) {
            return {
                _id: doc.id,
                _rev: doc._rev,
                _deleted: true
            };
        });
        return new Promise(function(resolve, reject) {
            _this.db.bulk({ docs: bulkDocs }, function (err, body) {
                if (err) {return reject(err);}
                resolve(body);
            });
        });
    });
    return handleCallback(promise, callback);
};

NanoAdapter.prototype.forDB = function (model, data) {
    let k, props, v;
    if (data === null) {
        data = {};
    }
    props = this._models[model].properties;
    for (k in props) {
        v = props[k];
        if (data[k] && v.type.name === 'Date'
            && (data[k].getTime !== null)
            && (typeof data[k].getTime === 'function')) {
            data[k] = data[k].getTime();
        }
    }
    Object.keys(data).forEach(function (f) {
        if (typeof data[f] === 'function') {
            delete data[f];
        }
    });
    return data;
};

NanoAdapter.prototype.fromDB = function (model, data) {
    let date, k, props, v;
    if (!data) {
        return data;
    }
    props = this._models[model].properties;
    for (k in props) {
        v = props[k];
        if ((data[k] !== null) && props[k].type.name === 'Date') {
            date = new Date(data[k]);
            date.setTime(data[k]);
            data[k] = date;
        }
    }
    return data;
};

/**
 * Remove records matching filter
 * @param {String} model - Model name
 * @param {Object} filter - Query filter
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object>} - Promise resolving when records removed
 */
NanoAdapter.prototype.remove = function (model, filter, callback) {
    const _this = this;
    const promise = _this.all(model, filter).then(function(docs) {
        const bulkDocs = docs.map(function(doc) {
            return {
                _id: doc.id,
                _rev: doc._rev,
                _deleted: true
            };
        });
        return new Promise(function(resolve, reject) {
            _this.db.bulk({ docs: bulkDocs }, function (err, body) {
                if (err) {return reject(err);}
                resolve(body);
            });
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
NanoAdapter.prototype.all = function (model, filter, callback) {
    if ('function' === typeof filter) {
        callback = filter;
        filter = {};
    }
    if (!filter) {
        filter = {};
    }
    const _this = this;
    const vopts = {
        include_docs: true
    };

    const promise = new Promise(function(resolve, reject) {
        _this.db.view('caminte_' + model, 'all', vopts, function (err, body) {
            let doc, docs, i, k, key, orders, row, sorting, v, where, _i, _len;
            if (err) {return reject(err);}

            docs = (function () {
                let _i, _len, _ref, _results;
                _ref = body.rows;
                _results = [];
                for (_i = 0, _len = _ref.length; _i < _len; _i++) {
                    row = _ref[_i];
                    row.doc = row.value;
                    row.doc.id = row.doc._id;
                    delete row.doc._id;
                    _results.push(row.doc);
                }
                return _results;
            })();

            where = filter !== null ? filter.where : void 0;
            if (where) {
                // every condition has to hold, the way the SQL adapters state it
                docs = docs ? docs.filter(function (doc) {
                    return helpers.matches(doc, where, _this._models[model].properties);
                }) : docs;
            }

            orders = filter !== null ? filter.order : void 0;
            if (orders) {
                if (typeof orders === 'string') {
                    orders = [orders];
                }
                sorting = function (a, b) {
                    let ak, bk, i, item, rev, _i, _len;
                    for (i = _i = 0, _len = this.length; _i < _len; i = ++_i) {
                        item = this[i];
                        ak = a[this[i].key];
                        bk = b[this[i].key];
                        rev = this[i].reverse;
                        if (ak > bk) {
                            return 1 * rev;
                        }
                        if (ak < bk) {
                            return -1 * rev;
                        }
                    }
                    return 0;
                };
                for (i = _i = 0, _len = orders.length; _i < _len; i = ++_i) {
                    key = orders[i];
                    orders[i] = {
                        reverse: helpers.reverse(key),
                        key: helpers.stripOrder(key)
                    };
                }
                docs.sort(sorting.bind(orders));
            }

            // Apply skip
            if (filter.skip) {
                docs = docs.slice(filter.skip);
            } else if (filter.offset) {
                docs = docs.slice(filter.offset);
            }

            // Apply limit
            if (filter.limit) {
                docs = docs.slice(0, filter.limit);
            }

            const results = docs.map(function(doc) {
                return _this.fromDB(model, doc);
            });
            resolve(results);
        });
    });
    return handleCallback(promise, callback);
};

exports.NanoAdapter = NanoAdapter;