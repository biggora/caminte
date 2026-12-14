/**
 * Module dependencies
 */
const abc = require('./lib/abstract-class');
const vld = require('./lib/validatable');
const utils = require('./lib/utils');
const Schema = require('./lib/schema').Schema;
const Query = require('./lib/query');
const List = require('./lib/list');
const BaseSQL = require('./lib/sql');
const errors = utils.errors;

exports.schema = {models: {}};
exports.Schema = Schema;
exports.AbstractClass = abc.AbstractClass;
exports.Validatable = vld.Validatable;
exports.BaseSQL = BaseSQL;
exports.Query = Query;
exports.List = List;
// Export error classes, as a namespace and each one by itself
exports.errors = errors;
exports.errorCodes = utils.errorCodes;
Object.keys(errors).forEach(function (name) {
    exports[name] = errors[name];
});

exports.init = function (trinte) {
    if (global.trinte) {
        global.trinte.orm = exports;
    } else {
        trinte.orm = {Schema: exports.Schema, AbstractClass: exports.AbstractClass};
    }
};

exports.model = function (name) {
    return this.schema.models[name.toLowerCase()];
};

exports.version = require('./package.json').version;
