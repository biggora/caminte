# CaminteJS Configuration Reference

Complete reference for all configuration options across the CaminteJS ecosystem.

## Schema Configuration

### Constructor

```javascript
const schema = new Schema(driverName, options);
```

### Common Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `host` | String | `'127.0.0.1'` | Database host address |
| `port` | Number | Adapter-specific | Database port number |
| `database` | String | Required | Database name or file path |
| `username` | String | - | Database username |
| `password` | String | - | Database password |
| `pool` | Boolean | `false` | Enable connection pooling |
| `ssl` | Boolean/Object | `false` | Enable SSL/TLS connection |

### MySQL / MariaDB Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `host` | String | `'127.0.0.1'` | MySQL server host |
| `port` | Number | `3306` | MySQL server port |
| `database` | String | Required | Database name |
| `username` | String | - | MySQL username |
| `password` | String | - | MySQL password |
| `autoReconnect` | Boolean | `true` | Auto-reconnect on disconnect |
| `charset` | String | `'utf8mb4'` | Connection character set |
| `collation` | String | - | Connection collation |
| `timezone` | String | `'local'` | Timezone for date conversions |

```javascript
const schema = new Schema('mysql', {
  host: '127.0.0.1',
  port: 3306,
  database: 'myapp',
  username: process.env.MYSQL_USER,
  password: process.env.MYSQL_PASS,
  autoReconnect: true
});
```

### PostgreSQL Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `host` | String | `'127.0.0.1'` | PostgreSQL server host |
| `port` | Number | `5432` | PostgreSQL server port |
| `database` | String | Required | Database name |
| `username` | String | - | PostgreSQL username |
| `password` | String | - | PostgreSQL password |
| `ssl` | Boolean/Object | `false` | SSL configuration |

```javascript
const schema = new Schema('postgres', {
  host: '127.0.0.1',
  port: 5432,
  database: 'myapp',
  username: process.env.PG_USER,
  password: process.env.PG_PASS,
  ssl: { rejectUnauthorized: false }
});
```

### SQLite3 Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `database` | String | Required | Path to SQLite database file |

```javascript
const schema = new Schema('sqlite3', {
  database: './data/myapp.db'
});
```

### MongoDB Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `host` | String | `'127.0.0.1'` | MongoDB server host |
| `port` | Number | `27017` | MongoDB server port |
| `database` | String | Required | Database name |
| `url` | String | - | Full MongoDB connection URL (overrides host/port) |
| `rs` | Boolean | `false` | Use replica set |

```javascript
const schema = new Schema('mongo', {
  host: '127.0.0.1',
  port: 27017,
  database: 'myapp'
});

// Or with connection URL
const schema = new Schema('mongo', {
  url: 'mongodb://localhost:27017/myapp'
});
```

### Redis Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `host` | String | `'127.0.0.1'` | Redis server host |
| `port` | Number | `6379` | Redis server port |
| `database` | String/Number | `0` | Redis database number |
| `password` | String | - | Redis AUTH password |

```javascript
const schema = new Schema('redis', {
  host: '127.0.0.1',
  port: 6379,
  database: 0
});
```

### Memory Adapter Options

No configuration required. Useful for testing.

```javascript
const schema = new Schema('memory', {});
```

### Additional Adapter Options

**Neo4j:**

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `host` | String | `'localhost'` | Neo4j server host |
| `port` | Number | `7687` | Bolt port (the adapter connects with `bolt://host:port`) |
| `database` | String | `'neo4j'` | Database name |
| `username` | String | - | User name; without it the driver connects without authentication |
| `password` | String | `''` | Password |

**RethinkDB:**

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `host` | String | `'127.0.0.1'` | RethinkDB server host |
| `port` | Number | `28015` | RethinkDB server port |
| `database` | String | Required | Database name |

**ArangoDB:**

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `url` | String | - | `http(s)://[user:password@]host:port/database`; host, port, database, user name and password are read from it (the protocol is kept) |
| `host` | String | `'localhost'` | Used when no `url` is given |
| `port` | Number | `8529` | Used when no `url` is given |
| `database` | String | `'test'` | Database name; it is created when it is missing |
| `username` | String | - | With no `url`; handed to the driver as `auth` |
| `password` | String | - | With no `url` |

**Cassandra:**

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `host` | String | `'127.0.0.1'` | Cassandra contact point |
| `port` | Number | `9042` | Cassandra native port |
| `database` | String | `'test'` | Keyspace name (`keyspace` is accepted as another name for it) |

---

## Model Definition Options

### Property Types

| Type | JavaScript | Description |
|------|-----------|-------------|
| `String` | `String` | Text field |
| `Number` | `Number` | Numeric field (integer or float) |
| `Boolean` | `Boolean` | True/false field |
| `Date` | `Date` | Date/time field |
| `Schema.Text` | - | Long text (TEXT/CLOB) |
| `Schema.JSON` | - | JSON data type |
| `Schema.Real` | - | Floating point number |
| `Buffer` | `Buffer` | Binary data (BLOB) |

### Property Options

| Option | Type | Description |
|--------|------|-------------|
| `type` | Function | Property type (String, Number, etc.) |
| `default` | Any/Function | Default value or factory function |
| `index` | Boolean | Create database index |
| `unique` | Boolean | Create unique index |
| `limit` | Number | Maximum length for strings |
| `null` | Boolean | Allow null values (default: true) |

```javascript
const Product = schema.define('Product', {
  name: { type: String, limit: 255 },
  description: { type: Schema.Text },
  price: { type: Number, default: 0 },
  inStock: { type: Boolean, default: true },
  metadata: { type: Schema.JSON },
  image: { type: Buffer },
  createdAt: { type: Date, default: () => new Date() }
});
```

---

## Validation Options

### validatesPresenceOf

```javascript
Model.validatesPresenceOf('fieldName');
Model.validatesPresenceOf('field1', 'field2', 'field3');
```

### validatesLengthOf

| Option | Type | Description |
|--------|------|-------------|
| `min` | Number | Minimum length |
| `max` | Number | Maximum length |
| `is` | Number | Exact length required |
| `allowNull` | Boolean | Allow null values |
| `allowBlank` | Boolean | Allow empty strings |
| `message` | String | Custom error message |

```javascript
Model.validatesLengthOf('name', { min: 2, max: 100, message: 'Name must be 2-100 chars' });
```

### validatesNumericalityOf

| Option | Type | Description |
|--------|------|-------------|
| `int` | Boolean | Must be integer |
| `allowNull` | Boolean | Allow null values |
| `message` | String | Custom error message |

```javascript
Model.validatesNumericalityOf('age', { int: true });
```

### validatesInclusionOf

| Option | Type | Description |
|--------|------|-------------|
| `in` | Array | Allowed values |
| `allowNull` | Boolean | Allow null values |
| `message` | String | Custom error message |

```javascript
Model.validatesInclusionOf('role', { in: ['admin', 'user', 'guest'] });
```

### validatesExclusionOf

| Option | Type | Description |
|--------|------|-------------|
| `in` | Array | Disallowed values |
| `message` | String | Custom error message |

```javascript
Model.validatesExclusionOf('username', { in: ['admin', 'root', 'system'] });
```

### validatesFormatOf

| Option | Type | Description |
|--------|------|-------------|
| `with` | RegExp | Pattern to match |
| `allowNull` | Boolean | Allow null values |
| `message` | String | Custom error message |

```javascript
Model.validatesFormatOf('email', { with: /^[^@]+@[^@]+\.[^@]+$/ });
```

### validatesUniquenessOf

```javascript
Model.validatesUniquenessOf('email', { message: 'Email already taken' });
```

### Custom Validation

```javascript
Model.validate('field', function (err) {
  if (this.field !== expectedValue) {
    err();
  }
}, { message: 'Custom validation failed' });
```

---

## Relationship Options

### hasMany

| Option | Type | Description |
|--------|------|-------------|
| `as` | String | Alias name |
| `foreignKey` | String | Foreign key column |

```javascript
User.hasMany(Post, { as: 'posts', foreignKey: 'userId' });
```

### belongsTo

| Option | Type | Description |
|--------|------|-------------|
| `as` | String | Alias name |
| `foreignKey` | String | Foreign key column |

```javascript
Post.belongsTo(User, { as: 'author', foreignKey: 'userId' });
```

### hasAndBelongsToMany

```javascript
User.hasAndBelongsToMany(Role, { as: 'roles' });
```

---

## Query Options

### find / all

| Option | Type | Description |
|--------|------|-------------|
| `where` | Object | Filter conditions |
| `order` | String | Sort order (`'field ASC'` or `'field DESC'`) |
| `limit` | Number | Maximum records to return |
| `skip` / `offset` | Number | Records to skip |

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
arango, neo4j and couchbase. A column named in a query must be a plain
identifier or a property of the model.

`count` and `remove` / `destroyAll` take the same conditions, given as they
are or inside a `where`:

```javascript
await Model.count({ active: true });
await Model.destroyAll({ where: { active: false } });
```

---

## connect-caminte Session Store Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `driver` | String | `'memory'` | Database driver name |
| `collection` | String | `'session'` | Table/collection name |
| `db` | Object | `{}` | Database connection options |
| `maxAge` | Number | 14 days (ms) | Session TTL in milliseconds |
| `clear_interval` | Number | `0` | Auto-cleanup interval in seconds |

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

---

## Environment Variables

CaminteJS respects these environment variables:

| Variable | Description |
|----------|-------------|
| `NODE_ENV` | Environment mode (`production`, `development`, `test`); `development` switches on the verbose logging of the adapters |
| `DEBUG` | `caminte`, `caminte:*` or `*` switches on the verbose logging |
| `VERBOSE` | `true` or `1` switches on the verbose logging |
| `CAMINTE_DRIVER` | Driver of the test suites of the repository (not read by the library) |
| `DB_HOST` | Database host of the test suites (not read by the library) |

---

## caminte-cli Options

| Flag | Short | Description |
|------|-------|-------------|
| `--init` | `-i` | Initialize project structure |
| `--adapter <name>` | `-a` | Database adapter (default: sqlite3) |
| `--model <name>` | `-m` | Generate model |
| `--route <name>` | `-r` | Generate REST routes |
| `--crud <name>` | `-c` | Generate model + routes |
| `--dump <file>` | `-d` | Parse SQL dump file |
| `--tests` | `-t` | Include unit tests |
| `--swagger` | `-w` | Generate OpenAPI/Swagger docs |
| `--typescript` | | Generate TypeScript models |
| `--esm` | | Generate ES6 module syntax |
| `--json-schema` | | Generate JSON Schema |
| `--dry-run` | `-n` | Preview without writing files |
| `--interactive` | `-I` | Interactive mode with prompts |
| `--force` | `-f` | Force overwrite on non-empty directory |
| `--destination-path <path>` | `-p` | Where models and routes are created (default `./`) |

### Field Type Syntax

Format: `fieldName:type:default`

| Type | Maps To |
|------|---------|
| `str`, `string` | `String` |
| `int`, `integer`, `number` | `Number` |
| `bool`, `boolean` | `Boolean` |
| `date` | `Date` |
| `text` | `Schema.Text` |
| `json` | `Schema.JSON` |
| `real`, `double` | `Schema.Real` |

```bash
caminte -m Product name:string price:real:0 inStock:bool:true createdAt:date
```
