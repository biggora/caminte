# CaminteJS Async/Await Usage Guide

Every method of a model and of a schema takes a callback as its last
argument and returns a promise when the callback is left out. This guide
shows the promise side.

## Setup

```javascript
const caminte = require('caminte');
const Schema = caminte.Schema;

// Create a schema with your preferred adapter
const schema = new Schema('memory', { database: ':memory:' });

// Define a model
const User = schema.define('User', {
  name: { type: String, limit: 255 },
  email: { type: String, limit: 255, index: true },
  age: { type: Number },
  active: { type: Boolean, default: true },
  createdAt: { type: Date, default: () => new Date() }
});
```

## CRUD Operations

### Create

```javascript
// Callback style
User.create({ name: 'Alice', email: 'alice@example.com' }, (err, user) => {
  if (err) return console.error(err);
  console.log(user.id);
});

// Promise / async-await style
async function createUser() {
  const user = await User.create({ name: 'Alice', email: 'alice@example.com' });
  console.log(user.id, user.name);
  return user;
}
```

`create` validates the data first. An invalid record is refused with a
`ValidationError`, not saved.

### Find by ID

```javascript
async function findUser(id) {
  const user = await User.findById(id);
  if (!user) {
    console.log('User not found');
    return null;
  }
  console.log(user.name);
  return user;
}
```

`findById` answers `null` for an id that is not there; it does not reject.

### Find All with Conditions

```javascript
async function findActiveUsers() {
  const users = await User.all({ where: { active: true } });
  console.log(`Found ${users.length} active users`);
  return users;
}
```

With a callback and no condition, `all` answers every record:

```javascript
User.all((err, users) => { ... });
```

### One Record

```javascript
const admin = await User.findOne({ where: { name: 'Alice' } });
// null when nothing matches
```

### Query Builder

```javascript
async function searchUsers(minAge) {
  const users = await User.find()
    .where('age').gte(minAge)
    .where('active', true)
    .order('name', 'ASC')
    .limit(10)
    .skip(0);
  // `.all()`, `.run()` and `.exec()` are the same as `await` here

  return users;
}
```

`find()`, `all()` and `findOne()` answer the builder when they get no
callback and no condition; `remove()` answers it when it gets no
callback. Given a condition and no callback, the first three answer a
promise, which runs the query at once and cannot be chained. The builder
is covered in
[configuration.md](./configuration.md#the-query-builder).

### Update

```javascript
async function updateUser(id, data) {
  const user = await User.findById(id);
  if (!user) throw new Error('User not found');

  user.name = data.name || user.name;
  user.email = data.email || user.email;
  await user.save();

  return user;
}
```

### Update with updateAttributes

```javascript
async function patchUser(id, attrs) {
  const user = await User.findById(id);
  if (!user) throw new Error('User not found');

  await user.updateAttributes(attrs);
  return user;
}
```

### Update Several Records

```javascript
const { affected } = await User.update({ active: false }, { role: 'guest' });
```

Not on every adapter: memory, http and riak have no `update`.

### Delete

```javascript
async function deleteUser(id) {
  const user = await User.findById(id);
  if (!user) throw new Error('User not found');

  await user.destroy();
  console.log('User deleted');
}
```

`User.destroyById(id)` does the same and rejects with a `NotFoundError`
when the record is not there.

### Delete with a Condition

```javascript
async function deleteInactiveUsers() {
  await User.remove({ where: { active: false } });
  console.log('Inactive users removed');
}
```

`destroyAll` takes no condition: `User.destroyAll()` deletes every record
of the model. A condition handed to it is ignored.

### Count

```javascript
async function countActive() {
  const count = await User.count({ active: true });
  console.log(`Active users: ${count}`);
  return count;
}
```

### Exists

```javascript
async function userExists(id) {
  return await User.exists(id);
}
```

### Upsert

```javascript
// updates the record the condition finds, or creates one from the
// condition and the data
const user = await User.updateOrCreate({ email: 'alice@example.com' }, { name: 'Alice' });
// answers the record the condition finds, or creates one; nothing is updated
const same = await User.findOrCreate({ email: 'alice@example.com' }, { name: 'Alice' });
```

`upsert` is another name of `updateOrCreate`.

## Validation

```javascript
// Define validations
User.validatesPresenceOf('name', 'email');
User.validatesLengthOf('name', { min: 2, max: 100 });
User.validatesUniquenessOf('email');
User.validatesFormatOf('email', { with: /^[^@]+@[^@]+$/ });

// Check validity
async function validateUser(data) {
  const user = new User(data);
  const isValid = await user.isValid();

  if (!isValid) {
    // { name: ["can't be blank"], email: ["is invalid"] }
    console.log('Validation errors:', user.errors);
    return { valid: false, errors: user.errors };
  }

  return { valid: true };
}
```

## Hooks (Lifecycle Events)

A hook is a static function of the model. The `before` hooks get `next`
and call it to go on; the `after` hooks get `done`. The instance is `this`.

```javascript
// Before save: runs on save() and updateAttributes(). The instance can
// still be changed, before what is written is taken from it
User.beforeSave = function (next) {
  if (this.email) {
    this.email = this.email.toLowerCase().trim();
  }
  next();
};

// Before update: the second argument is what is about to be written
User.beforeUpdate = function (next, data) {
  data.updated = new Date();
  next();
};

// After create
User.afterCreate = function (done) {
  console.log('User created:', this.id);
  done();
};

// Before destroy
User.beforeDestroy = function (next) {
  console.log('About to delete user:', this.id);
  next();
};
```

Which hooks run, and in which order:

| Operation | Hooks |
|-----------|-------|
| `new Model(data)` | `afterInitialize`: it gets no callback |
| A validation (`isValid()`, and the one every save runs) | `beforeValidation(next)`, `afterValidation(done)`, when the model has validations |
| `Model.create()` | `beforeCreate(next)`, `afterCreate(done)` |
| `save()` of a new record | `beforeSave(next)`, `beforeCreate(next)`, `afterCreate(done)`, `afterSave(done)` |
| `save()` of an existing record, `updateAttributes()` | `beforeSave(next)`, `beforeUpdate(next, data)`, `afterUpdate(done)`, `afterSave(done)` |
| `destroy()` | `beforeDestroy(next)`, `afterDestroy(done)` |

`Model.create()` does not run the save hooks. A hook that saves the
instance (`afterUpdate` calling `this.save()`) runs again on every save,
without end: a timestamp belongs in `beforeSave` or `beforeUpdate`.

## Relationships

```javascript
const Post = schema.define('Post', {
  title: { type: String, limit: 255 },
  content: { type: schema.Text },
  userId: { type: Number }
});

const Comment = schema.define('Comment', {
  text: { type: String },
  postId: { type: Number },
  userId: { type: Number }
});

// Define relationships
User.hasMany(Post, { as: 'posts', foreignKey: 'userId' });
Post.belongsTo(User, { as: 'author', foreignKey: 'userId' });
Post.hasMany(Comment, { as: 'comments', foreignKey: 'postId' });

user.posts((err, posts) => { ... });                    // the records of the scope
const post = user.posts.build({ title: 'Hello' });      // a new Post with the userId
user.posts.create({ title: 'Hello' }, (err, created) => { ... });   // built and saved
post.author((err, user) => { ... });                    // the related record
```

The scope of a `hasMany` and the getter of a `belongsTo` take a callback;
they do not return a promise. To `await` one:

```javascript
const posts = await new Promise((resolve, reject) => {
  user.posts((err, posts) => err ? reject(err) : resolve(posts));
});
```

## Error Handling

```javascript
// The error classes are exported by the main module
const { ValidationError } = require('caminte');

async function safeCreateUser(data) {
  try {
    const user = await User.create(data);
    return { success: true, user };
  } catch (err) {
    if (err instanceof ValidationError) {
      // the messages are on the instance the error carries
      return { success: false, errors: err.details.instance.errors };
    }
    throw err; // Re-throw unexpected errors
  }
}

async function safeFind(id) {
  try {
    const user = await User.findById(id);
    if (!user) {
      return { success: false, error: 'Not found' };
    }
    return { success: true, user };
  } catch (err) {
    console.error('Database error:', err.message);
    return { success: false, error: 'Database error' };
  }
}
```

The error classes and their codes are in
[ERROR-HANDLING.md](./ERROR-HANDLING.md).

## Transaction-like Patterns

Only the MySQL and MariaDB adapter has transactions (`schema.begin`,
`schema.commit`, `schema.rollback`, see the adapter guide). With the other
adapters a series of writes cannot be undone as a whole, so the writes of a
multi-step operation have to be compensated by hand; try/catch is where
that starts:

```javascript
async function transferCredits(fromId, toId, amount) {
  const sender = await User.findById(fromId);
  const receiver = await User.findById(toId);

  if (!sender || !receiver) throw new Error('User not found');
  if (sender.credits < amount) throw new Error('Insufficient credits');

  try {
    sender.credits -= amount;
    await sender.save();

    receiver.credits += amount;
    await receiver.save();
  } catch (err) {
    // Manual rollback: reload original data
    console.error('Transfer failed, attempting rollback:', err.message);
    throw err;
  }
}
```

## Database Adapters

The same code runs on every adapter; only the settings of the schema
change. The options of each one are in
[adapters.md](./adapters.md) and
[configuration.md](./configuration.md).

```javascript
// MySQL
const schema = new Schema('mysql', {
  host: '127.0.0.1',
  port: 3306,
  database: 'myapp',
  username: process.env.DB_USER,
  password: process.env.DB_PASS
});

// PostgreSQL
const schema = new Schema('postgres', {
  host: '127.0.0.1',
  port: 5432,
  database: 'myapp',
  username: process.env.DB_USER,
  password: process.env.DB_PASS
});

// MongoDB
const schema = new Schema('mongodb', {
  host: '127.0.0.1',
  port: 27017,
  database: 'myapp'
});

// Redis
const schema = new Schema('redis', {
  host: '127.0.0.1',
  port: 6379
});

// SQLite
const schema = new Schema('sqlite3', {
  database: './data/myapp.db'
});

// Memory (for testing)
const schema = new Schema('memory');
```
