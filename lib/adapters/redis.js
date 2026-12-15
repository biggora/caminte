/**
 * Module dependencies
 */
const utils = require('../utils');
const safeRequire = utils.safeRequire;
const redis = safeRequire('redis');
const helpers = utils.helpers;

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
 * Convert flat array ['f1','v1','f2','v2'] from HGETALL RESP response to object {f1:'v1',f2:'v2'}.
 * Returns null for empty/null arrays.
 */
function arrayToObject(arr) {
    if (!arr || (Array.isArray(arr) && arr.length === 0)) {
        return null;
    }
    if (typeof arr === 'object' && !Array.isArray(arr)) {
        // Already an object (some versions return object directly)
        return Object.keys(arr).length === 0 ? null : arr;
    }
    const obj = {};
    for (let i = 0; i < arr.length; i += 2) {
        obj[arr[i]] = arr[i + 1];
    }
    return Object.keys(obj).length === 0 ? null : obj;
}

/**
 * Flatten and stringify arguments for sendCommand.
 * Handles: strings, numbers, arrays, and objects (for HMSET-style {field: value} pairs).
 */
function flattenArgs(args) {
    const result = [];
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (arg === null || arg === undefined) {
            continue;
        }
        if (Array.isArray(arg)) {
            const nested = flattenArgs(arg);
            for (let j = 0; j < nested.length; j++) {
                result.push(nested[j]);
            }
        } else if (typeof arg === 'object' && !(arg instanceof Buffer)) {
            // Object: flatten to key, value, key, value pairs (for HMSET)
            const keys = Object.keys(arg);
            for (let k = 0; k < keys.length; k++) {
                result.push(String(keys[k]));
                result.push(String(arg[keys[k]]));
            }
        } else {
            result.push(String(arg));
        }
    }
    return result;
}

exports.initialize = function initializeSchema(schema, callback) {
    if (!redis) {
        return;
    }

    let clientOptions = {};
    const database = Object.prototype.hasOwnProperty.call(schema.settings, 'database') && schema.settings.database;

    if (schema.settings.socket) {
        clientOptions.socket = {
            path: schema.settings.socket,
            ...(schema.settings.options || {})
        };
    } else if (schema.settings.url) {
        const redisUrl = new URL(schema.settings.url);
        const redisAuth = (redisUrl.username + ':' + redisUrl.password).split(':');
        schema.settings.host = redisUrl.hostname;
        schema.settings.port = redisUrl.port;
        if (redisAuth.length === 2) {
            schema.settings.db = redisAuth[0];
            schema.settings.password = redisAuth[1];
        }
        clientOptions.url = schema.settings.url;
    }

    if (!clientOptions.socket && !clientOptions.url) {
        clientOptions.socket = {
            host: schema.settings.host || 'localhost',
            port: schema.settings.port || 6379
        };
        if (schema.settings.password) {
            clientOptions.password = schema.settings.password;
        }
        if (typeof database === 'number') {
            clientOptions.database = database;
        }
        clientOptions = {...clientOptions, ...(schema.settings.options || {})};
    }

    // Redis v4: createClient takes an options object
    const client = redis.createClient(clientOptions);

    let callbackCalled = false;

    // Handle connection errors
    client.on('error', function (err) {
        if (!callbackCalled) {
            callbackCalled = true;
            return callback && callback(err);
        }
        utils.security.safeErrorLog(err, 'Redis', false);
    });

    // Redis v4: connect() returns a Promise
    client.connect().then(function () {
        if (!callbackCalled) {
            callbackCalled = true;
            callback && callback();
        }
    }).catch(function (err) {
        if (!callbackCalled) {
            callbackCalled = true;
            utils.security.safeErrorLog(err, 'Redis', false);
            callback && callback(err);
        }
    });

    schema.client = client;
    const clientWrapper = new Client(schema.client);
    schema.adapter = new BridgeToRedis(schema.settings, clientWrapper);
    clientWrapper._adapter = schema.adapter;
};

function Client(client) {
    this._client = client;
}

// Hardcoded command list for Redis v4 (commandTransformers doesn't exist)
const commands = [
    'get', 'set', 'hset', 'hget', 'hgetall', 'hmset',
    'incr', 'decr', 'sadd', 'srem', 'smembers',
    'del', 'exists', 'keys', 'expire', 'ttl',
    'sort', 'select', 'scard', 'sinterstore', 'sunionstore'
];

/**
 * Run one command of the list above. The arguments come as an array or as the
 * value itself, and a command of two arguments, such as `expire(key, ttl)`,
 * may get its second one in place of the callback. Without a callback the
 * command answers with a promise.
 */
commands.forEach(function (cmd) {
    Client.prototype[cmd] = function (args, callback) {
        const c = this._client;
        if (callback !== undefined && callback !== null && typeof callback !== 'function') {
            args = (Array.isArray(args) ? args : [args]).concat([callback]);
            callback = null;
        }
        if (!Array.isArray(args)) {
            args = args === undefined || args === null ? [] : [args];
        }

        const cmdUpper = cmd.toUpperCase();
        const flatArgs = flattenArgs(args);

        const promise = c.sendCommand([cmdUpper].concat(flatArgs)).then(function (reply) {
            // HGETALL returns flat array in RESP — convert to object
            if (cmd === 'hgetall') {
                reply = arrayToObject(reply);
            }
            return reply;
        });
        return handleCallback(promise, callback);
    };
});

Client.prototype.multi = function (commands, callback) {
    if (commands.length === 0) {
        return handleCallback(Promise.resolve([]), callback);
    }
    if (commands.length === 1) {
        return this[commands[0].shift().toLowerCase()].call(
            this,
            commands[0],
            callback && function (e, r) {
                callback(e, [r]);
            });
    }
    // Track which indices are HGETALL for post-processing
    const hgetallIndices = [];
    const multi = this._client.multi();
    commands.forEach(function (cmd, idx) {
        const commandName = cmd[0].toUpperCase();
        const args = flattenArgs(cmd.slice(1));
        if (commandName === 'HGETALL') {
            hgetallIndices.push(idx);
        }
        multi.addCommand([commandName].concat(args));
    });

    // Note: This is Redis multi().execAsPipeline(), not child_process
    const promise = multi.execAsPipeline().then(function (replies) {
        // Post-process HGETALL replies
        hgetallIndices.forEach(function (idx) {
            if (replies[idx] !== undefined) {
                replies[idx] = arrayToObject(replies[idx]);
            }
        });
        return replies;
    });
    return handleCallback(promise, callback);
};

Client.prototype.transaction = function () {
    return new Transaction(this);
};

function Transaction(client) {
    this._client = client;
    this._handlers = [];
    this._schedule = [];
}

Transaction.prototype.run = function (cb) {
    const t = this;
    switch (this._schedule.length) {
        case 0:
            return handleCallback(Promise.resolve([]), cb);
        case 1:
            return this._client[this._schedule[0].shift()].call(
                this._client,
                this._schedule[0],
                this._handlers[0] || cb);
        default:
            // Track HGETALL indices for post-processing
            var hgetallIndices = [];
            var multi = this._client._client.multi();
            this._schedule.forEach(function (cmd, idx) {
                const commandName = cmd[0].toUpperCase();
                const args = flattenArgs(cmd.slice(1));
                if (commandName === 'HGETALL') {
                    hgetallIndices.push(idx);
                }
                multi.addCommand([commandName].concat(args));
            });
            var promise = multi.execAsPipeline().then(function (replies) {
                // Post-process HGETALL replies
                hgetallIndices.forEach(function (idx) {
                    if (replies[idx] !== undefined) {
                        replies[idx] = arrayToObject(replies[idx]);
                    }
                });
                replies.forEach(function (r, i) {
                    if (t._handlers[i]) {
                        t._handlers[i](null, r);
                    }
                });
                return replies;
            });
            return handleCallback(promise, cb);
    }
};

commands.forEach(function (k) {
    Transaction.prototype[k] = function (args, cb) {
        args = Array.isArray(args) ? args : (args === undefined || args === null ? [] : [args]);
        args.unshift(k);
        this._schedule.push(args);
        this._handlers.push(cb || false);
    };
});

function BridgeToRedis(s, client) {
    this.name = 'redis';
    this._models = {};
    this.client = client;
    this.indexes = {};
    this.settings = s;
}

BridgeToRedis.prototype.define = function (descr) {
    const self = this;
    const m = descr.model.modelName;
    self._models[m] = descr;
    self.indexes[m] = {
        id: Number
    };
    Object.keys(descr.properties).forEach(function (prop) {
        if (descr.properties[prop].index) {
            self.indexes[m][prop] = descr.properties[prop].type;
        } else if (prop === 'id') {
            self.indexes[m][prop] = descr.properties[prop].type;
        }
    }.bind(this));
};

BridgeToRedis.prototype.defineForeignKey = function (model, key, cb) {
    this.indexes[model][key] = Number;
    cb(null, Number);
};

BridgeToRedis.prototype.forDatabase = function (model, data) {
    const p = this._models[model].properties;
    for (const i in data) {
        if (!p[i]) {
            continue;
        }
        if (typeof data[i] === 'undefined' || data[i] === null) {
            if (p[i].default || p[i].default === 0) {
                if (typeof p[i].default === 'function') {
                    data[i] = p[i].default();
                } else {
                    data[i] = p[i].default;
                }
            } else {
                data[i] = "";
                continue;
            }
        }

        switch ((p[i].type.name || '').toString().toLowerCase()) {
            case "date":
                if (data[i].getTime) {
                    data[i] = data[i].getTime().toString();
                } else if (parseInt(data[i]) > 0) {
                    data[i] = data[i].toString();
                } else {
                    data[i] = '0';
                }
                break;
            case "number":
                data[i] = data[i].toString();
                break;
            case "boolean":
                data[i] = data[i] ? "1" : "0";
                break;
            case "json":
                if (typeof data[i] === 'object') {
                    data[i] = JSON.stringify(data[i]);
                }
                break;
            default:
                data[i] = data[i].toString();
        }

    }
    return data;
};

BridgeToRedis.prototype.fromDatabase = function (model, data) {
    let p = this._models[model].properties, d;
    for (const i in data) {
        if (!p[i]) {
            continue;
        }
        const type = (p[i].type.name || '').toString().toLowerCase();
        if (typeof data[i] === 'undefined' || data[i] === null) {
            if (p[i].default || p[i].default === 0) {
                if (typeof p[i].default === 'function') {
                    data[i] = p[i].default();
                } else {
                    data[i] = p[i].default;
                }
            } else {
                data[i] = "";
                continue;
            }
        }

        switch (type) {
            case "json":
                try {
                    if (typeof data[i] === 'string') {
                        data[i] = JSON.parse(data[i]);
                    }
                } catch {
                    // a text that is not a JSON document is given as it is
                }
                break;
            case "date":
                d = new Date(data[i]);
                d.setTime(data[i]);
                data[i] = d;
                break;
            case "number":
                data[i] = Number(data[i]);
                break;
            case "boolean":
                data[i] = data[i] === "1";
                break;

        }
    }
    return data;
};

/**
 * Save/update a record
 * @param {String} model - Model name
 * @param {Object} data - Data to save
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object>} - Promise resolving to saved data
 */
BridgeToRedis.prototype.save = function (model, data, callback) {
    const self = this;
    data = self.forDatabase(model, data);
    deleteNulls(data);

    const promise = new Promise(function(resolve, reject) {
        self.client.hgetall(model + ':' + data.id, function (err, prevData) {
            if (err) {
                return reject(err);
            }
            self.client.hmset([model + ':' + data.id, self.forDatabase(model, data)], function (err) {
                if (err) {
                    return reject(err);
                }
                if (prevData) {
                    Object.keys(prevData).forEach(function (k) {
                        if (Object.prototype.hasOwnProperty.call(data, k)) {
                            return;
                        }
                        data[k] = prevData[k];
                    });
                }
                self.updateIndexes(model, data.id, data, function(err, result) {
                    if (err) {reject(err);}
                    else {resolve(result);}
                }, self.forDatabase(model, prevData));
            });
        });
    });

    return handleCallback(promise, callback);
};

BridgeToRedis.prototype.updateIndexes = function (model, id, data, callback, prevData) {
    const p = this._models[model].properties;
    const i = this.indexes[model];
    const schedule = [];
    if (!callback.removed) {
        schedule.push(['SADD', 's:' + model, id]);
    }
    Object.keys(i).forEach(function (key) {
        if (Object.prototype.hasOwnProperty.call(data, key)) {
            const val = data[key];
            schedule.push([
                'SADD',
                'i:' + model + ':' + key + ':' + val,
                id
            ]);
        }
        if (prevData && prevData[key] !== data[key]) {
            schedule.push([
                'SREM',
                'i:' + model + ':' + key + ':' + prevData[key],
                id
            ]);
        }
    });

    if (schedule.length) {
        this.client.multi(schedule, function (err) {
            callback(err, data);
        });
    } else {
        callback(null);
    }
};

/**
 * Create a new record
 * @param {String} model - Model name
 * @param {Object} data - Data to insert
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<number>} - Promise resolving to inserted ID
 */
BridgeToRedis.prototype.create = function (model, data, callback) {
    const self = this;

    function create(id, autoGenerated) {
        data.id = id.toString();
        return self.save(model, data).then(function() {
            // push the id to the list of user ids for sorting
            // fire-and-forget but catch to avoid unhandled rejection
            self.client.sadd(['s:' + model, data.id], function () {});
            const idProp = self._models[model] && self._models[model].properties && self._models[model].properties.id;
            const isStringId = idProp && idProp.type && String(idProp.type.name).toLowerCase() === 'string';
            if (!autoGenerated && (isStringId || isNaN(Number(id)) || String(parseInt(id, 10)) !== String(id))) {
                return data.id;
            }
            return parseInt(id, 10);
        });
    }

    let promise;
    if (data.id) {
        promise = create(data.id, false);
    } else {
        promise = new Promise(function(resolve, reject) {
            self.client.incr('id:' + model, function (err, id) {
                if (err) {return reject(err);}
                create(id, true).then(resolve).catch(reject);
            });
        });
    }

    return handleCallback(promise, callback);
};

/**
 * Update rows
 * @param {String} model - Model name
 * @param {Object} filter - Query filter
 * @param {Object} data - Data to update
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<number>} - Promise resolving to affected count
 */
BridgeToRedis.prototype.update = function (model, filter, data, callback) {
    const self = this;

    if ('function' === typeof filter) {
        const errFilter = new Error("Get parameters undefined");
        return handleCallback(Promise.reject(errFilter), filter);
    }
    if (!filter) {
        filter = {};
    }
    if (!filter.where) {
        filter = {where: filter};
    }

    const promise = self.all(model, filter).then(function(found) {
        if (!found || !found.length) {
            return 0;
        }
        const savePromises = found.map(function(doc) {
            doc = helpers.merge(doc, data);
            return self.save(model, doc);
        });
        return Promise.all(savePromises).then(function() {
            return found.length;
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
BridgeToRedis.prototype.exists = function (model, id, callback) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        self.client.exists(model + ':' + id, function (err, exists) {
            if (err) {reject(err);}
            else {resolve(exists ? true : false);}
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
BridgeToRedis.prototype.findById = function findById(model, id, callback) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        self.client.hgetall(model + ':' + id, function (err, data) {
            if (err) {return reject(err);}
            if (data && Object.keys(data).length > 0) {
                data.id = id;
            } else {
                data = null;
            }
            data = self.fromDatabase(model, data);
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
BridgeToRedis.prototype.destroy = function destroy(model, id, callback) {
    const br = this;
    const promise = new Promise(function(resolve, reject) {
        const trans = br.client.transaction();
        br.client.hgetall(model + ':' + id, function (err, data) {
            if (err) {
                return reject(err);
            }
            trans.srem(['s:' + model, id]);
            trans.del(model + ':' + id);
            trans.run(function (err) {
                if (err) {
                    return reject(err);
                }
                const indexCallback = function(err) {
                    if (err) {reject(err);}
                    else {resolve();}
                };
                indexCallback.removed = true;
                br.updateIndexes(model, id, {}, indexCallback, data);
            });
        });
    });
    return handleCallback(promise, callback);
};

BridgeToRedis.prototype.possibleIndexes = function (model, filter, callback) {

    if (!filter || Object.keys(filter.where || {}).length === 0) {
        // no index needed
        callback([[], [], [], true]);
        return false;
    }

    const self = this;
    const dest = 'where:' + (Date.now() * Math.random());
    const props = self._models[model].properties;
    const compIndex = {};
    const foundIndex = [];
    const noIndex = [];

    Object.keys(filter.where).forEach(function (key) {
        const i = self.indexes[model][key];

        if (i && typeof i !== 'undefined') {
            let val = filter.where[key];
            if (val && typeof val === 'object' && !val.getTime) {
                const cin = 'i:' + model + ':' + key + ':';
                if (!compIndex[key]) {
                    compIndex[key] = {
                        conds: []
                    };
                }
                if (i.name === 'Date') {
                    Object.keys(val).forEach(function (cndkey) {
                        val[cndkey] = val[cndkey] && val[cndkey].getTime ? val[cndkey].getTime() : 0;
                    });
                }
                compIndex[key].rkey = cin + '*';
                compIndex[key].fkey = cin;
                compIndex[key].type = props[key].type.name;
                compIndex[key].conds.push(val);
            } else {
                if (i.name === 'Date') {
                    val = val && val.getTime ? val.getTime() : 0;
                }
                foundIndex.push('i:' + model + ':' + key + ':' + val);
            }
        } else {
            noIndex.push(key);
        }
    }.bind(this));

    const compKeys = Object.keys(compIndex || {});
    if (compKeys.length > 0) {
        // Use sendCommand for KEYS via multi + addCommand (promise-based)
        const multi = self.client._client.multi();
        compKeys.forEach(function (ik) {
            multi.addCommand(['KEYS', compIndex[ik].rkey]);
        });
        // Note: This is Redis multi pipeline, not child_process
        multi.execAsPipeline().then(function (mkeys) {
            const numericTypes = ['number', 'integer', 'int', 'float', 'real', 'double', 'date'];
            const perPropKeys = [];
            let emptyMatch = false;

            compKeys.forEach(function (ic, idx) {
                if (emptyMatch) {
                    return;
                }
                const keys = mkeys && mkeys[idx] ? mkeys[idx] : [];
                const kregex = new RegExp('^' + compIndex[ic].fkey + '(.*)');
                const typeLower = (compIndex[ic].type || '').toString().toLowerCase();
                const isNumeric = numericTypes.indexOf(typeLower) !== -1;
                const isBoolean = typeLower === 'boolean';
                const isString = typeLower === 'string';
                let cond = compIndex[ic].conds[0];
                if (isString && cond && typeof cond === 'object') {
                    // Coerce scalar operands in in/inq/nin to strings so { in: [1198] }
                    // behaves consistently with direct equality on String-indexed fields
                    const normalized = {};
                    Object.keys(cond).forEach(function (op) {
                        if ((op === 'in' || op === 'inq' || op === 'nin') && Array.isArray(cond[op])) {
                            normalized[op] = cond[op].map(function (v) {
                                return v === null || v === undefined ? v : String(v);
                            });
                        } else {
                            normalized[op] = cond[op];
                        }
                    });
                    cond = normalized;
                }

                const matched = [];
                keys.forEach(function (key) {
                    const match = kregex.exec(key);
                    if (match) {
                        let fkval = match[1];
                        if (isNumeric) {
                            const num = Number(fkval);
                            if (!isNaN(num)) {
                                fkval = num;
                            }
                        } else if (isBoolean) {
                            fkval = fkval === 'true' || fkval === '1';
                        }
                        if (helpers.parseCond(fkval, cond)) {
                            matched.push(key);
                        }
                    }
                });

                if (matched.length === 0) {
                    emptyMatch = true;
                } else {
                    perPropKeys.push(matched);
                }
            });

            if (emptyMatch) {
                // At least one ANDed condition matched zero keys -> empty result set
                callback([[], noIndex, []]);
                return;
            }

            const unionMulti = self.client._client.multi();
            const tempDests = [];
            perPropKeys.forEach(function (matched, idx) {
                const tempDest = perPropKeys.length === 1 ? dest : dest + ':' + idx;
                tempDests.push(tempDest);
                unionMulti.addCommand(['SUNIONSTORE', tempDest].concat(matched));
            });

            unionMulti.execAsPipeline().then(function (replies) {
                let anyEmpty = false;
                tempDests.forEach(function (tempDest, idx) {
                    if (replies && replies[idx] > 0) {
                        foundIndex.push(tempDest);
                    } else {
                        anyEmpty = true;
                    }
                });
                if (anyEmpty) {
                    callback([[], noIndex, tempDests]);
                } else {
                    callback([foundIndex, noIndex, tempDests]);
                }
            }).catch(function () {
                callback([[], noIndex, tempDests]);
            });
        }).catch(function (err) {
            utils.security.safeErrorLog(err, 'Redis', false);
            callback([[], noIndex, [dest]]);
        });
    } else {
        callback([foundIndex, noIndex, [dest]]);
    }
};

/**
 * Find all records matching filter
 * @param {String} model - Model name
 * @param {Object} [filter] - Query filter
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Array>} - Promise resolving to array of records
 */
BridgeToRedis.prototype.all = BridgeToRedis.prototype.find = function all(model, filter, callback) {
    if ('function' === typeof filter) {
        callback = filter;
        filter = {};
    }
    if (!filter) {
        filter = {};
    }

    const self = this;
    let dest = 'temp:' + (Date.now() * Math.random());

    if (!filter) {
        filter = {order: 'id'};
    }

    // WHERE
    if (!filter.where || Object.keys(filter.where).length === 0) {
        dest = 's:' + model;
        filter.where = {};
    }

    const promise = new Promise(function(resolve, reject) {
        self.possibleIndexes(model, filter, function (pi) {
            const client = self.client;
            const sortCmd = [];
            const props = self._models[model].properties;
            let allNumeric = true;
            const trans = self.client.transaction();
            const indexes = pi[0];
            const noIndexes = pi[1];

            if (noIndexes.length) {
                return reject(new Error(model + ': no indexes found for ' +
                    noIndexes.join(', ') +
                    ' impossible to sort and filter using redis adapter'));
            }

            // indexes needed
            if (pi.length < 4) {
                if (indexes && indexes.length > 0) {
                    indexes.unshift(dest);
                    trans.sinterstore(indexes);
                } else {
                    return resolve([]);
                }
            }
            // only counting?
            if (filter.getCount) {
                trans.scard(dest, function(err, count) {
                    if (err) {reject(err);}
                    else {resolve(count);}
                });
                return trans.run();
            }

            // ORDER
            let reverse = false;
            if (!filter.order) {
                filter.order = 'id';
            }
            let orders = filter.order;
            if (typeof filter.order === "string") {
                orders = [filter.order];
            }

            orders.forEach(function (key) {
                const m = key.match(/\s+(A|DE)SC$/i);
                if (m) {
                    key = key.replace(/\s+(A|DE)SC/i, '');
                    if (m[1] === 'DE')
                        {reverse = true;}
                }
                if (props[key].type.name !== 'Number' && props[key].type.name !== 'Date') {
                    allNumeric = false;
                }
                sortCmd.push("BY", model + ":*->" + key);
            });

            // LIMIT
            if (filter.limit) {
                const offset = (filter.offset || filter.skip || 0), limit = filter.limit;
                sortCmd.push("LIMIT", offset, limit);
            }

            if (!allNumeric) {
                sortCmd.push('ALPHA');
            }

            if (reverse) {
                sortCmd.push('DESC');
            }

            sortCmd.unshift(dest);
            sortCmd.push("GET", "#");

            trans.sort(sortCmd, function (err, ids) {
                if (err) {
                    return reject(err);
                }
                const sortedKeys = ids.map(function (i) {
                    return model + ":" + i;
                });
                handleKeys(err, sortedKeys);
            });

            if (dest.match(/^temp/)) {
                trans.del(dest);
            }

            if (indexes && indexes.length > 0) {
                indexes.forEach(function (idx) {
                    if (idx.match(/^where/)) {
                        trans.del(idx);
                    }
                });
            }

            function handleKeys(err, keys) {
                if (err) {
                    utils.security.safeErrorLog(err, 'Redis', false);
                }
                const query = keys.map(function (key) {
                    return ['hgetall', key];
                });
                client.multi(query, function (err, replies) {
                    if (err) {return reject(err);}
                    resolve((replies || []).map(function (r) {
                        return self.fromDatabase(model, r);
                    }));
                });
            }

            return trans.run(function(err) {
                if (err) {reject(err);}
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
BridgeToRedis.prototype.remove = function remove(model, filter, callback) {
    const self = this;
    const dest = 'temp:' + (Date.now() * Math.random());

    const promise = new Promise(function(resolve, reject) {
        self.possibleIndexes(model, filter, function (pi) {
            const indexes = pi[0];
            const noIndexes = pi[1];

            if (noIndexes.length) {
                return reject(new Error(model + ': no indexes found for ' +
                    noIndexes.join(', ') +
                    ' impossible to sort and filter using redis adapter'));
            }

            if (!indexes || indexes.length === 0) {
                return resolve();
            }

            // Build multi commands using addCommand (promise-based)
            const multi = self.client._client.multi();
            let smembersIdx = -1;

            if (indexes.length === 1) {
                // SUNIONSTORE dest index — build args inline (don't mutate indexes)
                multi.addCommand(['SUNIONSTORE', dest, indexes[0]]);
                multi.addCommand(['SMEMBERS', dest]);
                smembersIdx = 1;
            } else {
                // SINTERSTORE dest idx1 idx2 ... — build args inline
                multi.addCommand(['SINTERSTORE', dest].concat(indexes));
                multi.addCommand(['SMEMBERS', dest]);
                smembersIdx = 1;
            }

            if (dest.match(/^temp/)) {
                multi.addCommand(['DEL', dest]);
            }
            if (indexes && indexes.length > 0) {
                indexes.forEach(function (idx) {
                    if (idx.match(/^where/)) {
                        multi.addCommand(['DEL', idx]);
                    }
                });
            }

            // Note: This is Redis multi pipeline, not child_process
            multi.execAsPipeline().then(function (result) {
                const found = (smembersIdx >= 0 && result[smembersIdx]) || [];
                const query = found.map(function (key) {
                    return ['hgetall', (model + ':' + key)];
                });

                if (found && found.length > 0) {
                    self.client.multi(query, function (err, replies) {
                        if (err) {return reject(err);}
                        const schedule = [];
                        if (replies && replies.length > 0) {
                            replies.forEach(function (reply) {
                                if (reply) {
                                    schedule.push(['DEL', model + ':' + reply.id]);
                                    schedule.push(['SREM', 's:' + model, reply.id]);
                                    Object.keys(reply).forEach(function (replyKey) {
                                        schedule.push(['SREM', 'i:' + model + ':' + replyKey + ':' + reply[replyKey], reply.id]);
                                    });
                                }
                            });
                            self.client.multi(schedule, function(err) {
                                if (err) {reject(err);}
                                else {resolve();}
                            });
                        } else {
                            resolve();
                        }
                    });
                } else {
                    resolve();
                }
            }).catch(function (err) {
                utils.security.safeErrorLog(err, 'Redis', false);
                reject(err);
            });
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
BridgeToRedis.prototype.destroyAll = function destroyAll(model, callback) {
    const br = this;
    const promise = new Promise(function(resolve, reject) {
        br.client.multi([
            ['KEYS', model + ':*'],
            ['KEYS', '*:' + model + ':*']
        ], function (err, k) {
            if (err) {return reject(err);}
            br.client.del(k[0].concat(k[1]).concat('s:' + model), function(err) {
                if (err) {reject(err);}
                else {resolve();}
            });
        });
    });
    return handleCallback(promise, callback);
};

/**
 * Count records matching condition
 * @param {String} model - Model name
 * @param {Function} [callback] - Optional callback
 * @param {Object} [where] - Query conditions
 * @returns {Promise<number>} - Promise resolving to count
 */
BridgeToRedis.prototype.count = function count(model, callback, where) {
    const self = this;
    let promise;
    // given as it was written or inside a `where`
    where = utils.conditionOf(where);
    if (where && Object.keys(where).length) {
        // `all` answers with the count, or with no rows when nothing matches
        promise = self.all(model, {where: where, getCount: true}).then(function (found) {
            return Array.isArray(found) ? found.length : (found || 0);
        });
    } else {
        promise = new Promise(function(resolve, reject) {
            self.client.scard('s:' + model, function(err, count) {
                if (err) {reject(err);}
                else {resolve(count);}
            });
        });
    }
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
BridgeToRedis.prototype.updateAttributes = function updateAttrs(model, id, data, callback) {
    const self = this;
    data.id = id;
    const promise = self.findById(model, id).then(function(prevData) {
        return self.save(model, data, null, prevData);
    });
    return handleCallback(promise, callback);
};

function deleteNulls(data) {
    Object.keys(data).forEach(function (key) {
        if (data[key] === null)
            {delete data[key];}
    });
}

/**
 * Disconnect from database
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise resolving when disconnected
 */
BridgeToRedis.prototype.disconnect = function disconnect(callback) {
    const self = this;
    const promise = self.client._client.quit().catch(function () {
        // Ignore quit errors (e.g. already disconnected)
    });
    return handleCallback(promise, callback);
};

exports.BridgeToRedis = BridgeToRedis;
