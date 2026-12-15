# CaminteJS Configuration Reference

The options of the schema, of a model, of the validations and of a query.
The same settings are shown for each adapter in [adapters.md](./adapters.md).

## Schema Configuration

### Constructor

```javascript
const schema = new Schema(driverName, settings);
```

`driverName` names a built-in adapter, or is an object (an adapter of your
own), or a path (starting with `/`) of a module to load. The names:

| Adapter | Names the schema takes | Driver to install |
|---------|------------------------|-------------------|
| memory | `memory` | none |
| redis | `redis` | `redis` |
| sqlite3 | `sqlite3`, `sqlite` | `sqlite3` |
| mysql | `mysql`, `mariadb`, `mysqldb` | `mysql2` |
| postgres | `postgres` | `pg` |
| firebird | `firebird` | `node-firebird` |
| mongodb | `mongodb`, `mongo` | `mongodb` |
| mongoose | `mongoose` | `mongoose` |
| tingodb | `tingodb` | `tingodb` |
| nano | `nano`, `couchdb`, `couch` | `nano` |
| neo4j | `neo4j` | `neo4j-driver` |
| arango | `arango` | `arangojs` |
| cassandra | `cassandra` | `cassandra-driver` |
| couchbase | `couchbase` | `couchbase` |
| rethinkdb | `rethinkdb`, `rethink` | `rethinkdb` |
| riak | `riak` | `riak-js` |
| http | `http` | none (a browser with jQuery) |

A driver that is not installed makes `new Schema(...)` throw, with a
message such as `Run "npm install mysql2" command to using mysql2 database
engine`. A name that is none of these is looked for as a package
`caminte-<name>`; when there is none, the error is `Adapter <name> is not
defined, try npm install <name>`.

The connection is made in the background. The methods of a model, and
`schema.autoupdate()`, `schema.automigrate()` and `schema.isActual()`, wait
for it; a callback given to them is called once it is there, and a failed
connection reaches it as an error.

### MySQL / MariaDB

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `host` | String | `'localhost'` | Server host |
| `port` | Number | `3306` | Server port |
| `username` | String | `process.env.USER` | User (the driver's `user`) |
| `password` | String | - | Password |
| `database` | String | `process.env.USER` | Database; created when it is missing |
| `pool` | Boolean | `false` | A pool of connections instead of one connection |
| `connectionLimit` | Number | `10` | Connections of the pool |
| `queueLimit` | Number | `0` | Queries waiting for a connection of the pool |
| `waitForConnections` | Boolean | `true` | Whether a query waits when the pool is exhausted |
| `autoReconnect` | Boolean | off | A `SELECT 1+1` every `acquireTimeout` ms keeps the connection up |
| `acquireTimeout` | Number | `10000` | Interval of that query, in milliseconds |
| `debug` | Boolean | - | Passed to the driver |

A connection the server lost is reopened, with or without `autoReconnect`.
The settings of the driver itself that are not in this table (`charset`,
`timezone`, ...) are not read by the adapter.

```javascript
const schema = new Schema('mysql', {
  host: process.env.DB_HOST || '127.0.0.1',
  port: 3306,
  database: 'myapp',
  username: process.env.DB_USER,
  password: process.env.DB_PASSWORD
});
```

MariaDB uses the same adapter: `new Schema('mariadb', settings)`.

### PostgreSQL

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `url` | String | - | `postgres://user:password@host:5432/dbname`; host, port, database, `username`, `password` and `ssl` are read from it |
| `host` | String | `'localhost'` | Server host |
| `port` | Number | `5432` | Server port |
| `database` | String | `'test'` | Database; created when it is missing |
| `username` | String | the user of the operating system | User. A missing database is created only when there is a valid one: without it the adapter connects as the user of the operating system, and the database has to exist |
| `password` | String | - | Password |
| `ssl` | Boolean | `false` | SSL connection |
| `debug` | Boolean | - | Passed to the driver |

One `pg.Client` serves the whole schema: the adapter has no connection
pool, and `pool`, `poolSize` and `poolIdleTimeout` have no effect.

```javascript
const schema = new Schema('postgres', {
  host: '127.0.0.1',
  port: 5432,
  database: 'myapp',
  username: process.env.PG_USER,
  password: process.env.PG_PASS
});
```

### SQLite3

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `database` | String | - | Path of the database file, or `':memory:'` |

With `':memory:'` the adapter creates the tables of the models when it
connects, so the models have to be defined right after the schema, without
waiting for anything in between. With a file, `schema.autoupdate()` or
`schema.automigrate()` makes the tables, as with the other SQL adapters.

```javascript
const schema = new Schema('sqlite3', {
  database: './data/myapp.db'
});
```

### MongoDB

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `url` | String | - | `mongodb://user:password@host:27017/dbname`; host, port, database, `username` and `password` are read from it |
| `host` | String | `'localhost'` | Server host |
| `port` | Number | `27017` | Server port |
| `database` | String | `process.env.USER`, or `'test'` | Database |
| `username` | String | - | User; used together with `password` |
| `password` | String | - | Password |
| `rs` | String | - | A replica set; `url` may then list several hosts, comma separated |

A model is the collection of its own name, or the one its settings name
(`schema.define(name, props, { collection: 'users' })`). The driver's
`ObjectId` is `schema.ObjectId`.

### Redis

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `url` | String | - | `redis://user:password@host:6379/db`; host, port, password and database are read from it |
| `host` | String | `'localhost'` | Server host |
| `port` | Number | `6379` | Server port |
| `password` | String | - | Password |
| `database` | Number | - | Index of the Redis database |
| `socket` | String | - | Path of a Unix socket |
| `options` | Object | - | Merged into the options of `redis.createClient()` |

The adapter is written for redis v4 and later. The client is `schema.client`.

### Neo4j

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `url` | String | `bolt://host:port` | Bolt URL; `host` and `port` build it when there is none |
| `host` | String | `'localhost'` | Server host |
| `port` | String | `'7687'` | Bolt port |
| `database` | String | `'neo4j'` | Database |
| `username` | String | - | Without it the driver connects without authentication |
| `password` | String | `''` | Password |

### RethinkDB

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `url` | String | - | `rethinkdb://host:28015/dbname`; host, port, database, `username` and `password` are read from it |
| `host` | String | `'localhost'` | Server host |
| `port` | Number | `28015` | Server port |
| `database` | String | `'test'` | Database; created when it is missing |
| `rs` | String | - | A cluster; `url` may then list several hosts |
| `poolMax` | Number | `10` | Connections of the pool |
| `poolMin` | Number | `1` | Connections the pool keeps |

### CouchDB (`nano`)

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `url` | String | - | `http://user:password@host:5984/dbname` |
| `host` | String | `'localhost'` | Server host |
| `port` | String | `'5984'` | Server port |
| `ssl` | Boolean | `false` | `https` instead of `http` |
| `database` | String | `'test'` | Database; created when it is missing |
| `username` | String | - | User |
| `password` | String | - | Password |

### Cassandra

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `url` | String | - | `cassandra://user:password@host:9042/keyspace`; host, port, database, `username` and `password` are read from it |
| `host` | String or Array | `'localhost'` | A contact point, or several |
| `port` | Number | `9042` | Native port |
| `database` | String | `'test'` | Keyspace (`keyspace` is accepted as another name for it); created when it is missing |
| `localDataCenter` | String | `'datacenter1'` | Passed to the driver |
| `username` | String | - | User; used together with `password` |
| `password` | String | - | Password |
| `replicationFactor` | Number | `1` | Of the keyspace the adapter creates |

### ArangoDB

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `url` | String | - | `http://user:password@host:8529/dbname`; host, port, database, user name and password are read from it (the protocol is kept) |
| `host` | String | `'localhost'` | Used when no `url` is given |
| `port` | Number | `8529` | Used when no `url` is given |
| `database` | String | `'test'` | Database name; it is created when it is missing |
| `username` | String | - | With no `url`; handed to the driver as `auth` |
| `password` | String | - | With no `url` |

### Firebird

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `host` | String | - | Server host |
| `port` | Number | - | Server port |
| `database` | String | `'test.fdb'` | Database file; attached to, or created |
| `username` | String | `'sysdba'` | User |
| `password` | String | `'masterkey'` | Password |
| `pool` | Number | - | Size of a pool of connections; one connection otherwise |

### Couchbase

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `url` | String | `couchbase://host[:port]` | Cluster URL |
| `host` | String | `'localhost'` | Used when no `url` is given |
| `port` | String | `'8091'` | Used when no `url` is given |
| `database` | String | `'test'` | Bucket; it has to exist |
| `ssl` | Boolean | `false` | `couchbases://` instead of `couchbase://` |
| `username` | String | `'Administrator'` | User |
| `password` | String | `'password'` | Password |

### TingoDB

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `database` | String | `'./db/data'` | Directory of the database; it has to exist |

### Mongoose

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `url` | String | - | `mongodb://user:password@host:27017/dbname` |
| `host` | String | `'localhost'` | Used to build the URL when there is none |
| `port` | Number | - | Same |
| `database` | String | - | Same |
| `username` | String | - | Same |
| `password` | String | - | Same |
| `rs` | String | - | A replica set (`createConnection` instead of `connect`) |

### Riak, HTTP, memory

- **Riak**: `host` (`'127.0.0.1'`) and `port` (`8098`).
- **HTTP**: no settings. The adapter is written for a browser (it uses
  jQuery) and every model needs `restPath` in its own settings, the URL of
  the resource it talks to.
- **memory**: no settings.

---

## Model Definition Options

### Property Types

The types are on the schema: `schema.Text`, `schema.JSON`, ... `Schema.Text`
and `Schema.JSON` are statics of the class as well. `String`, `Number`,
`Boolean` and `Date` are the JavaScript constructors.

| Type | Aliases | MySQL | PostgreSQL | SQLite3 | Firebird |
|------|---------|-------|------------|---------|----------|
| `String` | `schema.String`, `schema.Varchar` | `VARCHAR(255)` (`limit`) | `varchar` | `VARCHAR(255)` (`limit`) | `Varchar(255)` (`limit`) |
| `schema.Text` | | `TEXT` | `text` | `TEXT` | `Blob sub_type 1` |
| `schema.JSON` | `schema.Json` | `TEXT` | `json` | `TEXT` | `Blob sub_type 1` |
| `Number` | | `INT(11)` | `integer` | `INTEGER(11)` | `Double precision` |
| `schema.Int` | `schema.Integer` | `INT(11)` | `integer` | `INTEGER(11)` | `Blob sub_type 1` |
| `schema.Float` | | `REAL` | `double precision` | `REAL` | `Blob sub_type 1` |
| `schema.Real` | `schema.Double` | `REAL` | `real` | `REAL` | `Blob sub_type 1` |
| `Boolean` | `schema.Tinyint` | `TINYINT(1)` | `boolean` | `BOOL` | `Smallint` |
| `Date` | `schema.Timestamp` | `DATETIME` | `timestamp` | `DATETIME` | `Timestamp` |
| `schema.UUID` | `schema.Uuid` | `VARCHAR(255)` | `varchar` | `TEXT` | `Blob sub_type 1` |
| `schema.TimeUUID` | `schema.TimeUuid` | `VARCHAR(255)` | `varchar` | `TEXT` | `Blob sub_type 1` |
| `schema.CounterColumn` | | `VARCHAR(255)` | `varchar` | `TEXT` | `Blob sub_type 1` |
| `schema.Blob` | `schema.Bytes` | `BLOB` | `bytea` | `BLOB` | `Blob sub_type 1` |

A `Blob` property is binary: a Buffer is stored as it is and comes back as
a Buffer. On MySQL, MariaDB and PostgreSQL a string given to it is stored
as its bytes in UTF-8 and comes back as a Buffer; on sqlite3 it is kept as
it is given. The `Buffer` constructor is not a type of its own: a property
of type `Buffer` is a text column.

A value of a `JSON` property is stored as text and parsed on the way back
on sqlite3, MySQL and MariaDB; PostgreSQL has a `json` column for it.

### Property Options

| Option | Type | Description |
|--------|------|-------------|
| `type` | Function | Property type |
| `default` | Any or Function | Default value, or a function that makes one |
| `index` | Boolean | A named index on the column |
| `unique` | Boolean | A named `UNIQUE` index on the column |
| `limit` | Number | Length of a string column, or of an integer one |
| `allowNull` | Boolean | `false` makes a `NOT NULL` column, on sqlite3, MySQL, MariaDB, PostgreSQL and Firebird. A column with a `default` that is not a function is `NOT NULL DEFAULT` on sqlite3, MySQL and MariaDB |

```javascript
const Product = schema.define('Product', {
  name: { type: String, limit: 255 },
  description: { type: schema.Text },
  price: { type: Number, default: 0 },
  inStock: { type: Boolean, default: true },
  metadata: { type: schema.JSON },
  image: { type: schema.Blob },
  createdAt: { type: Date, default: () => new Date() }
});
```

A model has an `id` by default: an integer the database makes. A model can
bring its own `id` column instead: it declares `id` and names it a primary
key:

```javascript
const Token = schema.define('Token', {
  id: { type: String, limit: 36 },
  name: { type: String }
}, {
  primaryKeys: ['id']
});
```

The record brings its id, or the `default` of the property makes it.
`primaryKeys` can name other columns as well, and `indexes` adds indexes of
several columns:

```javascript
const User = schema.define('User', {
  email: { type: String, limit: 255 },
  createdByAdmin: { type: Boolean }
}, {
  primaryKeys: ['id'],
  indexes: {
    idx_1: { columns: 'email, createdByAdmin' }
  }
});
```

### Model Settings

| Setting | Type | Description |
|---------|------|-------------|
| `primaryKeys` | Array | Columns of the primary key; `['id']` without a declared `id` is the integer key caminte makes |
| `indexes` | Object | Named indexes: `{ idx_1: { columns: 'email, createdByAdmin' } }` |
| `table` | String | Name of the table or collection, when it is not the model name (`collection` on MongoDB) |

---

## Validation Options

Every validation takes several property names and one options object, and
every options object accepts `message`, `if` and `unless`. `if` and
`unless` are a function, or the name of a method or a property of the
instance; the validation runs only when `if` is truthy, and not when
`unless` is. `message` is a string, or an object with a message per failed
check (`{ min: 'too short', max: 'too long' }`).

A property that is `null`, `undefined` or empty fails a validation unless
the options have `allowNull` or `allowBlank` respectively; only
`validatesPresenceOf` and `validatesUniquenessOf` have no such option.

### validatesPresenceOf

Fails when the property is blank. Default message: `can't be blank`.

```javascript
Model.validatesPresenceOf('fieldName');
Model.validatesPresenceOf('field1', 'field2', 'field3');
```

### validatesLengthOf

| Option | Type | Description | Default message |
|--------|------|-------------|-----------------|
| `min` | Number | Minimum length | `too short` |
| `max` | Number | Maximum length | `too long` |
| `is` | Number | Exact length | `length is wrong` |
| `allowNull`, `allowBlank` | Boolean | Skip a `null` or an empty value | `is null`, `is blank` |

```javascript
Model.validatesLengthOf('name', { min: 2, max: 100, message: 'Name must be 2-100 chars' });
```

### validatesNumericalityOf

| Option | Type | Description | Default message |
|--------|------|-------------|-----------------|
| `int` | Boolean | Must be an integer | `is not an integer` |
| `allowNull`, `allowBlank` | Boolean | Skip a `null` or an empty value | |

A value that is not a number fails with `is not a number`.

```javascript
Model.validatesNumericalityOf('age', { int: true });
```

### validatesInclusionOf

| Option | Type | Description |
|--------|------|-------------|
| `in` | Array | Allowed values |
| `allowNull`, `allowBlank` | Boolean | Skip a `null` or an empty value |
| `message` | String | Default: `is not included in the list` |

```javascript
Model.validatesInclusionOf('role', { in: ['admin', 'user', 'guest'] });
```

### validatesExclusionOf

| Option | Type | Description |
|--------|------|-------------|
| `in` | Array | Disallowed values |
| `allowNull`, `allowBlank` | Boolean | Skip a `null` or an empty value |
| `message` | String | Default: `is reserved` |

```javascript
Model.validatesExclusionOf('username', { in: ['admin', 'root', 'system'] });
```

### validatesFormatOf

| Option | Type | Description |
|--------|------|-------------|
| `with` | RegExp | The value has to match |
| `allowNull`, `allowBlank` | Boolean | Skip a `null` or an empty value |
| `message` | String | Default: `is invalid` |

```javascript
Model.validatesFormatOf('email', { with: /^[^@]+@[^@]+\.[^@]+$/ });
```

### validatesUniquenessOf

Asks the database whether another record has the same value. Default
message: `is not unique`.

```javascript
Model.validatesUniquenessOf('email', { message: 'Email already taken' });
```

### Custom Validation

`validate` takes a function that gets `err` and calls it when the value is
not good; `validateAsync` takes one that gets `err` and `done` as well and
calls `done` at the end.

```javascript
Model.validate('field', function (err) {
  if (this.field !== expectedValue) {
    err();
  }
}, { message: 'Custom validation failed' });

Model.validateAsync('name', function (err, done) {
  process.nextTick(() => {
    if (this.name === 'bad') { err(); }
    done();
  });
});
```

### Checking an instance

`instance.isValid()` answers with a promise when no callback is given; with
a callback the boolean goes to the callback. When it is not valid,
`instance.errors` holds a message per property: `{ name: ["can't be blank"] }`.
`save`, `create` and `updateAttributes` validate first and refuse an invalid
instance with a `ValidationError`.

```javascript
const user = new User(data);
if (!(await user.isValid())) {
  console.log(user.errors);
}
```

---

## Relationship Options

### hasMany

| Option | Type | Description |
|--------|------|-------------|
| `as` | String | Name of the scope on the instance (the plural of the other model by default) |
| `foreignKey` | String | Column of the other model that holds the id of this one |

```javascript
User.hasMany(Post, { as: 'posts', foreignKey: 'userId' });
```

The scope has `build(data)`, `create(data, cb)` (the data is optional),
`find`, `update`, `remove`, `destroy(id, cb)` and `destroyAll(cb)`;
`user.posts(cb)` answers the records.

### belongsTo

| Option | Type | Description |
|--------|------|-------------|
| `as` | String | Name of the property on the instance |
| `foreignKey` | String | Column of this model that holds the id of the other one |

```javascript
Post.belongsTo(User, { as: 'author', foreignKey: 'userId' });
post.author();              // the foreign key
post.author(user);          // sets the foreign key
post.author(function (err, user) { ... });   // the related record
```

There is no `hasAndBelongsToMany` and no `hasOne`.

---

## Query Options

### find / all

| Option | Type | Description |
|--------|------|-------------|
| `where` | Object | Conditions |
| `order` | String | `'field ASC'` or `'field DESC'` |
| `limit` | Number | Maximum records to return |
| `skip`, `offset` | Number | Records to skip |
| `fields` | Array or String | The columns to read |
| `group` | String | Column to group by |

### Where Conditions

| Operator | Description | Example |
|----------|-------------|---------|
| `gt` | Greater than | `{ age: { gt: 18 } }` |
| `gte` | Greater than or equal | `{ age: { gte: 18 } }` |
| `lt` | Less than | `{ age: { lt: 65 } }` |
| `lte` | Less than or equal | `{ age: { lte: 65 } }` |
| `ne` | Not equal | `{ status: { ne: 'deleted' } }` |
| `neq` | Not equal (same as `ne`) | `{ status: { neq: 'deleted' } }` |
| `in` | In array | `{ role: { in: ['admin', 'mod'] } }` |
| `inq` | In array (same as `in`) | `{ role: { inq: ['admin'] } }` |
| `nin` | Not in array | `{ role: { nin: ['banned'] } }` |
| `like` | Pattern with `%` and `_`; on Neo4j a case-insensitive regular expression | `{ name: { like: '%john%' } }` |
| `nlike` | Does not match the pattern | `{ name: { nlike: '%spam%' } }` |
| `regex` | Regular expression (`/pattern/flags` or a `RegExp`) | `{ name: { regex: '/^a/i' } }` |
| `between` | Between range | `{ age: { between: [18, 65] } }` |
| `or` | Array of conditions of which at least one has to hold | `{ or: [{ age: { lt: 18 } }, { age: { gt: 65 } }] }` |

```javascript
const results = await Model.all({
  where: { active: true, age: { gte: 18 } },
  order: 'createdAt DESC',
  limit: 20,
  skip: 0
});
```

The keys of a `where` are combined with AND. Each part of an `or` is a
condition of its own: its keys are combined with AND. An empty `or` matches
nothing, and a part without keys matches everything. `or` is supported by
sqlite3, mysql, mariadb, postgres, firebird, cassandra, memory, nano
(couchdb), arango, neo4j, couchbase, mongo, mongoose and tingodb, not by
redis, rethinkdb and riak.

An unknown operator is refused with `Unsupported where operator "..."` by
the SQL adapters (sqlite3, mysql, mariadb, postgres, firebird), cassandra,
arango, neo4j and couchbase. A column named in a query (`where`, `order`,
`fields`, `group`) must be a plain identifier or a property of the model.

### The query builder

`all()`, `find()` and `findOne()` answer the query builder when they get
no callback and no condition to run with (no `where`; for `all` and `find`
no `order` and no `limit` either); `remove()` answers it when it gets no
callback. Called any other way, they answer a promise, which cannot be
chained: `find({ where: ... }).order(...)` is `not a function`. The builder
chains `where`, `or`, `gt`, `gte`, `lt`, `lte`, `ne`, `neq`, `in`, `inq`,
`nin`, `like`, `nlike`, `regex`, `between`, `range`, `order` (`sort`),
`asc`, `desc`, `group`, `limit`, `skip`, `slice([skip, limit])`, and runs
with `all` (`run`, `exec`), `find`, `findOne` or `remove`; `await` runs
`all`.

`where` takes a key and a value, one conditions object, or a key alone,
which is for the operator that follows.

```javascript
const users = await User.find()
  .where('age').gte(18)
  .where('active', true)
  .where({ role: 'admin' })        // several conditions at once
  .order('name', 'ASC')
  .limit(10);
```

### count, update, remove

`count`, `update` and `remove` (`destroyAll` has no conditions) take the
same conditions, given as they are or inside a `where`:

```javascript
const n = await Model.count({ active: true });
const { affected } = await Model.update({ active: false }, { role: 'guest' });
await Model.remove({ where: { active: false } });   // the records that match
await Model.destroyAll();                            // every record of the model
```

`Model.update` is not there on every adapter: memory, http and riak have
none, and it answers with an `AdapterError`.

---

## caminte-cli Options

| Flag | Short | Description |
|------|-------|-------------|
| `--init` | `-i` | Create the structure of a project (it needs a `package.json`) |
| `--adapter <name>` | `-a` | Database adapter (default: sqlite3) |
| `--model <name>` | `-m` | Create a model: `-m User name email` |
| `--route <name>` | `-r` | Create REST routes |
| `--crud <name>` | `-c` | Create a model and its routes |
| `--dump <file>` | `-d` | Create models and routes from an SQL dump (MySQL, PostgreSQL, SQLite) |
| `--tests` | `-t` | Add tests |
| `--swagger` | `-w` | Write `swagger.json`, an OpenAPI 3.0 document of the models |
| `--typescript` | | Models as TypeScript (`models/*Model.ts`) |
| `--esm` | | Models as ES modules (`models/*Model.mjs`) |
| `--json-schema` | | A JSON Schema per model (`models/*.schema.json`) |
| `--dry-run` | `-n` | Print what would be written, and write nothing |
| `--interactive` | `-I` | Answer prompts instead of giving options |
| `--force` | `-f` | Go on in a directory that is not empty |
| `--destination-path <path>` | `-p` | Where models and routes are created (default `./`) |

### Field Type Syntax

Format: `fieldName:type:default`

| Type | Maps To |
|------|---------|
| `str`, `string` | `schema.String` |
| `text` | `schema.Text` |
| `json` | `schema.Json` |
| `int`, `integer`, `number` | `schema.Number` |
| `double`, `real` | `schema.Real` |
| `bool`, `boolean`, `tiny`, `tinyint` | `schema.Boolean` |
| `date` | `schema.Date` |

A type that is not in the table gives a `String`. The default is a number
(`0`, `3.5`), `true` or `false`; with `--json-schema` a string is quoted.
With `--json-schema` a fourth part, `nullable`, lets a property be `null`.

```bash
caminte -m Product name:string price:real:0 inStock:bool:true createdAt:date
```

---

## connect-caminte Session Store Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `driver` | String | `'memory'` | Database driver name |
| `collection` | String | `'session'` | Table or collection |
| `db` | Object | `{}` | The settings of the schema (those above) |
| `maxAge` | Number | 14 days | Session lifetime in milliseconds, for a cookie without an expiry |
| `clear_interval` | Number | `0` | Cleanup interval in seconds (0: off) |
| `serializer` | Object | `JSON` | An object with `stringify` and `parse` |
| `encrypt` | Boolean | `false` | AES-256-GCM encryption of the stored data |
| `encryptionSecret` | String | - | Required when `encrypt` is set |
| `pooling`, `poolSize`, `poolMin` | | | Connection pooling, for the adapters that honour it |

```javascript
const session = require('express-session');
const CaminteStore = require('connect-caminte')(session);

app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  store: new CaminteStore({
    driver: 'redis',
    db: {
      host: '127.0.0.1',
      port: 6379
    },
    maxAge: 86400000,     // 24 hours
    clear_interval: 3600  // Cleanup every hour
  }),
  cookie: {
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 86400000
  }
}));
```

The README of [connect-caminte](https://github.com/biggora/connect-caminte)
has the rest: the methods of the store, its events, and the drivers whose
native expiry it uses.

---

## Environment Variables

The library reads these environment variables:

| Variable | Description |
|----------|-------------|
| `NODE_ENV` | `development` switches on the verbose logging of the adapters |
| `DEBUG` | `caminte`, `caminte:*` or `*` switches on the verbose logging |
| `VERBOSE` | `true` or `1` switches on the verbose logging |
| `USER` | The default of the user name and of the database, where the table above says `process.env.USER` |

The verbose logging is what an adapter prints when it fails to connect and
nobody listens to the `error` event of the schema: the whole error, where
the message is otherwise reduced so that it shows no credential.

`CAMINTE_DRIVER` and `DB_HOST` belong to the test suites of the
repository; the library does not read them.
