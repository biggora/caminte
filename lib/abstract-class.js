/**
 * Module dependencies
 */
const { Validatable } = require('./validatable');
const { Hookable } = require('./hookable');
const util = require('util');
const utils = require('./utils');
const { helpers } = utils;
const asyncUtils = utils.async;
const Query = require('./query');
const List = require('./list');

// The types whose value is kept as it comes: the JavaScript ones, and the ones
// caminte defines (`schema.Text`, `schema.UUID`, `schema.Blob`, ...). A value
// of any other type, a class of the application or an object, is read as JSON
// when the database gives a string.
const BASE_TYPES = [
  'String', 'Boolean', 'Number', 'Date', 'Text', 'JSON', 'UUID',
  'Float', 'Real', 'Double', 'Int', 'Integer', 'TimeUUID', 'CounterColumn', 'Blob'
];

/**
 * Event the schema emits when the adapter failed to connect; every call queued
 * by `stillConnecting` is rejected with that error.
 */
const CONNECTION_ERROR_EVENT = 'connectionError';

/**
 * Promisify a trigger call
 * @param {Object} instance - The model instance
 * @param {string} hookName - Name of the hook to trigger
 * @param {Object} [data] - Optional data to pass
 * @returns {Promise} - Resolves when hook completes
 */
function triggerAsync(instance, hookName, data) {
  return new Promise((resolve, reject) => {
    try {
      instance.trigger(hookName, function(done) {
        resolve({ done, context: this });
      }, data);
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Wrap callback-based adapter method for async/await usage
 * @param {Function} adapterMethod - Adapter method that takes callback as last arg
 * @param {Object} adapter - The adapter instance
 * @param {Array} args - Arguments to pass to the method
 * @returns {Promise} - Promise that resolves/rejects based on callback
 */
function callAdapter(adapterMethod, adapter, args) {
  return new Promise((resolve, reject) => {
    args.push((err, result, extra) => {
      if (err) {
        reject(err);
      } else {
        resolve({ result, extra });
      }
    });
    adapterMethod.apply(adapter, args);
  });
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
      .then((result) => callback(null, result))
      .catch((err) => callback(err));
  }
  return promise;
}

/**
 * Defer a model call until the schema has finished connecting.
 *
 * Returns `false` when the schema is already connected, so the caller runs
 * straight away. Otherwise it returns a promise that settles with the result of
 * the call once the adapter emits `connected` (a callback passed by the caller
 * is invoked by that deferred call, exactly as if the caller had waited), and
 * rejects when the connection fails.
 *
 * The method is passed in explicitly: `arguments.callee` is forbidden for
 * class methods (strict mode), and returning a resolved promise here would
 * hand the caller a `null` while the real result arrives later.
 *
 * @param {Object} schema - Schema instance
 * @param {Object} obj - Object to call the method on when connected
 * @param {IArguments} args - Original arguments
 * @param {Function} method - The method to re-invoke once connected
 * @returns {boolean|Promise} - false when connected, otherwise the deferred promise
 */
function stillConnecting(schema, obj, args, method) {
  if (schema.connected) {
    return false;
  }

  const callArgs = Array.prototype.slice.call(args);
  // Every model method takes its callback, when given, as the last argument
  const callback = callArgs.length ? callArgs[callArgs.length - 1] : null;
  const hasCallback = typeof callback === 'function';

  const deferred = new Promise((resolve, reject) => {
    const onConnected = () => {
      schema.removeListener(CONNECTION_ERROR_EVENT, onConnectionError);
      Promise.resolve()
        .then(() => method.apply(obj, callArgs))
        .then(resolve, reject);
    };
    const onConnectionError = (err) => {
      schema.removeListener('connected', onConnected);
      if (hasCallback) {
        callback(err);
      }
      reject(err);
    };

    if (schema.connectError) {
      onConnectionError(schema.connectError);
      return;
    }
    schema.once('connected', onConnected);
    schema.once(CONNECTION_ERROR_EVENT, onConnectionError);
  });

  if (hasCallback) {
    // The failure is reported through the callback, as for a connected call;
    // keep the promise from surfacing as an unhandled rejection.
    deferred.catch(() => {});
  }
  return deferred;
}

/**
 * Subtract dirty attributes from data object
 * @param {Object} object - Model instance
 * @param {Object} data - Data object to modify
 */
function substractDirtyAttributes(object, data) {
  Object.keys(object.toObject()).forEach((attr) => {
    if (Object.prototype.hasOwnProperty.call(data, attr) && object.propertyChanged(attr)) {
      delete data[attr];
    }
  });
}

/**
 * Build query object from options and model
 * @param {Object} opts - Query options
 * @param {Object} model - Model class
 * @returns {Object} - Built query object
 */
function buildQuery(opts, model) {
  for (const okey in model.q.conditions) {
    if (typeof opts.where === 'undefined') {
      opts.where = {};
    }
    opts.where[okey] = model.q.conditions[okey];
  }
  model.q.conditions = {};

  for (const pkey in model.q.params) {
    if (typeof opts[pkey] === 'undefined') {
      opts[pkey] = {};
    }
    opts[pkey] = model.q.params[pkey];
  }
  model.q.params = {};
  model.q.pkey = false;
  return opts;
}

/**
 * Number of rows an adapter reports as changed by an update. Adapters answer
 * with the number itself, or with the result object of their driver.
 *
 * @param {*} result - What the adapter's `update` resolved with
 * @returns {number} - Number of rows
 */
function affectedRows(result) {
  if (typeof result === 'number') {
    return result;
  }
  if (result && typeof result === 'object') {
    const keys = ['affectedRows', 'matchedCount', 'modifiedCount', 'n', 'count'];
    for (let i = 0; i < keys.length; i++) {
      if (typeof result[keys[i]] === 'number') {
        return result[keys[i]];
      }
    }
    if (Array.isArray(result)) {
      return result.length;
    }
  }
  return 0;
}

/**
 * Check whether value is defined
 * @param {*} s - Value to check
 * @returns {boolean} - True if defined
 */
function isdef(s) {
  return s !== undefined;
}

/**
 * Define readonly property on object
 * @param {Object} obj - Target object
 * @param {string} key - Property name
 * @param {*} value - Property value
 */
function defineReadonlyProp(obj, key, value) {
  Object.defineProperty(obj, key, {
    writable: false,
    enumerable: true,
    configurable: true,
    value
  });
}

/**
 * Normalize id (handle array of ids)
 * @param {*} id - ID to normalize
 * @returns {*} - Normalized ID
 */
function getInstanceId(id) {
  if (typeof id === 'object' && id.constructor === Array) {
    id = id[0];
  }
  return id;
}

/**
 * Pluralize a word (simple implementation)
 * @param {string} word - Word to pluralize
 * @returns {string} - Pluralized word
 */
function pluralize(word) {
  // Try to use inflection module if available
  try {
    const inflection = require('./inflection');
    if (inflection && typeof inflection.pluralize === 'function') {
      return inflection.pluralize(word);
    }
  } catch (e) {
    // Fall through to simple implementation
  }

  // Simple pluralization rules
  if (word.match(/[sxz]$/) || word.match(/[sc]h$/)) {
    return word + 'es';
  } else if (word.match(/[^aeiou]y$/)) {
    return word.slice(0, -1) + 'ies';
  } else {
    return word + 's';
  }
}

/**
 * AbstractClass - Base class for all persistent objects
 *
 * Provides a common API to access any database adapter.
 * This class describes only the abstract behavior layer, refer to `lib/adapters/*.js`
 * to learn more about specific adapter implementations.
 *
 * AbstractClass mixes in Validatable and Hookable classes methods.
 *
 * @class AbstractClass
 */
class AbstractClass {
  /**
   * Static query state
   */
  static q = {
    conditions: {},
    params: {},
    pkey: false,
    fields: false
  };

  /**
   * Create a new AbstractClass instance
   * @param {Object} data - Initial object data
   */
  constructor(data) {
    this._initProperties(data, true);
  }

  /**
   * Initialize properties from data
   * @param {Object} data - Data object
   * @param {boolean} applySetters - Whether to apply setter functions
   */
  _initProperties(data, applySetters) {
    const self = this;
    const ctor = this.constructor;
    const ds = ctor.schema.definitions[ctor.modelName];
    const properties = ds.properties;
    data = data || {};

    Object.defineProperty(this, '__cachedRelations', {
      writable: true,
      enumerable: false,
      configurable: true,
      value: {}
    });

    Object.defineProperty(this, '__data', {
      writable: true,
      enumerable: false,
      configurable: true,
      value: {}
    });

    Object.defineProperty(this, '__query', {
      writable: true,
      enumerable: false,
      configurable: true,
      value: {}
    });

    Object.defineProperty(this, '__dataWas', {
      writable: true,
      enumerable: false,
      configurable: true,
      value: {}
    });

    if (data['__cachedRelations']) {
      this.__cachedRelations = data['__cachedRelations'];
    }

    for (const i in data) {
      // a name every object answers to would change the object, not a value
      if (!utils.isUnsafeKey(i)) {
        this.__data[i] = this.__dataWas[i] = data[i];
      }
    }

    if (applySetters && ctor.setter) {
      Object.keys(ctor.setter).forEach((attr) => {
        if (Object.prototype.hasOwnProperty.call(self.__data, attr)) {
          ctor.setter[attr].call(self, self.__data[attr]);
        }
      });
    }

    ctor.forEachProperty((attr) => {
      if (!Object.prototype.hasOwnProperty.call(self.__data, attr)) {
        self.__data[attr] = self.__dataWas[attr] = getDefault(attr);
      } else {
        self.__dataWas[attr] = self.__data[attr];
      }
    });

    ctor.forEachProperty((attr) => {
      if (properties[attr].type === undefined) {
        properties[attr].type = String;
      }
      const type = properties[attr].type;
      if (BASE_TYPES.indexOf(type.name) === -1) {
        if (typeof self.__data[attr] !== 'object' && self.__data[attr]) {
          try {
            self.__data[attr] = JSON.parse(self.__data[attr] + '');
          } catch (_e) {
            // not JSON: the value is kept as it is
          }
        }
        if (type.name === 'Array' || (typeof type === 'object' && type.constructor.name === 'Array')) {
          self.__data[attr] = new List(self.__data[attr], type, self);
        }
      }
    });

    function getDefault(attr) {
      const def = properties[attr]['default'];
      if (isdef(def)) {
        if (typeof def === 'function') {
          return def();
        } else {
          return def;
        }
      } else {
        return null;
      }
    }

    this.trigger('initialize');
  }

  /**
   * Get the type name of a property
   * @param {string} propName - Property name
   * @returns {string|undefined} - Type name
   */
  whatTypeName(propName) {
    return this.constructor.whatTypeName(propName);
  }

  /**
   * Save instance to database
   * @param {Object} [options] - Save options {validate: true, throws: false}
   * @param {Function} [callback] - Callback (err, obj)
   * @returns {Promise<Object>} - Promise resolving to saved instance
   */
  save(options, callback) {
    const inst = this;

    const deferred = stillConnecting(this.constructor.schema, this, arguments, this.save);
    if (deferred) {
      return deferred;
    }

    if (typeof options === 'function') {
      callback = options;
      options = {};
    }

    options = options || {};
    if (!('validate' in options)) {
      options.validate = true;
    }
    if (!('throws' in options)) {
      options['throws'] = false;
    }

    const promise = (async () => {
      // Validate if required
      if (options.validate) {
        const valid = await new Promise((resolve) => {
          inst.isValid(resolve);
        });
        if (!valid) {
          const validationError = new utils.errors.ValidationError('Validation error', { instance: inst });
          throw validationError;
        }
      }

      // Perform save with hooks
      return new Promise((resolve, reject) => {
        inst.trigger('save', function(saveDone) {
          const modelName = inst.constructor.modelName;
          const data = inst.toObject(true);

          if (inst.id) {
            // Update existing record
            data.id = inst.id;
            inst.trigger('update', function(updateDone) {
              inst._adapter().save(modelName, inst.constructor._forDB(data), (err) => {
                if (err) {
                  updateDone.call(inst, () => {
                    saveDone.call(inst, () => {
                      reject(err);
                    });
                  });
                  return;
                }
                inst._initProperties(data, false);
                updateDone.call(inst, () => {
                  saveDone.call(inst, () => {
                    resolve(inst);
                  });
                });
              });
            }, data);
          } else {
            // Create new record
            inst.constructor.create(inst, (err) => {
              saveDone.call(inst, () => {
                if (err) {
                  reject(err);
                } else {
                  resolve(inst);
                }
              });
            });
          }
        });
      });
    })();

    return handleCallback(promise, callback);
  }

  /**
   * Check if this is a new record (no id)
   * @returns {boolean} - True if new
   */
  isNewRecord() {
    return !this.id;
  }

  /**
   * Get the adapter for this model
   * @returns {Object} - Adapter instance
   * @private
   */
  _adapter() {
    return this.constructor.schema.adapter;
  }

  /**
   * Convert instance to plain object
   * @param {boolean} [onlySchema] - Only include schema properties
   * @returns {Object} - Plain object representation
   */
  toObject(onlySchema) {
    const data = {};
    const self = this;

    this.constructor.forEachProperty((attr) => {
      if (self[attr] instanceof List) {
        data[attr] = self[attr].toObject();
      } else if (Object.prototype.hasOwnProperty.call(self.__data, attr)) {
        data[attr] = self[attr];
      } else {
        data[attr] = null;
      }
    });

    if (!onlySchema) {
      Object.keys(self).forEach(function(attr) {
        if (!Object.prototype.hasOwnProperty.call(data, attr)) {
          data[attr] = self[attr];
        }
      });
    }

    return data;
  }

  /**
   * Convert to JSON
   * @returns {Object} - JSON representation
   */
  toJSON() {
    return this.toObject();
  }

  /**
   * Destroy this object from database
   * @param {Function} [callback] - Callback (err)
   * @returns {Promise<void>} - Promise resolving when destroyed
   */
  destroy(callback) {
    const inst = this;

    const deferred = stillConnecting(this.constructor.schema, this, arguments, this.destroy);
    if (deferred) {
      return deferred;
    }

    const promise = new Promise((resolve, reject) => {
      inst.trigger('destroy', (destroyed) => {
        inst._adapter().destroy(inst.constructor.modelName, inst.id, (err) => {
          destroyed(() => {
            if (err) {
              reject(err);
            } else {
              resolve();
            }
          });
        });
      });
    });

    return handleCallback(promise, callback);
  }

  /**
   * Update a single attribute
   * @param {string} name - Attribute name
   * @param {*} value - New value
   * @param {Function} [callback] - Callback (err, instance)
   * @returns {Promise<Object>} - Promise resolving to updated instance
   */
  updateAttribute(name, value, callback) {
    const data = {};
    data[name] = value;
    return this.updateAttributes(data, callback);
  }

  /**
   * Update multiple attributes
   * @param {Object} data - Data to update
   * @param {Function} [callback] - Callback (err, instance)
   * @returns {Promise<Object>} - Promise resolving to updated instance
   */
  updateAttributes(data, callback) {
    const inst = this;
    const model = this.constructor.modelName;

    const deferred = stillConnecting(this.constructor.schema, this, arguments, this.updateAttributes);
    if (deferred) {
      return deferred;
    }

    if (!data) {
      data = {};
    }

    // Update instance's properties. A name every object answers to would
    // change the instance itself instead of a value.
    const keys = Object.keys(data).filter((key) => !utils.isUnsafeKey(key));
    keys.forEach((key) => {
      inst[key] = data[key];
    });

    const promise = (async () => {
      // Validate
      const valid = await new Promise((resolve) => {
        inst.isValid(resolve);
      });

      if (!valid) {
        throw new utils.errors.ValidationError('Validation error', { instance: inst });
      }

      // Perform update with hooks
      return new Promise((resolve, reject) => {
        inst.trigger('save', function(saveDone) {
          inst.trigger('update', function(done) {
            // Refresh data with current instance values
            keys.forEach((key) => {
              data[key] = inst[key];
            });

            inst._adapter().updateAttributes(model, inst.id, inst.constructor._forDB(data), (err) => {
              if (!err) {
                // Update _was attrs
                keys.forEach((key) => {
                  inst.__dataWas[key] = inst.__data[key];
                });
              }
              done.call(inst, () => {
                saveDone.call(inst, () => {
                  if (err) {
                    reject(err);
                  } else {
                    resolve(inst);
                  }
                });
              });
            });
          }, data);
        });
      });
    })();

    return handleCallback(promise, callback);
  }

  /**
   * Copy properties from another object
   * @param {Object} obj - Source object
   */
  fromObject(obj) {
    Object.keys(obj).forEach((key) => {
      if (!utils.isUnsafeKey(key)) {
        this[key] = obj[key];
      }
    });
  }

  /**
   * Check if a property has changed
   * @param {string} attr - Property name
   * @returns {boolean} - True if changed
   */
  propertyChanged(attr) {
    return this.__data[attr] !== this.__dataWas[attr];
  }

  /**
   * Reload from database
   * @param {Function} [callback] - Callback (err, instance)
   * @returns {Promise<Object>} - Promise resolving to reloaded instance
   */
  reload(callback) {
    const deferred = stillConnecting(this.constructor.schema, this, arguments, this.reload);
    if (deferred) {
      return deferred;
    }

    const promise = this.constructor.findById(this.id);
    return handleCallback(promise, callback);
  }

  /**
   * Reset to original values
   */
  reset() {
    const obj = this;
    Object.keys(obj).forEach((k) => {
      if (k !== 'id' && !obj.constructor.schema.definitions[obj.constructor.modelName].properties[k]) {
        delete obj[k];
      }
      if (obj.propertyChanged(k)) {
        obj[k] = obj[k + '_was'];
      }
    });
  }

  /**
   * Inspect the instance
   * @returns {string} - String representation
   */
  inspect() {
    return util.inspect(this.__data, false, 4, true);
  }

  [util.inspect.custom]() {
    return this.inspect();
  }

  // ========================
  // Static Methods
  // ========================

  /**
   * Define a property on the model
   * @param {string} prop - Property name
   * @param {Object} params - Property configuration
   */
  static defineProperty(prop, params) {
    this.schema.defineProperty(this.modelName, prop, params);
  }

  /**
   * Get the type name of a property
   * @param {string} propName - Property name
   * @returns {string|undefined} - Type name
   */
  static whatTypeName(propName) {
    const ds = this.schema.definitions[this.modelName];
    // only a property of the model: every object answers to some names
    const prop = ds && Object.prototype.hasOwnProperty.call(ds.properties, propName) ?
      ds.properties[propName] : undefined;
    return prop && prop.type ? prop.type.name : undefined;
  }

  /**
   * Clone an object
   * @param {Object} o - Object to clone
   * @returns {Object} - Cloned object
   */
  static clone(o) {
    return utils.extend({}, o);
  }

  /**
   * Convert data for database storage
   * @param {Object} data - Data to convert
   * @returns {Object} - Converted data
   */
  static _forDB(data) {
    const res = {};
    const YesSQL = ['mysql', 'sqlite', 'sqlite3', 'firebird'];
    const self = this;
    const yesSQL = YesSQL.indexOf(self.schema.adapter.name || self.schema.name) !== -1;

    Object.keys(data).forEach((propName) => {
      // a name every object answers to is left out
      if (utils.isUnsafeKey(propName)) {
        return;
      }
      const isJSON = (self.whatTypeName(propName) || '').toString().toLowerCase() === 'json';
      if ((isJSON || data[propName] instanceof Array) && yesSQL) {
        res[propName] = JSON.stringify(data[propName]);
      } else {
        res[propName] = data[propName];
      }
    });
    return res;
  }

  /**
   * Execute a raw query
   * @param {*} data - Query data
   * @param {Function} [callback] - Callback (err, result)
   * @returns {Promise} - Promise resolving to query result
   */
  static query(data, callback) {
    const Model = this;

    const promise = new Promise((resolve, reject) => {
      if (typeof Model.schema.adapter.query === 'undefined') {
        reject(new utils.errors.AdapterError('Model::query not defined for this adapter', Model.schema.name));
        return;
      }

      Model.schema.adapter.query(data, (err, result) => {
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
   * Create a new instance in the database
   * @param {Object} [data] - Initial data
   * @param {Function} [callback] - Callback (err, instance)
   * @returns {Promise<Object>} - Promise resolving to created instance
   */
  static create(data, callback) {
    const Model = this;
    const modelName = this.modelName;

    // Handle argument variations
    if (typeof data === 'function') {
      callback = data;
      data = {};
    }

    // Check if still connecting
    const deferred = stillConnecting(this.schema, this, arguments, this.create);
    if (deferred) {
      return deferred;
    }

    const promise = (async () => {
      let obj = null;

      // If we come from save (data is already an instance)
      if (data instanceof Model && !data.id) {
        obj = data;
        const objData = obj.toObject(true);
        obj._initProperties(objData, false);
      } else {
        obj = new Model(data);
        // Validation required
        const valid = await new Promise((resolve) => {
          obj.isValid(resolve);
        });
        if (!valid) {
          throw new utils.errors.ValidationError('Validation error', { instance: obj });
        }
      }

      // Trigger create hook and perform the actual creation
      return new Promise((resolve, reject) => {
        obj.trigger('create', function(done) {
          const createData = this.toObject(true);
          this._adapter().create(modelName, Model._forDB(createData), (err, id, rev) => {
            if (id) {
              obj.__data.id = id;
              obj.__dataWas.id = id;
              defineReadonlyProp(obj, 'id', id);
            }
            if (rev) {
              obj._rev = rev;
            }
            done.call(this, () => {
              if (err) {
                reject(err);
              } else {
                resolve(obj);
              }
            });
          });
        });
      });
    })();

    return handleCallback(promise, callback);
  }

  /**
   * Update or create a record
   * @param {Object} query - Query object
   * @param {Object} data - Data to update/create
   * @param {Function} [callback] - Callback (err, instance)
   * @returns {Promise<Object>} - Promise resolving to instance
   */
  static upsert(query, data, callback) {
    const Model = this;

    const deferred = stillConnecting(this.schema, this, arguments, this.upsert);
    if (deferred) {
      return deferred;
    }

    if (arguments.length === 1) {
      return Promise.resolve(null);
    }

    if (typeof data === 'function') {
      callback = data;
      data = {};
    }

    const promise = (async () => {
      if (query.id) {
        // Find by ID first
        const inst = await Model.findById(query.id);
        if (inst) {
          await new Promise((resolve, reject) => {
            inst.updateAttributes(data, (err) => {
              if (err) {reject(err);}
              else {resolve(inst);}
            });
          });
          return inst;
        } else {
          // Create new
          const mergedData = helpers.merge(data, query);
          const obj = new Model(mergedData);
          await new Promise((resolve, reject) => {
            obj.save(mergedData, (err) => {
              if (err) {reject(err);}
              else {resolve(obj);}
            });
          });
          return obj;
        }
      } else {
        // Find by query
        const insts = await Model.all({ where: query });

        if (insts && insts.length > 1) {
          throw new Error('Found more than one record');
        }

        if (insts && insts[0]) {
          const existingInst = insts[0];
          await new Promise((resolve, reject) => {
            existingInst.updateAttributes(data, (err) => {
              if (err) {reject(err);}
              else {resolve(existingInst);}
            });
          });
          return existingInst;
        } else {
          // Create new
          const newData = helpers.merge(data, query);
          const newObj = new Model(newData);
          await new Promise((resolve, reject) => {
            newObj.save(newData, (err) => {
              if (err) {reject(err);}
              else {resolve(newObj);}
            });
          });
          return newObj;
        }
      }
    })();

    return handleCallback(promise, callback);
  }

  /**
   * Alias for upsert
   */
  static updateOrCreate = AbstractClass.upsert;

  /**
   * Find or create a record
   * @param {Object} query - Query conditions
   * @param {Object} data - Data for creation
   * @param {Function} [callback] - Callback (err, instance)
   * @returns {Promise<Object>} - Promise resolving to instance
   */
  static findOrCreate(query, data, callback) {
    const Model = this;

    const deferred = stillConnecting(this.schema, this, arguments, this.findOrCreate);
    if (deferred) {
      return deferred;
    }

    if (arguments.length === 1) {
      return Promise.resolve(null);
    }

    if (typeof data === 'function') {
      callback = data;
      data = {};
    }

    const promise = (async () => {
      const record = await Model.findOne({ where: query });
      if (record) {
        return record;
      }

      const createData = helpers.merge(query, data);
      return await Model.create(createData);
    })();

    return handleCallback(promise, callback);
  }

  /**
   * Check if a record exists
   * @param {*} id - Record ID
   * @param {Function} [callback] - Callback (err, exists)
   * @returns {Promise<boolean>} - Promise resolving to existence boolean
   */
  static exists(id, callback) {
    const Model = this;

    const deferred = stillConnecting(this.schema, this, arguments, this.exists);
    if (deferred) {
      return deferred;
    }

    const promise = (async () => {
      if (!id) {
        throw new Error('Model::exists requires positive id argument');
      }

      id = getInstanceId(id);

      return new Promise((resolve, reject) => {
        Model.schema.adapter.exists(Model.modelName, id, (err, exists) => {
          if (err) {
            reject(err);
          } else {
            resolve(exists);
          }
        });
      });
    })();

    return handleCallback(promise, callback);
  }

  /**
   * Find all instances matching query
   * @param {Object} [params] - Query parameters
   * @param {Function} [callback] - Callback (err, instances)
   * @returns {Promise<Array>|Query} - Promise or Query builder
   */
  static all(params, callback) {
    const Model = this;

    if (typeof params === 'function') {
      callback = params;
      params = {};
    }
    params = params || {};

    // Return Query builder if no callback and no query params
    if (typeof callback === 'undefined' && !params.where && !params.order && !params.limit) {
      return new Query(this.schema.models[this.modelName], 'all', params);
    }

    const deferred = stillConnecting(this.schema, this, arguments, this.all);
    if (deferred) {
      return deferred;
    }

    const promise = (async () => {
      const queryParams = buildQuery(params, Model);

      return new Promise((resolve, reject) => {
        Model.schema.adapter.all(Model.modelName, queryParams, (err, data) => {
          if (err) {
            reject(err);
            return;
          }

          if (data && data.map) {
            data.forEach((d, i) => {
              const obj = new Model();
              obj._initProperties(d, false);
              data[i] = obj;
            });
            resolve(data);
          } else {
            resolve([]);
          }
        });
      });
    })();

    return handleCallback(promise, callback);
  }

  // Aliases for all
  static find = AbstractClass.all;
  static exec = AbstractClass.all;
  static run = AbstractClass.all;

  /**
   * Find a record by ID
   * @param {*} id - Record ID
   * @param {Function} [callback] - Callback (err, instance)
   * @returns {Promise<Object|null>} - Promise resolving to instance or null
   */
  static findById(id, callback) {
    const Model = this;

    const deferred = stillConnecting(this.schema, this, arguments, this.findById);
    if (deferred) {
      return deferred;
    }

    id = getInstanceId(id);

    const promise = new Promise((resolve, reject) => {
      Model.schema.adapter.findById(Model.modelName, id, (err, data) => {
        if (err) {
          reject(err);
          return;
        }

        let obj = null;
        if (data) {
          if (!data.id) {
            data.id = id;
          }
          obj = new Model();
          obj._initProperties(data, false);
        }
        resolve(obj);
      });
    });

    return handleCallback(promise, callback);
  }

  /**
   * Find one record matching query
   * @param {Object} [params] - Query parameters
   * @param {Function} [callback] - Callback (err, instance)
   * @returns {Promise<Object|null>|Query} - Promise or Query builder
   */
  static findOne(params, callback) {
    const Model = this;

    if (typeof params === 'function') {
      callback = params;
      params = {};
    }

    // Return Query builder if no callback and no where clause
    if (typeof callback === 'undefined' && !(params || {}).where) {
      return new Query(this.schema.models[this.modelName], 'findOne', params);
    }

    const deferred = stillConnecting(this.schema, this, arguments, this.findOne);
    if (deferred) {
      return deferred;
    }

    if (typeof params === 'undefined') {
      this.q.params.limit = 1;
      return this;
    }

    const promise = (async () => {
      const queryParams = buildQuery(params || {}, Model);
      queryParams.limit = 1;

      const collection = await Model.all(queryParams);
      return (collection && collection.length > 0) ? collection[0] : null;
    })();

    return handleCallback(promise, callback);
  }

  /**
   * Destroy all records
   * @param {Function} [callback] - Callback (err)
   * @returns {Promise<void>} - Promise resolving when destroyed
   */
  static destroyAll(callback) {
    const Model = this;

    const deferred = stillConnecting(this.schema, this, arguments, this.destroyAll);
    if (deferred) {
      return deferred;
    }

    const promise = new Promise((resolve, reject) => {
      Model.schema.adapter.destroyAll(Model.modelName, (err) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });

    return handleCallback(promise, callback);
  }

  /**
   * Count records matching condition
   * @param {Object} [params] - Query parameters
   * @param {Function} [callback] - Callback (err, count)
   * @returns {Promise<number>} - Promise resolving to count
   */
  static count(params, callback) {
    const Model = this;

    const deferred = stillConnecting(this.schema, this, arguments, this.count);
    if (deferred) {
      return deferred;
    }

    if (typeof params === 'function') {
      callback = params;
      params = null;
    }

    const promise = new Promise((resolve, reject) => {
      const queryParams = buildQuery(params || {}, Model);
      Model.schema.adapter.count(Model.modelName, (err, count) => {
        if (err) {
          reject(err);
        } else {
          resolve(count);
        }
      }, queryParams);
    });

    return handleCallback(promise, callback);
  }

  /**
   * Include related objects
   * @param {Array} objects - Array of instances
   * @param {string|Object|Array} include - Relations to include
   * @param {Function} [callback] - Callback (err, objects)
   * @returns {Promise<Array>} - Promise resolving to objects with relations
   */
  static include(objects, include, callback) {
    const self = this;

    const promise = (async () => {
      if (
        (include.constructor.name === 'Array' && include.length === 0) ||
        (include.constructor.name === 'Object' && Object.keys(include).length === 0)
      ) {
        return objects;
      }

      include = processIncludeJoin(include);

      const keyVals = {};
      const objsByKeys = {};

      const pendingCallbacks = [];
      for (let i = 0; i < include.length; i++) {
        const cb = processIncludeItem(objects, include[i], keyVals, objsByKeys);
        if (cb !== null) {
          pendingCallbacks.push(cb);
        }
      }

      if (pendingCallbacks.length === 0) {
        return objects;
      }

      // Execute all include callbacks in parallel
      await Promise.all(pendingCallbacks.map((cb) => {
        return new Promise((resolve, reject) => {
          cb((err) => {
            if (err) {reject(err);}
            else {resolve();}
          });
        });
      }));

      return objects;
    })();

    function processIncludeJoin(ij) {
      if (typeof ij === 'string') {
        ij = [ij];
      }
      if (ij.constructor.name === 'Object') {
        const newIj = [];
        for (const key in ij) {
          const obj = {};
          obj[key] = ij[key];
          newIj.push(obj);
        }
        return newIj;
      }
      return ij;
    }

    function processIncludeItem(objs, include, keyVals, objsByKeys) {
      const relations = self.relations;
      let relationName, subInclude;

      if (include.constructor.name === 'Object') {
        relationName = Object.keys(include)[0];
        subInclude = include[relationName];
      } else {
        relationName = include;
        subInclude = [];
      }
      const relation = relations[relationName];

      const req = {
        'where': {}
      };

      if (!keyVals[relation.keyFrom]) {
        objsByKeys[relation.keyFrom] = {};
        for (let j = 0; j < objs.length; j++) {
          if (!objsByKeys[relation.keyFrom][objs[j][relation.keyFrom]]) {
            objsByKeys[relation.keyFrom][objs[j][relation.keyFrom]] = [];
          }
          objsByKeys[relation.keyFrom][objs[j][relation.keyFrom]].push(objs[j]);
        }
        keyVals[relation.keyFrom] = Object.keys(objsByKeys[relation.keyFrom]);
      }

      if (keyVals[relation.keyFrom].length > 0) {
        // deep clone is necessary since inq seems to change the processed array
        const keysToBeProcessed = {};
        const inValues = [];
        for (let f = 0; f < keyVals[relation.keyFrom].length; f++) {
          keysToBeProcessed[keyVals[relation.keyFrom][f]] = true;
          if (keyVals[relation.keyFrom][f] !== 'null') {
            inValues.push(keyVals[relation.keyFrom][f]);
          }
        }

        req['where'][relation.keyTo] = {
          inq: inValues
        };
        req['include'] = subInclude;

        return function(clbk) {
          relation.modelTo.all(req, function(err, objsIncluded) {
            if (err) {
              return clbk(err);
            }
            for (let i = 0; i < objsIncluded.length; i++) {
              delete keysToBeProcessed[objsIncluded[i][relation.keyTo]];
              const objectsFrom = objsByKeys[relation.keyFrom][objsIncluded[i][relation.keyTo]];
              for (let j = 0; j < objectsFrom.length; j++) {
                if (!objectsFrom[j].__cachedRelations) {
                  objectsFrom[j].__cachedRelations = {};
                }
                if (relation.multiple) {
                  if (!objectsFrom[j].__cachedRelations[relationName]) {
                    objectsFrom[j].__cachedRelations[relationName] = [];
                  }
                  objectsFrom[j].__cachedRelations[relationName].push(objsIncluded[i]);
                } else {
                  objectsFrom[j].__cachedRelations[relationName] = objsIncluded[i];
                }
              }
            }

            // No relation have been found for these keys
            for (const key in keysToBeProcessed) {
              const objectsFromRelation = objsByKeys[relation.keyFrom][key];
              for (let n = 0; n < objectsFromRelation.length; n++) {
                if (!objectsFromRelation[n].__cachedRelations) {
                  objectsFromRelation[n].__cachedRelations = {};
                }
                objectsFromRelation[n].__cachedRelations[relationName] = relation.multiple ? [] : null;
              }
            }
            clbk(null, objsIncluded);
          });
        };
      }
      return null;
    }

    return handleCallback(promise, callback);
  }

  /**
   * String representation
   * @returns {string} - Model string
   */
  static toString() {
    return '[Model ' + this.modelName + ']';
  }

  /**
   * Destroy a record by ID
   * @param {*} id - Record ID
   * @param {Function} [callback] - Callback (err)
   * @returns {Promise<void>} - Promise resolving when destroyed
   */
  static destroyById(id, callback) {
    const Model = this;

    const deferred = stillConnecting(this.schema, this, arguments, this.destroyById);
    if (deferred) {
      return deferred;
    }

    id = getInstanceId(id);

    const promise = (async () => {
      const inst = await Model.findById(id);
      if (!inst) {
        throw new utils.errors.NotFoundError('Record not found', Model.modelName, id);
      }

      return new Promise((resolve, reject) => {
        inst.destroy((err) => {
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        });
      });
    })();

    return handleCallback(promise, callback);
  }

  /**
   * Remove records matching condition
   * @param {Object} params - Remove conditions
   * @param {Function} [callback] - Callback (err)
   * @returns {Promise<void>|Query} - Promise or Query builder
   */
  static remove(params, callback) {
    const Model = this;

    // Return Query builder if no callback
    if (typeof callback === 'undefined') {
      return new Query(this.schema.models[this.modelName], 'remove', params);
    }

    const deferred = stillConnecting(this.schema, this, arguments, this.remove);
    if (deferred) {
      return deferred;
    }

    const promise = new Promise((resolve, reject) => {
      // the condition of `remove({name: 'x'})` is the `where` of the filter the adapters take
      Model.schema.adapter.remove(Model.modelName, utils.filterOf(params), (err) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });

    return handleCallback(promise, callback);
  }

  /**
   * Update records matching filter
   * @param {Object} filter - Update conditions
   * @param {Object} data - Data to update
   * @param {Object} [options] - Update options
   * @param {Function} [callback] - Callback (err, {affected: count})
   * @returns {Promise<{affected: number}>} - Promise resolving to affected count
   */
  static update(filter, data, options, callback) {
    const Model = this;

    const deferred = stillConnecting(this.schema, this, arguments, this.update);
    if (deferred) {
      return deferred;
    }

    // Handle options/callback arguments
    if (typeof options === 'function') {
      callback = options;
      options = null;
    }

    const promise = new Promise((resolve, reject) => {
      if (!Model.schema.adapter.update) {
        reject(new utils.errors.AdapterError('Method update undefined for this adapter', Model.schema.name));
        return;
      }

      // only an adapter that declares the options takes them
      const args = [Model.modelName, filter, data];
      if (options && Model.schema.adapter.update.length > 4) {
        args.push(options);
      }

      args.push((err, affected) => {
        if (err) {
          reject(err);
        } else {
          resolve({ affected: affectedRows(affected) });
        }
      });

      Model.schema.adapter.update.apply(Model.schema.adapter, args);
    });

    return handleCallback(promise, callback);
  }

  /**
   * Create an index
   * @param {string|Object} fields - Index fields
   * @param {Object} params - Index parameters
   * @param {Function} [callback] - Callback (err, result)
   * @returns {Promise} - Promise resolving when index created
   */
  static ensureIndex(fields, params, callback) {
    const Model = this;

    const deferred = stillConnecting(this.schema, this, arguments, this.ensureIndex);
    if (deferred) {
      return deferred;
    }

    const promise = new Promise((resolve, reject) => {
      if (typeof params !== 'object') {
        reject(new Error('Model::ensureIndex requires params argument'));
        return;
      }

      if (typeof Model.schema.adapter.ensureIndex === 'undefined') {
        reject(new utils.errors.AdapterError('Model::ensureIndex not defined for this adapter', Model.schema.name));
        return;
      }

      Model.schema.adapter.ensureIndex(Model.modelName, fields, params, (err, result) => {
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
   * Declare hasMany relationship
   * @param {Function} anotherClass - Related class
   * @param {Object} params - Relationship configuration
   */
  static hasMany(anotherClass, params) {
    const methodName = params.as || pluralize(anotherClass.modelName);
    const fk = params.foreignKey;

    this.relations[methodName] = {
      type: 'hasMany',
      keyFrom: 'id',
      keyTo: fk,
      modelTo: anotherClass,
      multiple: true
    };

    // Define scope on prototype
    defineScope(this.prototype, anotherClass, methodName, function() {
      const x = {};
      let id;
      if (this.id && typeof this.id === 'object') {
        id = this.id.toString();
      } else {
        id = this.id;
      }
      x[fk] = id;
      return { where: x };
    }, {
      find: find,
      update: update,
      destroy: destroy,
      remove: remove
    });

    // Define foreign key on related class
    anotherClass.schema.defineForeignKey(anotherClass.modelName, fk);

    function find(query, callback) {
      if (!callback && typeof query === 'function') {
        callback = query;
        query = { where: {} };
      } else {
        if (!query.where) {
          query.where = {};
        }
      }
      query.where[fk] = typeof this.id === 'object' ? this.id.toString() : this.id;
      anotherClass.all(query, (err, inst) => {
        if (err) {
          return callback(err);
        }
        callback(null, inst);
      });
    }

    function update(query, data, callback) {
      if (!query.where) {
        query.where = {};
      }
      query.where[fk] = typeof this.id === 'object' ? this.id.toString() : this.id;
      anotherClass.update(query, data, (err, inst) => {
        if (err) {
          return callback(err);
        }
        callback(null, inst);
      });
    }

    function remove(query, callback) {
      if (!callback && typeof query === 'function') {
        callback = query;
        query = { where: {} };
      } else {
        if (!query.where) {
          query.where = {};
        }
      }
      query.where[fk] = typeof this.id === 'object' ? this.id.toString() : this.id;
      anotherClass.remove(query, (err, inst) => {
        if (err) {
          return callback(err);
        }
        callback(null, inst);
      });
    }

    function destroy(id, callback) {
      id = typeof id === 'object' ? id.toString() : id;
      this.findById(id, (err, inst) => {
        if (err) {return callback(err);}
        if (inst) {
          inst.destroy(callback);
        } else {
          callback(new Error('Not found'));
        }
      });
    }
  }

  /**
   * Declare belongsTo relationship
   * @param {Function} anotherClass - Related class
   * @param {Object} params - Relationship configuration
   */
  static belongsTo(anotherClass, params) {
    const modelName = this.modelName;
    const methodName = params.as;
    const fk = params.foreignKey;

    this.relations[params['as']] = {
      type: 'belongsTo',
      keyFrom: params['foreignKey'],
      keyTo: 'id',
      modelTo: anotherClass,
      multiple: false
    };

    this.schema.defineForeignKey(modelName, fk);
    this.prototype['__finders__'] = this.prototype['__finders__'] || {};

    this.prototype['__finders__'][methodName] = function(id, cb) {
      if (id === null) {
        cb(null, null);
        return;
      }
      anotherClass.findById(id, (err, inst) => {
        if (!inst) {
          return cb(new Error(modelName + ' belongsTo ' + anotherClass.modelName + ' via foreign key ' + fk + ' error'));
        }
        const sid = typeof inst.id === 'object' ? inst.id.toString() : inst.id;
        const fid = typeof this[fk] === 'object' ? this[fk].toString() : this[fk];
        if (err) {
          return cb(err);
        }
        if (!inst) {return cb(null, null);}
        if (sid === fid) {
          cb(null, inst);
        } else {
          cb(new Error('Permission denied'));
        }
      });
    };

    this.prototype[methodName] = function(refresh, p) {
      if (arguments.length === 1) {
        p = refresh;
        refresh = false;
      } else if (arguments.length > 2) {
        throw new Error("Method can't be called with more than two arguments");
      }
      const self = this;
      let cachedValue;
      if (!refresh && this.__cachedRelations && (typeof this.__cachedRelations[methodName] !== 'undefined')) {
        cachedValue = this.__cachedRelations[methodName];
      }
      if (p instanceof AbstractClass) { // acts as setter
        this[fk] = p.id;
        this.__cachedRelations[methodName] = p;
      } else if (typeof p === 'function') { // acts as async getter
        if (typeof cachedValue === 'undefined') {
          this.__finders__[methodName].apply(self, [this[fk], (err, inst) => {
            if (!err) {
              self.__cachedRelations[methodName] = inst;
            }
            p(err, inst);
          }]);
          return this[fk];
        } else {
          p(null, cachedValue);
          return cachedValue;
        }
      } else if (typeof p === 'undefined') { // acts as sync getter
        return this[fk];
      } else { // setter
        this[fk] = p;
        delete this.__cachedRelations[methodName];
      }
    };
  }

  /**
   * Define a scope
   * @param {string} name - Scope name
   * @param {Object} params - Scope parameters
   */
  static scope(name, params) {
    defineScope(this, this, name, params);
  }
}

/**
 * Define a scope on a class
 * @param {Object} cls - Class to define scope on
 * @param {Object} targetClass - Target class for the scope
 * @param {string} name - Scope name
 * @param {Object|Function} params - Scope parameters
 * @param {Object} [methods] - Additional methods
 */
function defineScope(cls, targetClass, name, params, methods) {
  // Collect meta info about scope
  if (!cls._scopeMeta) {
    cls._scopeMeta = {};
  }

  // Only makes sense to add scope in meta if base and target classes are same
  if (cls === targetClass) {
    cls._scopeMeta[name] = params;
  } else {
    if (!targetClass._scopeMeta) {
      targetClass._scopeMeta = {};
    }
  }

  Object.defineProperty(cls, name, {
    enumerable: false,
    configurable: true,
    get: function() {
      const self = this;
      const f = function caller(condOrRefresh, cb) {
        let actualCond = {};
        let actualRefresh = false;
        let saveOnCache = true;
        if (arguments.length === 1) {
          cb = condOrRefresh;
        } else if (arguments.length === 2) {
          if (typeof condOrRefresh === 'boolean') {
            actualRefresh = condOrRefresh;
          } else {
            actualCond = condOrRefresh;
            actualRefresh = true;
            saveOnCache = false;
          }
        } else {
          throw new Error('Method can be only called with one or two arguments');
        }

        if (!this.__cachedRelations || (typeof this.__cachedRelations[name] === 'undefined') || actualRefresh) {
          return targetClass.all(mergeParams(actualCond, caller._scope), (err, data) => {
            // only an instance keeps what a scope found; called on the class
            // itself there is nothing to keep it in, and the scope answers
            // from the database every time
            if (!err && saveOnCache && self.__cachedRelations) {
              self.__cachedRelations[name] = data;
            }
            cb(err, data);
          });
        } else {
          cb(null, this.__cachedRelations[name]);
        }
      };

      f._scope = typeof params === 'function' ? params.call(this) : params;
      f.build = build;
      f.create = create;
      f.destroy = destroy;
      f.destroyAll = destroyAll;
      for (const i in methods) {
        f[i] = methods[i].bind(this);
      }

      // Define sub-scopes
      Object.keys(targetClass._scopeMeta).forEach((name) => {
        Object.defineProperty(f, name, {
          enumerable: false,
          get: function() {
            mergeParams(f._scope, targetClass._scopeMeta[name]);
            return f;
          }
        });
      });
      return f;
    }
  });

  function build(data) {
    return new targetClass(mergeParams(this._scope, {
      where: data || {}
    }).where);
  }

  function create(data, cb) {
    if (typeof data === 'function') {
      cb = data;
      data = {};
    }
    this.build(data).save(cb);
  }

  function destroy(id, callback) {
    if (callback) {
      // TODO: implement
      callback();
    }
  }

  function destroyAll(callback) {
    targetClass.all(this._scope, (err, data) => {
      if (err) {
        callback(err);
      } else {
        (function loopOfDestruction(data) {
          if (data.length > 0) {
            data.shift().destroy((err) => {
              if (err && callback) {callback(err);}
              loopOfDestruction(data);
            });
          } else {
            if (callback) {callback();}
          }
        }(data));
      }
    });
  }

  function mergeParams(base, update) {
    if (update && !update.where) {
      update = { where: update };
    }
    if (update.where) {
      base.where = helpers.merge(base.where, update.where);
    }
    // Overwrite order
    if (update.order) {
      base.order = update.order;
    }
    return base;
  }
}

// Apply Hookable mixin - copy trigger method to prototype
AbstractClass.prototype.trigger = Hookable.prototype.trigger;

// Apply Validatable static methods
Object.getOwnPropertyNames(Validatable).forEach((name) => {
  if (name !== 'length' && name !== 'name' && name !== 'prototype') {
    const descriptor = Object.getOwnPropertyDescriptor(Validatable, name);
    if (descriptor) {
      Object.defineProperty(AbstractClass, name, descriptor);
    }
  }
});

// Apply Validatable prototype methods
Object.getOwnPropertyNames(Validatable.prototype).forEach((name) => {
  if (name !== 'constructor') {
    const descriptor = Object.getOwnPropertyDescriptor(Validatable.prototype, name);
    if (descriptor) {
      Object.defineProperty(AbstractClass.prototype, name, descriptor);
    }
  }
});

// Apply Hookable static properties
Object.getOwnPropertyNames(Hookable).forEach((name) => {
  if (name !== 'length' && name !== 'name' && name !== 'prototype') {
    const descriptor = Object.getOwnPropertyDescriptor(Hookable, name);
    if (descriptor) {
      Object.defineProperty(AbstractClass, name, descriptor);
    }
  }
});

exports.AbstractClass = AbstractClass;
