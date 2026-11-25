const { getPool } = require('./pool');

const RETRYABLE_MYSQL_ERRNOS = new Set([
  1213, // ER_LOCK_DEADLOCK
  1205, // ER_LOCK_WAIT_TIMEOUT
]);

const metrics = {
  started: 0,
  committed: 0,
  rolledBack: 0,
  lockConflicts: 0,
  totalDurationMs: 0,
};

/**
 * Classifies MySQL lock contention errors so E3/callers can safely retry.
 * @param {Error & { errno?: number, code?: string }} err
 * @returns {Error}
 */
function annotateTransactionError(err) {
  if (err && (RETRYABLE_MYSQL_ERRNOS.has(err.errno) || err.code === 'ER_LOCK_DEADLOCK' || err.code === 'ER_LOCK_WAIT_TIMEOUT')) {
    err.isRetryableLockError = true;
    metrics.lockConflicts += 1;
  }
  return err;
}

/**
 * Executes an async callback inside an explicit MySQL InnoDB ACID transaction.
 * Guarantees explicit COMMIT on success and ROLLBACK on any thrown error.
 *
 * @template T
 * @param {(conn: import('mysql2/promise').PoolConnection) => Promise<T>} work
 * @param {{ dbName?: string }} [options]
 * @returns {Promise<{ result: T, transactionStatus: 'COMMITTED', durationMs: number }>}
 */
async function withTransaction(work, options = {}) {
  const pool = getPool(options.dbName);
  const conn = await pool.getConnection();
  const startedAt = Date.now();
  metrics.started += 1;

  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    const durationMs = Date.now() - startedAt;
    metrics.committed += 1;
    metrics.totalDurationMs += durationMs;
    return {
      result,
      transactionStatus: 'COMMITTED',
      durationMs,
    };
  } catch (err) {
    try {
      await conn.rollback();
    } catch (rollbackErr) {
      err.rollbackError = rollbackErr;
    }
    const durationMs = Date.now() - startedAt;
    metrics.rolledBack += 1;
    metrics.totalDurationMs += durationMs;
    throw annotateTransactionError(err);
  } finally {
    conn.release();
  }
}

/**
 * Returns snapshot metrics for E2 KPI reporting.
 */
function getTransactionMetrics() {
  const completed = metrics.committed + metrics.rolledBack;
  return {
    ...metrics,
    avgDurationMs: completed > 0 ? Number((metrics.totalDurationMs / completed).toFixed(2)) : 0,
  };
}

/**
 * Resets in-memory E2 transaction metrics (used in test setup).
 */
function resetTransactionMetrics() {
  metrics.started = 0;
  metrics.committed = 0;
  metrics.rolledBack = 0;
  metrics.lockConflicts = 0;
  metrics.totalDurationMs = 0;
}

module.exports = {
  withTransaction,
  getTransactionMetrics,
  resetTransactionMetrics,
};
