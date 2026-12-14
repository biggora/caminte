const utils = require('./utils');

/**
 * List class - Collection management with optional underscore.js integration
 */
class List {
  /**
   * Create a new List instance
   * @param {Array} data - Initial data array
   * @param {Function|Array} type - Item type constructor or array of constructors
   * @param {Object} parent - Parent object
   */
  constructor(data, type, parent) {
    const list = this;

    Object.defineProperty(list, 'parent', {
      writable: false,
      enumerable: false,
      configurable: false,
      value: parent
    });

    Object.defineProperty(list, 'nextid', {
      writable: true,
      enumerable: false,
      value: 1
    });

    data = list.items = data || [];
    const Item = list.ItemType = ListItem;

    if (typeof type === 'object' && type.constructor.name === 'Array') {
      list.ItemType = type[0] || ListItem;
    }

    data.forEach(function(item, i) {
      data[i] = new Item(item, list);
      Object.defineProperty(list, data[i].id, {
        writable: true,
        enumerable: false,
        configurable: true,
        value: data[i]
      });
      if (list.nextid <= data[i].id) {
        list.nextid = data[i].id + 1;
      }
    });

    Object.defineProperty(list, 'length', {
      enumerable: false,
      configurable: true,
      get: function() {
        return list.items.length;
      }
    });
  }

  /**
   * Convert list to object
   * @returns {Array} - Items array
   */
  toObject() {
    return this.items;
  }

  /**
   * Convert list to JSON
   * @returns {Array} - Items array
   */
  toJSON() {
    return this.items;
  }

  /**
   * Convert list to string
   * @returns {string} - JSON string
   */
  toString() {
    return JSON.stringify(this.items);
  }

  /**
   * Get next auto-increment ID
   * @returns {number} - Next ID
   */
  autoincrement() {
    return this.nextid++;
  }

  /**
   * Add item to list
   * @param {Object} obj - Item to add
   * @returns {ListItem} - Created list item
   */
  push(obj) {
    const item = new ListItem(obj, this);
    this.items.push(item);
    return item;
  }

  /**
   * Remove item from list
   * @param {Object|number} obj - Item or item ID to remove
   */
  remove(obj) {
    const id = obj.id ? obj.id : obj;
    let found = false;
    this.items.forEach(function(o, i) {
      if (id && o.id === id) {
        found = i;
        if (o.id !== id) {
          console.log('WARNING! Type of id not matched');
        }
      }
    });
    if (found !== false) {
      delete this[id];
      this.items.splice(found, 1);
    }
  }

  /**
   * Iterate over items
   * @param {Function} cb - Callback function
   */
  forEach(cb) {
    this.items.forEach(cb);
  }

  /**
   * Sort items
   * @param {Function} cb - Comparison callback
   * @returns {Array} - Sorted items
   */
  sort(cb) {
    return this.items.sort(cb);
  }

  /**
   * Map over items
   * @param {Function|string} cb - Callback or property name
   * @returns {Array} - Mapped results
   */
  map(cb) {
    if (typeof cb === 'function') {return this.items.map(cb);}
    if (typeof cb === 'string') {
      return this.items.map(function(el) {
        if (typeof el[cb] === 'function') {return el[cb]();}
        if (Object.prototype.hasOwnProperty.call(el, cb)) {return el[cb];}
      });
    }
  }
}

/**
 * Add underscore.js methods to List if available
 */
let _;
try {
  _ = require('underscore');
} catch (e) {
  _ = false;
}

if (_) {
  const _import = [
    // collection methods
    'each',
    'map',
    'reduce',
    'reduceRight',
    'find',
    'filter',
    'reject',
    'all',
    'any',
    'include',
    'invoke',
    'pluck',
    'max',
    'min',
    'sortBy',
    'groupBy',
    'sortedIndex',
    'shuffle',
    'toArray',
    'size',
    // array methods
    'first',
    'initial',
    'last',
    'rest',
    'compact',
    'flatten',
    'without',
    'union',
    'intersection',
    'difference',
    'uniq',
    'zip',
    'indexOf',
    'lastIndexOf',
    'range'
  ];

  _import.forEach(function(name) {
    List.prototype[name] = function() {
      const args = [].slice.call(arguments);
      args.unshift(this.items);
      return _[name].apply(_, args);
    };
  });
}

/**
 * ListItem class - Individual item in a List
 */
class ListItem {
  /**
   * Create a new ListItem instance
   * @param {Object} data - Item data
   * @param {List} parent - Parent list
   */
  constructor(data, parent) {
    for (const i in data) {
      // a name every object answers to would change the item, not a value
      if (!utils.isUnsafeKey(i)) {
        this[i] = data[i];
      }
    }

    Object.defineProperty(this, 'parent', {
      writable: false,
      enumerable: false,
      configurable: true,
      value: parent
    });

    if (!this.id) {
      this.id = parent.autoincrement();
    }

    if (parent.ItemType) {
      Object.setPrototypeOf(this, parent.ItemType.prototype);
      if (parent.ItemType !== ListItem) {
        parent.ItemType.apply(this);
      }
    }

    this.save = function(c) {
      parent.parent.save(c);
    };
  }
}

module.exports = List;
