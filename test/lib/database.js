/**
 *  Default database configuration file
 *
 *  Created by create caminte-cli script
 *  App based on CaminteJS
 *  CaminteJS homepage http://www.camintejs.com
 *
 *  docs: https://github.com/biggora/caminte/wiki/Connecting-to-DB#connecting
 **/
// var travis = process.env.TRAVIS;
var gitlab = process.env.GITLAB_CI;
var docker = process.env.CAMINTE_DOCKER;

function dbHost(serviceName) {
    if (gitlab) {return serviceName;}
    return process.env.DB_HOST || '127.0.0.1';
}

module.exports.memory = {
    driver     : ':memory:'
};

module.exports.sqlite = {
    driver     : 'sqlite3',
    database   : './db/test.db'
};

module.exports.mysql = {
    driver     : 'mysql',
    host       : dbHost('mysql'),
    port       : process.env.MYSQL_PORT || (docker ? '3307' : '3306'),
    username   : 'test',
    password   : 'test',
    database   : 'test',
    autoReconnect : true
};

module.exports.mariadb = {
    driver     : 'mysql',
    host       : dbHost('mariadb'),
    port       : process.env.MARIADB_PORT || (docker ? '3308' : '3306'),
    username   : 'test',
    password   : 'test',
    database   : 'test',
    autoReconnect : true
};

module.exports.postgres = {
    driver     : 'postgres',
    host       : dbHost('postgres'),
    port       : process.env.POSTGRES_PORT || (docker ? '5433' : '5432'),
    username   : 'test',
    password   : 'test',
    database   : 'test'
};

module.exports.firebird = {
    driver     : 'firebird',
    host       : dbHost('firebird'),
    port       : process.env.FIREBIRD_PORT || (docker ? '3051' : '3050'),
    username   : 'sysdba',
    password   : 'masterkey',
    database   : docker ? '/firebird/data/test.fdb' : 'test.fdb'
};

module.exports.redis = {
    driver     : 'redis',
    host       : dbHost('redis'),
    port       : process.env.REDIS_PORT || (docker ? '6380' : '6379'),
//    username   : 'test',
//    password   : 'test',
    database   : 'test'
};

module.exports.mongo = {
    driver     : 'mongo',
    host       : dbHost('mongo'),
    port       : process.env.MONGO_PORT || (docker ? '27018' : '27017'),
    database   : 'test'
};

module.exports.tingo = {
    driver     : 'tingodb',
    database   : './db/test'
};

module.exports.rethinkdb = {
    driver     : 'rethinkdb',
    host       : dbHost('rethinkdb'),
    port       : process.env.RETHINKDB_PORT || (docker ? '28016' : '28015'),
    database   : 'test'
};

module.exports.neo4j = {
    driver     : 'neo4j',
    host       : dbHost('neo4j'),
    port       : process.env.NEO4J_PORT || (docker ? '7688' : '7687'),
    database   : 'neo4j'
};

module.exports.arango = {
    driver     : 'arango',
    host       : dbHost('arangodb'),
    port       : process.env.ARANGO_PORT || (docker ? '8530' : '8529'),
    database   : 'test'
};

module.exports.cassandra = {
    driver     : 'cassandra',
    host       : dbHost('cassandra'),
    port       : process.env.CASSANDRA_PORT || (docker ? '9043' : '9042'),
    database   : 'test'
};

module.exports.couchdb = {
    driver     : 'nano',
    host       : dbHost('couchdb'),
    port       : process.env.COUCHDB_PORT || (docker ? '5985' : '5984'),
    username   : 'test',
    password   : 'test',
    database   : 'test'
};

module.exports.couchbase = {
    driver     : 'couchbase',
    host       : dbHost('couchbase'),
    port       : process.env.COUCHBASE_PORT || '8091',
    username   : 'Administrator',
    password   : 'password',
    database   : 'test'
};

module.exports.mongoose = {
    driver     : 'mongoose',
    host       : dbHost('mongo'),
    port       : process.env.MONGO_PORT || (docker ? '27018' : '27017'),
    database   : 'test'
};
