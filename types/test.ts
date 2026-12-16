/**
 * Type definition smoke test
 * This file is NOT compiled/run - it only verifies types are correct.
 * Run: npx tsc --noEmit types/test.ts
 */
import {
  Schema,
  SchemaSettings,
  ModelConstructor,
  ModelInstance,
  Filter,
  Query,
  BaseSQL,
  IAdapter,
  PropertyDefinition,
  AdapterName,
  Callback,
  VoidCallback,
  WhereClause,
  ValidationErrors,
  CaminteError,
  ValidationError,
  AdapterError
} from './index';

// --- Schema creation ---
const settings: SchemaSettings = {
  host: 'localhost',
  port: 3306,
  username: 'root',
  password: 'secret',
  database: 'testdb',
  pool: true
};

const schema = new Schema('mysql', settings);

// Event listeners
schema.on('connected', () => {
  console.log('connected');
});
schema.on('log', (sql: string, duration: number) => {
  console.log(sql, duration);
});
schema.on('error', (err: Error) => {
  console.error(err);
});

// --- Model definition ---
const User: ModelConstructor = schema.define('User', {
  name: { type: String, limit: 255 },
  email: { type: String, index: true },
  age: { type: Number, default: 0 },
  active: { type: Boolean, default: true },
  bio: Schema.Text,
  metadata: Schema.JSON,
  created: { type: Date, default: () => new Date() }
}, {
  table: 'users',
  indexes: {
    name_email: { columns: ['name', 'email'], unique: true }
  }
});

// --- Validations ---
User.validatesPresenceOf('name', { message: 'Name is required' });
User.validatesLengthOf('name', { min: 2, max: 100 });
User.validatesUniquenessOf('email');
User.validatesNumericalityOf('age', { int: true });
User.validatesInclusionOf('active', { in: [true, false] });
User.validatesFormatOf('email', { with: /^[^@]+@[^@]+\.[^@]+$/ });

// --- Hooks ---
User.beforeCreate = function(this: ModelInstance, done?: () => void) {
  this.created = new Date();
  if (done) done();
};

User.afterSave = function(this: ModelInstance, done?: () => void) {
  console.log('Saved user:', this.id);
  if (done) done();
};

// --- CRUD operations with promises ---
async function examples() {
  // Create
  const user: ModelInstance = await User.create({
    name: 'Alice',
    email: 'alice@example.com',
    age: 30
  });

  // Read
  const found: ModelInstance | null = await User.findById(1);
  const one: ModelInstance | null = await User.findOne({ where: { email: 'alice@example.com' } });
  const all: ModelInstance[] = await User.all({ where: { active: true }, limit: 10, order: 'name ASC' });

  // Update
  if (found) {
    await found.updateAttributes({ name: 'Alice Updated' });
    await found.save();
  }

  // Count
  const count: number = await User.count({ active: true });

  // Exists
  const exists: boolean = await User.exists(1);

  // Destroy
  await User.destroyById(1);
  await User.destroyAll();

  // Update multiple
  await User.update({ where: { active: false } }, { active: true });

  // Query builder: all() with no argument answers with it
  const results: ModelInstance[] = await User.all()
    .where('active', true)
    .gt('age', 18)
    .order('name', 'ASC')
    .limit(10)
    .skip(0)
    .all();

  // Query builder - thenable
  const results2: ModelInstance[] = await User.find()
    .where('active', true)
    .limit(5);

  // The builder of findOne() and the one of remove()
  const first: ModelInstance | null = await User.findOne().where('active', true).findOne();
  await User.remove().where('active', false).remove();

  // A raw query, through the adapter
  const raw: any = await User.query('SELECT 1');
  User.query('SELECT 1', (err: Error | null | undefined, rows: any) => void (err || rows));

  // Instance methods
  const newUser = new User({ name: 'Bob' });
  const isNew: boolean = newUser.isNewRecord();
  const obj: Record<string, any> = newUser.toObject();
  const json: Record<string, any> = newUser.toJSON();
  const changed: boolean = newUser.propertyChanged('name');

  // Remove with filter
  await User.remove({ where: { active: false } });

  // Upsert
  await User.upsert({ email: 'bob@example.com' }, { name: 'Bob', email: 'bob@example.com' });

  // FindOrCreate
  await User.findOrCreate({ email: 'charlie@example.com' }, { name: 'Charlie', email: 'charlie@example.com' });
}

// --- Relationships ---
const Post: ModelConstructor = schema.define('Post', {
  title: String,
  content: Schema.Text,
  userId: Number
});

User.hasMany(Post, { as: 'posts', foreignKey: 'userId' });
Post.belongsTo(User, { as: 'author', foreignKey: 'userId' });

// --- Schema operations ---
async function schemaOps() {
  await schema.automigrate();
  await schema.autoupdate();
  const isActual: boolean = await schema.isActual();
  await schema.disconnect();
}

// --- Transactions ---
async function transactionOps() {
  await schema.begin();
  try {
    await User.create({ name: 'Test' });
    await schema.commit();
  } catch (err) {
    await schema.rollback();
  }
}

// --- Error handling ---
function errorHandling() {
  try {
    throw new CaminteError('Test error', 'TEST_ERROR');
  } catch (err) {
    if (err instanceof CaminteError) {
      console.log(err.code);
    }
  }

  try {
    throw new AdapterError('Connection failed', 'mysql');
  } catch (err) {
    if (err instanceof AdapterError) {
      console.log(err.adapter);
    }
  }
}

// --- Filter types ---
const filter: Filter = {
  where: {
    name: 'Alice',
    age: { gt: 18, lt: 65 },
    active: true,
    or: [
      { role: 'admin' },
      { role: 'moderator' }
    ]
  },
  order: ['name ASC', 'age DESC'],
  limit: 10,
  offset: 0,
  skip: 0,
  group: 'role',
  fields: ['name', 'email']
};

// --- Adapter names ---
const adapters: AdapterName[] = [
  'mysql', 'postgres', 'sqlite3', 'mongodb',
  'redis', 'neo4j', 'rethinkdb', 'cassandra',
  'arango', 'nano', 'firebird', 'memory',
  'postgresql', 'arangodb', 'mysqldb', 'couch', 'rethink'
];
