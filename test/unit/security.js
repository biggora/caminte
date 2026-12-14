/**
 * Security Unit Test
 *
 * Tests for security utilities and SQL injection prevention
 */
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

var should = require('should');
var utils = require('../../lib/utils');
var security = utils.security;

describe('Security', function () {
  'use strict';

  describe('SQL Injection Prevention', function () {
    describe('isValidIdentifier', function () {
      it('should reject SQL injection via single quotes', function () {
        security.isValidIdentifier("users'; DROP TABLE users;--").should.be.false;
      });

      it('should reject SQL injection via double quotes', function () {
        security.isValidIdentifier('users" OR "1"="1').should.be.false;
      });

      it('should reject SQL comment injection', function () {
        security.isValidIdentifier('users--comment').should.be.false;
      });

      it('should reject SQL multi-line comment', function () {
        security.isValidIdentifier('users/*comment*/').should.be.false;
      });

      it('should reject semicolon injection', function () {
        security.isValidIdentifier('users;DELETE FROM users').should.be.false;
      });

      it('should reject UNION injection', function () {
        security.isValidIdentifier('users UNION SELECT').should.be.false;
      });

      it('should reject backslash injection', function () {
        security.isValidIdentifier('users\\').should.be.false;
      });

      it('should reject empty string', function () {
        security.isValidIdentifier('').should.be.false;
      });

      it('should reject null', function () {
        security.isValidIdentifier(null).should.be.false;
      });

      it('should reject undefined', function () {
        security.isValidIdentifier(undefined).should.be.false;
      });

      it('should reject numbers', function () {
        security.isValidIdentifier(123).should.be.false;
      });

      it('should reject identifier starting with digit', function () {
        security.isValidIdentifier('1users').should.be.false;
      });

      it('should accept simple identifier', function () {
        security.isValidIdentifier('users').should.be.true;
      });

      it('should accept identifier with underscore', function () {
        security.isValidIdentifier('user_name').should.be.true;
      });

      it('should accept identifier starting with underscore', function () {
        security.isValidIdentifier('_id').should.be.true;
      });

      it('should accept dotted identifier', function () {
        security.isValidIdentifier('schema.table').should.be.true;
      });
    });

    describe('escapeIdentifier', function () {
      it('should wrap valid identifier in backticks', function () {
        security.escapeIdentifier('users').should.equal('`users`');
      });

      it('should wrap dotted identifier in backticks', function () {
        security.escapeIdentifier('schema.table').should.equal('`schema.table`');
      });

      it('should throw on SQL injection attempt', function () {
        (function () {
          security.escapeIdentifier("'; DROP TABLE users;--");
        }).should.throw(/Invalid SQL identifier/);
      });

      it('should throw on empty string', function () {
        (function () {
          security.escapeIdentifier('');
        }).should.throw(/Invalid SQL identifier/);
      });
    });

    describe('isValidModelName', function () {
      it('should accept valid model name', function () {
        security.isValidModelName('User').should.be.true;
      });

      it('should reject model name over 64 chars', function () {
        security.isValidModelName('A'.repeat(65)).should.be.false;
      });

      it('should reject SQL injection in model name', function () {
        security.isValidModelName("User'; DROP TABLE users;--").should.be.false;
      });
    });
  });

  describe('Input Validation', function () {
    describe('sanitizeErrorMessage', function () {
      it('should sanitize password in error message', function () {
        var msg = 'Access denied password: mysecret123';
        var result = security.sanitizeErrorMessage(msg);
        result.should.not.containEql('mysecret123');
      });

      it('should sanitize MongoDB connection string', function () {
        var msg = 'Connection failed: mongodb://admin:pass123@db.example.com/mydb';
        var result = security.sanitizeErrorMessage(msg);
        result.should.not.containEql('admin:pass123');
      });

      it('should sanitize PostgreSQL connection string', function () {
        var msg = 'Failed: postgres://user:secret@localhost/db';
        var result = security.sanitizeErrorMessage(msg);
        result.should.not.containEql('user:secret');
      });

      it('should sanitize MySQL connection string', function () {
        var msg = 'Error: mysql://root:pass@localhost/db';
        var result = security.sanitizeErrorMessage(msg);
        result.should.not.containEql('root:pass');
      });

      it('should sanitize API key patterns', function () {
        var msg = 'api_key: abc123def456';
        var result = security.sanitizeErrorMessage(msg);
        result.should.not.containEql('abc123def456');
      });

      it('should sanitize token patterns', function () {
        var msg = 'token: eyJhbGciOiJIUzI1NiJ9';
        var result = security.sanitizeErrorMessage(msg);
        result.should.not.containEql('eyJhbGciOiJIUzI1NiJ9');
      });

      it('should not sanitize safe messages', function () {
        var msg = 'Table "users" not found';
        security.sanitizeErrorMessage(msg).should.equal(msg);
      });

      it('should handle Error objects', function () {
        var err = new Error('password: secret');
        var result = security.sanitizeErrorMessage(err);
        result.should.not.containEql('secret');
      });

      it('should handle null input', function () {
        var result = security.sanitizeErrorMessage(null);
        result.should.be.type('string');
      });

      it('should add adapter context when sanitized', function () {
        var msg = 'password: secret';
        var result = security.sanitizeErrorMessage(msg, 'mysql');
        result.should.startWith('[mysql]');
      });
    });
  });

  describe('Prototype Pollution Prevention', function () {
    it('should not allow __proto__ as identifier', function () {
      // __proto__ contains 'or' so it should fail
      security.isValidIdentifier('__proto__').should.be.false;
    });

    it('should not allow constructor as identifier', function () {
      // 'constructor' contains 'or' so it should fail
      security.isValidIdentifier('constructor').should.be.false;
    });
  });
});
