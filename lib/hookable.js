/**
 * Hookable - Mixin for lifecycle hooks support
 *
 * Provides lifecycle hook functionality for model instances.
 * Hooks are called at various points in the model lifecycle.
 */
class Hookable {
  /**
   * Hook called after model initialization
   * @type {Function|null}
   */
  static afterInitialize = null;

  /**
   * Hook called before validation
   * @type {Function|null}
   */
  static beforeValidation = null;

  /**
   * Hook called after validation
   * @type {Function|null}
   */
  static afterValidation = null;

  /**
   * Hook called before save
   * @type {Function|null}
   */
  static beforeSave = null;

  /**
   * Hook called after save
   * @type {Function|null}
   */
  static afterSave = null;

  /**
   * Hook called before create
   * @type {Function|null}
   */
  static beforeCreate = null;

  /**
   * Hook called after create
   * @type {Function|null}
   */
  static afterCreate = null;

  /**
   * Hook called before update
   * @type {Function|null}
   */
  static beforeUpdate = null;

  /**
   * Hook called after update
   * @type {Function|null}
   */
  static afterUpdate = null;

  /**
   * Hook called before destroy
   * @type {Function|null}
   */
  static beforeDestroy = null;

  /**
   * Hook called after destroy
   * @type {Function|null}
   */
  static afterDestroy = null;

  /**
   * Trigger a hook and execute associated action
   *
   * @param {string} actionName - Name of the hook action
   * @param {Function} work - Work callback to execute
   * @param {Object} [data] - Optional data to pass to hooks
   */
  trigger(actionName, work, data) {
    const capitalizedName = capitalize(actionName);
    const afterHook = this.constructor['after' + capitalizedName];
    const beforeHook = this.constructor['before' + capitalizedName];
    const inst = this;

    // We only call 'before' hook when we have actual action (work) to perform
    if (work) {
      if (beforeHook) {
        // before hook should be called on instance with one param: callback
        beforeHook.call(inst, function() {
          // actual action also has one param: callback
          work.call(inst, next);
        }, data);
      } else {
        work.call(inst, next);
      }
    } else {
      next();
    }

    function next(done) {
      if (afterHook) {
        afterHook.call(inst, done);
      } else if (done) {
        done.call(inst);
      }
    }
  }
}

/**
 * Capitalize first letter of string
 * @param {string} string - The string to capitalize
 * @returns {string} - Capitalized string
 */
function capitalize(string) {
  return string.charAt(0).toUpperCase() + string.slice(1);
}

exports.Hookable = Hookable;
