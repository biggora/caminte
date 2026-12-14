# CaminteJS Async/Await Usage Guide

CaminteJS supports both callback-style and Promise-based (async/await) APIs. This guide shows modern async/await patterns for all common operations.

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
  console.log(user.id);
});

// Promise / async-await style
async function createUser() {
  const user = await User.create({ name: 'Alice', email: 'alice@example.com' });
  console.log(user.id, user.name);
  return user;
}
```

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

### Find All with Conditions

```javascript
async function findActiveUsers() {
  const users = await User.all({ where: { active: true } });
  console.log(`Found ${users.length} active users`);
  return users;
}
```

### Query Builder

```javascript
async function searchUsers(minAge) {
  const users = await User.find()
    .where('age', { gte: minAge })
    .where('active', true)
    .order('name ASC')
    .limit(10)
    .skip(0)
    .run();

  return users;
}
```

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

### Delete

```javascript
async function deleteUser(id) {
  const user = await User.findById(id);
  if (!user) throw new Error('User not found');

  await user.destroy();
  console.log('User deleted');
}
```

### Delete All

```javascript
async function deleteInactiveUsers() {
  await User.destroyAll({ where: { active: false } });
  console.log('Inactive users removed');
}
```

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
  const exists = await User.exists(id);
  return exists;
}
```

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
    console.log('Validation errors:', user.errors);
    return { valid: false, errors: user.errors };
  }

  return { valid: true };
}
```

## Hooks (Lifecycle Events)

```javascript
// Before save hook
User.beforeSave = function (next, data) {
  // Normalize email
  if (data.email) {
    data.email = data.email.toLowerCase().trim();
  }
  next();
};

// After create hook
User.afterCreate = function (next) {
  console.log('User created:', this.id);
  next();
};

// Before destroy hook
User.beforeDestroy = function (next) {
  console.log('About to delete user:', this.id);
  next();
};
```

## Relationships

```javascript
const Post = schema.define('Post', {
  title: { type: String, limit: 255 },
  content: { type: Schema.Text },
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
      return { success: false, errors: err.details };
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

All adapters support the same async/await API:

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
const schema = new Schema('mongo', {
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
const schema = new Schema('memory', {});
```
