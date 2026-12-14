/**
 * Handle dual callback/promise API
 * @param {Promise} promise - The promise to wrap
 * @param {Function} [callback] - Optional callback
 * @returns {Promise} - The original promise
 */
function handleCallback(promise, callback) {
  if (callback && typeof callback === 'function') {
    promise
      .then((result) => callback(result)) // isValid callback takes single boolean
      .catch(() => callback(false));
  }
  return promise;
}

// ========================
// Validator Implementations
// ========================

/**
 * Presence validator
 * @param {string} attr - Attribute name
 * @param {Object} conf - Configuration
 * @param {Function} err - Error callback
 */
function validatePresence(attr, conf, err) {
  if (blank(this[attr])) {
    err();
  }
}

/**
 * Length validator
 * @param {string} attr - Attribute name
 * @param {Object} conf - Configuration
 * @param {Function} err - Error callback
 */
function validateLength(attr, conf, err) {
  if (nullCheck.call(this, attr, conf, err)) {return;}

  const len = this[attr].length;
  if (conf.min && len < conf.min) {
    err('min');
  }
  if (conf.max && len > conf.max) {
    err('max');
  }
  if (conf.is && len !== conf.is) {
    err('is');
  }
}

/**
 * Numericality validator
 * @param {string} attr - Attribute name
 * @param {Object} conf - Configuration
 * @param {Function} err - Error callback
 */
function validateNumericality(attr, conf, err) {
  if (nullCheck.call(this, attr, conf, err)) {return;}

  if (typeof this[attr] !== 'number') {
    return err('number');
  }
  if (conf.int && this[attr] !== Math.round(this[attr])) {
    return err('int');
  }
}

/**
 * Inclusion validator
 * @param {string} attr - Attribute name
 * @param {Object} conf - Configuration
 * @param {Function} err - Error callback
 */
function validateInclusion(attr, conf, err) {
  if (nullCheck.call(this, attr, conf, err)) {return;}

  if (!~conf.in.indexOf(this[attr])) {
    err();
  }
}

/**
 * Exclusion validator
 * @param {string} attr - Attribute name
 * @param {Object} conf - Configuration
 * @param {Function} err - Error callback
 */
function validateExclusion(attr, conf, err) {
  if (nullCheck.call(this, attr, conf, err)) {return;}

  if (~conf.in.indexOf(this[attr])) {
    err();
  }
}

/**
 * Format validator
 * @param {string} attr - Attribute name
 * @param {Object} conf - Configuration
 * @param {Function} err - Error callback
 */
function validateFormat(attr, conf, err) {
  if (nullCheck.call(this, attr, conf, err)) {return;}
  if (typeof this[attr] === 'string') {
    if (!this[attr].match(conf['with'])) {
      err();
    }
  } else {
    err();
  }
}

/**
 * Custom validator
 * @param {string} attr - Attribute name
 * @param {Object} conf - Configuration
 * @param {Function} err - Error callback
 * @param {Function} done - Done callback
 */
function validateCustom(attr, conf, err, done) {
  conf.customValidator.call(this, err, done);
}

/**
 * Uniqueness validator
 * @param {string} attr - Attribute name
 * @param {Object} conf - Configuration
 * @param {Function} err - Error callback
 * @param {Function} done - Done callback
 */
function validateUniqueness(attr, conf, err, done) {
  const cond = { where: {} };
  cond.where[attr] = this[attr];
  this.constructor.all(cond, (error, found) => {
    if (error || !found) {
      // Query error - skip uniqueness check
      done();
      return;
    }
    if (found.length > 1) {
      err();
    } else if (found.length === 1 && (!this.id || !found[0].id || found[0].id.toString() !== this.id.toString())) {
      err();
    }
    done();
  });
}

/**
 * Map of validator functions
 */
const validators = {
  presence: validatePresence,
  length: validateLength,
  numericality: validateNumericality,
  inclusion: validateInclusion,
  exclusion: validateExclusion,
  format: validateFormat,
  custom: validateCustom,
  uniqueness: validateUniqueness
};

/**
 * Default error messages
 */
const defaultMessages = {
  presence: "can't be blank",
  length: {
    min: 'too short',
    max: 'too long',
    is: 'length is wrong'
  },
  common: {
    blank: 'is blank',
    'null': 'is null'
  },
  numericality: {
    'int': 'is not an integer',
    'number': 'is not a number'
  },
  inclusion: 'is not included in the list',
  exclusion: 'is reserved',
  uniqueness: 'is not unique'
};

/**
 * Check for null or blank values
 * @param {string} attr - Attribute name
 * @param {Object} conf - Configuration
 * @param {Function} err - Error callback
 * @returns {boolean} - True if null/blank check failed
 */
function nullCheck(attr, conf, err) {
  const isNull = this[attr] === null || !(attr in this);
  if (isNull) {
    if (!conf.allowNull) {
      err('null');
    }
    return true;
  } else {
    if (blank(this[attr])) {
      if (!conf.allowBlank) {
        err('blank');
      }
      return true;
    }
  }
  return false;
}

/**
 * Return true when v is undefined, blank array, null or empty string
 * @param {*} v - Value to check
 * @returns {boolean} - Whether v is blank
 */
function blank(v) {
  if (typeof v === 'undefined') {return true;}
  if (v instanceof Array && v.length === 0) {return true;}
  if (v === null) {return true;}
  if (typeof v === 'string' && v === '') {return true;}
  return false;
}

/**
 * Configure a validation on a class
 * @param {Function} cls - Class to configure
 * @param {string} validation - Validation type
 * @param {IArguments} args - Arguments from configurator
 * @param {Object} opts - Options
 */
function configure(cls, validation, args, opts) {
  if (!cls._validations) {
    Object.defineProperty(cls, '_validations', {
      writable: true,
      configurable: true,
      enumerable: false,
      value: []
    });
  }
  args = [].slice.call(args);
  let conf;
  if (typeof args[args.length - 1] === 'object') {
    conf = args.pop();
  } else {
    conf = {};
  }
  if (validation === 'custom' && typeof args[args.length - 1] === 'function') {
    conf.customValidator = args.pop();
  }
  conf.validation = validation;
  args.forEach((attr) => {
    cls._validations.push([attr, conf, opts]);
  });
}

/**
 * Create a configurator function for a validation type
 * @param {string} name - Validation name
 * @param {Object} [opts] - Options
 * @returns {Function} - Configurator function
 */
function getConfigurator(name, opts) {
  return function() {
    configure(this, name, arguments, opts);
  };
}

/**
 * Clean errors from instance
 * @param {Object} inst - Instance to clean
 */
function cleanErrors(inst) {
  Object.defineProperty(inst, 'errors', {
    enumerable: false,
    configurable: true,
    value: false
  });
}

/**
 * Check if validation should be skipped
 * @param {Object} inst - Instance
 * @param {Object} conf - Configuration
 * @param {string} kind - 'if' or 'unless'
 * @returns {boolean} - True if should skip
 */
function skipValidation(inst, conf, kind) {
  let doValidate = true;
  if (typeof conf[kind] === 'function') {
    doValidate = conf[kind].call(inst);
    if (kind === 'unless') {doValidate = !doValidate;}
  } else if (typeof conf[kind] === 'string') {
    if (typeof inst[conf[kind]] === 'function') {
      doValidate = inst[conf[kind]].call(inst);
      if (kind === 'unless') {doValidate = !doValidate;}
    } else if (Object.prototype.hasOwnProperty.call(inst.__data, conf[kind])) {
      doValidate = inst[conf[kind]];
      if (kind === 'unless') {doValidate = !doValidate;}
    } else {
      doValidate = kind === 'if';
    }
  }
  return !doValidate;
}

/**
 * Run a single validation
 * @param {Object} inst - Instance
 * @param {Array} v - Validation config
 * @param {Function} [cb] - Async callback
 * @returns {boolean} - True if validation failed
 */
function validationFailed(inst, v, cb) {
  const attr = v[0];
  const conf = v[1];
  const opts = v[2] || {};

  if (typeof attr !== 'string') {return false;}

  // Check skip validation conditions (if, unless)
  if (skipValidation(inst, conf, 'if')) {return false;}
  if (skipValidation(inst, conf, 'unless')) {return false;}

  let fail = false;
  const validator = validators[conf.validation];
  const validatorArguments = [];
  validatorArguments.push(attr);
  validatorArguments.push(conf);
  validatorArguments.push(function onerror(kind) {
    let message;
    if (conf.message) {
      message = conf.message;
    }
    if (!message && defaultMessages[conf.validation]) {
      message = defaultMessages[conf.validation];
    }
    if (!message) {
      message = 'is invalid';
    }
    if (kind) {
      if (message[kind]) {
        // Get deeper
        message = message[kind];
      } else if (defaultMessages.common[kind]) {
        message = defaultMessages.common[kind];
      }
    }
    inst.errors.add(attr, message);
    fail = true;
    if (cb) {
      return cb && cb(fail);
    }
  });
  if (cb) {
    validatorArguments.push(function onsuccess() {
      return cb && cb(fail);
    });
  }
  validator.apply(inst, validatorArguments);
  return fail;
}

/**
 * Errors collection class
 */
class Errors {
  /**
   * Add an error for a field
   * @param {string} field - Field name
   * @param {string} message - Error message
   */
  add(field, message) {
    if (!this[field]) {
      this[field] = [message];
    } else {
      this[field].push(message);
    }
  }
}

/**
 * Validatable - Mixin class providing validation functionality
 *
 * Validation configurators are class methods that add validation
 * configs to the class's _validations array. Each validation runs
 * when obj.isValid() is called.
 *
 * Each configurator can accept n params (n-1 field names and one config).
 * Config is an object that depends on the specific validation, but all
 * have a common `message` member.
 *
 * @class Validatable
 *
 * @example Simple validation
 * ```
 * Post.validatesPresenceOf('title', { message: 'can not be blank' });
 * ```
 *
 * @example Validation with multiple messages
 * ```
 * User.validatesLengthOf('password', {
 *   min: 6, max: 20,
 *   message: { min: 'too short', max: 'too long' }
 * });
 * ```
 */
class Validatable {
  /**
   * Validate presence. This validation fails when validated field is blank.
   *
   * Default error message: "can't be blank"
   *
   * @static
   * @example
   * ```
   * Post.validatesPresenceOf('title');
   * Post.validatesPresenceOf('title', { message: 'Can not be blank' });
   * ```
   */
  static validatesPresenceOf = getConfigurator('presence');

  /**
   * Validate length. Three kinds of validations: min, max, is.
   *
   * Default error messages:
   * - min: too short
   * - max: too long
   * - is: length is wrong
   *
   * @static
   * @example
   * ```
   * User.validatesLengthOf('password', { min: 7 });
   * User.validatesLengthOf('email', { max: 100 });
   * User.validatesLengthOf('state', { is: 2 });
   * User.validatesLengthOf('nick', { min: 3, max: 15 });
   * User.validatesLengthOf('password', { min: 7, message: { min: 'too weak' }});
   * ```
   */
  static validatesLengthOf = getConfigurator('length');

  /**
   * Validate numericality.
   *
   * Default error messages:
   * - number: is not a number
   * - int: is not an integer
   *
   * @static
   * @example
   * ```
   * User.validatesNumericalityOf('age', { message: { number: '...' }});
   * User.validatesNumericalityOf('age', { int: true, message: { int: '...' }});
   * ```
   */
  static validatesNumericalityOf = getConfigurator('numericality');

  /**
   * Validate inclusion in set.
   *
   * Default error message: is not included in the list
   *
   * @static
   * @example
   * ```
   * User.validatesInclusionOf('gender', { in: ['male', 'female'] });
   * User.validatesInclusionOf('role', {
   *   in: ['admin', 'moderator', 'user'],
   *   message: 'is not allowed'
   * });
   * ```
   */
  static validatesInclusionOf = getConfigurator('inclusion');

  /**
   * Validate exclusion from set.
   *
   * Default error message: is reserved
   *
   * @static
   * @example
   * ```
   * Company.validatesExclusionOf('domain', { in: ['www', 'admin'] });
   * ```
   */
  static validatesExclusionOf = getConfigurator('exclusion');

  /**
   * Validate format using regex.
   *
   * Default error message: is invalid
   *
   * @static
   * @example
   * ```
   * User.validatesFormatOf('email', { with: /^\S+@\S+\.\S+$/ });
   * ```
   */
  static validatesFormatOf = getConfigurator('format');

  /**
   * Validate using custom validator function.
   *
   * Default error message: is invalid
   *
   * @static
   * @example
   * ```
   * User.validate('name', customValidator, { message: 'Bad name' });
   * function customValidator(err) {
   *   if (this.name === 'bad') err();
   * }
   * ```
   */
  static validate = getConfigurator('custom');

  /**
   * Validate using custom async validator function.
   *
   * Default error message: is invalid
   *
   * @static
   * @example
   * ```
   * User.validateAsync('name', customValidator, { message: 'Bad name' });
   * function customValidator(err, done) {
   *   process.nextTick(() => {
   *     if (this.name === 'bad') err();
   *     done();
   *   });
   * }
   * ```
   */
  static validateAsync = getConfigurator('custom', { async: true });

  /**
   * Validate uniqueness.
   *
   * Default error message: is not unique
   *
   * @static
   * @async
   * @example
   * ```
   * User.validatesUniquenessOf('email');
   * ```
   */
  static validatesUniquenessOf = getConfigurator('uniqueness', { async: true });

  /**
   * Check if this instance is valid.
   *
   * This method performs validation and triggers validation hooks.
   * Before validation, obj.errors collection is cleaned.
   * Each validation can add errors to obj.errors collection.
   * If the collection is not blank, validation failed.
   *
   * @warning This method can be called as sync only when no async validation
   * is configured. It's strongly recommended to run all validations as async.
   *
   * @param {Function} [callback] - Called with (valid: boolean)
   * @returns {Promise<boolean>|boolean} - Promise resolving to validity
   *
   * @example Using callback
   * ```
   * user.isValid(function(valid) {
   *   if (valid) {
   *     res.render({ user: user });
   *   } else {
   *     res.flash('error', 'User is not valid');
   *     console.log(user.errors);
   *     res.redirect('/users');
   *   }
   * });
   * ```
   *
   * @example Using async/await
   * ```
   * const valid = await user.isValid();
   * if (valid) {
   *   // proceed
   * }
   * ```
   */
  isValid(callback) {
    const inst = this;

    // Exit with success when no validations configured
    if (!this.constructor._validations) {
      cleanErrors(this);
      if (callback) {
        callback(true);
      }
      return callback ? true : Promise.resolve(true);
    }

    // Check if there are any async validations
    const hasAsyncValidations = this.constructor._validations.some((v) => {
      return v[2] && v[2].async;
    });

    Object.defineProperty(this, 'errors', {
      enumerable: false,
      configurable: true,
      value: new Errors()
    });

    // If no async validations and no callback, we can do sync validation
    if (!hasAsyncValidations && !callback) {
      let syncValid = true;

      // Run sync validation in trigger
      this.trigger('validation', function(validationsDone) {
        inst.constructor._validations.forEach((v) => {
          if (validationFailed(inst, v)) {
            syncValid = false;
          }
        });
        validationsDone();
      });

      if (syncValid) {cleanErrors(this);}
      return Promise.resolve(syncValid);
    }

    // Async validation path
    const promise = new Promise((resolve) => {
      let valid = true;
      let wait = 0;
      let asyncFail = false;

      inst.trigger('validation', function(validationsDone) {
        inst.constructor._validations.forEach((v) => {
          if (v[2] && v[2].async) {
            wait += 1;
            validationFailed(inst, v, done);
          } else {
            if (validationFailed(inst, v)) {
              valid = false;
            }
          }
        });

        // If no async validations, finish immediately
        if (wait === 0) {
          validationsDone.call(inst, function() {
            if (valid) {cleanErrors(inst);}
            resolve(valid);
          });
        }

        function done(fail) {
          asyncFail = asyncFail || fail;
          if (--wait === 0) {
            validationsDone.call(inst, function() {
              const isValid = valid && !asyncFail;
              if (isValid) {cleanErrors(inst);}
              resolve(isValid);
            });
          }
        }
      });
    });

    return handleCallback(promise, callback);
  }
}

exports.Validatable = Validatable;
