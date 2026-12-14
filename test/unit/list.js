/**
 * List Unit Test
 *
 * Tests for lib/list.js - collection management
 */
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

var should = require('should');
var List = require('../../lib/list');

describe('List', function () {
  'use strict';

  describe('constructor', function () {
    it('should create empty list', function () {
      var list = new List([], String);
      list.should.have.property('length', 0);
    });

    it('should create list from array', function () {
      var list = new List([{ name: 'a' }, { name: 'b' }, { name: 'c' }], Object);
      list.should.have.property('length', 3);
    });

    it('should handle null data', function () {
      var list = new List(null, String);
      list.should.have.property('length', 0);
    });

    it('should handle undefined data', function () {
      var list = new List(undefined, String);
      list.should.have.property('length', 0);
    });

    it('should set parent reference', function () {
      var parent = { save: function () {} };
      var list = new List([], String, parent);
      list.parent.should.equal(parent);
    });

    it('should auto-increment ids', function () {
      var list = new List([{ name: 'a' }, { name: 'b' }], Object);
      list.items[0].should.have.property('id');
      list.items[1].should.have.property('id');
      list.items[0].id.should.not.equal(list.items[1].id);
    });

    it('should accept array type definition', function () {
      var list = new List([{ name: 'a' }], [Object]);
      list.should.have.property('length', 1);
    });
  });

  describe('push', function () {
    it('should add items to list', function () {
      var list = new List([], String);
      list.push({ name: 'hello' });
      list.should.have.property('length', 1);
    });

    it('should return the created item', function () {
      var list = new List([], String);
      var item = list.push({ name: 'test' });
      item.should.have.property('id');
      item.should.have.property('name', 'test');
    });

    it('should increment length', function () {
      var list = new List([], String);
      list.push({ name: 'a' });
      list.push({ name: 'b' });
      list.should.have.property('length', 2);
    });
  });

  describe('remove', function () {
    it('should remove item by object', function () {
      var list = new List([{ name: 'a' }, { name: 'b' }, { name: 'c' }], Object);
      var itemToRemove = list.items[1];
      list.remove(itemToRemove);
      list.should.have.property('length', 2);
    });

    it('should remove item by id', function () {
      var list = new List([{ name: 'a' }, { name: 'b' }], Object);
      var id = list.items[0].id;
      list.remove(id);
      list.should.have.property('length', 1);
    });

    it('should do nothing for non-existent id', function () {
      var list = new List([{ name: 'a' }], Object);
      list.remove(999);
      list.should.have.property('length', 1);
    });
  });

  describe('toObject', function () {
    it('should convert list to array', function () {
      var list = new List([{ name: 'a' }, { name: 'b' }, { name: 'c' }], Object);
      var arr = list.toObject();
      arr.should.be.Array;
      arr.should.have.length(3);
    });

    it('should return items reference', function () {
      var list = new List([{ name: 'a' }], Object);
      list.toObject().should.equal(list.items);
    });
  });

  describe('toJSON', function () {
    it('should serialize to JSON', function () {
      var list = new List([{ name: 'a' }, { name: 'b' }], Object);
      var json = JSON.stringify(list);
      var parsed = JSON.parse(json);
      parsed.should.be.Array;
      parsed.should.have.length(2);
    });
  });

  describe('toString', function () {
    it('should return JSON string', function () {
      var list = new List([{ name: 'a' }], Object);
      var str = list.toString();
      str.should.be.type('string');
      var parsed = JSON.parse(str);
      parsed.should.be.Array;
    });
  });

  describe('forEach', function () {
    it('should iterate over items', function () {
      var list = new List([{ name: 'a' }, { name: 'b' }, { name: 'c' }], Object);
      var items = [];
      list.forEach(function (item) {
        items.push(item);
      });
      items.should.have.length(3);
    });

    it('should provide index', function () {
      var list = new List([{ name: 'a' }, { name: 'b' }], Object);
      var indices = [];
      list.forEach(function (item, i) {
        indices.push(i);
      });
      indices.should.deepEqual([0, 1]);
    });
  });

  describe('sort', function () {
    it('should sort items with comparator', function () {
      var list = new List([{ val: 3 }, { val: 1 }, { val: 2 }], Object);
      list.sort(function (a, b) { return a.val - b.val; });
      list.items[0].val.should.equal(1);
      list.items[1].val.should.equal(2);
      list.items[2].val.should.equal(3);
    });

    it('should return sorted items', function () {
      var list = new List([{ val: 2 }, { val: 1 }], Object);
      var result = list.sort(function (a, b) { return a.val - b.val; });
      result.should.be.Array;
    });
  });

  describe('map', function () {
    it('should map with function', function () {
      var list = new List([{ val: 1 }, { val: 2 }, { val: 3 }], Object);
      var result = list.map(function (item) { return item.val; });
      result.should.deepEqual([1, 2, 3]);
    });

    it('should map with property name', function () {
      var list = new List([{ val: 'a' }, { val: 'b' }], Object);
      var result = list.map('val');
      result.should.deepEqual(['a', 'b']);
    });

    it('should call function property when mapping with string', function () {
      var list = new List([{ name: 'test' }], Object);
      // toString is a function on each item
      var result = list.map('toString');
      result.should.be.Array;
    });
  });

  describe('autoincrement', function () {
    it('should return incrementing ids', function () {
      var list = new List([], String);
      var id1 = list.autoincrement();
      var id2 = list.autoincrement();
      id2.should.be.above(id1);
    });

    it('should start from 1 for empty list', function () {
      var list = new List([], String);
      list.autoincrement().should.equal(1);
    });
  });

  describe('ListItem', function () {
    it('should have id property', function () {
      var list = new List([{ name: 'test' }], Object);
      list.items[0].should.have.property('id');
    });

    it('should copy data properties', function () {
      var list = new List([{ name: 'hello', value: 42 }], Object);
      list.items[0].name.should.equal('hello');
      list.items[0].value.should.equal(42);
    });

    it('should have save method', function () {
      var saved = false;
      var parent = { save: function () { saved = true; } };
      var list = new List([{ name: 'a' }], Object, parent);
      list.items[0].should.have.property('save').which.is.a.Function;
    });

    it('should preserve existing id', function () {
      var list = new List([{ id: 42, name: 'test' }], Object);
      list.items[0].id.should.equal(42);
    });
  });
});
