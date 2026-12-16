'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const documentation = [
    'README.md',
    'LICENSE',
    'CHANGELOG.md',
    'MIGRATION.md',
    'SECURITY.md',
    'CONTRIBUTING.md',
    'TROUBLESHOOTING.md',
    'docs/adapters.md',
    'docs/configuration.md',
    'docs/async-await-examples.md',
    'docs/ERROR-HANDLING.md',
    'docs/ecosystem.md'
];

const root = path.resolve(__dirname, '..');
const pkg = require('../package.json');
const temporaryBase = fs.realpathSync(os.tmpdir());
const temporary = fs.mkdtempSync(path.join(temporaryBase, pkg.name + '-package-'));
const consumer = path.join(temporary, 'consumer');
const env = { ...process.env, NODE_PATH: '', NODE_OPTIONS: '' };
delete env.CAMINTE_CORE;

const npmCli = process.env.npm_execpath || [
    path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'),
    path.resolve(path.dirname(process.execPath), '../lib/node_modules/npm/bin/npm-cli.js')
].find(candidate => fs.existsSync(candidate));
assert.ok(npmCli, 'Cannot locate npm; run with npm exec -- node scripts/check-package.js');

const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') || 'PATH';
env[pathKey] = [path.dirname(process.execPath), path.dirname(npmCli), env[pathKey]].join(path.delimiter);

function node(args, cwd = consumer) {
    return execFileSync(process.execPath, args, {
        cwd, env, encoding: 'utf8', timeout: 300000, maxBuffer: 8 * 1024 * 1024
    });
}

function npm(args, cwd = consumer) {
    return node([npmCli, ...args], cwd);
}

function install(dependencies, cwd = consumer) {
    npm(['install', '--omit=dev', '--ignore-scripts=false', '--no-audit', '--no-fund',
        '--package-lock=false', ...dependencies], cwd);
}

function checkDocumentation(installed) {
    for (const filename of documentation) {
        assert.ok(fs.statSync(path.join(installed, filename)).isFile(), 'Missing ' + filename);
        const markdown = fs.readFileSync(path.join(installed, filename), 'utf8')
            .replace(/^```[^\n]*\n[\s\S]*?^```/gm, '');
        for (const match of markdown.matchAll(/\]\(([^)\s]+)\)/g)) {
            if (/^(?:[a-z]+:|#)/i.test(match[1])) {
                continue;
            }
            const target = decodeURIComponent(match[1].split('#')[0]);
            assert.ok(fs.existsSync(path.resolve(installed, path.dirname(filename), target)),
                filename + ' links to missing ' + match[1]);
        }
    }
}

async function check() {
    console.log('Checking ' + pkg.name + '@' + pkg.version + ' on ' + process.version);
    const [archive] = JSON.parse(npm(['pack', '--json', '--ignore-scripts',
        '--pack-destination', temporary], root));
    const contents = archive.files.map(file => file.path);
    for (const filename of documentation) {
        assert.ok(contents.includes(filename), 'Archive is missing ' + filename);
    }
    assert.ok(!contents.some(filename =>
        /^(?:test\/|scripts\/|docs\/maintenance\/|\.github\/|\.claude\/|\.serena\/|node_modules\/|AGENTS\.md$|CLAUDE\.md$)/.test(filename)),
    'Archive contains development-only files');
    fs.mkdirSync(consumer);
    fs.writeFileSync(path.join(consumer, 'package.json'),
        JSON.stringify({ name: 'package-consumer', private: true, version: '0.0.0' }));
    install([path.join(temporary, archive.filename)]);
    const installed = path.join(consumer, 'node_modules', pkg.name);
    assert.ok(!fs.lstatSync(installed).isSymbolicLink(), 'Expected an archive install, not a link');
    assert.equal(JSON.parse(fs.readFileSync(path.join(installed, 'package.json'))).version, pkg.version);
    checkDocumentation(installed);
    fs.writeFileSync(path.join(consumer, 'check.cjs'), `
const assert = require('node:assert/strict');
const { Schema, AdapterError, errorCodes } = require('caminte');
const registry = require('caminte/lib/adapter-registry.json');
assert.equal(registry.memory.capabilities.autoupdate, 'noop');
assert.equal(registry.http.capabilities.runtime, 'browser');
assert.equal(registry.mysql.capabilities.transactions, true);
assert.equal(registry.cassandra.capabilities.automigrate, 'drop-and-recreate-tables');

if (process.argv[2] === 'loading-errors') {
    for (const [alias, name] of [['postgresql', 'postgres'], ['arangodb', 'arango']]) {
        assert.ok(registry[name].aliases.includes(alias));
        assert.throws(() => new Schema(alias), error => {
            assert.ok(error instanceof AdapterError);
            assert.equal(error.code, errorCodes.DRIVER_NOT_INSTALLED);
            assert.equal(error.adapter, name);
            assert.equal(error.module, registry[name].driver);
            assert.equal(error.cause.code, 'MODULE_NOT_FOUND');
            return true;
        });
    }
    assert.throws(() => new Schema('postgress'), error => {
        assert.equal(error.code, errorCodes.UNKNOWN_ADAPTER);
        assert.doesNotMatch(error.message, /npm install/);
        return true;
    });
    return;
}

async function crud(name, settings) {
    const schema = new Schema(name, settings);
    try {
        const User = schema.define('User', { name: String });
        await schema.autoupdate();
        const user = await User.create({ name: 'Ada' });
        assert.equal((await User.findById(user.id)).name, 'Ada');
        await user.updateAttributes({ name: 'Grace' });
        assert.equal((await User.findById(user.id)).name, 'Grace');
        await User.remove({ where: { id: user.id } });
        assert.equal(await User.count(), 0);
    } finally {
        await schema.disconnect();
    }
}
crud(process.argv[2], ['sqlite3', 'sqlite'].includes(process.argv[2]) ? { database: ':memory:' } : {})
    .catch(error => { console.error(error); process.exitCode = 1; });
`);
    // Memory must work before installing any database driver.
    node(['check.cjs', 'memory']);
    node(['check.cjs', 'loading-errors']);
    install(['sqlite3@' + pkg.devDependencies.sqlite3,
        'typescript@' + pkg.devDependencies.typescript, '@types/node@' + pkg.devDependencies['@types/node']]);
    node(['check.cjs', 'sqlite3']);
    node(['check.cjs', 'sqlite']);
    fs.writeFileSync(path.join(consumer, 'check.ts'), `
import { Schema } from 'caminte';
const schema = new Schema('memory');
const User = schema.define<{ name: string }>('User', { name: String });
async function example(): Promise<void> {
    const user = await User.create({ name: 'Ada' });
    user.name.toUpperCase();
    await schema.disconnect();
}
void example;
`);
    node(['node_modules/typescript/bin/tsc', '--noEmit', '--strict',
        '--module', 'nodenext', '--moduleResolution', 'nodenext', '--target', 'ES2020', 'check.ts']);
}

check().then(() => {
    // Only remove the newly created directory directly inside the resolved temp directory.
    assert.equal(path.dirname(fs.realpathSync(temporary)), temporaryBase);
    assert.ok(path.basename(temporary).startsWith(pkg.name + '-package-'));
    fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    console.log('Archive installation, documentation and consumer checks passed.');
}).catch(error => {
    console.error(error);
    console.error('Failed consumer project retained at ' + temporary);
    process.exitCode = 1;
});
