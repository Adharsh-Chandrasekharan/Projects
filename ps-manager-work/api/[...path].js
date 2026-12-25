const appModule = require('../dist-server/server/index.js');

module.exports = appModule.default || appModule;