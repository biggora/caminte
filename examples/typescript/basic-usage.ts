/**
 * CaminteJS TypeScript Basic Usage Example
 *
 * This example demonstrates how to use CaminteJS with TypeScript,
 * including typed models with generics, queries, validations, and relationships.
 *
 * Run: npx tsx examples/typescript/basic-usage.ts
 *      (`npm run check:types` checks the types of this file as well)
 */
import { Schema, ModelConstructor, TypedModelInstance, Filter } from '../../';

// ============================================================================
// 1. Create a Schema (database connection)
// ============================================================================

const schema = new Schema('memory');

// ============================================================================
// 2. Define model property interfaces (for generic type safety)
// ============================================================================

interface UserProps {
  name: string;
  email: string;
  age: number;
  active: boolean;
  role: string;
  createdAt: Date;
}

interface PostProps {
  title: string;
  content: string;
  published: boolean;
  views: number;
  userId: number;
}

interface CommentProps {
  body: string;
  postId: number;
  userId: number;
}

// ============================================================================
// 3. Define Models with typed properties using generics
// ============================================================================

// Generic form: schema.define<T>() returns ModelConstructor<T>
// All CRUD methods then return TypedModelInstance<T> with typed property access
const User = schema.define<UserProps>('User', {
  name: { type: String, limit: 255 },
  email: { type: String, index: true },
  age: { type: Number, default: 0 },
  active: { type: Boolean, default: true },
  role: { type: String, default: 'user' },
  createdAt: { type: Date, default: () => new Date() }
});

const Post = schema.define<PostProps>('Post', {
  title: { type: String, limit: 255 },
  content: { type: Schema.Text },
  published: { type: Boolean, default: false },
  views: { type: Number, default: 0 },
  userId: { type: Number, index: true }
});

const Comment = schema.define<CommentProps>('Comment', {
  body: { type: String },
  postId: { type: Number, index: true },
  userId: { type: Number, index: true }
});

// Backward compatible: untyped usage still works
// const UntypedModel: ModelConstructor = schema.define('Untyped', { ... });

// ============================================================================
// 4. Set up Validations
// ============================================================================

User.validatesPresenceOf('name', { message: 'Name is required' });
User.validatesPresenceOf('email', { message: 'Email is required' });
User.validatesLengthOf('name', { min: 2, max: 100 });
User.validatesFormatOf('email', { with: /^[^@]+@[^@]+\.[^@]+$/ });
User.validatesInclusionOf('role', { in: ['user', 'admin', 'moderator'] });

Post.validatesPresenceOf('title');
Post.validatesLengthOf('title', { min: 1, max: 255 });

// ============================================================================
// 5. Set up Relationships
// ============================================================================

User.hasMany(Post, { as: 'posts', foreignKey: 'userId' });
Post.belongsTo(User, { as: 'author', foreignKey: 'userId' });
Post.hasMany(Comment, { as: 'comments', foreignKey: 'postId' });
Comment.belongsTo(Post, { as: 'post', foreignKey: 'postId' });
Comment.belongsTo(User, { as: 'author', foreignKey: 'userId' });

// ============================================================================
// 6. Set up Lifecycle Hooks
// ============================================================================

User.beforeCreate = function (done) {
  // Automatically set creation date
  if (!this.createdAt) {
    this.createdAt = new Date();
  }
  if (done) done();
};

User.afterCreate = function (done) {
  console.log(`  [Hook] User "${this.name}" created with id ${this.id}`);
  if (done) done();
};

// ============================================================================
// 7. CRUD Operations — typed with generics
// ============================================================================

async function main(): Promise<void> {
  console.log('=== CaminteJS TypeScript Generic Types Example ===\n');

  // --- CREATE ---
  // User.create() returns Promise<TypedModelInstance<UserProps>>
  // so alice.name is string, alice.age is number, etc.
  console.log('--- Creating Users ---');

  const alice = await new Promise<TypedModelInstance<UserProps>>((resolve, reject) => {
    User.create(
      { name: 'Alice', email: 'alice@example.com', age: 30, role: 'admin' },
      (err, user) => {
        if (err) reject(err);
        else resolve(user!);
      }
    );
  });

  const bob = await new Promise<TypedModelInstance<UserProps>>((resolve, reject) => {
    User.create(
      { name: 'Bob', email: 'bob@example.com', age: 25 },
      (err, user) => {
        if (err) reject(err);
        else resolve(user!);
      }
    );
  });

  // Type-safe property access: alice.name is string, alice.age is number
  console.log(`  Created: ${alice.name} (id: ${alice.id}, age: ${alice.age})`);
  console.log(`  Created: ${bob.name} (id: ${bob.id}, age: ${bob.age})`);

  // --- CREATE Posts ---
  console.log('\n--- Creating Posts ---');

  const post = await new Promise<TypedModelInstance<PostProps>>((resolve, reject) => {
    Post.create(
      { title: 'Hello TypeScript', content: 'Using CaminteJS with TS!', userId: alice.id, published: true },
      (err, p) => {
        if (err) reject(err);
        else resolve(p!);
      }
    );
  });
  // post.title is string, post.views is number
  console.log(`  Created post: "${post.title}" by user ${post.userId}`);

  // --- READ ---
  console.log('\n--- Reading Data ---');

  // findById returns Promise<TypedModelInstance<UserProps> | null>
  const foundUser = await new Promise<TypedModelInstance<UserProps> | null>((resolve, reject) => {
    User.findById(alice.id, (err, user) => {
      if (err) reject(err);
      else resolve(user || null);
    });
  });
  console.log(`  Found by ID: ${foundUser?.name}`);

  // findOne returns Promise<TypedModelInstance<UserProps> | null>
  const admin = await new Promise<TypedModelInstance<UserProps> | null>((resolve, reject) => {
    User.findOne({ where: { role: 'admin' } }, (err, user) => {
      if (err) reject(err);
      else resolve(user || null);
    });
  });
  console.log(`  Found admin: ${admin?.name} (role: ${admin?.role})`);

  // find/all returns Promise<TypedModelInstance<UserProps>[]>
  const filter: Filter = {
    where: { active: true },
    order: 'name ASC',
    limit: 10
  };

  const users = await new Promise<TypedModelInstance<UserProps>[]>((resolve, reject) => {
    User.all(filter, (err, results) => {
      if (err) reject(err);
      else resolve(results || []);
    });
  });
  // Each user in the array has typed properties
  console.log(`  Active users: ${users.map(u => `${u.name} (age ${u.age})`).join(', ')}`);

  // --- COUNT ---
  const count: number = await new Promise((resolve, reject) => {
    User.count({}, (err, n) => {
      if (err) reject(err);
      else resolve(n || 0);
    });
  });
  console.log(`  Total users: ${count}`);

  // --- UPDATE ---
  console.log('\n--- Updating Data ---');

  await new Promise<void>((resolve, reject) => {
    bob.updateAttributes({ age: 26, role: 'moderator' }, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
  console.log(`  Updated Bob's age to ${bob.age}, role to ${bob.role}`);

  // --- QUERY BUILDER ---
  console.log('\n--- Query Builder ---');

  // find() with no argument returns the query builder: Query<TypedModelInstance<UserProps>>
  const query = User.find()
    .where('active', true)
    .order('name', 'ASC')
    .limit(5);

  const queryResults = await new Promise<TypedModelInstance<UserProps>[]>((resolve, reject) => {
    query.all({}, (err, results) => {
      if (err) reject(err);
      else resolve(results || []);
    });
  });
  console.log(`  Query results: ${queryResults.map(u => u.name).join(', ')}`);

  // --- VALIDATION ---
  console.log('\n--- Validation ---');

  const invalid = new User({ name: '', email: 'not-an-email' });
  await new Promise<void>((resolve) => {
    invalid.isValid((valid: boolean) => {
      console.log(`  Is valid: ${valid}`);
      if (!valid && invalid.errors) {
        for (const [field, messages] of Object.entries(invalid.errors)) {
          console.log(`  - ${field}: ${messages.join(', ')}`);
        }
      }
      resolve();
    });
  });

  // --- CONVERT TO OBJECT ---
  console.log('\n--- Serialization ---');
  const userObj = alice.toObject();
  console.log(`  toObject():`, JSON.stringify(userObj, null, 2));

  // --- EXISTS ---
  const exists: boolean = await new Promise((resolve, reject) => {
    User.exists(alice.id, (err, result) => {
      if (err) reject(err);
      else resolve(result || false);
    });
  });
  console.log(`\n  User ${alice.id} exists: ${exists}`);

  // --- DELETE ---
  console.log('\n--- Deleting Data ---');

  await new Promise<void>((resolve, reject) => {
    Post.destroyAll((err) => {
      if (err) reject(err);
      else resolve();
    });
  });
  console.log('  All posts deleted');

  await new Promise<void>((resolve, reject) => {
    bob.destroy((err) => {
      if (err) reject(err);
      else resolve();
    });
  });
  console.log(`  Deleted user: Bob`);

  const remaining: number = await new Promise((resolve, reject) => {
    User.count({}, (err, n) => {
      if (err) reject(err);
      else resolve(n || 0);
    });
  });
  console.log(`  Remaining users: ${remaining}`);

  console.log('\n=== Example Complete ===');
}

// Run the example
main().catch(console.error);
