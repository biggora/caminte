'use strict';

// Test infrastructure only; no drivers or npm dependencies are loaded.
const { integrationMatrix } = require('../test/lib/adapter-profiles');
process.stdout.write(JSON.stringify(integrationMatrix()) + '\n');
