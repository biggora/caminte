// CouchDB (nano) adapter unit test
//
// The database of a schema is created in one request and the design
// document of a model is written in another: neither answer has to arrive
// before the first call of a model.

if (!process.env.NODE_ENV) {
    process.env.NODE_ENV = 'test';
}

var should = require('should');
var NanoAdapter = require('../../lib/adapters/nano').NanoAdapter;

/**
 * A database that answers on the next tick, as nano does over HTTP
 *
 * @returns {Object}
 */
function fakeDatabase() {
    var db = { documents: {}, refuse: true, fail: false };

    function answer(callback, err, body) {
        process.nextTick(function () {
            callback(err, body);
        });
    }

    db.get = function (id, callback) {
        var document = db.documents[id];
        if (db.refuse || !document) {
            return answer(callback, { statusCode: 404, reason: 'not_found' });
        }
        answer(callback, null, JSON.parse(JSON.stringify(document)));
    };

    db.insert = function (document, id, callback) {
        var copy = JSON.parse(JSON.stringify(document));
        var existing;
        if (typeof id === 'function') {
            callback = id;
            id = 'generated';
        }
        if (db.refuse) {
            return answer(callback, { statusCode: 404, reason: 'not_found' });
        }
        if (db.fail) {
            return answer(callback, { statusCode: 500, reason: 'error' });
        }
        existing = db.documents[id];
        if (existing && existing._rev !== copy._rev) {
            return answer(callback, { statusCode: 409, reason: 'conflict' });
        }
        copy._rev = existing ? '2-' + id : '1-' + id;
        db.documents[id] = copy;
        answer(callback, null, { ok: true, id: id, rev: copy._rev });
    };

    return db;
}

/**
 * The description of a model as the schema hands it to the adapter
 *
 * @param {string} name - Model name
 * @returns {Object}
 */
function description(name) {
    return { model: { modelName: name }, properties: { title: { type: String } } };
}

describe('CouchDB adapter', function () {
    'use strict';

    var db, adapter;

    beforeEach(function () {
        db = fakeDatabase();
        adapter = new NanoAdapter(db, function () {});
    });

    it('knows a model before its design document is written', function () {
        // the database of the schema is still being created
        db.refuse = true;
        adapter.define(description('article'));
        Object.keys(adapter._models).should.eql(['article']);
        (function () {
            adapter.forDB('article', { title: 'News' });
        }).should.not.throw();
    });

    it('writes the design document of a model', function (done) {
        db.refuse = false;
        adapter.define(description('article'));
        setTimeout(function () {
            var design = db.documents['_design/caminte_article'];
            should.exist(design);
            /doc\.model === "article"/.test(design.views.all.map).should.be.true();
            done();
        }, 10);
    });

    it('writes in autoupdate the design documents that were refused', function (done) {
        db.refuse = true;
        adapter.define(description('article'));
        adapter.define(description('category'));
        setTimeout(function () {
            Object.keys(db.documents).should.have.length(0);
            db.refuse = false;
            adapter.autoupdate(function (err) {
                should.not.exist(err);
                Object.keys(db.documents).should.eql(['_design/caminte_article', '_design/caminte_category']);
                /doc\.model === "category"/.test(db.documents['_design/caminte_category'].views.all.map).should.be.true();
                done();
            });
        }, 10);
    });

    it('updates a design document that is already there', function (done) {
        db.refuse = false;
        adapter.define(description('article'));
        adapter.autoupdate(function (err) {
            should.not.exist(err);
            // written again on the revision of the first version
            db.documents['_design/caminte_article']._rev.should.equal('2-_design/caminte_article');
            done();
        });
    });

    it('reports an error of the database from autoupdate', function (done) {
        adapter.define(description('article'));
        db.refuse = false;
        db.fail = true;
        adapter.autoupdate(function (err) {
            should.exist(err);
            err.statusCode.should.equal(500);
            done();
        });
    });

    it('has nothing to do in autoupdate without a model', function (done) {
        adapter.autoupdate(function (err) {
            should.not.exist(err);
            done();
        });
    });
});
