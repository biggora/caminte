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
    schema.adapter = new WebService();
    process.nextTick(callback);
};

function WebService() {
    this.name = 'http';
    this._models = {};
    this.cache = {};
    this.ids = {};
}

WebService.prototype.define = function defineModel(descr) {
    const m = descr.model.modelName;
    this._models[m] = descr;
};

WebService.prototype.getResourceUrl = function getResourceUrl(model) {
    const url = this._models[model].settings.restPath;
    if (!url) {throw new Error('Resource url (restPath) for ' + model + ' is not defined');}
    return url;
};

WebService.prototype.getBlankReq = function () {
    if (!this.csrfToken) {
        this.csrfToken = $('meta[name=csrf-token]').attr('content');
        this.csrfParam = $('meta[name=csrf-param]').attr('content');
    }
    const req = {};
    req[this.csrfParam] = this.csrfToken;
    return req;
};

/**
 * Create a new record
 * @param {String} model - Model name
 * @param {Object} data - Data to insert
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<*>} - Promise resolving to inserted ID
 */
WebService.prototype.create = function create(model, data, callback) {
    const self = this;
    const req = this.getBlankReq();
    req[model] = data;
    const promise = new Promise(function(resolve, reject) {
        $.post(self.getResourceUrl(model) + '.json', req, function (res) {
            if (res.code === 200) {
                resolve(res.data.id);
            } else {
                reject(res.error);
            }
        }, 'json');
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
WebService.prototype.updateOrCreate = function (model, data, callback) {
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
WebService.prototype.save = function save(model, data, callback) {
    const self = this;
    const req = this.getBlankReq();
    req._method = 'PUT';
    req[model] = data;
    const promise = new Promise(function(resolve, reject) {
        $.post(self.getResourceUrl(model) + '/' + data.id + '.json', req, function (res) {
            if (res.code === 200) {
                resolve(res.data);
            } else {
                reject(res.error);
            }
        }, 'json');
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
WebService.prototype.exists = function exists(model, id, callback) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        $.getJSON(self.getResourceUrl(model) + '/' + id + '.json', function (res) {
            if (res.code === 200) {
                resolve(true);
            } else if (res.code === 404) {
                resolve(false);
            } else {
                reject(res.error);
            }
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
WebService.prototype.findById = function findById(model, id, callback) {
    const self = this;
    const promise = new Promise(function(resolve, reject) {
        $.getJSON(self.getResourceUrl(model) + '/' + id + '.json', function (res) {
            if (res.code === 200) {
                resolve(res.data);
            } else {
                reject(res.error);
            }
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
WebService.prototype.destroy = function destroy(model, id, callback) {
    const self = this;
    if (this.cache[model]) {
        delete this.cache[model][id];
    }
    const promise = Promise.resolve();
    return handleCallback(promise, callback);
};

/**
 * Find all records matching filter
 * @param {String} model - Model name
 * @param {Object} [filter] - Query filter
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<Array>} - Promise resolving to array of records
 */
WebService.prototype.all = function all(model, filter, callback) {
    const self = this;
    if ('function' === typeof filter) {
        callback = filter;
        filter = {};
    }
    const promise = new Promise(function(resolve, reject) {
        $.getJSON(self.getResourceUrl(model) + '.json?query=' + JSON.stringify(filter || {}), function (res) {
            if (res.code === 200) {
                resolve(res.data);
            } else {
                reject(res.error);
            }
        });
    });
    return handleCallback(promise, callback);
};

/**
 * Destroy all records
 * @param {String} model - Model name
 * @param {Function} [callback] - Optional callback
 * @returns {Promise<void>} - Promise rejecting with not supported error
 */
WebService.prototype.destroyAll = function destroyAll(model, callback) {
    const promise = Promise.reject(new Error('Not supported'));
    return handleCallback(promise, callback);
};

/**
 * Count records matching condition
 * @param {String} model - Model name
 * @param {Function} [callback] - Optional callback
 * @param {Object} [where] - Query filter
 * @returns {Promise<number>} - Promise rejecting with not supported error
 */
WebService.prototype.count = function count(model, callback, where) {
    const promise = Promise.reject(new Error('Not supported'));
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
WebService.prototype.updateAttributes = function (model, id, data, callback) {
    data.id = id;
    return this.save(model, data, callback);
};

