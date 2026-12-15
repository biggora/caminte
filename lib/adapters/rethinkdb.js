/**
 * Module dependencies
 */
const utils = require('../utils');
const safeRequire = utils.safeRequire;
const r = safeRequire('rethinkdb');

/**
 * Convert a Date or date-like value to Unix timestamp (seconds)
 * @param {Date|string|number} value
 * @returns {number}
 */
function toUnix(value) {
    const d = value instanceof Date ? value : new Date(value);
    return Math.floor(d.getTime() / 1000);
}

/**
 * Convert a Unix timestamp (seconds) to a Date
 * @param {number} seconds
 * @returns {Date}
 */
function fromUnix(seconds) {
    return new Date(seconds * 1000);
}

/**
 * Run an asynchronous iterator sequentially over an array of items
 * @param {Array} items
 * @param {Function} iterator - (item, next)
 * @param {Function} done - (err)
 */
function eachSeries(items, iterator, done) {
    let idx = 0;
    function next(err) {
        if (err || idx >= items.length) {
            return done(err || null);
        }
        iterator(items[idx++], next);
    }
    next();
}

/**
 * Minimal connection pool with callback acquire, release, and promise drain
 * @param {Object} factory - { create: () => Promise, destroy: (client) => Promise }
 * @param {Object} [opts] - { max }
 * @returns {Object}
 */
function createConnectionPool(factory, opts) {
    const max = (opts && opts.max) || 10;
    const idle = [];
    const waiters = [];
    let total = 0;
    let draining = false;

    function dispatch() {
        while (waiters.length > 0 && idle.length > 0) {
            const cb = waiters.shift();
            const client = idle.shift();
            cb(null, client);
        }
    }

    return {
        acquire: function (cb) {
            if (draining) {
                return cb(new Error('Pool is draining'));
            }
            if (idle.length > 0) {
                return cb(null, idle.shift());
            }
            if (total < max) {
                total++;
                factory.create().then(function (client) {
                    cb(null, client);
                }).catch(function (err) {
                    total--;
                    cb(err);
                });
                return;
            }
            waiters.push(cb);
        },
        release: function (client) {
            if (!client) {
                return;
            }
            if (draining) {
                total--;
                factory.destroy(client);
                return;
            }
            idle.push(client);
            dispatch();
        },
        drain: function () {
            draining = true;
            const toClose = idle.splice(0, idle.length);
            total = Math.max(0, total - toClose.length);
            return Promise.all(toClose.map(function (client) {
                return factory.destroy(client);
            }));
        }
    };
}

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
    if (!r) {
        return;
    }
    const s = schema.settings;

    if (schema.settings.rs) {

        s.rs = schema.settings.rs;
        if (schema.settings.url) {
            const uris = schema.settings.url.split(',');
            s.hosts = [];
            s.ports = [];
            uris.forEach(function (uri) {
                const purl = new URL(uri);
                s.hosts.push(purl.hostname || 'localhost');
                s.ports.push(parseInt(purl.port || '28015', 10));
                if (!s.database)
                    {s.database = purl.pathname.replace(/^\//, '');}
                if (!s.username)
                    {s.username = purl.username;}
                if (!s.password)
                    {s.password = purl.password;}
            });
        }
        s.database = s.database || 'test';
    } else {
        if (schema.settings.url) {
            const purl = new URL(schema.settings.url);
            s.host = purl.hostname;
            s.port = purl.port;
            s.database = purl.pathname.replace(/^\//, '');
            s.username = purl.username;
            s.password = purl.password;
        }
        s.host = s.host || 'localhost';
        s.port = parseInt(s.port || '28015', 10);
        s.database = s.database || 'test';
    }

    s.safe = s.safe || false;

    function connect(cb) {
        r.connect({host: s.host, port: s.port, db: s.database}, function (error, client) {
            if (error) {
                return cb(error, null);
            }
            r.db(s.database).tableList().run(client, function (error) {
                if (error && /database(.*)does\s+not\s+exist/i.test(error.message)) {
                    r.dbCreate(s.database).run(client, function (error) {
                        client.use(s.database);
                        cb(null, client);
                    });
                } else {
                    client.use(s.database);
                    cb(null, client);
                }
            });
        });
    }

    schema.adapter = new RethinkDB(s, schema);
    schema.adapter.pool = createConnectionPool({
        create: function () {
            return new Promise(function (resolve, reject) {
                connect(function (err, client) {
                    if (err) {reject(err);}
                    else {resolve(client);}
                });
            });
        },
        destroy: function (client) {
            return new Promise(function (resolve) {
                if (client && typeof client.close === 'function') {
                    client.close();
                }
                resolve();
            });
        }
    }, {
        max: s.poolMax || 10
    });
    process.nextTick(callback);
};

function RethinkDB(s, schema) {
    this.name = 'rethink';
    this._models = {};
    this._foreignKeys = {};
    this.collections = {};
    this.schema = schema;
    this.settings = s;
    this.database = s.database;
}

RethinkDB.prototype.connect = function (cb) {
    cb(); // connection pooling handles it
};

RethinkDB.prototype.define = function (descr) {
    if (!descr.settings)
        {descr.settings = {};}
    this._models[descr.model.modelName] = descr;
    this._foreignKeys[descr.model.modelName] = [];
};

/**
 * Update existing database tables
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when update complete
 */
RethinkDB.prototype.autoupdate = function (callback) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        r.connect({host: self.settings.host, port: self.settings.port}, function (err, client) {
            if (err) {return reject(err);}
            r.db(self.database).tableList().run(client, function (err, cursor) {
                if (!err && cursor) {
                    cursor.toArray(function (err, list) {
                        if (err) {
                            client.close();
                            return reject(err);
                        }
                        let timeout = 0;
                        eachSeries(Object.keys(self._models), function (model, cb) {
                            const fields = self._models[model].properties;
                            if (list.length === 0 || list.indexOf(model) < 0) {
                                r.db(self.database).tableCreate(model).run(client, function (error) {
                                    if (error) {
                                        return cb(error);
                                    }
                                    timeout = 150;
                                    process.nextTick(function() {
                                        self.ensureIndex(model, fields, {}, cb);
                                    });
                                });
                            } else {
                                process.nextTick(function() {
                                    self.ensureIndex(model, fields, {}, cb);
                                });
                            }
                        }, function (err) {
                            setTimeout(function() {
                                client.close(function() {
                                    if (err) {return reject(err);}
                                    resolve();
                                });
                            }, timeout);
                        });
                    });
                } else {
                    client.close(function() {
                        if (err) {return reject(err);}
                        resolve();
                    });
                }
            });
        });
    });
    return handleCallback(promise, callback);
};

/**
 * Ensure index exists
 * @param {String} model - Model name
 * @param {Object} fields - Fields to index
 * @param {Object} params - Index parameters
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when index ensured
 */
RethinkDB.prototype.ensureIndex = function (model, fields, params, callback) {
    const self = this, indexes = [];
    const properties = fields || self._models[model].properties;
    if (Object.keys(properties).length === 0) {
        return handleCallback(Promise.resolve(), callback);
    }
    const promise = new Promise(function(resolve, reject) {
        r.connect({host: self.settings.host, port: self.settings.port}, function (err, client) {
            if (err) {return reject(err);}
            Object.keys(properties).forEach(function (property) {
                if ((properties[property].unique || properties[property].index || self._foreignKeys[model].indexOf(property) >= 0)) {
                    indexes.push(property);
                }
            });
            const len = indexes.length;
            if(len === 0) {
                client.close();
                return resolve();
            }
            r.db(self.database).table(model).indexList().run(client, function (err, cursor) {
                if (err || !cursor) {
                    client.close();
                    return reject(err);
                }
                cursor.toArray(function (err, list) {
                    if (err) {
                        client.close();
                        return reject(err);
                    }
                    let completed = 0;
                    let hasError = false;
                    indexes.forEach(function(index){
                        if (hasError) {return;}
                        if(list.indexOf(index) === -1){
                            r.db(self.database).table(model).indexCreate(index).run(client, function (error) {
                                if (error && !hasError) {
                                    hasError = true;
                                    client.close();
                                    return reject(error);
                                }
                                if (++completed === len && !hasError) {
                                    process.nextTick(function() {
                                        client.close(function() {
                                            resolve();
                                        });
                                    });
                                }
                            });
                        } else {
                            if (++completed === len && !hasError) {
                                process.nextTick(function() {
                                    client.close(function() {
                                        resolve();
                                    });
                                });
                            }
                        }
                    });
                });
            });
        });
    });
    return handleCallback(promise, callback);
};

// drops tables and re-creates them
RethinkDB.prototype.automigrate = function (callback) {
    this.autoupdate(callback);
};

/**
 * Check if database needs to be actualized
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<boolean>} - Promise resolving to actual status
 */
RethinkDB.prototype.isActual = function (callback) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        self.pool.acquire(function (error, client) {
            if (error) {return reject(error);}
            r.db(self.database).tableList().run(client, function (error, cursor) {
                if (!error) {
                    if (cursor.next()) {
                        cursor.toArray(function (error, list) {
                            if (error) {
                                self.pool.release(client);
                                return reject(error);
                            }
                            let actual = true;
                            eachSeries(Object.keys(self._models), function (model, cb) {
                                if (!actual) {
                                    return cb();
                                }
                                const properties = self._models[model].properties;
                                if (list.indexOf(model) < 0) {
                                    actual = false;
                                    cb();
                                } else {
                                    r.db(self.database).table(model).indexList().run(client, function (error, cursor) {
                                        if (error) {
                                            return cb(error);
                                        }
                                        cursor.toArray(function (error, list) {
                                            if (error) {
                                                return cb(error);
                                            }
                                            Object.keys(properties).forEach(function (property) {
                                                if ((properties[property].index || self._foreignKeys[model].indexOf(property) >= 0) && list.indexOf(property) < 0) {
                                                    actual = false;
                                                }
                                            });
                                            cb();
                                        });
                                    });
                                }
                            }, function (err) {
                                self.pool.release(client);
                                if (err) {return reject(err);}
                                resolve(actual);
                            });
                        });
                    } else if (Object.keys(self._models).length > 0) {
                        self.pool.release(client);
                        resolve(false);
                    } else {
                        self.pool.release(client);
                        resolve(true);
                    }
                } else {
                    self.pool.release(client);
                    reject(error);
                }
            });
        });
    });
    return handleCallback(promise, callback);
};

RethinkDB.prototype.defineForeignKey = function (name, key, cb) {
    this._foreignKeys[name].push(key);
    cb(null, String);
};

/**
 * Create a new record
 * @param {String} model - Model name
 * @param {Object} data - Data to insert
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<*>} - Promise resolving to inserted ID
 */
RethinkDB.prototype.create = function (model, data, callback) {
    const self = this;

    const promise = new Promise(function(resolve, reject) {
        self.pool.acquire(function (error, client) {
            if (error) {return reject(error);}

            if (data.id === null || data.id === undefined) {
                delete data.id;
            }
            Object.keys(data).forEach(function (key) {
                if (data[key] instanceof Date) {
                    data[key] = toUnix(data[key]);
                }
                if (data[key] === undefined) {
                    data[key] = null;
                }
            });
            r.db(self.database).table(model).insert(data).run(client, function (err, m) {
                self.pool.release(client);
                err = err || m.first_error && new Error(m.first_error);
                if (err) {return reject(err);}
                if (m.generated_keys) {
                    data.id = m.generated_keys[0];
                }
                resolve(data.id);
            });
        });
    });
    return handleCallback(promise, callback);
};

/**
 * Save/update a record
 * @param {String} model - Model name
 * @param {Object} data - Data to save
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object>} - Promise resolving to save result
 */
RethinkDB.prototype.save = function (model, data, callback) {
    const self = this;

    const promise = new Promise(function(resolve, reject) {
        self.pool.acquire(function (error, client) {
            if (error) {return reject(error);}

            Object.keys(data).forEach(function (key) {
                if (data[key] instanceof Date)
                    {data[key] = toUnix(data[key]);}
                if (data[key] === undefined)
                    {data[key] = null;}
            });
            r.db(self.database).table(model).insert(data, {conflict: 'replace'}).run(client, function (err, notice) {
                self.pool.release(client);
                err = err || notice.first_error && new Error(notice.first_error);
                if (err) {return reject(err);}
                resolve(notice);
            });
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
RethinkDB.prototype.exists = function (model, id, callback) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        self.pool.acquire(function (error, client) {
            if (error) {return reject(error);}
            r.db(self.database).table(model).get(id).run(client, function (err, data) {
                self.pool.release(client);
                if (err) {return reject(err);}
                resolve(!!data);
            });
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
RethinkDB.prototype.findById = function findById(model, id, callback) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        self.pool.acquire(function (error, client) {
            if (error) {return reject(error);}
            r.db(self.database).table(model).get(id).run(client, function (err, data) {
                if (err) {
                    self.pool.release(client);
                    return reject(err);
                }
                if (data)
                    {Object.keys(data).forEach(function (key) {
                        if (self._models[model].properties[key]['type']['name'] === "Date")
                            {data[key] = fromUnix(data[key]);}
                    });}
                self.pool.release(client);
                resolve(data);
            });
        });
    });
    return handleCallback(promise, callback);
};

/**
 * Update or create a record
 * @param {String} model - Model name
 * @param {Object} data - Data to update/create
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<*>} - Promise resolving to the record ID
 */
RethinkDB.prototype.updateOrCreate = function updateOrCreate(model, data, callback) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        self.pool.acquire(function (error, client) {
            if (error) {return reject(error);}
            if (data.id === null || data.id === undefined) {
                delete data.id;
            }
            Object.keys(data).forEach(function (key) {
                if (data[key] instanceof Date) {
                    data[key] = toUnix(data[key]);
                }
                if (data[key] === undefined) {
                    data[key] = null;
                }
            });
            r.db(self.database).table(model).insert(data, {conflict: 'replace'}).run(client, function (err, m) {
                self.pool.release(client);
                err = err || m.first_error && new Error(m.first_error);
                if (err) {return reject(err);}
                resolve(m['generated_keys'] ? m['generated_keys'][0] : data.id);
            });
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
RethinkDB.prototype.destroy = function destroy(model, id, callback) {
    const self = this;

    const promise = new Promise(function(resolve, reject) {
        self.pool.acquire(function (error, client) {
            if (error) {return reject(error);}

            r.db(self.database).table(model).get(id).delete().run(client, function (error, result) {
                self.pool.release(client);
                if (error) {return reject(error);}
                resolve();
            });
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
RethinkDB.prototype.remove = function remove(model, filter, callback) {
    const self = this;

    const promise = new Promise(function(resolve, reject) {
        self.pool.acquire(function (error, client) {
            if (error) {return reject(error);}

            if (!filter) {
                filter = {};
            }

            let query = r.db(self.database).table(model);

            if (filter.where) {
                query = _processWhere(self, model, filter.where, query);
            }

            if (filter.skip) {
                query = query.skip(filter.skip);
            } else if (filter.offset) {
                query = query.skip(filter.offset);
            }
            if (filter.limit) {
                query = query.limit(filter.limit);
            }

            query.delete().run(client, function (error, cursor) {
                self.pool.release(client);
                if (error) {return reject(error);}
                resolve();
            });
        }, 0); // high-priority pooling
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
RethinkDB.prototype.all = function all(model, filter, callback) {
    const self = this;

    const promise = new Promise(function(resolve, reject) {
        self.pool.acquire(function (error, client) {
            if (error) {return reject(error);}

            if (!filter) {
                filter = {};
            }

            let query = r.db(self.database).table(model);

            if (filter.where) {
                query = _processWhere(self, model, filter.where, query);
            }

            if (filter.order) {
                let keys = filter.order;
                if (typeof keys === 'string') {
                    keys = keys.split(',');
                }
                keys.forEach(function (key) {
                    const m = key.match(/\s+(A|DE)SC$/);
                    key = key.replace(/\s+(A|DE)SC$/, '').trim();
                    if (m && m[1] === 'DE') {
                        query = query.orderBy(r.desc(key));
                    } else {
                        query = query.orderBy(r.asc(key));
                    }
                });
            } else {
                // default sort by id
                query = query.orderBy(r.asc("id"));
            }

            if (filter.skip) {
                query = query.skip(filter.skip);
            } else if (filter.offset) {
                query = query.skip(filter.offset);
            }
            if (filter.limit) {
                query = query.limit(filter.limit);
            }

            const _keys = self._models[model].properties;
            const _model = self._models[model].model;

            query.run(client, function (error, cursor) {
                if (error) {
                    self.pool.release(client);
                    return reject(error);
                }
                cursor.toArray(function (err, data) {
                    if (err) {
                        self.pool.release(client);
                        return reject(err);
                    }

                    data.forEach(function (element, index) {
                        Object.keys(element).forEach(function (key) {
                            if (!Object.prototype.hasOwnProperty.call(_keys, key))
                                {return;}
                            if (_keys[key]['type']['name'] === "Date")
                                {element[key] = fromUnix(element[key]);}
                        });
                        data[index] = element;
                    });

                    self.pool.release(client);

                    if (filter && filter.include && filter.include.length > 0) {
                        _model.include(data, filter.include, function(err, result) {
                            if (err) {return reject(err);}
                            resolve(result);
                        });
                    } else {
                        resolve(data);
                    }
                });
            });
        }, 0); // high-priority pooling
    });
    return handleCallback(promise, callback);
};

/**
 * Destroy all records
 * @param {String} model - Model name
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object>} - Promise resolving when all destroyed
 */
RethinkDB.prototype.destroyAll = function destroyAll(model, callback) {
    const self = this;

    const promise = new Promise(function(resolve, reject) {
        self.pool.acquire(function (error, client) {
            if (error) {return reject(error);}
            r.db(self.database).table(model).delete().run(client, function (error, result) {
                self.pool.release(client);
                if (error) {return reject(error);}
                resolve(result);
            });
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
RethinkDB.prototype.count = function count(model, callback, where) {
    const self = this;

    const promise = new Promise(function(resolve, reject) {
        self.pool.acquire(function (error, client) {
            if (error) {return reject(error);}
            let query = r.db(self.database).table(model);

            // given as it was written or inside a `where`
            where = utils.conditionOf(where);
            if (where && typeof where === "object") {
                query = _processWhere(self, model, where, query);
            }
            query.count().run(client, function (err, count) {
                self.pool.release(client);
                if (err) {return reject(err);}
                resolve(count);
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
 * @returns {Promise<Object>} - Promise resolving to updated data
 */
RethinkDB.prototype.updateAttributes = function updateAttrs(model, id, data, callback) {
    const self = this;

    const promise = new Promise(function(resolve, reject) {
        self.pool.acquire(function (error, client) {
            if (error) {return reject(error);}
            data.id = id;
            Object.keys(data).forEach(function (key) {
                if (data[key] instanceof Date) {
                    data[key] = toUnix(data[key]);
                }
                if (data[key] === undefined) {
                    data[key] = null;
                }
            });
            r.db(self.database)
                .table(model)
                .update(data)
                .run(client, function (err, object) {
                    self.pool.release(client);
                    if (err) {return reject(err);}
                    resolve(data);
                });
        });
    });
    return handleCallback(promise, callback);
};

/**
 * Update rows
 * @param {String} model - Model name
 * @param {Object} filter - Query filter
 * @param {Object} data - Data to update
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object>} - Promise resolving to updated data
 */
RethinkDB.prototype.update = function (model, filter, data, callback) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        self.pool.acquire(function (error, client) {
            if (error) {return reject(error);}
            r.db(self.database).table(model)
                .filter(filter)
                .update(data)
                .run(client, function (err, object) {
                    self.pool.release(client);
                    if (err) {return reject(err);}
                    resolve(data);
                });
        });
    });
    return handleCallback(promise, callback);
};

/**
 * Disconnect from database
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when disconnected
 */
RethinkDB.prototype.disconnect = function (callback) {
    const self = this;
    // the pool answers with a promise: drained, it is cleared and its
    // connections are closed
    const promise = Promise.resolve().then(function () {
        return self.pool.drain();
    }).then(function () {
        return undefined;
    });
    return handleCallback(promise, callback);
};

function _processWhere(self, model, where, promise) {
    //Transform promise (a rethinkdb query) based on the given where clause.
    //Returns the modified promise
    let i, m, keys;
    let indexed = false;
    const queryParts = [];
    const queryExtra = [];
    Object.keys(where).forEach(function (k) {
        let spec, cond = where[k];
        const allConds = [];
        if (cond && cond.constructor.name === 'Object') {
            keys = Object.keys(cond);
            for (i = 0, m = keys.length; i < m; i++) {
                allConds.push([keys[i], cond[keys[i]]]);
            }
        }
        else {
            allConds.push([false, cond]);
        }
        const hasIndex = self._models[model].properties[k].index || self._foreignKeys[model].indexOf(k) >= 0;
        for (i = 0, m = allConds.length; i < m; i++) {
            spec = allConds[i][0];
            cond = allConds[i][1];
            if (cond instanceof Date) {
                cond = toUnix(cond);
            }
            switch (spec) {
                case false:
                    if (!indexed && hasIndex) {
                        promise = promise.getAll(cond, {index: k});
                        indexed = true;
                    } else {
                        queryParts.push(r.row(k).eq(cond));
                    }
                    break;
                case 'between':
                    queryParts.push(r.row(k).ge(cond[0]).and(r.row(k).le(cond[1])));
                    break;
                case 'in':
                case 'inq':
                    var expr1 = '(function(row) { return ' + JSON.stringify(cond) + '.indexOf(row.' + k + ') >= 0 })';
                    queryExtra.push(r.js(expr1));
                    break;
                case 'nin':
                    var expr2 = '(function(row) { return ' + JSON.stringify(cond) + '.indexOf(row.' + k + ') === -1 })';
                    queryExtra.push(r.js(expr2));
                    break;
                case 'gt':
                    queryParts.push(r.row(k).gt(cond));
                    break;
                case 'gte':
                    queryParts.push(r.row(k).ge(cond));
                    break;
                case 'lt':
                    queryParts.push(r.row(k).lt(cond));
                    break;
                case 'lte':
                    queryParts.push(r.row(k).le(cond));
                    break;
                case 'ne':
                case 'neq':
                    queryParts.push(r.row(k).ne(cond));
                    break;
            }
        }
    });

    let query;
    queryParts.forEach(function (comp) {
        if (!query) {
            query = comp;
        } else {
            query = query.and(comp);
        }
    });
    if (query) {
        promise = promise.filter(query);
    }
    queryExtra.forEach(function (comp) {
        promise = promise.filter(comp);
    });

    return promise;
}
