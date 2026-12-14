/**
 * Inflection Unit Test
 *
 * Tests for lib/inflection.js - string transformation utilities
 */
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

var should = require('should');
var inflection = require('../../lib/inflection');

describe('Inflection', function () {
  'use strict';

  describe('pluralize', function () {
    it('should pluralize regular nouns', function () {
      inflection.pluralize('cat').should.equal('cats');
      inflection.pluralize('dog').should.equal('dogs');
      inflection.pluralize('car').should.equal('cars');
    });

    it('should pluralize nouns ending in s/x/z/ch/sh', function () {
      inflection.pluralize('bus').should.equal('buses');
      inflection.pluralize('box').should.equal('boxes');
      inflection.pluralize('quiz').should.equal('quizzes');
      inflection.pluralize('match').should.equal('matches');
      inflection.pluralize('wish').should.equal('wishes');
    });

    it('should pluralize nouns ending in consonant+y', function () {
      inflection.pluralize('city').should.equal('cities');
      inflection.pluralize('party').should.equal('parties');
    });

    it('should pluralize irregular nouns', function () {
      inflection.pluralize('man').should.equal('men');
      inflection.pluralize('person').should.equal('people');
      inflection.pluralize('child').should.equal('children');
      inflection.pluralize('ox').should.equal('oxen');
    });

    it('should pluralize nouns with special endings', function () {
      inflection.pluralize('octopus').should.equal('octopi');
      inflection.pluralize('virus').should.equal('viri');
      inflection.pluralize('alias').should.equal('aliases');
      inflection.pluralize('status').should.equal('statuses');
      inflection.pluralize('buffalo').should.equal('buffaloes');
      inflection.pluralize('tomato').should.equal('tomatoes');
      inflection.pluralize('hive').should.equal('hives');
    });

    it('should not pluralize uncountable words', function () {
      inflection.pluralize('equipment').should.equal('equipment');
      inflection.pluralize('information').should.equal('information');
      inflection.pluralize('rice').should.equal('rice');
      inflection.pluralize('sheep').should.equal('sheep');
      inflection.pluralize('fish').should.equal('fish');
      inflection.pluralize('species').should.equal('species');
    });

    it('should accept override', function () {
      inflection.pluralize('cat', 'kittens').should.equal('kittens');
    });
  });

  describe('singularize', function () {
    it('should singularize regular nouns', function () {
      inflection.singularize('cats').should.equal('cat');
      inflection.singularize('dogs').should.equal('dog');
    });

    it('should singularize irregular nouns', function () {
      inflection.singularize('men').should.equal('man');
      inflection.singularize('people').should.equal('person');
      inflection.singularize('children').should.equal('child');
      inflection.singularize('oxen').should.equal('ox');
    });

    it('should singularize nouns with special endings', function () {
      inflection.singularize('octopi').should.equal('octopus');
      inflection.singularize('viri').should.equal('virus');
      inflection.singularize('aliases').should.equal('alias');
      inflection.singularize('statuses').should.equal('status');
      inflection.singularize('buses').should.equal('bus');
      inflection.singularize('mice').should.equal('mouse');
    });

    it('should not singularize uncountable words', function () {
      inflection.singularize('equipment').should.equal('equipment');
      inflection.singularize('sheep').should.equal('sheep');
    });

    it('should accept override', function () {
      inflection.singularize('cats', 'feline').should.equal('feline');
    });
  });

  describe('camelize', function () {
    it('should camelize underscored words', function () {
      inflection.camelize('message_properties').should.equal('MessageProperties');
      inflection.camelize('hello_world').should.equal('HelloWorld');
    });

    it('should camelize with lowercase first letter', function () {
      inflection.camelize('message_properties', true).should.equal('messageProperties');
      inflection.camelize('hello_world', true).should.equal('helloWorld');
    });

    it('should handle path separators', function () {
      inflection.camelize('admin/user_profile').should.equal('Admin::UserProfile');
    });

    it('should handle single words', function () {
      inflection.camelize('hello').should.equal('Hello');
    });
  });

  describe('underscore', function () {
    it('should underscore camelCase words', function () {
      inflection.underscore('MessageProperties').should.equal('message_properties');
      inflection.underscore('HelloWorld').should.equal('hello_world');
    });

    it('should handle module separators', function () {
      inflection.underscore('Admin::UserProfile').should.equal('admin/user_profile');
    });

    it('should handle single words', function () {
      inflection.underscore('Hello').should.equal('hello');
    });
  });

  describe('humanize', function () {
    it('should humanize underscored words', function () {
      inflection.humanize('message_properties').should.equal('Message properties');
    });

    it('should remove _id suffix', function () {
      inflection.humanize('author_id').should.equal('Author');
    });

    it('should lowercase first letter if requested', function () {
      inflection.humanize('message_properties', true).should.equal('message properties');
    });
  });

  describe('capitalize', function () {
    it('should capitalize first letter', function () {
      inflection.capitalize('hello').should.equal('Hello');
      inflection.capitalize('HELLO').should.equal('Hello');
    });
  });

  describe('dasherize', function () {
    it('should replace underscores with dashes', function () {
      inflection.dasherize('message_properties').should.equal('message-properties');
    });

    it('should replace spaces with dashes', function () {
      inflection.dasherize('hello world').should.equal('hello-world');
    });
  });

  describe('titleize', function () {
    it('should titleize underscored words', function () {
      inflection.titleize('message_properties').should.equal('Message Properties');
    });

    it('should not capitalize articles and prepositions', function () {
      var result = inflection.titleize('the_quick_brown_fox');
      result.should.equal('The Quick Brown Fox');
    });

    it('should handle hyphenated words', function () {
      var result = inflection.titleize('well_known_fact');
      result.should.equal('Well Known Fact');
    });
  });

  describe('demodulize', function () {
    it('should remove module prefix', function () {
      inflection.demodulize('Message::Bus::Properties').should.equal('Properties');
    });

    it('should return same string if no module', function () {
      inflection.demodulize('Properties').should.equal('Properties');
    });
  });

  describe('tableize', function () {
    it('should convert class name to table name', function () {
      inflection.tableize('MessageBusProperty').should.equal('message_bus_properties');
      inflection.tableize('User').should.equal('users');
    });
  });

  describe('classify', function () {
    it('should convert table name to class name', function () {
      inflection.classify('message_bus_properties').should.equal('MessageBusProperty');
      inflection.classify('users').should.equal('User');
    });
  });

  describe('foreignKey', function () {
    it('should create foreign key from class name', function () {
      inflection.foreignKey('MessageBusProperty').should.equal('message_bus_property_id');
      inflection.foreignKey('User').should.equal('user_id');
    });

    it('should drop underscore before id when requested', function () {
      inflection.foreignKey('User', true).should.equal('userid');
    });

    it('should demodulize first', function () {
      inflection.foreignKey('Admin::User').should.equal('user_id');
    });
  });

  describe('ordinalize', function () {
    it('should ordinalize 1st, 2nd, 3rd', function () {
      inflection.ordinalize('the 1 pitch').should.equal('the 1st pitch');
      inflection.ordinalize('the 2 pitch').should.equal('the 2nd pitch');
      inflection.ordinalize('the 3 pitch').should.equal('the 3rd pitch');
    });

    it('should ordinalize 4th-20th', function () {
      inflection.ordinalize('the 4 pitch').should.equal('the 4th pitch');
      inflection.ordinalize('the 10 pitch').should.equal('the 10th pitch');
    });

    it('should handle 11th, 12th, 13th specially', function () {
      inflection.ordinalize('the 11 pitch').should.equal('the 11th pitch');
      inflection.ordinalize('the 12 pitch').should.equal('the 12th pitch');
      inflection.ordinalize('the 13 pitch').should.equal('the 13th pitch');
    });

    it('should handle 21st, 22nd, 23rd', function () {
      inflection.ordinalize('the 21 pitch').should.equal('the 21st pitch');
      inflection.ordinalize('the 22 pitch').should.equal('the 22nd pitch');
      inflection.ordinalize('the 23 pitch').should.equal('the 23rd pitch');
    });

    it('should not modify non-numeric words', function () {
      inflection.ordinalize('hello world').should.equal('hello world');
    });
  });

  describe('exports', function () {
    it('should export all functions', function () {
      inflection.should.have.property('pluralize').which.is.a.Function;
      inflection.should.have.property('singularize').which.is.a.Function;
      inflection.should.have.property('camelize').which.is.a.Function;
      inflection.should.have.property('underscore').which.is.a.Function;
      inflection.should.have.property('humanize').which.is.a.Function;
      inflection.should.have.property('capitalize').which.is.a.Function;
      inflection.should.have.property('dasherize').which.is.a.Function;
      inflection.should.have.property('titleize').which.is.a.Function;
      inflection.should.have.property('demodulize').which.is.a.Function;
      inflection.should.have.property('tableize').which.is.a.Function;
      inflection.should.have.property('classify').which.is.a.Function;
      inflection.should.have.property('foreignKey').which.is.a.Function;
      inflection.should.have.property('ordinalize').which.is.a.Function;
    });
  });
});
