// Type definitions for caminte 0.4.1
// Project: http://gordejev.lv/
// Definitions by: CaminteJS Contributors

/// <reference types="node" />

import { EventEmitter } from 'events';

// ============================================================================
// Core Types
// ============================================================================

/** Supported database adapter names */
export type AdapterName =
  | 'memory'
  | 'mysql'
  | 'mariadb'
  | 'mysqldb'
  | 'postgres'
  | 'postgresql'
  | 'sqlite3'
  | 'sqlite'
  | 'mongodb'
  | 'mongo'
  | 'redis'
  | 'neo4j'
  | 'rethinkdb'
  | 'rethink'
  | 'cassandra'
  | 'arango'
  | 'arangodb'
  | 'nano'
  | 'couchdb'
  | 'couch'
  | 'firebird'
  | 'mongoose'
  | 'riak'
  | 'tingodb'
  | 'couchbase'
  | 'http';

/** Property type constructors */
export type PropertyType =
  | StringConstructor
  | NumberConstructor
  | BooleanConstructor
  | DateConstructor
  | typeof Schema.Text
  | typeof Schema.JSON
  | ArrayConstructor
  | ObjectConstructor
  | Function;

/** Property definition */
export interface PropertyDefinition {
  type: PropertyType;
  default?: any;
  index?: boolean | IndexOptions;
  unique?: boolean;
  limit?: number;
  length?: number;
  allowNull?: boolean;
  null?: boolean;
  precision?: number;
  scale?: number;
}

/** Index options */
export interface IndexOptions {
  type?: string;
  kind?: string;
}

/** Multi-column index definition */
export interface IndexDefinition {
  columns: string | string[];
  unique?: boolean;
  type?: string;
  kind?: string;
}

/** Model settings */
export interface ModelSettings {
  table?: string;
  primaryKeys?: string[];
  foreignKeys?: ForeignKeyDefinition[];
  indexes?: Record<string, IndexDefinition>;
  timestamps?: boolean | { created?: string; updated?: string };
  orderBy?: { columns: string; direction?: 'ASC' | 'DESC' };
  [key: string]: any;
}

/** Foreign key definition */
export interface ForeignKeyDefinition {
  localCol: string;
  foreignTable: string;
  foreignCol: string;
  onDelete?: boolean;
  onUpdate?: boolean;
}

/** Properties hash - maps property name to definition or type shorthand */
export type PropertiesDefinition = Record<string, PropertyDefinition | PropertyType>;

// ============================================================================
// Callback Types
// ============================================================================

/** Standard Node.js callback */
export type Callback<T = any> = (err: Error | null, result?: T) => void;

/** Callback with no result */
export type VoidCallback = (err?: Error | null) => void;

// ============================================================================
// Filter / Query Types
// ============================================================================

/** Comparison operators for where conditions */
export interface WhereConditionOperators {
  gt?: any;
  gte?: any;
  lt?: any;
  lte?: any;
  between?: [any, any];
  in?: any[];
  inq?: any[];
  nin?: any[];
  ne?: any;
  neq?: any;
  like?: string;
  nlike?: string;
  regex?: string | RegExp;
}

/** Where condition for a single field */
export type WhereConditionValue = any | WhereConditionOperators | null;

/** Where clause */
export interface WhereClause {
  or?: Record<string, WhereConditionValue>[];
  [field: string]: WhereConditionValue | Record<string, WhereConditionValue>[];
}

/** Filter object for queries */
export interface Filter {
  where?: WhereClause;
  order?: string | string[];
  limit?: number;
  offset?: number;
  skip?: number;
  group?: string | string[];
  fields?: string | string[];
}

// ============================================================================
// Schema Connection Settings
// ============================================================================

/** Database connection settings */
export interface SchemaSettings {
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  database?: string;
  debug?: boolean;
  pool?: boolean | number;
  connectionLimit?: number;
  queueLimit?: number;
  waitForConnections?: boolean;
  acquireTimeout?: number;
  autoReconnect?: boolean;
  url?: string;
  ssl?: boolean | object;
  [key: string]: any;
}

// ============================================================================
// Adapter Interface
// ============================================================================

/** Base adapter interface that all database adapters must implement */
export interface IAdapter {
  name: string;
  _models: Record<string, any>;

  define(descr: ModelDescriptor): void;
  defineProperty?(model: string, prop: string, params: PropertyDefinition): void;
  create(model: string, data: object, callback: Callback<any>): void;
  save(model: string, data: object, callback: VoidCallback): void;
  exists(model: string, id: any, callback: Callback<boolean>): void;
  findById(model: string, id: any, callback: Callback<object | null>): void;
  all(model: string, filter: Filter, callback: Callback<object[]>): void;
  destroy(model: string, id: any, callback: VoidCallback): void;
  destroyAll(model: string, callback: VoidCallback): void;
  count(model: string, callback: Callback<number>, where?: WhereClause): void;
  update?(model: string, filter: Filter, data: object, callback: Callback<number>): void;
  updateAttributes(model: string, id: any, data: object, callback: VoidCallback): void;
  updateOrCreate?(model: string, data: object, callback: Callback<object>): void;
  remove?(model: string, cond: Filter, callback: VoidCallback): void;
  automigrate?(callback: VoidCallback): void;
  autoupdate?(callback: VoidCallback): void;
  isActual?(callback: Callback<boolean>): void;
  freezeSchema?(): void;
  disconnect?(callback?: VoidCallback): void;
  defineForeignKey?(className: string, key: string, callback: Callback<PropertyType>): void;
  begin?(params: any, callback: Callback): void;
  commit?(params: any, callback: Callback): void;
  rollback?(params: any, callback: Callback): void;
  ensureIndex?(model: string, fields: object, params: object, callback: VoidCallback): void;
  /** Run a statement; the values are bound to its placeholders */
  query?(sql: string, params?: any[] | Callback, callback?: Callback): void;

  /** Run a statement that returns no rows */
  command?(sql: string, params?: any[] | Callback, callback?: Callback): void;
  log?: (query: string, start: number) => void;
  logger?: (query: string) => (q?: string) => void;
  schema?: Schema;
}

/** Model descriptor passed to adapter.define() */
export interface ModelDescriptor {
  model: ModelConstructor;
  properties: Record<string, PropertyDefinition>;
  settings: ModelSettings;
}

// ============================================================================
// Hookable
// ============================================================================

/** Hook callback */
export type HookCallback = (this: ModelInstance, done?: () => void) => void;

/** Hook names */
export type HookName =
  | 'Initialize'
  | 'Validation'
  | 'Save'
  | 'Create'
  | 'Update'
  | 'Destroy';

/** Hookable mixin interface */
export interface Hookable {
  trigger(actionName: string, work: Function, data?: any): void;
}

/** Static hook properties on model class */
export interface HookableStatic {
  afterInitialize: HookCallback | null;
  beforeValidation: HookCallback | null;
  afterValidation: HookCallback | null;
  beforeSave: HookCallback | null;
  afterSave: HookCallback | null;
  beforeCreate: HookCallback | null;
  afterCreate: HookCallback | null;
  beforeUpdate: HookCallback | null;
  afterUpdate: HookCallback | null;
  beforeDestroy: HookCallback | null;
  afterDestroy: HookCallback | null;
}

// ============================================================================
// Validatable
// ============================================================================

/** Validation options base */
export interface ValidationOptionsBase {
  message?: string;
  if?: string | ((this: ModelInstance) => boolean);
  unless?: string | ((this: ModelInstance) => boolean);
  allowBlank?: boolean;
  allowNull?: boolean;
}

/** Presence validation options */
export interface PresenceValidationOptions extends ValidationOptionsBase {}

/** Length validation options */
export interface LengthValidationOptions extends ValidationOptionsBase {
  min?: number;
  max?: number;
  is?: number;
}

/** Numericality validation options */
export interface NumericalityValidationOptions extends ValidationOptionsBase {
  int?: boolean;
}

/** Inclusion validation options */
export interface InclusionValidationOptions extends ValidationOptionsBase {
  in: any[];
}

/** Exclusion validation options */
export interface ExclusionValidationOptions extends ValidationOptionsBase {
  in: any[];
}

/** Format validation options */
export interface FormatValidationOptions extends ValidationOptionsBase {
  with: RegExp;
}

/** Uniqueness validation options */
export interface UniquenessValidationOptions extends ValidationOptionsBase {
  scopedTo?: string[];
}

/** Custom validation function */
export type CustomValidator = (this: ModelInstance, err: (msg?: string) => void) => void;

/** Validation error */
export interface ValidationErrors {
  [property: string]: string[];
}

/** Validatable mixin static methods */
export interface ValidatableStatic {
  validatesPresenceOf(propertyName: string, options?: PresenceValidationOptions): void;
  validatesLengthOf(propertyName: string, options?: LengthValidationOptions): void;
  validatesNumericalityOf(propertyName: string, options?: NumericalityValidationOptions): void;
  validatesInclusionOf(propertyName: string, options?: InclusionValidationOptions): void;
  validatesExclusionOf(propertyName: string, options?: ExclusionValidationOptions): void;
  validatesFormatOf(propertyName: string, options?: FormatValidationOptions): void;
  validatesUniquenessOf(propertyName: string, options?: UniquenessValidationOptions): void;
  validate(propertyName: string, validatorFn: CustomValidator, options?: ValidationOptionsBase): void;
  validateAsync(propertyName: string, validatorFn: CustomValidator, options?: ValidationOptionsBase): void;
}

// ============================================================================
// Query Builder
// ============================================================================

/** Chainable query builder */
export class Query<T = any> {
  constructor(model: ModelConstructor, action?: string, conditions?: object);

  /** Execute and return all matching records */
  all(params?: object, callback?: Callback<T[]>): Promise<T[]>;

  /** Alias for all() */
  run(params?: object, callback?: Callback<T[]>): Promise<T[]>;

  /** Alias for all() */
  exec(params?: object, callback?: Callback<T[]>): Promise<T[]>;

  /** Find matching records */
  find(params?: object, callback?: Callback<T[]>): Promise<T[]>;

  /** Find one matching record */
  findOne(params?: object, callback?: Callback<T | null>): Promise<T | null>;

  /** Skip records */
  skip(count: number): this;

  /** Limit results */
  limit(count: number): this;

  /** Order results */
  order(key: string, value?: 'ASC' | 'DESC'): this;

  /** Alias for order() */
  sort(key: string, value?: 'ASC' | 'DESC'): this;

  /** Group results */
  group(key: string): this;

  /** Order ascending */
  asc(field: string): this;

  /** Order descending */
  desc(field: string): this;

  /** Add where condition */
  where(key: string | object, value?: any): this;

  /** Add OR condition */
  or(values: object[]): this;

  /** Add range condition */
  range(key: string, from: any, to: any): this;
    range(from: any, to: any): this;

  /** Greater than */
  gt(key: string, value: any): this;
    gt(value: any): this;

  /** Greater than or equal */
  gte(key: string, value: any): this;
    gte(value: any): this;

  /** Less than */
  lt(key: string, value: any): this;
    lt(value: any): this;

  /** Less than or equal */
  lte(key: string, value: any): this;
    lte(value: any): this;

  /** In array */
  in(key: string, value: any[]): this;
    in(value: any[]): this;

  /** In array (alias) */
  inq(key: string, value: any[]): this;
    inq(value: any[]): this;

  /** Not equal */
  ne(key: string, value: any): this;
    ne(value: any): this;

  /** Not equal (alias) */
  neq(key: string, value: any): this;
    neq(value: any): this;

  /** Not in array */
  nin(key: string, value: any[]): this;
    nin(value: any[]): this;

  /** Regular expression match */
  regex(key: string, value: any): this;
    regex(value: any): this;

  /** Like pattern */
  like(key: string, value: string): this;
    like(value: string): this;

  /** Not like pattern */
  nlike(key: string, value: string): this;
    nlike(value: string): this;

  /** Between condition */
  between(key: string, value: [any, any]): this;
    between(value: [any, any]): this;

  /** Slice results */
  slice(values: number[]): this;

  /** Remove matching records */
  remove(params?: object, callback?: VoidCallback): Promise<void>;

  /** Promise support - allows await directly on Query */
  then<TResult1 = T[], TResult2 = never>(
    onfulfilled?: ((value: T[]) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2>;

  /** Catch handler */
  catch<TResult = never>(
    onrejected?: ((reason: any) => TResult | PromiseLike<TResult>) | null
  ): Promise<T[] | TResult>;
}

// ============================================================================
// Model Instance
// ============================================================================

/** Model instance - represents a single database record */
export interface ModelInstance<T extends Record<string, any> = any> {
  /** Record ID */
  id: any;

  /** Internal data storage */
  __data: Record<string, any>;

  /** Previous data (before changes) */
  __dataWas: Record<string, any>;

  /** Whether this is a new (unsaved) record */
  isNewRecord(): boolean;

  /**
   * Save the model instance
   * @param options - Save options
   * @param callback - Optional callback
   * @returns Promise resolving when saved
   */
  save(options?: object | Callback, callback?: Callback<this>): Promise<this>;

  /**
   * Destroy this record
   * @param callback - Optional callback
   * @returns Promise resolving when destroyed
   */
  destroy(callback?: VoidCallback): Promise<void>;

  /**
   * Update a single attribute
   * @param name - Attribute name
   * @param value - New value
   * @param callback - Optional callback
   * @returns Promise resolving when updated
   */
  updateAttribute(name: string, value: any, callback?: Callback<this>): Promise<this>;

  /**
   * Update multiple attributes
   * @param data - Attributes to update
   * @param callback - Optional callback
   * @returns Promise resolving when updated
   */
  updateAttributes(data: object, callback?: Callback<this>): Promise<this>;

  /** Convert to plain object */
  toObject(onlySchema?: boolean): Record<string, any>;

  /** Convert to JSON-safe object */
  toJSON(): Record<string, any>;

  /** Check if property has changed */
  propertyChanged(attr: string): boolean;

  /** Reload from database */
  reload(callback?: Callback<this>): Promise<this>;

  /** Reset changes */
  reset(): void;

  /** Validate this instance: a promise, or the answer given to the callback */
  isValid(): Promise<boolean>;
  isValid(callback: (valid: boolean) => void): void;

  /** Validation errors */
  errors?: ValidationErrors | null;

  /** Trigger a lifecycle hook */
  trigger(actionName: string, work?: Function, data?: any): void;

  /** Access any defined property */
  [property: string]: any;
}

/**
 * Typed model instance — intersection of ModelInstance ORM methods and user-defined properties.
 *
 * When T is provided, instance properties are typed:
 * ```typescript
 * interface UserProps { name: string; age: number; }
 * const user: TypedModelInstance<UserProps> = await User.findById(1);
 * user.name;  // string
 * user.age;   // number
 * user.save(); // ModelInstance method
 * ```
 *
 * When T is omitted, falls back to Record<string, any> (backward compatible).
 */
export type TypedModelInstance<T extends Record<string, any> = Record<string, any>> = ModelInstance<T> & T;

// ============================================================================
// Relationship Types
// ============================================================================

/** HasMany relationship params */
export interface HasManyParams {
  as?: string;
  foreignKey?: string;
  model?: Function;
  through?: Function;
}

/** BelongsTo relationship params */
export interface BelongsToParams {
  as?: string;
  foreignKey?: string;
  model?: Function;
}

// ============================================================================
// Model Constructor (Static Methods)
// ============================================================================

/**
 * Model constructor - the class returned by schema.define()
 *
 * Generic parameter T represents the model's property types.
 * When T is provided, CRUD methods return TypedModelInstance<T> with
 * typed property access. When omitted, defaults to Record<string, any>
 * for full backward compatibility.
 *
 * @example
 * // Untyped (backward compatible)
 * const User: ModelConstructor = schema.define('User', { name: { type: String } });
 * const user = await User.create({ name: 'Alice' }); // user.name is any
 *
 * @example
 * // Typed with generics
 * interface UserProps { name: string; email: string; age: number; }
 * const User = schema.define<UserProps>('User', { name: { type: String }, ... });
 * const user = await User.create({ name: 'Alice', email: 'a@b.com', age: 30 });
 * user.name;  // string
 * user.age;   // number
 * user.save(); // inherited from ModelInstance
 */
export interface ModelConstructor<T extends Record<string, any> = Record<string, any>> extends HookableStatic, ValidatableStatic {
  /** Create a new model instance */
  new (data?: Partial<T>): TypedModelInstance<T>;

  /** Model name */
  readonly modelName: string;

  /** Reference to the schema */
  readonly schema: Schema;

  /** Custom getters */
  getter: Record<string, (this: TypedModelInstance<T>) => any>;

  /** Custom setters */
  setter: Record<string, (this: TypedModelInstance<T>, value: any) => void>;

  /** Relations defined on this model */
  readonly relations: Record<string, any>;

  /**
   * Create a new record
   */
  create(data: Partial<T>, callback?: Callback<TypedModelInstance<T>>): Promise<TypedModelInstance<T>>;

  /**
   * Update or create a record
   */
  upsert(query: object, data: Partial<T>, callback?: Callback<TypedModelInstance<T>>): Promise<TypedModelInstance<T>>;

  /**
   * Update or create a record (alias of upsert)
   */
  updateOrCreate(query: object, data: Partial<T>, callback?: Callback<TypedModelInstance<T>>): Promise<TypedModelInstance<T>>;

  /**
   * Find or create a record
   */
  findOrCreate(query: object, data?: Partial<T>, callback?: Callback<TypedModelInstance<T>>): Promise<TypedModelInstance<T>>;

  /**
   * Check if record exists by ID
   */
  exists(id: any, callback?: Callback<boolean>): Promise<boolean>;

  /**
   * Find all records matching filter. With no argument it answers with the
   * query builder instead: `Model.all().where('active', true).limit(10)`,
   * run with `.all()`.
   */
  all(): Query<TypedModelInstance<T>>;
  all(params: Filter | Callback<TypedModelInstance<T>[]>, callback?: Callback<TypedModelInstance<T>[]>): Promise<TypedModelInstance<T>[]>;

  /**
   * Alias for all()
   */
  exec(): Query<TypedModelInstance<T>>;
  exec(params: Filter | Callback<TypedModelInstance<T>[]>, callback?: Callback<TypedModelInstance<T>[]>): Promise<TypedModelInstance<T>[]>;

  /**
   * Alias for all()
   */
  run(): Query<TypedModelInstance<T>>;
  run(params: Filter | Callback<TypedModelInstance<T>[]>, callback?: Callback<TypedModelInstance<T>[]>): Promise<TypedModelInstance<T>[]>;

  /**
   * Alias for all()
   */
  find(): Query<TypedModelInstance<T>>;
  find(params: Filter | Callback<TypedModelInstance<T>[]>, callback?: Callback<TypedModelInstance<T>[]>): Promise<TypedModelInstance<T>[]>;

  /**
   * Find a single record by ID
   */
  findById(id: any, callback?: Callback<TypedModelInstance<T> | null>): Promise<TypedModelInstance<T> | null>;

  /**
   * Find one record matching filter. With no argument it answers with the
   * query builder, run with `.findOne()`.
   */
  findOne(): Query<TypedModelInstance<T>>;
  findOne(params: Filter | Callback<TypedModelInstance<T> | null>, callback?: Callback<TypedModelInstance<T> | null>): Promise<TypedModelInstance<T> | null>;

  /**
   * Destroy all records
   */
  destroyAll(callback?: VoidCallback): Promise<void>;

  /**
   * Destroy record by ID
   */
  destroyById(id: any, callback?: VoidCallback): Promise<void>;

  /**
   * Count records
   */
  count(params?: WhereClause | Callback<number>, callback?: Callback<number>): Promise<number>;

  /**
   * Remove records matching filter. With no argument it answers with the
   * query builder, run with `.remove()`.
   */
  remove(): Query<never>;
  remove(params: Filter, callback?: VoidCallback): Promise<void>;

  /**
   * Update records matching filter. `affected` is the number of rows that
   * matched; an adapter that cannot tell answers with 0.
   */
  update(filter: Filter | object, data: Partial<T>, options?: object | Callback<{ affected: number }>, callback?: Callback<{ affected: number }>): Promise<{ affected: number }>;

  /**
   * Run a raw query through the adapter: the SQL adapters give the statement
   * to the database as it is. The promise is rejected with an `AdapterError`
   * when the adapter has no `query`, as the memory adapter has not. The
   * query builder is what `all()`, `find()` and `findOne()` answer with when
   * they get no argument.
   */
  query(sql: string, callback?: Callback<any>): Promise<any>;

  /**
   * Ensure index on fields
   */
  ensureIndex(fields: object, params?: object, callback?: VoidCallback): Promise<void>;

  /**
   * Include related models. The instances get the related records as their
   * own properties.
   */
  include(objects: TypedModelInstance<T>[], include: string | string[] | object, callback?: Callback<TypedModelInstance<T>[]>): Promise<TypedModelInstance<T>[]>;

  /**
   * Define a hasMany relationship
   */
  hasMany(anotherClass: ModelConstructor<any>, params?: HasManyParams): void;

  /**
   * Define a belongsTo relationship
   */
  belongsTo(anotherClass: ModelConstructor<any>, params?: BelongsToParams): void;

  /**
   * Define a named scope
   */
  scope(name: string, params: Filter): void;

  /** Define a property */
  defineProperty(prop: string, params: PropertyDefinition): void;

  /** Get type name for a property */
  whatTypeName(propName: string): string;

  /** Clone an object */
  clone<U extends object>(o: U): U;

  /** Iterate properties */
  forEachProperty(cb: (propName: string) => void): void;

  /** Register a property */
  registerProperty(attr: string): void;

  /** Model string representation */
  toString(): string;
}

// ============================================================================
// BaseSQL
// ============================================================================

/** Base class for SQL adapters */
export class BaseSQL implements IAdapter {
  name: string;
  _models: Record<string, any>;
  client: any;
  schema?: Schema;

  constructor();

  query(sql: string, params?: any[] | Callback, callback?: Callback): Promise<any>;
  command(sql: string, params?: any[] | Callback, callback?: Callback): Promise<any>;
  queryOne(sql: string, params?: any[] | Callback, callback?: Callback<object | null>): Promise<object | null>;

  table(model: string): string;
  tableEscaped(model: string): string;
  escapeName(name: string): string;

  define(descr: ModelDescriptor): void;
  defineProperty(model: string, prop: string, params: PropertyDefinition): void;

  create(model: string, data: object, callback?: Callback): Promise<any>;
  save(model: string, data: object, callback?: VoidCallback): Promise<void>;
  exists(model: string, id: any, callback?: Callback<boolean>): Promise<boolean>;
  findById(model: string, id: any, callback?: Callback<object | null>): Promise<object | null>;
  all(model: string, filter?: Filter, callback?: Callback<object[]>): Promise<object[]>;
  destroy(model: string, id: any, callback?: VoidCallback): Promise<void>;
  destroyAll(model: string, callback?: VoidCallback): Promise<void>;
  count(model: string, callback?: Callback<number>, where?: WhereClause): Promise<number>;
  remove(model: string, cond: Filter, callback?: VoidCallback): Promise<void>;
  update?(model: string, filter: Filter, data: object, callback?: Callback<number>): Promise<number>;
  updateAttributes(model: string, id: any, data: object, callback?: VoidCallback): Promise<void>;
  disconnect(callback?: VoidCallback): Promise<void>;

  automigrate(callback?: VoidCallback): Promise<void>;
  autoupdate?(callback?: VoidCallback): Promise<void>;
  isActual?(callback?: Callback<boolean>): Promise<boolean>;
  dropTable(model: string, callback?: VoidCallback): Promise<void>;
  createTable(model: string, indexes?: any, callback?: VoidCallback): Promise<void>;

  propertiesSQL(model: string): string;
  propertySettingsSQL(model: string, prop: string): string;
  /**
   * WHERE clause of a condition. With `params` the values are added to it
   * and referenced by placeholders; a name that is not a column of the
   * model is refused.
   */
  buildWhere(conds: WhereClause, adapter: any, model: string, params?: any[]): string;
  buildOrderBy(order: string | string[], model?: string): string;
  buildLimit(limit: number, offset?: number): string;
  buildGroupBy(group: string | string[], model?: string): string;
}

// ============================================================================
// Schema
// ============================================================================

/**
 * Schema - database adapter factory.
 *
 * All models in a single schema share the same adapter type and database connection.
 */
export class Schema extends EventEmitter {
  /** Text type for large text fields */
  static Text: Function;

  /** JSON type for JSON fields */
  static JSON: Function;

  /** Schema name (adapter type) */
  name: string;

  /** Database connection settings */
  settings: SchemaSettings;

  /** Whether schema is connected */
  connected: boolean;

  /** All defined models */
  models: Record<string, ModelConstructor<any>>;

  /** Model definitions */
  definitions: Record<string, {
    properties: Record<string, PropertyDefinition>;
    settings: ModelSettings;
  }>;

  /** Database adapter instance */
  adapter: IAdapter;

  /** Instance type references */
  Text: Function;
  JSON: Function;
  Json: Function;
  Float: Function;
  Real: Function;
  Double: Function;
  Int: Function;
  Integer: Function;
  UUID: Function;
  Uuid: Function;
  TimeUUID: Function;
  TimeUuid: Function;
  CounterColumn: Function;
  Blob: Function;
  Bytes: Function;
  Date: DateConstructor;
  Timestamp: DateConstructor;
  Boolean: BooleanConstructor;
  Tinyint: BooleanConstructor;
  Number: NumberConstructor;
  String: StringConstructor;
  Varchar: StringConstructor;

  /**
   * Create a new Schema instance
   * @param name - Adapter name or adapter object
   * @param settings - Database connection settings
   */
  constructor(name: AdapterName | string | IAdapter, settings?: SchemaSettings);

  /**
   * Define a model class
   *
   * @typeParam T - Interface describing the model's properties for typed access
   * @param className - Name of the model
   * @param properties - Property definitions
   * @param settings - Model settings
   * @returns The newly created model constructor
   *
   * @example
   * // Typed model definition
   * interface UserProps { name: string; email: string; age: number; }
   * const User = schema.define<UserProps>('User', {
   *   name: { type: String, limit: 255 },
   *   email: { type: String, index: true },
   *   age: { type: Number, default: 0 }
   * });
   * const user = await User.create({ name: 'Alice', email: 'a@b.com', age: 30 });
   * user.name; // string (typed)
   */
  define<T extends Record<string, any> = Record<string, any>>(className: string, properties?: PropertiesDefinition, settings?: ModelSettings): ModelConstructor<T>;

  /**
   * Define a property on an existing model
   */
  defineProperty(model: string, prop: string, params: PropertyDefinition): void;

  /**
   * Extend a model with additional properties
   */
  extendModel(model: string, props: PropertiesDefinition): void;

  /**
   * Drop and recreate all tables (data loss!)
   */
  automigrate(callback?: VoidCallback): Promise<void>;

  /**
   * Update existing tables to match model definitions
   */
  autoupdate(callback?: VoidCallback): Promise<void>;

  /**
   * Check if database schema matches model definitions
   */
  isActual(callback?: Callback<boolean>): Promise<boolean>;

  /** Freeze schema */
  freeze(): void;

  /**
   * Get table name for a model
   */
  tableName(modelName: string): string;

  /**
   * Define a foreign key
   */
  defineForeignKey(className: string, key: string, callback?: VoidCallback): Promise<void>;

  /** Start a database transaction */
  begin(params?: any, callback?: Callback): Promise<any>;

  /** Commit a database transaction */
  commit(params?: any, callback?: Callback): Promise<any>;

  /** Rollback a database transaction */
  rollback(params?: any, callback?: Callback): Promise<any>;

  /** Close database connection */
  disconnect(callback?: VoidCallback): Promise<void>;

  /** Get array of model names */
  modelNames(): string[];

  /** Get a model of this schema by name */
  model<T extends Record<string, any> = Record<string, any>>(name: string): ModelConstructor<T> | undefined;

  /** Emit a 'log' event with a statement and the time it took */
  log(sql: string, time: number): void;

  // EventEmitter events
  on(event: 'connected', listener: () => void): this;
  on(event: 'connectionError', listener: (err: Error) => void): this;
  on(event: 'log', listener: (sql: string, duration: number) => void): this;
  on(event: 'error', listener: (err: Error) => void): this;
  on(event: string, listener: (...args: any[]) => void): this;
}

// ============================================================================
// Error Classes
// ============================================================================

/** Base error class for CaminteJS */
export class CaminteError extends Error {
  code: string;
  cause?: Error;
  date: Date;
  constructor(message?: string, code?: string, cause?: Error);
}

/** Validation error: `details` tells what failed */
export class ValidationError extends CaminteError {
  details: Record<string, any>;
  field: string | null;
  value: any;
  constraint: string | null;
  constructor(message?: string, details?: Record<string, any>);
}

/** Adapter error */
export class AdapterError extends CaminteError {
  adapter: string | null;
  /** Requested adapter or driver module when loading failed */
  module?: string;
  constructor(message?: string, adapter?: string, cause?: Error);
}

/** Connection error */
export class ConnectionError extends CaminteError {
  adapter: string | null;
  retryable: boolean;
  constructor(message?: string, adapter?: string, cause?: Error);
}

/** Query error */
export class QueryError extends CaminteError {
  query: string | null;
  params: any[] | null;
  constructor(message?: string, query?: string, params?: any[], cause?: Error);
}

/** A record was not found */
export class NotFoundError extends CaminteError {
  model: string | null;
  id: number | string | null;
  constructor(message?: string, model?: string, id?: number | string);
}

/** A unique constraint was violated */
export class DuplicateKeyError extends CaminteError {
  field: string | null;
  value: any;
  constructor(message?: string, field?: string, value?: any);
}

/** Error code constants */
export const errorCodes: {
  CAMINTE_ERROR: 'CAMINTE_ERROR';
  VALIDATION_ERROR: 'VALIDATION_ERROR';
  ADAPTER_ERROR: 'ADAPTER_ERROR';
  CONNECTION_ERROR: 'CONNECTION_ERROR';
  QUERY_ERROR: 'QUERY_ERROR';
  NOT_FOUND: 'NOT_FOUND';
  DUPLICATE_KEY: 'DUPLICATE_KEY';
  TIMEOUT: 'TIMEOUT';
  PERMISSION_DENIED: 'PERMISSION_DENIED';
  UNKNOWN_ADAPTER: 'UNKNOWN_ADAPTER';
  DRIVER_NOT_INSTALLED: 'DRIVER_NOT_INSTALLED';
  INVALID_CONFIGURATION: 'INVALID_CONFIGURATION';
};

/** Error classes namespace */
export const errors: {
  CaminteError: typeof CaminteError;
  ValidationError: typeof ValidationError;
  AdapterError: typeof AdapterError;
  ConnectionError: typeof ConnectionError;
  QueryError: typeof QueryError;
  NotFoundError: typeof NotFoundError;
  DuplicateKeyError: typeof DuplicateKeyError;
};

// ============================================================================
// List / Collection
// ============================================================================

/** List item in a collection */
export interface ListItem {
  id: number;
  [key: string]: any;
}

/** Collection list class */
export class List {
  items: ListItem[];
  length: number;
  nextid: number;
  parent: any;
  ItemType: Function;

  constructor(data?: any[], type?: Function | Function[], parent?: any);

  push(obj: any): ListItem;
  remove(obj: ListItem): void;
  sort(fn: (a: ListItem, b: ListItem) => number): ListItem[];
  forEach(fn: (item: ListItem, index: number) => void): void;
  map<T>(fn: (item: ListItem, index: number) => T): T[];
  toObject(): any[];
  toJSON(): any[];
  toString(): string;

  /** Next id for an item of the list */
  autoincrement(): number;
}

// ============================================================================
// Module Exports
// ============================================================================

/** Module-level schema instance */
export const schema: { models: Record<string, ModelConstructor<any>> };

/** AbstractClass base */
export const AbstractClass: ModelConstructor<any>;

/** Validatable mixin */
export const Validatable: ValidatableStatic;

/**
 * Initialize CaminteJS with a framework
 */
export function init(trinte: any): void;

/**
 * Get a model by name
 */
export function model<T extends Record<string, any> = Record<string, any>>(name: string): ModelConstructor<T>;

/** Package version */
export const version: string;
