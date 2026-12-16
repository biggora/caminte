# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.2] - 2026-12-16

### Added

- Bundle consumer guides, troubleshooting and contribution documentation in npm
  archives, with clean installed Memory/SQLite/TypeScript consumer checks.
- Add repository agent instructions and an ecosystem guide for choosing packages.

- Registry-linked test profiles with case-insensitive canonical and alias
  selection, preserving legacy CAMINTE_DRIVER values and MariaDB configuration.
- Generate the integration CI matrix from test profiles, with explicit coverage
  exclusions and contract tests for configuration and readiness selection.

- Adapter capability metadata for runtime, transactions, raw queries and migration
  effects, with behavior tests and a generated, drift-checked adapter guide table.

- Static `lib/adapter-registry.json` with built-in adapter names, aliases and
  npm driver packages, readable without loading database drivers.
- Case-insensitive `postgresql` and `arangodb` aliases for `postgres` and `arango`.

### Fixed

- Retry guarded temporary archive-consumer cleanup on transient Windows file locks.
- Adapter loading distinguishes `UNKNOWN_ADAPTER` from `DRIVER_NOT_INSTALLED`,
  preserves resolution causes, and no longer suggests packages derived from typos.
- Installed modules' native, syntax, transitive-dependency and broken-entry-point
  errors are no longer reported as missing drivers or adapters.
- Absolute adapter paths preserve their case and support native Windows paths.
- Missing-driver errors retain the `module` field without also logging to stdout.

## [1.0.1] - 2026-12-15

### Added

- `Memory.prototype.update(model, filter, data, callback)` on the memory adapter (#161).

### Fixed

- MongoDB: `all()` now applies `cursor.project()` when `filter.fields` is provided (#200), and `update()` translates Caminte query operators through `buildWhere()` (#123).
- Memory adapter: `JSON` and `Array` properties are kept as objects instead of being stringified in `AbstractClass._forDB` (#192).
- SQL adapters: `{ ne: null }` and `{ neq: null }` now generate `IS NOT NULL` instead of `!= ?` (#190).
- `AbstractClass`: added `[util.inspect.custom]()` for modern Node.js inspection (#189).
- MySQL: `begin()`, `commit()`, and `rollback()` now pin and release a dedicated connection from the pool when `pool: true` (#173).
- CouchDB (`nano`): `initialize()` preserves Basic Auth credentials from `opts.url` and falls back to `server.db.get()` when `server.db.create()` returns 401/403 on an existing database (#135).
- Redis: `create()` preserves string/UUID primary keys instead of truncating with `parseInt()` (#106); `possibleIndexes()` evaluates each operator condition independently, returns empty results when an ANDed condition matches zero keys (#138, #140), and coerces numeric/boolean/string operands for `in`/`inq`/`nin` queries (#137).
- RethinkDB: removed external `generic-pool`, `moment`, and `async` dependencies in favor of built-in helpers (#24).
- Fixed "RethikDB" typo in `media/rethinkdb.png` (#156).

## [1.0.0] - 2026-12-15

Major modernized release of CaminteJS (previous release on npm was `0.4.1` from 2018).

### Changed behaviour

Read this before upgrading: a query can give another answer than before.

- **`or` is a list of conditions.** The keys of a `where` are combined with
  AND. Every part of an `or` is a condition of its own: the keys inside one
  part are combined with AND, and the parts with OR. An empty `or` matches
  nothing; a part without keys matches everything.

  ```js
  // name begins with "a" and is active, or name begins with "b" and is active
  { or: [{ name: { like: 'a%' }, active: true }, { name: { like: 'b%' }, active: true }] }
  ```

  The SQL adapters (sqlite3, mysql, mariadb, postgres, firebird) used to
  flatten such an `or` into one list of ANDed comparisons, which is not an
  OR. On mongo, mongoose and tingodb an empty `or` matches nothing.
  redis, rethinkdb and riak do not support `or`.
- **Unknown `where` operators are refused** with
  `Unsupported where operator "..."` instead of being ignored: sqlite3,
  mysql, mariadb, postgres, firebird, cassandra, arango, neo4j, couchbase.
- **Identifiers that come from a query are validated.** A column named in
  `where`, `order` or `fields` must be a plain identifier or a property of
  the model; anything else is refused. ArangoDB (AQL), Neo4j (Cypher) and
  Couchbase (SQL++) quote the identifiers; a value is always a bound
  parameter. ArangoDB, Neo4j and Couchbase build a query so that a refusal
  rejects the promise (and reaches the callback) instead of throwing.
- **PostgreSQL** builds `FALSE` or `TRUE` for a condition that is empty
  (`in: []`, `or: []`); the server rejected the `WHERE (0)` it got before.
- **mongoose** returns nothing for an empty `or`; it used to return every row.
- **A `RegExp` keeps its flags** in a condition on the memory and couchdb
  adapters; the `i` flag used to be lost.
- **`count` and `remove` (`destroyAll`) take a bare conditions object**
  (`{ active: false }`) as well as `{ where: { ... } }`.
- **The query builder takes a conditions object in `where`**:
  `User.find().where({ active: false })`. It used to keep the object as
  the key of the operator that follows and had no condition at all, so
  the query answered every record, and a `remove()` after it deleted
  them all. The type definitions and the comment of the method already
  said it takes an object.
- **ArangoDB**: a user name and a password work again. They are handed to
  the driver as its `auth` option; `url` may hold host, port, database, user
  name and password, and its protocol is kept. The database is created when
  it is missing. `all`, `update` and `remove` build AQL with bound values,
  `or` is supported, and a document id that cannot be a document key is
  refused.
- **Neo4j**: labels, relationship types and property names are validated and
  quoted, `like` is a case-insensitive regular expression, `sort`, `skip` and
  `limit` are validated, and the session of a query is always closed.
- **Couchbase**: field names are validated and quoted. The operators are
  `gt`, `gte`, `lt`, `lte`, `ne`, `neq`, `in`, `inq`, `nin`, `between`,
  `regex`, `like` and `nlike`; any other one is refused.
- **A `Blob` property holds bytes on MySQL, MariaDB and PostgreSQL.** A
  string given to it is stored as its bytes in UTF-8 and comes back as a
  Buffer; it used to come back as the string. A BLOB column holds 65535
  bytes at most, as a `TEXT` column does. On sqlite3 the value is kept as
  it is given, as before: a string is stored as text and comes back as a
  string, a Buffer as bytes, and a condition on the property finds a row
  by a value of its own kind.

### Added

- TypeScript definitions, `types/index.d.ts`: `Schema`, models, queries,
  relationships, validation, hooks, the adapter interface, and a generic
  `Model<T>`.
- The error classes are exported by the main module, each one by itself and
  under `errors`, with codes under `errorCodes`:
  `const { ValidationError } = require('caminte')`. The classes are
  `CaminteError`, `ValidationError`, `ConnectionError`, `QueryError`,
  `AdapterError`, `NotFoundError` and `DuplicateKeyError`.
- A promise is returned when no callback is given, by the methods of a model
  and by those of the schema.
- ES6 classes: `Schema`, `AbstractClass`, `Query`, `List`, `Hookable`,
  `Validatable`, `BaseSQL` and the SQL adapters that extend it.
- Documentation in the package: `MIGRATION.md`, `SECURITY.md`, and in the
  repository `TROUBLESHOOTING.md`, `CONTRIBUTING.md` and the guides under
  `docs/` (adapters, configuration, error handling, async/await examples).
  The guides and the README were checked statement by statement against
  the code: the settings each adapter reads, the column each type makes
  on each SQL adapter, which adapters have `autoupdate()`, `isActual()`,
  a transaction or a raw query, what `isValid()` and the error classes
  answer with. What the old text claimed and the code does not have is
  gone (`hasAndBelongsToMany`, `Schema.Real` as a static, a connection
  pool on PostgreSQL, array columns there, change feeds on RethinkDB,
  the missing `limit` of the memory adapter, and the settings of an HTTP
  schema). The wiki on GitHub was rewritten the same way.
- Continuous integration on GitHub Actions: lint, type check, unit tests on
  Node.js 20, 22 and 24, an integration leg per database, and an audit of
  the runtime dependencies. A tag `v*` publishes the package with
  provenance and creates the GitHub release. Dependabot keeps the
  dependencies and the actions current.
- `docker-compose.yml` with the servers of the integration suites, on ports
  of their own (`POSTGRES_PORT`, `REDIS_PORT`, ...), and a script for every
  driver: `npm run docker:test:mysql` and so on.
- Test suites: unit (the utilities, the SQL builder, and adapters against
  recording stand-ins), security (query injection for eight adapters,
  prototype pollution), and integration for fourteen drivers.

### Fixed

- ArangoDB could not be reached with a user name and a password: arangojs 10
  refuses a URL that carries credentials.
- Several schemas created together on an ArangoDB server without their
  database all tried to create it, and all but the first failed.
- The memory and couchdb adapters evaluated a condition each in its own
  way; they share one matcher now.
- Neo4j bound a non-list value of `in` as it was; it is a list of one now.
- MongoDB: an empty `or` is a condition that matches nothing instead of an
  error from the driver.
- `schema.autoupdate()`, `schema.automigrate()` and `schema.isActual()` ran
  on the adapter before the schema was connected and failed inside it.
  They wait for the connection now, as the model methods do, and report
  the error of a failed connection.
- CouchDB: the adapter knew a model only once its design document was
  written, and that request could come too early for a database that
  was being created: the first call of the model failed with a
  `TypeError` and the design document never arrived. The model is known
  as soon as it is defined, and `schema.autoupdate()` writes the design
  documents; the schema is connected once its database exists.
- MySQL and MariaDB: a model with a `unique` property failed at
  `schema.automigrate()` and `schema.autoupdate()` with `Duplicate key
  name`. The column was declared `UNIQUE`, and the one statement that
  creates the named indexes could not add a second unique index of the
  same name; with it, every index of that statement was lost, the plain
  ones too. A unique property is the named UNIQUE index alone now. A
  table that caminte 0.4.1 left is completed by the next `autoupdate()`
  (#147).
- A model can bring its own `id` column: it declares `id` and names it a
  primary key (`primaryKeys: ['id']`, #143). On sqlite3 and MySQL the
  table could not be created — the declared `id` was left out of the
  columns — and on PostgreSQL it was created with the integer key caminte
  makes itself, the id a record brought dropped. The column comes from the
  property now, and a record is written with the id it brings: `findById`,
  `save`, `updateAttributes` and `destroy` work with a string id. An
  integer `id` stays the key the database makes. Nothing makes an id of
  another type: the record brings it, or the `default` of the property
  does. `primaryKeys: ['id']` without a declared `id` is caminte's integer
  key, and its instances have an `id` again; a declared `id` that is no
  primary key does not change the key, as before. firebird keeps its
  integer key.
- `schema.autoupdate()` on MySQL and MariaDB took every failure for a
  missing table and tried to create it, so a failed `ALTER TABLE` came
  back as `Table ... already exists`. It creates the table only when the
  table is missing, and reports every other failure. `schema.isActual()`
  on sqlite3, MySQL, MariaDB and PostgreSQL does the same: it used to log
  the error, or not to, and to answer that the schema is not actual.
- sqlite3: a `unique` property had two unique indexes, the `UNIQUE` of the
  column and the named one `createIndexes` makes. It is the named one
  alone now, as on MySQL and MariaDB. A table that has both is left alone,
  and keeps one of them from its next rebuild on.
- sqlite3: `schema.autoupdate()` lost the indexes it had just made when it
  rebuilt the table in the same run, which it does when a column changes
  its type or its default, or when a column is dropped. The old table took
  them along, and the rebuilt table had no unique constraint until the
  next `autoupdate()`. The rebuilt table gets its indexes from
  `createTable` now.
- A `schema.Blob` property is a binary column: `BLOB` on sqlite3, MySQL
  and MariaDB, `bytea` on PostgreSQL. It was a text column (`TEXT`,
  `VARCHAR(255)` and `varchar`), so MySQL refused a Buffer with
  `Incorrect string value` and PostgreSQL with `Invalid value for column`.
  A Buffer is stored as it is and comes back as a Buffer. A table that
  caminte 0.4.1 made for the model has the text column still: the next
  `schema.autoupdate()` changes it and keeps the rows. (The column of
  sqlite3 is the change of #172.)
- A value of a property of a type caminte defines (`schema.Blob`,
  `schema.UUID`, `schema.TimeUUID`, `schema.Int`, `schema.Float`, ...) was
  read as JSON: `'123'` became the number `123` and `'true'` the boolean,
  and any other string printed a stack trace to the console. The value is
  kept as it is given. A type of the application is read as JSON as
  before; a value that is not JSON is kept as it is, and nothing is
  printed.
- The type definitions made `Model.query()` the query builder, and a
  program written after them failed at its first call: `query()` has been
  a raw query through the adapter since 2015, and the memory adapter has
  none. The builder is what `all()`, `find()`, `findOne()` and `remove()`
  answer with when they get no argument, and the definitions say so now.
  The TypeScript example failed at `User.query().where(...)`; it runs to
  its end.
- A scope called on the model class (`Post.scope('active', ...)` and
  `Post.active(cb)`) failed with `Cannot set properties of undefined`: it
  tried to keep the records it found on the class, which has nowhere to
  keep them. Only the form with a condition of its own worked. The scope
  answers from the database on every call now.
- The `log` event of the PostgreSQL adapter got the time before the
  statement; the statement comes first, as on sqlite3. These two are the
  adapters that emit `log`.
- More than ten calls made before the schema was connected made Node
  print a `MaxListenersExceededWarning`: each of them listens for the
  connection, and each stops listening once it is there. The schema takes
  any number of them now.
- The guides showed `Model.destroyAll({ where: ... })` as the way to
  delete the records of a condition. `destroyAll` takes no condition: it
  deleted every record of the model. `remove` is the method for a
  condition, and the guides say so.
- The README and the guides showed an `afterUpdate` hook that calls
  `save()`. Such a hook runs again on every save, without end. The
  example is a `beforeSave` hook now, and the guides say which hooks run
  on which operation, and what each of them is given (`beforeSave` gets
  no data; `beforeUpdate` does).
- The troubleshooting guide showed `User.find({ where: ... }).order(...)`,
  which throws `User.find(...).order is not a function`: given a
  condition, `find` answers a promise, not the builder. The guide puts
  the order into the object, and builds on `find()` with no argument.

### Removed

- The runtime dependencies: `bluebird` and `uuid` are gone. The package has
  no runtime dependency; every database driver stays optional and is
  installed by the user.
- From the development dependencies: `coffee-script`, `cradle`,
  `felix-couchdb`, `istanbul`, `jshint`, `mysql`, `node-neo4j`, `riak-js`,
  `semicov` and `underscore`.
- `caminte.test`, a test helper that used to be exported.
- `.travis.yml`, `.gitlab-ci.yml`, `.jshintrc` and `.jshintignore`.

### Development

- Node.js 18 or newer at runtime (`engines.node` is `>=18.0.0`, it was
  `>=4`). The development toolchain (ESLint 10, nyc 18, mocha 12,
  TypeScript) needs Node.js 20.19 or newer; `.nvmrc` names 20.
- ESLint with a flat config (`eslint.config.js`) and `npm run lint`;
  `npm run format` runs prettier on demand.
- `npm run check:types`, `npm run test:cov` (80 % of the statements, lines
  and functions, 65 % of the branches), `npm run docker:up` and
  `npm run docker:down`.
- The types are checked with TypeScript 7: it removed `moduleResolution`
  `node10` and `baseUrl`, so `tsconfig.json` names `nodenext` for the module
  and for its resolution, the pair for a CommonJS package. `baseUrl` and
  `paths` are gone: the type files import `./index` directly. The
  definitions and the type tests pass unchanged.
- The TypeScript example runs again, with
  `npx tsx examples/typescript/basic-usage.ts`. ts-node ran it, and cannot
  with TypeScript 7, which ships no JavaScript compiler for it to use; it
  is gone. `npm run check:types` checks the types of the example as well,
  and the workflow runs it.
- lint-staged 17 runs the pre-commit hook. It declares Node.js 22.22.1 or
  newer, and it runs on Node.js 20 as well, where npm only warns when it
  installs.
- The drivers in the development dependencies: mongodb ^7.10.0,
  mongoose ^9.13.4, mysql2 ^3.26.6, pg ^8.23.1, redis ^6.4.0, sqlite3
  ^6.0.1, nano ^10.1.4, arangojs ^10.7.0, neo4j-driver ^6.3.2,
  cassandra-driver ^4.10.0, couchbase ^4.8.0, rethinkdb ^2.4.0, and
  node-firebird 2.27.1 (the adapter was verified with 1.1.9 as well).
- `.github/dependabot.yml` tells Dependabot to leave the majors of nano
  alone: nano 11 has no callback API, which the CouchDB adapter is written
  with, and it needs Node.js 22.
- `overrides` in `package.json` install glob 15 and minimatch 11 for mocha,
  nyc and test-exclude, which ask for glob 13 and minimatch 10: those have
  advisories of December 2026, and the newer versions run on Node.js 20.
  The suites and the coverage pass with them.
- `overrides` in `package.json` install tar 8 and node-gyp 13 for sqlite3,
  cmake-js and node-gyp, which ask for tar 7: tar 7 has the advisories of
  December 2026 and no 7.x is patched. node-gyp goes with tar 8, which has
  a new interface: with tar 8, node-gyp 12 cannot extract the headers.
  Both need Node.js 22. On Node.js 20 npm warns about tar and installs no
  node-gyp, so a build uses the node-gyp of npm. The unit, security and
  SQLite suites and the coverage pass on Node.js 20, 22 and 24. sqlite3
  6.0.1 extracts its sources with the synchronous interface of tar 7: with
  tar 8 its `VERSION` file stays, the one that conflicts with the C++20
  `<version>` header on Windows and macOS, so a build of sqlite3 from
  source is affected there. The prebuilt binary is not affected.
- A `files` whitelist: the package contains `index.js`, `lib/`,
  `types/index.d.ts`, `CHANGELOG.md`, `MIGRATION.md` and `SECURITY.md`.
- `docker/wait-ready.js` waits until the servers of an integration leg
  answer real requests (Firebird, MySQL, MariaDB, PostgreSQL, CouchDB and
  Couchbase); the workflow runs it before every suite. `docker compose up
  --wait` returns as soon as a server passed its healthcheck once, and a
  suite that starts then can lose a connection: the Firebird, MySQL and
  MariaDB images start their server twice, Couchbase brings its query and
  index services up after the bucket, and node-firebird never calls back
  for a connection that the server accepted but did not answer.
- `docker/couchbase-init.sh` sets the index storage mode of the cluster
  (`forestdb`) and waits for the primary index of the bucket. Without the
  storage mode the server refuses every index, and the queries of the
  suite on the bucket failed.
- The Couchbase healthcheck of `docker-compose.yml` also passes once the
  administrator is set (the server answers 401 to `/pools` from then on).
- `"prepare": "husky || exit 0"`: `npm install` and `npm pack` of a
  checkout without the development dependencies no longer fail on husky.
- The `before` hooks of the suites pass the error of `autoupdate` to
  `done` instead of swallowing it, and an unhandled rejection fails the
  running test: both used to show as a timeout only.

### Not covered by an integration suite

- riak and tingodb: their drivers are not installed with the repository.
- http: it talks to another CaminteJS application.

## [0.4.1] - 2018-05-04

The last release before this changelog was kept; the commit history of the
repository says what it changed.

## [0.4.0] - 2017-07-25

[Unreleased]: https://github.com/biggora/caminte/compare/v1.0.1...HEAD
[1.0.1]: https://github.com/biggora/caminte/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/biggora/caminte/compare/v0.4.1...v1.0.0
[0.4.1]: https://github.com/biggora/caminte/releases/tag/v0.4.1
