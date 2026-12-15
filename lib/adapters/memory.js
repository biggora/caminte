/**
 * Module dependencies
 */
const utils = require('../utils');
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

exports.initialize = function initializeSchema(schema, callback) {
    schema.adapter = new Memory();
    process.nextTick(callback);
};

function Memory() {
    this.name = 'memory';
    this._models = {};
    this.cache = {};
    this.ids = {};
}

Memory.prototype.define = function defineModel(descr) {
    const m = descr.model.modelName;
    this._models[m] = descr;
    this.cache[m] = {};
    this.ids[m] = 1;
};

Memory.prototype.toDatabase = function (model, data) {
    const cleaned = {};
    Object.keys(data).forEach(function (key) {
        cleaned[key] = data[key];
    });
    return cleaned;
};

/**
 * Create a new record
 * @param {String} model - Model name
 * @param {Object} data - Data to insert
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<*>} - Promise resolving to inserted ID
 */
Memory.prototype.create = function create(model, data, callback) {
    const self = this;
    const id = data.id || this.ids[model]++;
    data.id = id;
    this.cache[model][id] = this.toDatabase(model, data);
    const promise = new Promise(function(resolve) {
        process.nextTick(function () {
            resolve(id);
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
Memory.prototype.updateOrCreate = function (model, data, callback) {
    const mem = this;
    const promise = this.exists(model, data.id).then(function(exists) {
        if (exists) {
            return mem.save(model, data);
        } else {
            return mem.create(model, data).then(function(id) {
                data.id = id;
                return data;
            });
        }
    });
    return handleCallback(promise, callback);
};

/**
 * Save/update a record
 * @param {String} model - Model name
 * @param {Object} data - Data to save
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Object>} - Promise resolving to saved data
 */
Memory.prototype.save = function save(model, data, callback) {
    const self = this;
    this.cache[model][data.id] = data;
    const promise = new Promise(function(resolve) {
        process.nextTick(function () {
            resolve(data);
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
Memory.prototype.exists = function exists(model, id, callback) {
    const self = this;
    const promise = new Promise(function(resolve) {
        process.nextTick(function () {
            resolve(Object.prototype.hasOwnProperty.call(self.cache[model], id));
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
Memory.prototype.findById = function findById(model, id, callback) {
    const self = this;
    const promise = new Promise(function(resolve) {
        process.nextTick(function () {
            resolve(self.cache[model][id]);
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
Memory.prototype.destroy = function destroy(model, id, callback) {
    const self = this;
    delete this.cache[model][id];
    const promise = new Promise(function(resolve) {
        process.nextTick(function() {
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
Memory.prototype.remove = function remove(model, filter, callback) {
    const self = this;
    const promise = self.all(model, filter).then(function(nodes) {
        nodes.forEach(function (node) {
            delete self.cache[model][node.id];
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
Memory.prototype.all = function all(model, filter, callback) {
    const self = this;
    if ('function' === typeof filter) {
        callback = filter;
        filter = {};
    }
    if (!filter) {
        filter = {};
    }
    let nodes = Object.keys(this.cache[model]).map(function (key) {
        return self.cache[model][key];
    });

    if (filter) {
        // do we need some filtration? Every condition has to hold, the way the
        // SQL adapters state it
        if (filter.where) {
            nodes = nodes ? nodes.filter(function (node) {
                return helpers.matches(node, filter.where, self._models[model].properties);
            }) : nodes;
        }

        // do we need some sorting?
        if (filter.order) {
            const props = this._models[model].properties;
            let orders = filter.order;
            if (typeof filter.order === "string") {
                orders = [filter.order];
            }
            orders.forEach(function (key, i) {
                let reverse = 1;
                const m = key.match(/\s+(A|DE)SC$/i);
                if (m) {
                    key = key.replace(/\s+(A|DE)SC/i, '');
                    if (m[1] === 'DE')
                        {reverse = -1;}
                }
                orders[i] = {"key": key, "reverse": reverse};
            });
            nodes = nodes.sort(sorting.bind(orders));
        }

        // the same window of rows the SQL adapters return
        if (filter.limit) {
            const offset = parseInt(filter.offset || filter.skip || 0, 10) || 0;
            nodes = nodes.slice(offset, offset + parseInt(filter.limit, 10));
        }

        // only the columns asked for
        if (filter.fields) {
            const names = Array.isArray(filter.fields) ? filter.fields :
                String(filter.fields).split(',').map(function (name) {
                    return name.trim();
                }).filter(Boolean);
            nodes = nodes.map(function (node) {
                const picked = {};
                names.forEach(function (name) {
                    if (Object.prototype.hasOwnProperty.call(node, name)) {
                        picked[name] = node[name];
                    }
                });
                return picked;
            });
        }
    }

    function sorting(a, b) {
        for (let i = 0, l = this.length; i < l; i++) {
            if (a[this[i].key] > b[this[i].key]) {
                return 1 * this[i].reverse;
            } else if (a[this[i].key] < b[this[i].key]) {
                return -1 * this[i].reverse;
            }
        }
        return 0;
    }

    const promise = new Promise(function(resolve) {
        process.nextTick(function () {
            resolve(nodes);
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
Memory.prototype.destroyAll = function destroyAll(model, callback) {
    const self = this;
    Object.keys(this.cache[model]).forEach(function (id) {
        delete self.cache[model][id];
    });
    this.cache[model] = {};
    const promise = new Promise(function(resolve) {
        process.nextTick(function() {
            resolve();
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
Memory.prototype.count = function count(model, callback, where) {
    // counted with the same conditions `all` filters by, given as they were
    // written or inside a `where`
    const promise = this.all(model, { where: utils.conditionOf(where) || {} }).then(function (nodes) {
        return nodes.length;
    });
    return handleCallback(promise, callback);
};

/**
 * Update records matching filter
 * @param {String} model - Model name
 * @param {Object} filter - Query filter
 * @param {Object} data - Data to update
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<number>} - Promise resolving to updated record count
 */
Memory.prototype.update = function update(model, filter, data, callback) {
    const self = this;
    if ('function' === typeof filter) {
        return handleCallback(Promise.reject(new Error('Get parameters undefined')), filter);
    }
    if ('function' === typeof data) {
        return handleCallback(Promise.reject(new Error('Set parameters undefined')), data);
    }
    const where = utils.conditionOf(filter);
    const promise = self.all(model, where ? { where: where } : {}).then(function(nodes) {
        let count = 0;
        nodes.forEach(function (node) {
            if (Object.prototype.hasOwnProperty.call(self.cache[model], node.id)) {
                self.cache[model][node.id] = helpers.merge(self.cache[model][node.id], data);
                count++;
            }
        });
        return count;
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
Memory.prototype.updateAttributes = function updateAttributes(model, id, data, callback) {
    data.id = id;
    const base = this.cache[model][id];
    return this.save(model, helpers.merge(base, data), callback);
};