# E3 – Concurrency and Synchronization Engine

## Responsibilities

- Coordinates simultaneous checkout and inventory-mutating requests (`coordinator.js`) using an in-process canonical keyed async mutex (`keyedMutex.js`).
- Enforces lexicographical lock key ordering (`wh:<warehouseId>:prod:<productId>`) to eliminate in-process lock-order deadlocks.
- Handles MySQL InnoDB lock conflicts (`ER_LOCK_DEADLOCK`, `ER_LOCK_WAIT_TIMEOUT`) via bounded exponential backoff with jitter.
- **Multi-process safety:** E3 augments — never replaces — E2's database-level guarantees (`SELECT ... FOR UPDATE` + conditional SQL stock updates inside InnoDB transactions), ensuring safety even across multiple backend processes.
- **Non-blocking replenishment:** Never holds mutexes, inventory locks, or DB transactions while waiting on Main Warehouse replenishment. Runs periodic DB-backed expiry checks (`startReplenishmentExpiryScheduler`) alongside on-demand DB checks.

## Documented Input / Output Interfaces

- `buildInventoryLockKeys(warehouseId, productIds)` → `string[]`
- `coordinateInventoryOperation({ lockKeys, operation, maxRetries, baseDelayMs })`
  → `{ result, attempts, retries, durationMs }`
- `startReplenishmentExpiryScheduler(expireFn, intervalMs)` → `{ stop }`
- `getConcurrencyMetrics()` → KPI snapshot object
