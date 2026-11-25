const { KeyedMutex } = require('./keyedMutex');

const inventoryMutex = new KeyedMutex();

const metrics = {
  totalCoordinated: 0,
  succeeded: 0,
  retriedConflicts: 0,
  exhaustedConflicts: 0,
  stockRejections: 0,
  nonBlockingReplenishments: 0,
  totalWaitAndExecMs: 0,
  lastOutcome: null,
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Builds canonical lock keys for a warehouse + product list.
 * @param {number} warehouseId
 * @param {number[]} productIds
 * @returns {string[]}
 */
function buildInventoryLockKeys(warehouseId, productIds) {
  return [...new Set(productIds.map((pid) => `wh:${Number(warehouseId)}:prod:${Number(pid)}`))].sort();
}

/**
 * Coordinates simultaneous inventory-mutating operations:
 * 1. Serializes contending requests in-process via canonical keyed mutexes.
 * 2. Retries retryable MySQL InnoDB lock conflicts (`ER_LOCK_DEADLOCK`, `ER_LOCK_WAIT_TIMEOUT`)
 *    with jittered exponential backoff.
 * 3. Never holds any lock while waiting on asynchronous replenishment.
 *
 * @template T
 * @param {{
 *   lockKeys: string[],
 *   operation: () => Promise<T>,
 *   maxRetries?: number,
 *   baseDelayMs?: number
 * }} options
 * @returns {Promise<{ result: T, attempts: number, retries: number, durationMs: number }>}
 */
async function coordinateInventoryOperation({ lockKeys, operation, maxRetries = 3, baseDelayMs = 20 }) {
  const startedAt = Date.now();
  metrics.totalCoordinated += 1;

  let attempts = 0;
  let retries = 0;

  while (true) {
    attempts += 1;
    try {
      const result = await inventoryMutex.withLocks(lockKeys, operation);
      const durationMs = Date.now() - startedAt;
      metrics.succeeded += 1;
      metrics.totalWaitAndExecMs += durationMs;
      const outcome = { result, attempts, retries, durationMs };
      metrics.lastOutcome = { attempts, retries, durationMs, status: 'SUCCEEDED' };
      return outcome;
    } catch (err) {
      const isRetryable = Boolean(err && err.isRetryableLockError);
      if (isRetryable && retries < maxRetries) {
        retries += 1;
        metrics.retriedConflicts += 1;
        const backoffMs = baseDelayMs * Math.pow(2, retries - 1) + Math.floor(Math.random() * 15);
        await sleep(backoffMs);
        continue;
      }

      if (isRetryable) {
        metrics.exhaustedConflicts += 1;
      } else if (err && err.code === 'INSUFFICIENT_ELIGIBLE_STOCK') {
        metrics.stockRejections += 1;
      }

      const durationMs = Date.now() - startedAt;
      metrics.totalWaitAndExecMs += durationMs;
      metrics.lastOutcome = {
        attempts,
        retries,
        durationMs,
        status: 'REJECTED',
        errorCode: err?.code || 'ERROR',
      };
      throw err;
    }
  }
}

/**
 * Records a non-blocking replenishment dispatch (no locks held while waiting for Main Warehouse).
 */
function recordNonBlockingReplenishment() {
  metrics.nonBlockingReplenishments += 1;
}

/**
 * Starts a reliable periodic DB-backed expiry sweeper for 2-hour pending replenishment orders.
 * @param {() => Promise<{ expiredRequests: number, cancelledOrders: number[] }>} expireFn
 * @param {number} intervalMs
 * @returns {{ stop: () => void }}
 */
function startReplenishmentExpiryScheduler(expireFn, intervalMs = 60000) {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await expireFn();
    } catch (_err) {
      // Logged by caller if needed; scheduler continues safely on next tick
    } finally {
      running = false;
    }
  }, intervalMs);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  return {
    stop: () => clearInterval(timer),
  };
}

function getConcurrencyMetrics() {
  return {
    ...metrics,
    activeMutexKeys: inventoryMutex.getActiveKeyCount(),
    avgCoordinationMs:
      metrics.totalCoordinated > 0
        ? Number((metrics.totalWaitAndExecMs / metrics.totalCoordinated).toFixed(2))
        : 0,
  };
}

function resetConcurrencyMetrics() {
  metrics.totalCoordinated = 0;
  metrics.succeeded = 0;
  metrics.retriedConflicts = 0;
  metrics.exhaustedConflicts = 0;
  metrics.stockRejections = 0;
  metrics.nonBlockingReplenishments = 0;
  metrics.totalWaitAndExecMs = 0;
  metrics.lastOutcome = null;
}

module.exports = {
  inventoryMutex,
  buildInventoryLockKeys,
  coordinateInventoryOperation,
  recordNonBlockingReplenishment,
  startReplenishmentExpiryScheduler,
  getConcurrencyMetrics,
  resetConcurrencyMetrics,
};
