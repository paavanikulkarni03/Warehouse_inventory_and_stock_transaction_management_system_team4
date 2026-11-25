const mysql = require('mysql2/promise');
const config = require('../../config/env');

const pools = new Map();

/**
 * Validates database identifier to prevent SQL injection on USE / CREATE DATABASE.
 * @param {string} dbName
 * @returns {string}
 */
function assertSafeDbName(dbName) {
  if (!dbName || !/^[a-zA-Z0-9_]+$/.test(dbName)) {
    throw new Error(`Invalid database name: ${dbName}`);
  }
  return dbName;
}

/**
 * Returns or creates a mysql2/promise pool for the specified database.
 * @param {string} [dbName]
 * @returns {mysql.Pool}
 */
function getPool(dbName = config.db.database) {
  const safeName = assertSafeDbName(dbName);
  if (!pools.has(safeName)) {
    const pool = mysql.createPool({
      host: config.db.host,
      port: config.db.port,
      user: config.db.user,
      password: config.db.password,
      database: safeName,
      waitForConnections: true,
      connectionLimit: config.db.connectionLimit,
      queueLimit: 0,
      decimalNumbers: true,
      multipleStatements: false,
    });
    pools.set(safeName, pool);
  }
  return pools.get(safeName);
}

/**
 * Opens a standalone connection without selecting a default database (used for schema creation).
 * @param {boolean} [multipleStatements=false]
 * @returns {Promise<mysql.Connection>}
 */
async function createServerConnection(multipleStatements = false) {
  return mysql.createConnection({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    decimalNumbers: true,
    multipleStatements,
  });
}

/**
 * Executes a parameterized query using either an existing transaction connection or a pool.
 * @param {mysql.Connection|mysql.Pool} executor
 * @param {string} sql
 * @param {Array} [params=[]]
 * @returns {Promise<[any, any]>}
 */
async function executeQuery(executor, sql, params = []) {
  return executor.execute(sql, params);
}

/**
 * Checks connectivity to MySQL 8.0 for the active database.
 * @param {string} [dbName]
 * @returns {Promise<{ok: boolean, database: string, version: string}>}
 */
async function healthCheck(dbName = config.db.database) {
  const pool = getPool(dbName);
  const [rows] = await pool.query('SELECT DATABASE() AS db, VERSION() AS version');
  return {
    ok: true,
    database: rows[0]?.db || dbName,
    version: rows[0]?.version || 'unknown',
  };
}

/**
 * Closes all open connection pools cleanly.
 * @returns {Promise<void>}
 */
async function closeAllPools() {
  const closing = [];
  for (const [name, pool] of pools.entries()) {
    closing.push(pool.end());
    pools.delete(name);
  }
  await Promise.all(closing);
}

module.exports = {
  assertSafeDbName,
  getPool,
  createServerConnection,
  executeQuery,
  healthCheck,
  closeAllPools,
};
