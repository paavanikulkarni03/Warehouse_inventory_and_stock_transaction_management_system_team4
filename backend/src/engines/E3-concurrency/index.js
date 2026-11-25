const { KeyedMutex } = require('./keyedMutex');
const coordinator = require('./coordinator');

module.exports = {
  KeyedMutex,
  ...coordinator,
};
