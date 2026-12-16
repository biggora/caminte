/**
 * Module dependencies
 */
const utils = require('./utils');
const { AbstractClass } = require('./abstract-class');
const { getState } = utils;
const path = require('path');
const EventEmitter = require('events').EventEmitter;
const fs = require('fs');
const adapterRegistry = require('./adapter-registry.json');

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
 * Standardize property definitions
 * @param {Object} properties - Properties object
 * @param {Object} settings - Settings object
 * @throws {Error} - When a property has a name every object has
 */
function standartize(properties, settings) {
  Object.keys(properties).forEach((key) => {
    if (utils.isUnsafeKey(key)) {
      throw new Error('Property name "' + key + '" cannot be used in a model: every object has it');
    }
    const v = properties[key];
    if (typeof v === 'function' || Array.isArray(v)) {
      properties[key] = { type: v };
    }
  });
  // TODO: add timestamps fields
  // when present in settings: {timestamps: true}
  // or {timestamps: {created: 'created_at', updated: false}}
  // by default property names: createdAt, updatedAt
}

/**
 * Define hidden property
 * @param {Object} where - Target object
 * @param {string} property - Property name
 * @param {*} value - Property value
 */
function hiddenProperty(where, property, value) {
  Object.defineProperty(where, property, {
    writable: false,
    enumerable: false,
    configurable: false,
    value
  });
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
 * Report a failed adapter initialisation.
 *
 * Synchronous failures (the constructor has not returned yet, typically a
 * missing driver module) are thrown, so the caller sees the problem at
 * `new Schema(...)`. Later failures are stored on the schema, emitted as
 * 'connectionError' (which rejects every call queued by the models) and
 * forwarded to 'error' listeners; without a listener the message is only
 * logged, because an unhandled 'error' event would crash the process.
 *
 * @param {Object} schema - Schema instance
 * @param {Error} err - Connection error
 * @param {boolean} synchronous - Whether the Schema constructor is still running
 */
function reportConnectionError(schema, err, synchronous) {
  if (synchronous) {
    throw err;
  }
  schema.connectError = err;
  schema.emit('connectionError', err);
  if (schema.listenerCount('error') > 0) {
    schema.emit('error', err);
  } else {
    utils.security.safeErrorLog(err, schema.name, false);
  }
}

/**
 * Resolves when the schema is connected and rejects with the connection
 * error when it failed: what does not go through a model method waits for
 * the connection the same way as the model methods do.
 *
 * @param {Object} schema - Schema instance
 * @returns {Promise<void>}
 */
function whenConnected(schema) {
  return new Promise((resolve, reject) => {
    const onConnected = () => {
      schema.removeListener('connectionError', onConnectionError);
      resolve();
    };
    const onConnectionError = (err) => {
      schema.removeListener('connected', onConnected);
      reject(err);
    };
    if (schema.connected) {
      resolve();
    } else if (schema.connectError) {
      onConnectionError(schema.connectError);
    } else {
      schema.once('connected', onConnected);
      schema.once('connectionError', onConnectionError);
    }
  });
}

/**
 * Schema - adapter-specific classes factory.
 *
 * All classes in a single schema share the same adapter type and
 * one database connection.
 *
 * @class Schema
 * @extends EventEmitter
 *
 * @param {string|Object} name - Type of schema adapter (mysql, mongoose, redis, etc.)
 *                               or an adapter object
 * @param {Object} settings - Database-specific settings for connection
 * @param {string} [settings.host] - Database host
 * @param {number} [settings.port] - Database port
 * @param {string} [settings.username] - Database username
 * @param {string} [settings.password] - Database password
 * @param {string} [settings.database] - Database name
 * @param {boolean} [settings.debug=false] - Enable debug logging
 *
 * @example Schema creation, waiting for connection callback
 * ```
 * const schema = new Schema('mysql', { database: 'myapp_test' });
 * schema.define(...);
 * schema.on('connected', function () {
 *     // work with database
 * });
 * ```
 */
class Schema extends EventEmitter {
  /**
   * Static Text type
   */
  static Text = function Text() {};

  /**
   * Static JSON type
   */
  static JSON = function JSON() {};

  /**
   * Create a new Schema instance
   * @param {string|Object} name - Adapter name or object
   * @param {Object} settings - Database settings
   */
  constructor(name, settings) {
    super();

    const schema = this;

    // a call made before the connection listens for `connected` and
    // `connectionError` until then; there can be any number of them at
    // the start of an application, and each one goes away on its own
    schema.setMaxListeners(0);

    // Normalize names, not case-sensitive paths or adapter objects.
    if (typeof name === 'string' && !path.isAbsolute(name)) {
      name = name.toLowerCase();
      for (const canonical of Object.keys(adapterRegistry)) {
        if (adapterRegistry[canonical].aliases.includes(name)) {
          name = canonical;
          break;
        }
      }
    }

    // Save configuration
    schema.name = name;
    schema.settings = settings;

    // Disconnected by default
    schema.connected = false;
    // Last connection error, kept so calls made after a failed
    // connection are rejected instead of waiting forever
    schema.connectError = null;

    // Create blank models pool
    schema.models = {};
    schema.definitions = {};

    // Define schema types (instance properties)
    schema.Text = function Text() {};
    schema.JSON = schema.Json = function JSON() {};
    schema.Float = function Float() {};
    schema.Real = schema.Double = function Real() {};
    schema.Int = schema.Integer = function Integer() {};
    schema.UUID = schema.Uuid = function UUID() {};
    schema.TimeUUID = schema.TimeUuid = function TimeUUID() {};
    schema.CounterColumn = function CounterColumn() {};
    schema.Blob = schema.Bytes = function Blob() {};

    schema.Date = schema.Timestamp = Date;
    schema.Boolean = schema.Tinyint = Boolean;
    schema.Number = Number;
    schema.String = schema.Varchar = String;

    // Initialise schema using adapter
    let adapter;
    try {
      if (typeof name === 'object' && name !== null) {
        adapter = name;
        schema.name = adapter.name;
      } else if (typeof name === 'string' && path.isAbsolute(name)) {
        adapter = require(name);
      } else if (typeof name === 'string' && (Object.hasOwn(adapterRegistry, name) ||
        fs.existsSync(path.join(__dirname, 'adapters', name + '.js')))) {
        // Preserve legacy file-based names in addition to registered adapters.
        adapter = require('./adapters/' + name);
      } else {
        const module = 'caminte-' + name;
        let filename;
        try {
          filename = require.resolve(module);
        } catch (cause) {
          if (cause.code !== 'MODULE_NOT_FOUND' || !cause.message.startsWith("Cannot find module '" + module + "'")) {
            throw cause;
          }
          const error = new utils.errors.AdapterError('Adapter ' + name + ' is not defined. Built-in adapters: ' +
            Object.keys(adapterRegistry).join(', ') + '. For an external adapter, use its documented caminte-<name> package.', name, cause);
          error.code = utils.errorCodes.UNKNOWN_ADAPTER;
          error.module = module;
          throw error;
        }
        adapter = require(filename);
      }
    } catch (error) {
      if (error instanceof utils.errors.AdapterError && error.code === utils.errorCodes.DRIVER_NOT_INSTALLED && error.adapter === null) {
        error.adapter = schema.name;
      }
      throw error;
    }

    // An error reported while the constructor is still running (e.g. the
    // driver module is not installed) is thrown to the caller of `new Schema`;
    // a failure reported later is delivered to the schema's 'error' listeners
    // and rejects every operation queued until the connection is ready.
    let synchronous = true;

    adapter.initialize(schema, function(err) {
      if (err) {
        reportConnectionError(schema, err, synchronous);
        return;
      }

      // Verify adapter was set up correctly
      if (!schema.adapter) {
        reportConnectionError(schema, new Error('Adapter is not defined correctly: it should create `adapter` member of schema'), synchronous);
        return;
      }

      schema.adapter.log = function(query, start) {
        schema.log(query, start);
      };

      schema.adapter.logger = function(query) {
        const t1 = Date.now();
        const log = schema.log.bind(schema);
        return function(q) {
          log(q || query, t1);
        };
      };

      const res = getState(schema);
      if (res instanceof Error) {
        reportConnectionError(schema, res, synchronous);
        return;
      }
      schema.connectError = null;
      schema.connected = true;
      schema.emit('connected');
    });
    synchronous = false;
  }

  /**
   * Define a model class
   *
   * @param {string} className - Name of the model class
   * @param {Object} properties - Hash of class properties
   * @param {Object} [settings] - Additional configuration
   * @returns {Function} - The newly created model class
   *
   * @example Simple case
   * ```
   * const User = schema.define('User', {
   *     email: String,
   *     password: String,
   *     birthDate: Date,
   *     activated: Boolean
   * });
   * ```
   *
   * @example More advanced case
   * ```
   * const User = schema.define('User', {
   *     email: { type: String, limit: 150, index: true },
   *     password: { type: String, limit: 50 },
   *     birthDate: Date,
   *     registrationDate: { type: Date, default: function() { return new Date(); }},
   *     activated: { type: Boolean, default: false }
   * });
   * ```
   */
  define(className, properties, settings) {
    const schema = this;
    const args = Array.prototype.slice.call(arguments);

    if (!className) {
      throw new Error('Class name required');
    }
    if (typeof className !== 'string' || utils.isUnsafeKey(className)) {
      throw new Error('Invalid model name: ' + className);
    }
    if (args.length === 1) {
      properties = {};
      args.push(properties);
    }
    if (args.length === 2) {
      settings = {};
      args.push(settings);
    }

    standartize(properties, settings);

    // Every class can receive hash of data as optional param
    // Use ES6 class extending AbstractClass for proper inheritance
    const NewClass = class ModelConstructor extends AbstractClass {
      constructor(data) {
        super(data);
      }
    };

    hiddenProperty(NewClass, 'schema', schema);
    hiddenProperty(NewClass, 'modelName', className);
    hiddenProperty(NewClass, 'cache', {});
    hiddenProperty(NewClass, 'mru', []);
    hiddenProperty(NewClass, 'relations', {});

    // Copy enumerable static properties from AbstractClass
    for (const i in AbstractClass) {
      if (!Object.prototype.hasOwnProperty.call(NewClass, i)) {
        NewClass[i] = AbstractClass[i];
      }
    }

    NewClass.getter = {};
    NewClass.setter = {};

    // Store class in model pool
    this.models[className] = NewClass;
    this.definitions[className] = {
      properties,
      settings
    };

    // Pass control to adapter
    this.adapter.define({
      model: NewClass,
      properties,
      settings
    });

    // caminte's own integer key: the model names no primary keys, or names
    // `id` without declaring it. A model that declares `id` and names it a
    // primary key brings its own id column, and reads and writes `id` itself.
    if (!settings.primaryKeys ||
        (!Object.prototype.hasOwnProperty.call(properties, 'id') && utils.primaryKeysNameId(settings))) {
      Object.defineProperty(NewClass.prototype, 'id', {
        get: function() {
          return this.__data.id;
        },
        enumerable: true,
        configurable: true
      });
      properties.id = properties.id || { type: Number };
    }

    NewClass.forEachProperty = function(cb) {
      Object.keys(properties).forEach(cb);
    };

    NewClass.registerProperty = function(attr) {
      Object.defineProperty(NewClass.prototype, attr, {
        get: function() {
          if (NewClass.getter[attr]) {
            return NewClass.getter[attr].call(this);
          } else {
            return this.__data[attr];
          }
        },
        set: function(value) {
          if (NewClass.setter[attr]) {
            NewClass.setter[attr].call(this, value);
          } else {
            this.__data[attr] = value;
          }
        },
        configurable: true,
        enumerable: true
      });

      Object.defineProperty(NewClass.prototype, attr + '_was', {
        get: function() {
          return this.__dataWas[attr];
        },
        enumerable: false,
        configurable: true
      });

      Object.defineProperty(NewClass.prototype, '_' + attr, {
        get: function() {
          return this.__data[attr];
        },
        set: function(value) {
          this.__data[attr] = value;
        },
        configurable: true,
        enumerable: false
      });
    };

    NewClass.forEachProperty(NewClass.registerProperty);

    return NewClass;
  }

  /**
   * Define a single property on a model
   *
   * @param {string} model - Name of the model
   * @param {string} prop - Name of the property
   * @param {Object} params - Property settings
   */
  defineProperty(model, prop, params) {
    this.definitions[model].properties[prop] = params;
    this.models[model].registerProperty(prop);
    if (this.adapter.defineProperty) {
      this.adapter.defineProperty(model, prop, params);
    }
  }

  /**
   * Extend existing model with additional properties
   *
   * @param {string} model - Name of the model
   * @param {Object} props - Hash of properties to add
   *
   * @example
   * ```
   * // extend the content model with competition attributes
   * db.extendModel('Content', {
   *   competitionType: String,
   *   expiryDate: { type: Date, index: true },
   *   isExpired: { type: Boolean, index: true }
   * });
   * ```
   */
  extendModel(model, props) {
    standartize(props, {});
    Object.keys(props).forEach((propName) => {
      const definition = props[propName];
      this.defineProperty(model, propName, definition);
    });
  }

  /**
   * Drop each model table and re-create.
   * It waits for the connection of the schema; a failed connection
   * is reported with its error.
   * This method makes sense only for SQL adapters.
   *
   * @warning All data will be lost! Use autoupdate if you need your data.
   *
   * @param {Function} [cb] - Callback
   * @returns {Promise<void>} - Promise resolving when migration complete
   */
  automigrate(cb) {
    const schema = this;
    schema.freeze();

    const promise = whenConnected(schema).then(() => new Promise((resolve, reject) => {
      if (schema.adapter.automigrate) {
        schema.adapter.automigrate((err) => {
          if (err) {reject(err);}
          else {resolve();}
        });
      } else {
        resolve();
      }
    }));

    return handleCallback(promise, cb);
  }

  /**
   * Update existing database tables.
   * It waits for the connection of the schema; a failed connection
   * is reported with its error.
   * This method makes sense only for SQL adapters.
   *
   * @param {Function} [cb] - Callback
   * @returns {Promise<void>} - Promise resolving when update complete
   */
  autoupdate(cb) {
    const schema = this;
    schema.freeze();

    const promise = whenConnected(schema).then(() => new Promise((resolve, reject) => {
      if (schema.adapter.autoupdate) {
        schema.adapter.autoupdate((err) => {
          if (err) {reject(err);}
          else {resolve();}
        });
      } else {
        resolve();
      }
    }));

    return handleCallback(promise, cb);
  }

  /**
   * Check whether migrations are needed.
   * It waits for the connection of the schema; a failed connection
   * is reported with its error.
   * This method makes sense only for SQL adapters.
   *
   * @param {Function} [cb] - Callback
   * @returns {Promise<boolean>} - Promise resolving to true if schema is current
   */
  isActual(cb) {
    const schema = this;
    schema.freeze();

    const promise = whenConnected(schema).then(() => new Promise((resolve, reject) => {
      if (schema.adapter.isActual) {
        schema.adapter.isActual((err, actual) => {
          if (err) {reject(err);}
          else {resolve(actual);}
        });
      } else {
        resolve(true);
      }
    }));

    return handleCallback(promise, cb);
  }

  /**
   * Log benchmarked message. Do not redefine this method, if you need to grab
   * schema logs, use `schema.on('log', ...)` emitter event
   *
   * @param {string} sql - SQL query
   * @param {Date} t - Start time
   * @private used by adapters
   */
  log(sql, t) {
    this.emit('log', sql, t);
  }

  /**
   * Freeze schema. Behavior depends on adapter.
   */
  freeze() {
    if (this.adapter.freezeSchema) {
      this.adapter.freezeSchema();
    }
  }

  /**
   * Return table name for specified model
   *
   * @param {string} modelName - Name of the model
   * @returns {string} - Table name
   */
  tableName(modelName) {
    return this.definitions[modelName].settings.table =
      this.definitions[modelName].settings.table || modelName;
  }

  /**
   * Define a foreign key
   *
   * @param {string} className - Model class name
   * @param {string} key - Name of the key field
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<void>} - Promise resolving when foreign key defined
   */
  defineForeignKey(className, key, callback) {
    const schema = this;

    // Quit if key already defined
    if (this.definitions[className].properties[key]) {
      const promise = Promise.resolve();
      return handleCallback(promise, callback);
    }

    const promise = new Promise((resolve, reject) => {
      if (schema.adapter.defineForeignKey) {
        schema.adapter.defineForeignKey(className, key, (err, keyType) => {
          if (err) {
            reject(err);
            return;
          }
          schema.definitions[className].properties[key] = { type: keyType };
          schema.models[className].registerProperty(key);
          resolve();
        });
      } else {
        schema.definitions[className].properties[key] = { type: Number };
        schema.models[className].registerProperty(key);
        resolve();
      }
    });

    return handleCallback(promise, callback);
  }

  /**
   * Start a transaction
   *
   * @param {Object} params - Transaction parameters
   * @param {Function} [callback] - Optional callback
   * @returns {Promise} - Promise resolving when transaction started
   */
  begin(params, callback) {
    const schema = this;

    const promise = new Promise((resolve, reject) => {
      if (typeof schema.adapter.begin === 'undefined') {
        reject(new utils.errors.AdapterError('TRANSACTION::begin method not defined for this adapter', schema.name));
      } else {
        schema.adapter.begin(params, (err, result) => {
          if (err) {reject(err);}
          else {resolve(result);}
        });
      }
    });

    return handleCallback(promise, callback);
  }

  /**
   * Commit a transaction
   *
   * @param {Object} params - Transaction parameters
   * @param {Function} [callback] - Optional callback
   * @returns {Promise} - Promise resolving when transaction committed
   */
  commit(params, callback) {
    const schema = this;

    const promise = new Promise((resolve, reject) => {
      if (typeof schema.adapter.commit === 'undefined') {
        reject(new utils.errors.AdapterError('TRANSACTION::commit method not defined for this adapter', schema.name));
      } else {
        schema.adapter.commit(params, (err, result) => {
          if (err) {reject(err);}
          else {resolve(result);}
        });
      }
    });

    return handleCallback(promise, callback);
  }

  /**
   * Rollback a transaction
   *
   * @param {Object} params - Transaction parameters
   * @param {Function} [callback] - Optional callback
   * @returns {Promise} - Promise resolving when transaction rolled back
   */
  rollback(params, callback) {
    const schema = this;

    const promise = new Promise((resolve, reject) => {
      if (typeof schema.adapter.rollback === 'undefined') {
        reject(new utils.errors.AdapterError('TRANSACTION::rollback method not defined for this adapter', schema.name));
      } else {
        schema.adapter.rollback(params, (err, result) => {
          if (err) {reject(err);}
          else {resolve(result);}
        });
      }
    });

    return handleCallback(promise, callback);
  }

  /**
   * Close database connection
   *
   * @param {Function} [callback] - Optional callback
   * @returns {Promise<void>} - Promise resolving when disconnected
   */
  disconnect(callback) {
    const schema = this;

    const promise = new Promise((resolve, reject) => {
      if (typeof schema.adapter.disconnect === 'function') {
        schema.connected = false;
        // Some adapters support callback in disconnect
        if (schema.adapter.disconnect.length > 0) {
          schema.adapter.disconnect((err) => {
            if (err) {reject(err);}
            else {resolve();}
          });
        } else {
          schema.adapter.disconnect();
          resolve();
        }
      } else {
        resolve();
      }
    });

    return handleCallback(promise, callback);
  }

  /**
   * Returns an array of model names created on this Schema instance.
   *
   * @returns {Array<string>} - Array of model names
   */
  modelNames() {
    return Object.keys(this.models);
  }

  /**
   * Retrieve a model by name.
   *
   * @param {string} name - Model name
   * @param {Object} [schema] - Schema definition (ignored for retrieval)
   * @returns {Function|undefined} - The model class or undefined
   */
  model(name, schema) {
    if (typeof schema === 'string') {
      schema = false;
    }

    if (typeof schema === 'object') {
      // This would create a new schema, but we just return the model
      // schema = new Schema(schema);
    }

    return this.models[name];
  }
}

exports.Schema = Schema;
