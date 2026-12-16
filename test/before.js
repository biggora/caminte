/**
 *  Order tests
 *
 *  Created by create caminte-cli script
 *  App based on CaminteJS
 *  CaminteJS homepage http://www.gordejev.lv
 **/

var fs = require('fs');
// Reject an invalid selection before loading suites or creating database files.
require('./lib/adapter-profiles').resolve(process.env.CAMINTE_DRIVER);
var dbDir = './db';
var onlyJs = function(file) {
   return /\.js$/.test(file);
};

/* create the directory of the sqlite databases */
fs.mkdirSync(dbDir + '/test', {recursive: true});

/* an error thrown by a test callback that an adapter called turns into a
   rejection nobody handles: without this it would only show as a timeout */
process.on('unhandledRejection', function (err) {
    throw err;
});

/* units tests */
var units = fs.readdirSync(__dirname+'/unit').filter(onlyJs);

units.forEach(function(unit){
    require('./unit/' + unit);
});

/* security tests */
var securities = fs.readdirSync(__dirname+'/security').filter(onlyJs);

securities.forEach(function(security){
    require('./security/' + security);
});

/* integration tests */
var integrations = fs.readdirSync(__dirname+'/integration').filter(onlyJs);

integrations.forEach(function(integration){
    require('./integration/' + integration);
});

/* models tests */
var models = fs.readdirSync(__dirname+'/model').filter(onlyJs);

models.forEach(function(model){
    require('./model/' + model);
});

/* schema tests */
var routes = fs.readdirSync(__dirname+'/schema').filter(onlyJs);

routes.forEach(function(route){
    require('./schema/' + route);
});
