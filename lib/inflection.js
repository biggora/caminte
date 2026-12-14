/**
 * Inflection utilities for string transformations
 * Converts between different naming conventions: camelCase, snake_case, etc.
 *
 * Based on original Ruby on Rails ActiveSupport Inflector
 * Ported to JavaScript by Ryan Schuft
 * Refactored to standalone functions (Phase 3.6 - String Prototype Cleanup)
 *
 * MIT License
 */

// Uncountable words (same form for singular and plural)
const UNCOUNTABLE_WORDS = [
  'equipment', 'information', 'rice', 'money', 'species', 'series',
  'fish', 'sheep', 'moose', 'deer', 'news'
];

// Pluralization rules
const PLURAL_RULES = [
  [/(m)an$/gi, '$1en'],
  [/(pe)rson$/gi, '$1ople'],
  [/(child)$/gi, '$1ren'],
  [/^(ox)$/gi, '$1en'],
  [/(ax|test)is$/gi, '$1es'],
  [/(octop|vir)us$/gi, '$1i'],
  [/(alias|status)$/gi, '$1es'],
  [/(bu)s$/gi, '$1ses'],
  [/(buffal|tomat|potat)o$/gi, '$1oes'],
  [/([ti])um$/gi, '$1a'],
  [/sis$/gi, 'ses'],
  [/(?:([^f])fe|([lr])f)$/gi, '$1$2ves'],
  [/(hive)$/gi, '$1s'],
  [/([^aeiouy]|qu)y$/gi, '$1ies'],
  [/(x|ch|ss|sh)$/gi, '$1es'],
  [/(matr|vert|ind)ix|ex$/gi, '$1ices'],
  [/([m|l])ouse$/gi, '$1ice'],
  [/(quiz)$/gi, '$1zes'],
  [/s$/gi, 's'],
  [/$/gi, 's']
];

// Singularization rules
const SINGULAR_RULES = [
  [/(m)en$/gi, '$1an'],
  [/(pe)ople$/gi, '$1rson'],
  [/(child)ren$/gi, '$1'],
  [/([ti])a$/gi, '$1um'],
  [/((a)naly|(b)a|(d)iagno|(p)arenthe|(p)rogno|(s)ynop|(t)he)ses$/gi, '$1$2sis'],
  [/(hive)s$/gi, '$1'],
  [/(tive)s$/gi, '$1'],
  [/(curve)s$/gi, '$1'],
  [/([lr])ves$/gi, '$1f'],
  [/([^fo])ves$/gi, '$1fe'],
  [/([^aeiouy]|qu)ies$/gi, '$1y'],
  [/(s)eries$/gi, '$1eries'],
  [/(m)ovies$/gi, '$1ovie'],
  [/(x|ch|ss|sh)es$/gi, '$1'],
  [/([m|l])ice$/gi, '$1ouse'],
  [/(bus)es$/gi, '$1'],
  [/(o)es$/gi, '$1'],
  [/(shoe)s$/gi, '$1'],
  [/(cris|ax|test)es$/gi, '$1is'],
  [/(octop|vir)i$/gi, '$1us'],
  [/(alias|status)es$/gi, '$1'],
  [/^(ox)en/gi, '$1'],
  [/(vert|ind)ices$/gi, '$1ex'],
  [/(matr)ices$/gi, '$1ix'],
  [/(quiz)zes$/gi, '$1'],
  [/s$/gi, '']
];

// Words not to capitalize in titles
const NON_TITLECASED_WORDS = [
  'and', 'or', 'nor', 'a', 'an', 'the', 'so', 'but', 'to', 'of', 'at',
  'by', 'from', 'into', 'on', 'onto', 'off', 'out', 'in', 'over',
  'with', 'for'
];

// Regular expressions for transformations
const REGEX = {
  idSuffix: /(_ids|_id)$/g,
  underbar: /_/g,
  spaceOrUnderbar: /[\s_]/g,
  uppercase: /([A-Z])/g,
  underbarPrefix: /^_/
};

/**
 * Apply inflection rules to a string
 * @param {string} str - String to transform
 * @param {Array<Array>} rules - Rules to apply
 * @param {Array<string>} skip - Words to skip
 * @param {string} [override] - Optional override value
 * @returns {string} Transformed string
 * @private
 */
function applyRules(str, rules, skip, override) {
  if (override) {
    return override;
  }

  const ignore = skip.includes(str.toLowerCase());
  if (!ignore) {
    for (const [pattern, replacement] of rules) {
      if (str.match(pattern)) {
        return str.replace(pattern, replacement);
      }
    }
  }
  return str;
}

/**
 * Convert singular English noun to plural
 * @param {string} str - Singular word
 * @param {string} [plural] - Optional override
 * @returns {string} Pluralized word
 * @example
 * pluralize('person') // 'people'
 * pluralize('octopus') // 'octopi'
 */
function pluralize(str, plural) {
  return applyRules(str, PLURAL_RULES, UNCOUNTABLE_WORDS, plural);
}

/**
 * Convert plural English noun to singular
 * @param {string} str - Plural word
 * @param {string} [singular] - Optional override
 * @returns {string} Singularized word
 * @example
 * singularize('people') // 'person'
 * singularize('octopi') // 'octopus'
 */
function singularize(str, singular) {
  return applyRules(str, SINGULAR_RULES, UNCOUNTABLE_WORDS, singular);
}

/**
 * Convert underscored word to camelCase
 * @param {string} str - Underscored word
 * @param {boolean} [lowFirstLetter] - Lowercase first letter
 * @returns {string} CamelCased word
 * @example
 * camelize('message_properties') // 'MessageProperties'
 * camelize('message_properties', true) // 'messageProperties'
 */
function camelize(str, lowFirstLetter) {
  const result = str.toLowerCase();
  const strPath = result.split('/');

  for (let i = 0; i < strPath.length; i++) {
    const strArr = strPath[i].split('_');
    const initX = (lowFirstLetter && i + 1 === strPath.length) ? 1 : 0;

    for (let x = initX; x < strArr.length; x++) {
      strArr[x] = strArr[x].charAt(0).toUpperCase() + strArr[x].substring(1);
    }
    strPath[i] = strArr.join('');
  }

  return strPath.join('::');
}

/**
 * Convert camelCase word to underscored
 * @param {string} str - CamelCased word
 * @returns {string} Underscored word
 * @example
 * underscore('MessageProperties') // 'message_properties'
 * underscore('messageProperties') // 'message_properties'
 */
function underscore(str) {
  const strPath = str.split('::');

  for (let i = 0; i < strPath.length; i++) {
    strPath[i] = strPath[i].replace(REGEX.uppercase, '_$1');
    strPath[i] = strPath[i].replace(REGEX.underbarPrefix, '');
  }

  return strPath.join('/').toLowerCase();
}

/**
 * Convert underscored word to human-readable form
 * @param {string} str - Underscored word
 * @param {boolean} [lowFirstLetter] - Lowercase first letter
 * @returns {string} Human-readable word
 * @example
 * humanize('message_properties') // 'Message properties'
 * humanize('message_properties', true) // 'message properties'
 */
function humanize(str, lowFirstLetter) {
  let result = str.toLowerCase();
  result = result.replace(REGEX.idSuffix, '');
  result = result.replace(REGEX.underbar, ' ');

  if (!lowFirstLetter) {
    result = capitalize(result);
  }

  return result;
}

/**
 * Capitalize first letter, lowercase rest
 * @param {string} str - Word to capitalize
 * @returns {string} Capitalized word
 * @example
 * capitalize('message_properties') // 'Message_properties'
 */
function capitalize(str) {
  const result = str.toLowerCase();
  return result.substring(0, 1).toUpperCase() + result.substring(1);
}

/**
 * Replace underscores/spaces with dashes
 * @param {string} str - Word to dasherize
 * @returns {string} Dasherized word
 * @example
 * dasherize('message_properties') // 'message-properties'
 */
function dasherize(str) {
  return str.replace(REGEX.spaceOrUnderbar, '-');
}

/**
 * Convert to title case
 * @param {string} str - Word to titleize
 * @returns {string} Title-cased word
 * @example
 * titleize('message_properties') // 'Message Properties'
 */
function titleize(str) {
  let result = str.toLowerCase();
  result = result.replace(REGEX.underbar, ' ');

  const strArr = result.split(' ');
  for (let x = 0; x < strArr.length; x++) {
    const d = strArr[x].split('-');
    for (let i = 0; i < d.length; i++) {
      if (!NON_TITLECASED_WORDS.includes(d[i].toLowerCase())) {
        d[i] = capitalize(d[i]);
      }
    }
    strArr[x] = d.join('-');
  }

  result = strArr.join(' ');
  return result.substring(0, 1).toUpperCase() + result.substring(1);
}

/**
 * Remove module prefix from class name
 * @param {string} str - Class name with module
 * @returns {string} Class name without module
 * @example
 * demodulize('Message::Bus::Properties') // 'Properties'
 */
function demodulize(str) {
  const strArr = str.split('::');
  return strArr[strArr.length - 1];
}

/**
 * Convert camelCase singular to underscored plural
 * @param {string} str - CamelCase singular
 * @returns {string} Underscored plural
 * @example
 * tableize('MessageBusProperty') // 'message_bus_properties'
 */
function tableize(str) {
  return pluralize(underscore(str));
}

/**
 * Convert underscored plural to camelCase singular
 * @param {string} str - Underscored plural
 * @returns {string} CamelCase singular
 * @example
 * classify('message_bus_properties') // 'MessageBusProperty'
 */
function classify(str) {
  return singularize(camelize(str));
}

/**
 * Convert class name to foreign key
 * @param {string} str - Class name
 * @param {boolean} [dropIdUbar] - Omit underscore before 'id'
 * @returns {string} Foreign key
 * @example
 * foreignKey('MessageBusProperty') // 'message_bus_property_id'
 * foreignKey('MessageBusProperty', true) // 'message_bus_propertyid'
 */
function foreignKey(str, dropIdUbar) {
  const underscoredDemodulized = underscore(demodulize(str));
  const separator = dropIdUbar ? '' : '_';
  return underscoredDemodulized + separator + 'id';
}

/**
 * Convert numbers in string to ordinal form
 * @param {string} str - String containing numbers
 * @returns {string} String with ordinal numbers
 * @example
 * ordinalize('the 1 pitch') // 'the 1st pitch'
 */
function ordinalize(str) {
  const strArr = str.split(' ');

  for (let x = 0; x < strArr.length; x++) {
    const i = parseInt(strArr[x], 10);
    if (!isNaN(i)) {
      const ltd = strArr[x].substring(strArr[x].length - 2);
      const ld = strArr[x].substring(strArr[x].length - 1);
      let suf = 'th';

      if (ltd !== '11' && ltd !== '12' && ltd !== '13') {
        if (ld === '1') {
          suf = 'st';
        } else if (ld === '2') {
          suf = 'nd';
        } else if (ld === '3') {
          suf = 'rd';
        }
      }
      strArr[x] += suf;
    }
  }

  return strArr.join(' ');
}

// Export as named exports
module.exports = {
  pluralize,
  singularize,
  camelize,
  underscore,
  humanize,
  capitalize,
  dasherize,
  titleize,
  demodulize,
  tableize,
  classify,
  foreignKey,
  ordinalize
};
