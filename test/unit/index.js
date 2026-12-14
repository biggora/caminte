/**
 * Main Entry Point Unit Test
 *
 * Tests for index.js - module exports
 */
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

var should = require('should');
var caminte = require('../../');

describe('Module Exports', function () {
  'use strict';

  describe('Schema', function () {
    it('should export Schema class', function () {
      caminte.should.have.property('Schema');
      caminte.Schema.should.be.type('function');
    });
  });

  describe('AbstractClass', function () {
    it('should export AbstractClass', function () {
      caminte.should.have.property('AbstractClass');
      caminte.AbstractClass.should.be.type('function');
    });
  });

  describe('Validatable', function () {
    it('should export Validatable', function () {
      caminte.should.have.property('Validatable');
      caminte.Validatable.should.be.type('function');
    });
  });

  describe('BaseSQL', function () {
    it('should export BaseSQL via lazy getter', function () {
      caminte.should.have.property('BaseSQL');
      caminte.BaseSQL.should.be.type('function');
    });
  });

  describe('errors', function () {
    it('should export error classes', function () {
      caminte.should.have.property('errors');
      caminte.errors.should.have.property('CaminteError');
      caminte.errors.should.have.property('ValidationError');
      caminte.errors.should.have.property('ConnectionError');
      caminte.errors.should.have.property('QueryError');
      caminte.errors.should.have.property('AdapterError');
      caminte.errors.should.have.property('NotFoundError');
    });
  });

  describe('errorCodes', function () {
    it('should export error codes', function () {
      caminte.should.have.property('errorCodes');
      caminte.errorCodes.should.be.type('object');
    });
  });

  describe('version', function () {
    it('should export version string', function () {
      caminte.should.have.property('version');
      caminte.version.should.be.type('string');
    });
  });

  describe('schema', function () {
    it('should export schema object with models', function () {
      caminte.should.have.property('schema');
      caminte.schema.should.have.property('models');
    });
  });

  describe('init', function () {
    it('should export init function', function () {
      caminte.should.have.property('init');
      caminte.init.should.be.type('function');
    });

    it('should set orm on trinte object', function () {
      var trinte = {};
      caminte.init(trinte);
      trinte.should.have.property('orm');
      trinte.orm.should.have.property('Schema');
      trinte.orm.should.have.property('AbstractClass');
    });
  });

  describe('declared types', function () {
    // types/index.d.ts declares these as exports of the package
    it('should export the query builder and the list', function () {
      caminte.should.have.property('Query');
      caminte.Query.should.be.type('function');
      caminte.Query.should.equal(require('../../lib/query'));
      caminte.should.have.property('List');
      caminte.List.should.be.type('function');
      caminte.List.should.equal(require('../../lib/list'));
    });

    it('should export every error class by itself', function () {
      var names = ['CaminteError', 'ValidationError', 'AdapterError', 'ConnectionError', 'QueryError', 'NotFoundError', 'DuplicateKeyError'];
      names.forEach(function (name) {
        caminte.should.have.property(name);
        caminte[name].should.equal(caminte.errors[name]);
      });
    });

    it('should export an error code for every error class', function () {
      Object.keys(caminte.errors).forEach(function (name) {
        var code = new caminte.errors[name]('x').code;
        caminte.errorCodes.should.have.property(code, code);
      });
    });
  });

  describe('model', function () {
    it('should export model function', function () {
      caminte.should.have.property('model');
      caminte.model.should.be.type('function');
    });

    it('should return undefined for non-existent model', function () {
      var result = caminte.model('nonexistent');
      should.not.exist(result);
    });
  });
});
