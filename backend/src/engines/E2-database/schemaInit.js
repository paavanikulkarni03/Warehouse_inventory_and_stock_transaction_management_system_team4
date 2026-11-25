const fs = require('fs');
const path = require('path');
const config = require('../../config/env');
const { assertSafeDbName, createServerConnection } = require('./pool');

const SCHEMA_PATH = path.resolve(__dirname, '../../../../database/schema/schema_mysql8.sql');
const INDEX_MIGRATION_PATH = path.resolve(__dirname, '../../../../database/migrations/001_indexes.sql');

/**
 * Parses individual SQL statements from a .sql file, stripping `--` comment lines.
 * @param {string} sqlText
 * @returns {string[]}
 */
function splitSqlStatements(sqlText) {
  const cleaned = sqlText
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

  return cleaned
    .split(';')
    .map((stmt) => stmt.trim())
    .filter(Boolean);
}

/**
 * Extracts table, index, and column spec from a CREATE INDEX statement.
 * @param {string} stmt
 * @returns {{ indexName: string, tableName: string } | null}
 */
function parseCreateIndex(stmt) {
  const match = stmt.match(/^CREATE\s+INDEX\s+`?([a-zA-Z0-9_]+)`?\s+ON\s+`?([a-zA-Z0-9_]+)`?/i);
  if (!match) return null;
  return { indexName: match[1], tableName: match[2] };
}

/**
 * Initializes the MySQL 8.0 schema and additive indexes idempotently without dropping databases.
 * @param {string} [targetDb]
 * @returns {Promise<{ database: string, tablesCreatedOrVerified: number, indexesApplied: number }>}
 */
async function initializeSchema(targetDb = config.db.database) {
  const safeDb = assertSafeDbName(targetDb);
  const rawSchema = fs.readFileSync(SCHEMA_PATH, 'utf8');
  const statements = splitSqlStatements(rawSchema);

  const conn = await createServerConnection(false);
  let tablesCreatedOrVerified = 0;
  let indexesApplied = 0;

  try {
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS \`${safeDb}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
    await conn.query(`USE \`${safeDb}\``);

    for (const stmt of statements) {
      if (/^CREATE\s+DATABASE/i.test(stmt) || /^USE\s+/i.test(stmt)) {
        continue;
      }

      if (/^CREATE\s+TABLE/i.test(stmt)) {
        const idempotentStmt = stmt.replace(/^CREATE\s+TABLE\s+(?!IF\s+NOT\s+EXISTS)/i, 'CREATE TABLE IF NOT EXISTS ');
        await conn.query(idempotentStmt);
        tablesCreatedOrVerified += 1;
        continue;
      }

      if (/^ALTER\s+TABLE\s+Users\s+ADD\s+CONSTRAINT\s+fk_users_warehouse/i.test(stmt)) {
        const [existing] = await conn.execute(
          `SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS
           WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'Users' AND CONSTRAINT_NAME = 'fk_users_warehouse'`,
          [safeDb]
        );
        if (existing.length === 0) {
          await conn.query(stmt);
        }
        continue;
      }

      await conn.query(stmt);
    }

    if (fs.existsSync(INDEX_MIGRATION_PATH)) {
      const indexSql = fs.readFileSync(INDEX_MIGRATION_PATH, 'utf8');
      const indexStatements = splitSqlStatements(indexSql);
      for (const idxStmt of indexStatements) {
        const parsed = parseCreateIndex(idxStmt);
        if (!parsed) continue;
        const [existingIdx] = await conn.execute(
          `SELECT INDEX_NAME FROM information_schema.STATISTICS
           WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ?`,
          [safeDb, parsed.tableName, parsed.indexName]
        );
        if (existingIdx.length === 0) {
          await conn.query(idxStmt);
          indexesApplied += 1;
        }
      }
    }

    return {
      database: safeDb,
      tablesCreatedOrVerified,
      indexesApplied,
    };
  } finally {
    await conn.end();
  }
}

module.exports = {
  initializeSchema,
  splitSqlStatements,
};
