[![npm version](https://img.shields.io/npm/v/caminte.svg)](https://www.npmjs.com/package/caminte)
[![npm downloads](https://img.shields.io/npm/dw/caminte.svg)](https://www.npmjs.com/package/caminte)
[![CI](https://img.shields.io/github/actions/workflow/status/biggora/caminte/ci.yml?branch=master)](https://github.com/biggora/caminte/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
# CaminteJS

CaminteJS is a cross-database ORM for Node.js, with model definitions,
validation, relations, callbacks, Promises and TypeScript declarations.
Use it to access different databases through a common model API. Database
features still differ: transactions, indexes, raw queries and migration
behavior depend on the adapter.

For project scaffolding, application generation or Express session storage,
see the [ecosystem guide](./docs/ecosystem.md).

#### CaminteJS adapters:
    memory, mysql, mariadb, postgres, sqlite3, firebird, mongodb, mongoose, redis,
    nano (CouchDB), couchbase, rethinkdb, neo4j, arango (ArangoDB), cassandra, tingodb, riak, http

Use `postgres` / `postgresql` for PostgreSQL and `arango` / `arangodb` for
ArangoDB in `new Schema()`. Names and aliases are case-insensitive; see the
[adapter registry](./lib/adapter-registry.json) for the complete mapping to
canonical names and npm drivers.
`memory` is process-local test storage; `http` is a browser adapter, not a
Node.js database driver. See the adapter guide for individual limitations.

### Documentation

- **[Changelog](./CHANGELOG.md)** - What changed, and what an upgrade has to take into account
- **[Security Best Practices](./SECURITY.md)** - Security guidelines and best practices
- **[Migration Guide](./MIGRATION.md)** - Upgrading between versions
- **[Adapter Guide](./docs/adapters.md)** - Connecting to each database, and what is specific to it
- **[Configuration Reference](./docs/configuration.md)** - Schema, model, validation and query options
- **[Async/Await Examples](./docs/async-await-examples.md)** - The promise based API
- **[Error Handling Guide](./docs/ERROR-HANDLING.md)** - Error handling patterns and custom error classes
- **[Troubleshooting Guide](./TROUBLESHOOTING.md)** - Common issues and solutions
- **[TypeScript definitions](./types/index.d.ts)** - `Schema`, models, the query builder; [the example](https://github.com/biggora/caminte/blob/master/examples/typescript/basic-usage.ts) uses them
- **[Contributing](./CONTRIBUTING.md)** - How to install, test and lint the repository

The npm archive includes these guides and troubleshooting, so the local
links describe the installed package version. Examples and development
instructions in AGENTS.md remain on GitHub. Consult CHANGELOG.md and
MIGRATION.md for version-specific changes.

### Runnable examples

[caminte-examples](https://github.com/biggora/caminte-examples) contains complete
applications and usage recipes built with published CaminteJS packages:

- [Express API](https://github.com/biggora/caminte-examples/tree/main/examples/express-api): models, relations, validation, CRUD and SQLite persistence.
- [Next.js](https://github.com/biggora/caminte-examples/tree/main/examples/nextjs): server-side ORM queries in Server Components and mutations through Server Actions.
- [React + Vite](https://github.com/biggora/caminte-examples/tree/main/examples/react-vite) and [Vue + Vite](https://github.com/biggora/caminte-examples/tree/main/examples/vue-vite): clients for the Express API, with database access kept on the server.

Each example includes setup instructions and verification commands. Follow its
README for the required Node.js version and pinned dependencies.

<table>
    <tr>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/memory.png"/></td>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/mongodb.png"/></td>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/mysql.png"/></td>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/postgresql.png"/></td>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/sqlite.png"/></td>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/mariadb.png"/></td>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/firebird.png"/></td>   
    </tr>
    <tr>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/couchdb.png"/></td>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/rethinkdb.png"/></td>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/redis.png"/></td> 
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/tingodb.png"/></td>      
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/neo4j.png"/></td> 
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/arangodb.png"/></td>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/cassandra.png"/></td>
    </tr>
</table>

## Installation

First install [node.js](http://nodejs.org/), version 18 or newer. Then:

    $ npm install caminte --save

CaminteJS has no runtime dependency of its own: install the driver of your
database in your project as well, for example

    $ npm install redis --save

Individual drivers can require a newer Node version than the core package.
The schema name and npm driver name are different for some databases:
`new Schema('postgres', settings)` needs `pg`, and `new Schema('mysql', settings)`
needs `mysql2`. Do not infer an installation command from an unknown name.

## Quick start without a database server

Save this as `example.js` after installing `caminte`, then run `node example.js`:

```javascript
const { Schema } = require('caminte');
const schema = new Schema('memory');
const User = schema.define('User', { name: String });

async function main() {
    try {
        const user = await User.create({ name: 'Ada' });
        const found = await User.findById(user.id);
        console.log(found.name); // Ada
        await User.remove({ where: { id: user.id } });
    } finally {
        await schema.disconnect();
    }
}

main().catch(function (err) {
    console.error(err);
    process.exitCode = 1;
});
```

Memory data is lost when the process exits. For a persistent database, follow
the adapter guide, install its driver and initialize its schema as documented.
`automigrate()` can delete existing data; it is not an interchangeable name
for `autoupdate()`.

Agents and tooling can inspect `require('caminte/lib/adapter-registry.json')`
without loading optional drivers. Each entry describes its aliases, driver
and `capabilities`: runtime, transactions, raw queries and migration behavior.
See the [capability table and field definitions](./docs/adapters.md#what-every-adapter-has).

## Overview

* [Usage](#usage) - define, validate, relate, query, promise or callback
* [TypeScript](#typescript) - the type definitions and the query builder
* [Running tests](#running-tests)
* [Adapter Guide](./docs/adapters.md) - connecting to each database
* [Configuration Reference](./docs/configuration.md) - model, validation and query options
* [Error Handling Guide](./docs/ERROR-HANDLING.md)
* [Troubleshooting Guide](./TROUBLESHOOTING.md)
* [Migration Guide](./MIGRATION.md)

On the wiki:

* [Connecting to DB](https://github.com/biggora/caminte/wiki/Connecting-to-DB#connecting-to-db)
* [Defining a Model](https://github.com/biggora/caminte/wiki/Defining-a-Model#define-model)
* [Schema data types](https://github.com/biggora/caminte/wiki/Schema-data-types#types)
* [Relationships and validations](https://github.com/biggora/caminte/wiki/Setup-Relationships-&-Validations)
* [Common API methods](https://github.com/biggora/caminte/wiki/Common-API-methods#api)
* [Query Interface](https://github.com/biggora/caminte/wiki/Query-Interface#queries)
* [Middleware (Hooks)](https://github.com/biggora/caminte/wiki/Middleware#middleware)
* [Object lifecycle](https://github.com/biggora/caminte/wiki/Middleware#object-lifecycle)
* [Your own database adapter](https://github.com/biggora/caminte/wiki/Your-own-database-adapter#adapter)
* [Running tests](https://github.com/biggora/caminte/wiki/Running-tests)

The wiki pages were written from this code (`caminte@1.0.0`) and say so at
their top.

## Online model creator

Create CaminteJS Models in few minutes with [online model creator](http://www.gordejev.lv/en/creator). 

## CLI

The command line tool `caminte` creates the structure of a project, models
and routes (`npm install caminte-cli -g`):

    $ caminte -i -a mysql

    $ caminte -m User active:int name email password note:text created:date
    $ caminte -t -m User active:int name email password note:text created:date

    $ caminte -c Post published:bool title content:text created:date
    $ caminte -t -c User active:int name email password note:text created:date

    $ caminte -d dumpfile.sql

`caminte -i` writes a `models.js` loader next to the models. An
application that starts with `AUTOUPDATE` set calls `schema.autoupdate()`,
which creates the tables of its models and brings existing ones up to date.

[caminte-cli more details.](https://github.com/biggora/caminte-cli)

## Usage

```javascript
var caminte = require('caminte');
var Schema  = caminte.Schema;
var schema  = new Schema('redis', {port: 6379});

// define models
var Post = schema.define('Post', {
    title:     { type: schema.String,  limit: 255 },
    userId:    { type: schema.Number },
    content:   { type: schema.Text },
    created:   { type: schema.Date,    default: Date.now },
    updated:   { type: schema.Date },
    published: { type: schema.Boolean, default: false, index: true }
});

var User = schema.define('User', {
    name:       { type: schema.String,  limit: 255 },
    bio:        { type: schema.Text },
    email:      { type: schema.String,  limit: 155, unique: true },
    approved:   { type: schema.Boolean, default: false, index: true },
    joinedAt:   { type: schema.Date,    default: Date.now },
    age:        { type: schema.Number },
    gender:     { type: schema.String,  limit: 10 }
});

// setup hooks: a hook that saves the instance would run again on every
// save, without end. `beforeSave` runs on save() of a new record and of
// an existing one; what is written is taken from the instance after it
Post.beforeSave = function (next) {
    this.updated = new Date();
    next();
};

// define any custom method for instance
User.prototype.getNameAndAge = function () {
    return this.name + ', ' + this.age;
};

// define scope
Post.scope('active', { published : true });

// setup validations
User.validatesPresenceOf('name', 'email');
User.validatesUniquenessOf('email', {message: 'email is not unique'});
User.validatesInclusionOf('gender', {in: ['male', 'female']});
User.validatesNumericalityOf('age', {int: true});

// setup relationships
User.hasMany(Post,   {as: 'posts',  foreignKey: 'userId'});

// Common API methods

var user = new User({ 
    name:       'Alex',
    email:      'example@domain.aga',
    age:        40,
    gender:     'male'
});

user.isValid(function (valid) {
    if (!valid) {
        return console.log(user.errors);
    }
    user.save(function(err){
        if (err) {
            return console.log(err);
        }
        console.log('User created');
    });
})

// just instantiate model
new Post
// save model (of course async)
Post.create(cb);
// all posts
Post.all(cb)
// all posts by user; with no callback the same call answers a promise
Post.all({where: {userId: user.id}, order: 'id', limit: 10, skip: 20}, cb);
// the same as prev
user.posts(cb)
// one latest published post
Post.findOne({where: {published: true}, order: 'created DESC'}, cb);
// same as new Post({userId: user.id});
user.posts.build({title: 'Hello'})
// save as Post.create({userId: user.id}, cb);
user.posts.create(cb)
// find instance by id
User.findById(1, cb)
// count instances
User.count(cb)
// with a condition, given as it is or inside a where
User.count({ active: true }, cb)
// a scope on the model: Post.active(cb), or with a condition of its own
Post.active({ where: { title: 'Hello' } }, cb)
// destroy instance
user.destroy(cb);
// destroy all instances of the model
User.destroyAll(cb);
// destroy the instances that match a condition
User.remove({ active: false }, cb);

// models also accessible in schema:
schema.models.User;
schema.models.Post;
```

A `where` combines its keys with AND. `or` is a list of conditions of which
at least one has to hold, and an empty `or` matches nothing:

```javascript
Post.all({where: {or: [{published: true}, {userId: user.id}]}}, cb);
Post.count({published: true}, cb);   // a condition can be given as it is
```

`or` is supported by every adapter except redis, rethinkdb and riak.

Every method that takes a callback returns a promise without one, so the
same calls read with `async`/`await`:

```javascript
const post = await Post.create({ title: 'Hello', userId: user.id });
const posts = await Post.all({ where: { published: true }, order: 'id DESC' });
const n = await Post.count({ published: true });
```

The adapters, the settings each of them takes, the types of a property,
the validations and the operators of a `where` are in
[docs/adapters.md](./docs/adapters.md) and
[docs/configuration.md](./docs/configuration.md).

## TypeScript

The package ships type definitions (`types/index.d.ts`). A model declared
with a generics parameter gives typed instances:

```typescript
import { Schema, TypedModelInstance } from 'caminte';

interface UserProps {
  name: string;
  email: string;
}

const schema = new Schema('memory');
const User = schema.define<UserProps>('User', {
  name: { type: String, limit: 255 },
  email: { type: String, index: true }
});

const user: TypedModelInstance<UserProps> = await User.create({ name: 'Alex', email: 'a@example.org' });
const found: TypedModelInstance<UserProps> | null = await User.findOne({ where: { name: 'Alex' } });
// the query builder: `all()`, `find()`, `findOne()` and `remove()` with no argument
const adults: TypedModelInstance<UserProps>[] = await User.find().where('name', 'Alex').limit(5);
```

`examples/typescript/basic-usage.ts` is a complete program;
`npx tsx examples/typescript/basic-usage.ts` runs it. `Model.query(sql)` is
not the query builder: it runs a raw statement through the adapter, and
answers with an `AdapterError` where the adapter has none.

## Running tests

`npm test` runs the unit and security suites and needs no database. Working
on the repository (lint, coverage, type check) needs Node.js 20.19 or newer.

`CAMINTE_DRIVER` accepts legacy test profiles as well as canonical adapter
names and core aliases, case-insensitively: `sqlite`/`sqlite3`, `mongo`/`mongodb`,
`couchdb`/`nano`, `tingo`/`tingodb`, `postgres`/`postgresql` and `arango`/`arangodb`.
`mariadb` retains its dedicated server and port while using the `mysql` adapter.
Unknown selections fail explicitly; Riak and browser HTTP have no server test
configuration. The [contribution guide](./CONTRIBUTING.md#test-profiles-and-ci)
describes coverage and exclusions. Existing npm and Makefile commands remain valid.

The integration suites need the servers of `docker-compose.yml`:

    $ npm run docker:up            # docker compose up -d --wait
    $ npm run docker:test:mysql    # one suite per driver
    $ npm run docker:down

There are `docker:test:<driver>` scripts for mysql, mariadb, postgres, mongo,
mongoose, redis, neo4j, arango, couchdb, cassandra, firebird, rethinkdb and
couchbase; `npm run test:sqlite` needs no server. Couchbase is the only
server that needs one step more after `docker:up`, because a freshly started
one has neither an administrator nor a bucket:

    $ npm run docker:couchbase:init

`docker compose up --wait` returns as soon as a server passed its
healthcheck once, and some of them are still starting then: the Firebird,
MySQL and MariaDB images start their server twice, Couchbase brings its
query and index services up after the bucket. A suite that runs right
after `docker:up` can lose a connection because of it, so wait for the
servers to answer real requests first:

    $ CAMINTE_DOCKER=1 node docker/wait-ready.js mysql firebird couchdb couchbase

The workflow does this before every integration suite. The script accepts
test profiles and core aliases. It probes MySQL/MariaDB, PostgreSQL, Firebird,
CouchDB and Couchbase, and exits with an error when a probed server does not
answer within two minutes. Other configured servers use Compose healthchecks.
CI's service groups come from `test/lib/adapter-profiles.json`; inspect them
with `node scripts/test-matrix.js`.

The servers do not listen on their default ports, so that they do not get in
the way of the ones installed on the machine: MySQL 3307, MariaDB 3308,
PostgreSQL 5433, MongoDB 27018, Redis 6380, RethinkDB 28016, ArangoDB 8530,
Neo4j 7688, Cassandra 9043, CouchDB 5985, Firebird 3051, Couchbase 8091.
Every port can be moved with an environment variable of the same name, for
example `POSTGRES_PORT=15433 docker compose up -d --wait`.

## Package structure

Now all common logic described in `./lib/*.js`, and database-specific stuff in `./lib/adapters/*.js`. It's super-tiny, right?

## Contributing

If you have found a bug please write unit test, and make sure all other tests still pass before pushing code to repo.

## CaminteJS Ecosystem

- [caminte-cli](https://github.com/biggora/caminte-cli) - CLI scaffolding tool for models, routes, tests and OpenAPI
- [caminte-generator](https://github.com/biggora/caminte-generator) - RESTful Express 5 application generator
- [connect-caminte](https://github.com/biggora/connect-caminte) - Cross-db session store for Connect and Express

## Recommended extensions

- [TrinteJS - JavaScript MVC Framework for Node.JS](http://www.trintejs.com/)
- [MongoDB Session Storage for ExpressJS](https://github.com/biggora/express-mongodb)
- [Middleware exposing user-agent for NodeJS](https://github.com/biggora/express-useragent)
- [Uploading files middleware for NodeJS](https://github.com/biggora/express-uploader)
- [2CO NodeJS adapter for 2checkout API payment gateway](https://github.com/biggora/2co)

## License

(The MIT License)

Copyright (c) 2011 by Anatoliy Chakkaev <mail [åt] anatoliy [døt] in>

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
'Software'), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED 'AS IS', WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.


## Resources

- Visit the [author website](http://www.gordejev.lv).
- Visit the [CaminteJS](http://www.gordejev.lv) home page.
- Follow [@biggora](https://twitter.com/#!/biggora) on Twitter for updates.
- Report issues on the [github issues](https://github.com/biggora/caminte/issues) page.
