'use strict';

// Run in a child process: exercise the real readiness CLI without a database.
const Module = require('node:module');
const originalLoad = Module._load;
const originalTimeout = global.setTimeout;
global.setTimeout = (callback, ms, ...args) => originalTimeout(callback, ms === 2000 ? 0 : ms, ...args);

function connection(driver, options) {
    return {
        on() {},
        connect(callback) { callback(); },
        query(sql, callback) {
            console.log('probe:' + JSON.stringify({ driver, host: options.host, port: options.port, sql }));
            callback();
        },
        end() {}
    };
}
Module._load = function (request) {
    if (request === 'mysql2') {
        return { createConnection(options) { return connection(request, options); } };
    }
    if (request === 'pg') {
        return { Client: function (options) { return connection(request, options); } };
    }
    return originalLoad.apply(this, arguments);
};
global.fetch = async (url, options) => {
    console.log('probe:' + JSON.stringify({ url, method: options.method }));
    return { ok: true, json: async () => ({ ok: true }) };
};
require('../../docker/wait-ready');
