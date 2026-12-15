/*
 * Copyright 2013 Aelxey Gordeyev <aleksej@gordejev.lv>.
 */

/**
 * Module dependencies.
 */
const utils = require('./utils');
const { helpers } = utils;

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
 * Execute a model action for this query.
 *
 * The model method is always given a callback. Without one, `Model.remove`
 * and the no-filter forms of `all`/`findOne` answer with a fresh Query instead
 * of running anything, so a Query that called its model without a callback
 * would build another Query, whose `then` would call `all` again, without end.
 *
 * @param {Object} model - The model to query
 * @param {String} action - Model method to call (all, findOne, remove, ...)
 * @param {Object} params - Built query parameters
 * @param {Function} [callback] - Callback function
 * @returns {Promise} - Promise resolving to the action's result
 */
function execModel(model, action, params, callback) {
  const promise = new Promise(function(resolve, reject) {
    model[action](params, function(err, result) {
      if (err) {
        reject(err);
      } else {
        resolve(result);
      }
    });
  });
  return handleCallback(promise, callback);
}

/**
 * Query class - Chainable query builder with async/await support
 *
 * @api private
 *
 * @param {Object} model - The model to query
 * @param {String} action - The action to perform (all, find, findOne, etc)
 * @param {mixed} conditions - Initial conditions
 *
 * @example Using callbacks
 * ```
 * Model.find().where('active', true).limit(10).all(function(err, results) {
 *     console.log(results);
 * });
 * ```
 *
 * @example Using promises/async-await
 * ```
 * const results = await Model.find().where('active', true).limit(10).all();
 * ```
 */
class Query {
  /**
   * Create a new Query instance
   * @param {Object} model - The model to query
   * @param {String} action - The action to perform
   * @param {Object} conditions - Initial filter ({where, order, limit, ...}) or conditions
   */
  constructor(model, action, conditions) {
    this.model = model;
    this.action = action || 'all';
    this.q = {
      conditions: {},
      params: {},
      pkey: false,
      fields: false
    };
    if (typeof conditions === 'object' && conditions !== null) {
      if (conditions.where && typeof conditions.where === 'object') {
        // A full filter, e.g. the one given to `Model.remove({where: ...})`:
        // keep the `where` hash as conditions and the rest as query params.
        // Merging the whole filter into the conditions would nest it once more
        // (`where: {where: {...}}`) and the query would then match nothing.
        this.q.conditions = helpers.merge(this.q.conditions, conditions.where);
        for (const key in conditions) {
          if (key !== 'where') {
            this.q.params[key] = conditions[key];
          }
        }
      } else {
        this.q.conditions = helpers.merge(this.q.conditions, conditions);
      }
    }
  }

  /**
   * Execute query and return all matching records
   * @param {Object} [params] - Additional parameters
   * @param {Function} [callback] - Callback function
   * @returns {Promise} - Promise resolving to matching records
   */
  all(params, callback) {
    if (typeof params === 'function') {
      callback = params;
      params = {};
    }
    params = params || {};
    params = buildQuery(params, this);
    const action = this.action || 'all';

    return execModel(this.model, action, params, callback);
  }

  /**
   * Alias for all()
   * @param {Object} [params] - Additional parameters
   * @param {Function} [callback] - Callback function
   * @returns {Promise} - Promise resolving to matching records
   */
  run(params, callback) {
    return this.all(params, callback);
  }

  /**
   * Alias for all()
   * @param {Object} [params] - Additional parameters
   * @param {Function} [callback] - Callback function
   * @returns {Promise} - Promise resolving to matching records
   */
  exec(params, callback) {
    return this.all(params, callback);
  }

  /**
   * Find records matching conditions
   * @param {Object} [params] - Search parameters
   * @param {Function} [callback] - Callback function
   * @returns {Promise} - Promise resolving to matching records
   */
  find(params, callback) {
    if (typeof params === 'function') {
      callback = params;
      params = {};
    }
    params = params || {};
    params = buildQuery(params, this);

    return execModel(this.model, 'all', params, callback);
  }

  /**
   * Find one record matching conditions
   * @param {Object} [params] - Search parameters
   * @param {Function} [callback] - Callback function
   * @returns {Promise} - Promise resolving to first matching record
   */
  findOne(params, callback) {
    if (typeof params === 'function') {
      callback = params;
      params = {};
    }
    params = params || {};
    params = buildQuery(params, this);

    return execModel(this.model, 'findOne', params, callback);
  }

  /**
   * Skip a number of records
   * @param {Number} count - Number of records to skip
   * @returns {Query} - Returns this for chaining
   */
  skip(count) {
    this.q.pkey = false;
    this.q.params.skip = count;
    return this;
  }

  /**
   * Limit number of results
   * @param {Number} count - Maximum number of records to return
   * @returns {Query} - Returns this for chaining
   */
  limit(count) {
    this.q.pkey = false;
    this.q.params.limit = count;
    return this;
  }

  /**
   * Order results (alias: sort)
   * @param {String} key - Field name, optionally prefixed with '-' for DESC
   * @param {String} [value] - 'ASC' or 'DESC'
   * @returns {Query} - Returns this for chaining
   */
  order(key, value) {
    this.q.pkey = false;
    if (typeof value === 'undefined') {
      if (/^-/.test(key)) {
        this.q.params.order = key.replace(/^-/, '') + ' DESC';
      } else {
        this.q.params.order = key;
      }
    } else {
      this.q.params.order = key + ' ' + value;
    }
    return this;
  }

  /**
   * Alias for order()
   * @param {String} key - Field name
   * @param {String} [value] - 'ASC' or 'DESC'
   * @returns {Query} - Returns this for chaining
   */
  sort(key, value) {
    return this.order(key, value);
  }

  /**
   * Group results
   * @param {String} key - Field name to group by
   * @returns {Query} - Returns this for chaining
   */
  group(key) {
    this.q.pkey = false;
    this.q.params.group = key;
    return this;
  }

  /**
   * Order results in ascending order
   * @param {String} value - Field name
   * @returns {Query} - Returns this for chaining
   */
  asc(value) {
    this.q.pkey = false;
    this.q.params.order = value + ' ASC';
    return this;
  }

  /**
   * Order results in descending order
   * @param {String} value - Field name
   * @returns {Query} - Returns this for chaining
   */
  desc(value) {
    this.q.pkey = false;
    this.q.params.order = value + ' DESC';
    return this;
  }

  /**
   * Add where condition
   * @param {String|Object} key - Field name, or a conditions object
   * @param {mixed} [value] - Field value
   * @returns {Query} - Returns this for chaining
   */
  where(key, value) {
    if (typeof value === 'undefined') {
      if (utils.isPlainObject(key)) {
        // a conditions object, `where({ active: false })`: each of its
        // properties is a condition, as if it had been given to `where` by
        // itself. It used to be kept as the key of the operator that
        // follows, and the conditions stayed empty: the query answered
        // every record, and a `remove()` after it deleted them all
        this.q.pkey = false;
        this.q.conditions = helpers.merge(this.q.conditions, key);
      } else {
        this.q.pkey = key;
      }
    } else {
      this.q.pkey = false;
      this.q.conditions[key] = value;
    }
    return this;
  }

  /**
   * Add or condition
   * @param {Array} values - Array of conditions
   * @returns {Query} - Returns this for chaining
   */
  or(values) {
    if (Array.isArray(values)) {
      this.q.conditions.or = values;
    }
    return this;
  }

  /**
   * Add range condition
   * @param {String} key - Field name
   * @param {mixed} from - Range start
   * @param {mixed} [to] - Range end
   * @returns {Query} - Returns this for chaining
   */
  range(key, from, to) {
    if (typeof to === 'undefined') {
      if (this.q.pkey) {
        to = from;
        from = key;
        if (typeof this.q.conditions[this.q.pkey] === 'undefined') {
          this.q.conditions[this.q.pkey] = {};
        }
        this.q.conditions[this.q.pkey].gt = from;
        this.q.conditions[this.q.pkey].lt = to;
      }
    } else {
      this.q.pkey = false;
      if (typeof this.q.conditions[key] === 'undefined') {
        this.q.conditions[key] = {};
      }
      this.q.conditions[key].gt = from;
      this.q.conditions[key].lt = to;
    }
    return this;
  }

  /**
   * Greater than condition
   * @param {String} key - Field name
   * @param {mixed} [value] - Comparison value
   * @returns {Query} - Returns this for chaining
   */
  gt(key, value) {
    return this._addCondition('gt', key, value);
  }

  /**
   * Greater than or equal condition
   * @param {String} key - Field name
   * @param {mixed} [value] - Comparison value
   * @returns {Query} - Returns this for chaining
   */
  gte(key, value) {
    return this._addCondition('gte', key, value);
  }

  /**
   * Less than condition
   * @param {String} key - Field name
   * @param {mixed} [value] - Comparison value
   * @returns {Query} - Returns this for chaining
   */
  lt(key, value) {
    return this._addCondition('lt', key, value);
  }

  /**
   * Less than or equal condition
   * @param {String} key - Field name
   * @param {mixed} [value] - Comparison value
   * @returns {Query} - Returns this for chaining
   */
  lte(key, value) {
    return this._addCondition('lte', key, value);
  }

  /**
   * In array condition
   * @param {String} key - Field name
   * @param {Array} [value] - Array of values
   * @returns {Query} - Returns this for chaining
   */
  in(key, value) {
    return this._addCondition('in', key, value);
  }

  /**
   * Alias for in()
   * @param {String} key - Field name
   * @param {Array} [value] - Array of values
   * @returns {Query} - Returns this for chaining
   */
  inq(key, value) {
    return this._addCondition('inq', key, value);
  }

  /**
   * Not equal condition
   * @param {String} key - Field name
   * @param {mixed} [value] - Comparison value
   * @returns {Query} - Returns this for chaining
   */
  ne(key, value) {
    return this._addCondition('ne', key, value);
  }

  /**
   * Alias for ne()
   * @param {String} key - Field name
   * @param {mixed} [value] - Comparison value
   * @returns {Query} - Returns this for chaining
   */
  neq(key, value) {
    return this._addCondition('neq', key, value);
  }

  /**
   * Not in array condition
   * @param {String} key - Field name
   * @param {Array} [value] - Array of values
   * @returns {Query} - Returns this for chaining
   */
  nin(key, value) {
    return this._addCondition('nin', key, value);
  }

  /**
   * Regular expression condition
   * @param {String} key - Field name
   * @param {mixed} [value] - Regex value
   * @returns {Query} - Returns this for chaining
   */
  regex(key, value) {
    return this._addCondition('regex', key, value);
  }

  /**
   * Like condition
   * @param {String} key - Field name
   * @param {String} [value] - Pattern value
   * @returns {Query} - Returns this for chaining
   */
  like(key, value) {
    return this._addCondition('like', key, value);
  }

  /**
   * Not like condition
   * @param {String} key - Field name
   * @param {String} [value] - Pattern value
   * @returns {Query} - Returns this for chaining
   */
  nlike(key, value) {
    return this._addCondition('nlike', key, value);
  }

  /**
   * Between condition
   * @param {String} key - Field name
   * @param {mixed} [value] - Comparison value
   * @returns {Query} - Returns this for chaining
   */
  between(key, value) {
    return this._addCondition('between', key, value);
  }

  /**
   * Add condition with given operator
   * @private
   * @param {String} operator - Condition operator
   * @param {String} key - Field name
   * @param {mixed} value - Comparison value
   * @returns {Query} - Returns this for chaining
   */
  _addCondition(operator, key, value) {
    if (typeof value === 'undefined') {
      if (this.q.pkey) {
        if (typeof this.q.conditions[this.q.pkey] === 'undefined') {
          this.q.conditions[this.q.pkey] = {};
        }
        this.q.conditions[this.q.pkey][operator] = key;
      }
    } else {
      this.q.pkey = false;
      if (typeof this.q.conditions[key] === 'undefined') {
        this.q.conditions[key] = {};
      }
      this.q.conditions[key][operator] = value;
    }
    return this;
  }

  /**
   * Slice results
   * @param {Array} values - [skip, limit] or [limit]
   * @returns {Query} - Returns this for chaining
   */
  slice(values) {
    if (Array.isArray(values)) {
      if (typeof values[1] === 'undefined') {
        this.q.params.limit = values[0];
      } else {
        this.q.params.skip = values[0];
        this.q.params.limit = values[1];
      }
    }
    return this;
  }

  /**
   * Remove/destroy records matching query
   * @param {Object} [params] - Additional parameters
   * @param {Function} [callback] - Callback function
   * @returns {Promise<void>} - Promise resolving when records removed
   */
  remove(params, callback) {
    if (typeof params === 'function') {
      callback = params;
      params = {};
    }
    params = params || {};
    params = buildQuery(params, this);

    return execModel(this.model, 'remove', params, callback);
  }

  /**
   * Make Query thenable - allows using await directly on Query
   * @param {Function} resolve - Promise resolve callback
   * @param {Function} reject - Promise reject callback
   * @returns {Promise} - Promise from all() call
   */
  then(resolve, reject) {
    return this.all().then(resolve, reject);
  }

  /**
   * Catch method for promise chain
   * @param {Function} reject - Promise reject callback
   * @returns {Promise} - Promise from all() call
   */
  catch(reject) {
    return this.all().catch(reject);
  }
}

/**
 * Build final query object from query state
 * @private
 * @param {Object} opts - Options object
 * @param {Query} query - Query instance
 * @returns {Object} - Built query object
 */
function buildQuery(opts, query) {
  if (typeof opts.where === 'undefined') {
    opts.where = {};
  }
  opts.where = helpers.merge(opts.where, query.q.conditions);
  query.q.conditions = {};

  for (const pkey in query.q.params) {
    if (typeof opts[pkey] === 'undefined') {
      opts[pkey] = {};
    }
    opts[pkey] = query.q.params[pkey];
  }

  query.q.params = {};
  query.q.pkey = false;
  return opts;
}

/**
 * Exports.
 */

module.exports = exports = Query;
