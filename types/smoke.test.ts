/**
 * Compiled by `npm run check:types`: every line has to type check against
 * types/index.d.ts. Nothing of it runs.
 */
/* eslint-disable @typescript-eslint/no-unused-vars */
import {
    AdapterError,
    BaseSQL,
    CaminteError,
    ConnectionError,
    DuplicateKeyError,
    List,
    NotFoundError,
    Query,
    QueryError,
    Schema,
    TypedModelInstance,
    ValidationError,
    Validatable,
    ValidatableStatic,
    errorCodes,
    errors,
    init,
    model,
    version
} from './index';

interface UserProps {
    name: string;
    age: number;
}

const memory = new Schema('memory', { database: ':memory:' });
const sqlite = new Schema('sqlite', { database: ':memory:', host: 'localhost', port: 3306 });
const User = memory.define<UserProps>('User', {
    name: { type: String, limit: 255, index: true },
    age: { type: Number, default: 0 }
}, { indexes: { by_age: { columns: 'age', unique: false } } });
const Post = memory.define('Post', { title: String });

async function records(): Promise<void> {
    const created: TypedModelInstance<UserProps> = await User.create({ name: 'a', age: 1 });
    created.name.toUpperCase();
    const age: number = created.age;

    const byId: TypedModelInstance<UserProps> | null = await User.findById(1);
    const found: TypedModelInstance<UserProps>[] = await User.find({
        where: { name: 'a', age: { gt: 0, in: [1, 2] }, or: [{ age: { between: [1, 2] } }] },
        order: ['id DESC'],
        limit: 10,
        offset: 5,
        fields: ['id', 'name']
    });
    const one: TypedModelInstance<UserProps> | null = await User.findOne({ where: { name: { like: 'a%' } } });
    const viaCallback: TypedModelInstance<UserProps>[] = await new Promise((resolve, reject) => {
        User.all({ where: { name: 'a' } }, (err, rows) => (err ? reject(err) : resolve(rows || [])));
    });
    const executed: TypedModelInstance<UserProps>[] = await User.exec();
    const run: TypedModelInstance<UserProps>[] = await User.run();
    const byObject: TypedModelInstance<UserProps>[] = await User.find().where({ name: 'a', age: 1 });

    const count: number = await User.count({ where: { age: { gte: 1 } } });
    const updated: { affected: number } = await User.update({ where: { name: 'a' } }, { age: 2 });
    const upserted: TypedModelInstance<UserProps> = await User.upsert({ name: 'a' }, { name: 'a', age: 2 });
    const updatedOrCreated: TypedModelInstance<UserProps> = await User.updateOrCreate({ name: 'a' }, { name: 'a' });
    const foundOrCreated: TypedModelInstance<UserProps> = await User.findOrCreate({ name: 'a' }, { name: 'a' });
    const exists: boolean = await User.exists(1);
    const included: TypedModelInstance<UserProps>[] = await User.include(found, 'posts');
    const ensured: void = await User.ensureIndex({ name: 1 }, { name: 'by_name' });
    const removed: void = await User.remove({ where: { name: 'a' } });
    await User.destroyById(1);
    await User.destroyAll();

    const query: Query<TypedModelInstance<UserProps>> = User.find();
    const queryOrder: Query<TypedModelInstance<UserProps>> = query.where('age').gt(1).order('id', 'DESC').limit(2);
    const viaQuery: TypedModelInstance<UserProps>[] = await queryOrder.exec();

    // `query()` is a raw query through the adapter, not the builder
    const raw: any = await User.query('SELECT 1');

    const valid: boolean = await created.isValid();
    created.isValid((isValid: boolean) => void isValid);
    const saved: TypedModelInstance<UserProps> = await created.save();
    const attributes: TypedModelInstance<UserProps> = await created.updateAttributes({ age: 3 });
    const attribute: TypedModelInstance<UserProps> = await created.updateAttribute('age', 4);
    const reloaded: TypedModelInstance<UserProps> = await created.reload();
    await created.destroy();
    created.reset();
    const changed: boolean = created.propertyChanged('age');
    const plain: Record<string, any> = created.toObject();
    const json: Record<string, any> = created.toJSON();
    const isNew: boolean = created.isNewRecord();
}

function schemaApi(): void {
    memory.on('connected', () => void 0);
    memory.on('connectionError', (err: Error) => void err.message);
    memory.on('error', (err: Error) => void err.message);
    memory.on('log', (sql: string, duration: number) => void sql);

    const same: typeof User | undefined = memory.model<UserProps>('User');
    const names: string[] = memory.modelNames();
    const table: string = memory.tableName('User');
    memory.defineProperty('User', 'email', { type: String, limit: 100 });
    memory.extendModel('User', { note: { type: memory.Text } });
    memory.defineForeignKey('Post', 'userId', () => void 0);
    memory.freeze();
    memory.log('SELECT 1', 1);
    void memory.connected;
    void memory.settings;
    void memory.models.User;
    void memory.definitions.User.properties;
    void memory.adapter.name;
    memory.autoupdate().then(() => memory.isActual()).then(() => memory.disconnect());
    void memory.automigrate();
    void memory.begin();
    void memory.commit();
    void memory.rollback();
}

function lifecycles(): void {
    const validatable: ValidatableStatic = User;
    User.validatesPresenceOf('name', { message: 'required' });
    User.validatesLengthOf('name', { min: 1, max: 10 });
    User.validatesNumericalityOf('age', { int: true });
    User.validatesInclusionOf('age', { in: [1, 2] });
    User.validatesExclusionOf('age', { in: [3] });
    User.validatesFormatOf('name', { with: /^a/ });
    User.validatesUniquenessOf('name', { scopedTo: ['age'] });
    User.validate('name', function (done) {
        done();
    });
    User.validateAsync('name', function (done) {
        done();
    });
    User.beforeSave = function (done) {
        if (this.name) {
            done && done();
        }
    };
    User.afterCreate = () => void 0;
    User.beforeDestroy = null;
    User.hasMany(Post, { as: 'posts', foreignKey: 'userId' });
    Post.belongsTo(User, { as: 'user' });
    User.scope('adults', { where: { age: { gte: 18 } } });
    const type: string = User.whatTypeName('name');
    const cloned: UserProps = User.clone({ name: 'a', age: 1 });
    User.forEachProperty((propName: string) => void propName);
    User.registerProperty('name');
    User.defineProperty('age', { type: Number });
    const label: string = User.toString();
    void User.modelName;
    void User.schema;
    void User.relations;
    User.getter.name = function () {
        return String(this.name).toUpperCase();
    };
    User.setter.name = function (value) {
        this.name = value;
    };
}

function failures(): void {
    const validation = new ValidationError('invalid', { field: 'name', value: 'a', constraint: 'presence' });
    const details: Record<string, any> = validation.details;
    const code: string = validation.code;
    void validation.field;
    void validation.value;
    void validation.constraint;

    const adapter = new AdapterError('failed', 'mysql', new Error('cause'));
    const adapterName: string | null = adapter.adapter;
    const connection = new ConnectionError('down', 'mysql');
    const retryable: boolean = connection.retryable;
    const query = new QueryError('bad', 'SELECT 1', [1], new Error('cause'));
    const failedQuery: string | null = query.query;
    const parameters: any[] | null = query.params;
    const notFound = new NotFoundError('missing', 'User', 1);
    const missingId: number | string | null = notFound.id;
    const duplicate = new DuplicateKeyError('taken', 'name', 'a');
    const duplicatedField: string | null = duplicate.field;
    const base: CaminteError = new CaminteError('failed', 'SOME_CODE', new Error('cause'));
    const cause: Error | undefined = base.cause;
    const date: Date = base.date;

    const classes: Array<new (...args: any[]) => CaminteError> = [
        errors.CaminteError, errors.ValidationError, errors.AdapterError, errors.ConnectionError,
        errors.QueryError, errors.NotFoundError, errors.DuplicateKeyError
    ];
    const codes: string[] = [
        errorCodes.VALIDATION_ERROR, errorCodes.ADAPTER_ERROR, errorCodes.CONNECTION_ERROR, errorCodes.QUERY_ERROR,
        errorCodes.NOT_FOUND, errorCodes.DUPLICATE_KEY, errorCodes.TIMEOUT, errorCodes.PERMISSION_DENIED,
        errorCodes.UNKNOWN_ADAPTER, errorCodes.DRIVER_NOT_INSTALLED, errorCodes.INVALID_CONFIGURATION
    ];
    if (base instanceof Error && validation instanceof CaminteError && validation instanceof Error) {
        throw validation;
    }
}

function collections(): void {
    const list = new List([{ id: 1 }], Object, {});
    const pushed = list.push({ id: 2 });
    list.remove(pushed);
    const sorted = list.sort((a, b) => a.id - b.id);
    list.forEach((item, index) => void item.id);
    const ids: number[] = list.map((item) => item.id);
    const objects: any[] = list.toObject();
    const json: any[] = list.toJSON();
    const text: string = list.toString();
    const next: number = list.autoincrement();
    void list.items;
    void list.length;
    void list.nextid;
    void list.parent;
    void list.ItemType;
}

function statements(): void {
    const adapter: BaseSQL = sqlite.adapter as BaseSQL;
    adapter.query('SELECT 1').then((rows: any) => void rows);
    adapter.query('SELECT * FROM t WHERE id = ?', [1], (err, rows) => void (err || rows));
    adapter.command('DELETE FROM t WHERE id = ?', [1]);
    adapter.queryOne('SELECT 1', [], (err, row) => void (err || row));
    const table: string = adapter.table('User');
    const quoted: string = adapter.tableEscaped('User');
    const column: string = adapter.escapeName('name');
    adapter.create('User', { name: 'a' }, (err, id) => void (err || id));
    adapter.save('User', { id: 1, name: 'a' });
    adapter.exists('User', 1, (err, found) => void (err || found));
    adapter.findById('User', 1).then((row) => void row);
    adapter.all('User', { where: { name: 'a' } }).then((rows) => void rows);
    adapter.count('User', (err, total) => void (err || total), { name: 'a' });
    adapter.remove('User', { where: { name: 'a' } });
    adapter.destroy('User', 1);
    adapter.destroyAll('User');
    adapter.updateAttributes('User', 1, { name: 'b' });
    if (adapter.update) {
        adapter.update('User', { where: { name: 'a' } }, { name: 'b' }, (err, affected) => void (err || affected));
    }
    adapter.automigrate();
    adapter.dropTable('User');
    adapter.createTable('User');
    adapter.disconnect();
    const params: any[] = [];
    const where: string = adapter.buildWhere({ name: 'a', age: { gt: 1 } }, adapter, 'User', params);
    const order: string = adapter.buildOrderBy('id DESC', 'User');
    const limit: string = adapter.buildLimit(10, 5);
    const group: string = adapter.buildGroupBy('name', 'User');
    const ddl: string = adapter.propertiesSQL('User') + adapter.propertySettingsSQL('User', 'name');
}

function moduleApi(): void {
    const release: string = version;
    init({ orm: {} });
    const byName = model('user');
    void byName;
}
