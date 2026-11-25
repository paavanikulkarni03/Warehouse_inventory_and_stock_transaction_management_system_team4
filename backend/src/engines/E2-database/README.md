# E2 – Database and Transaction Management Engine

## Responsibilities

- Manages the `mysql2/promise` connection pool (`pool.js`).
- Provides idempotent MySQL 8.0 InnoDB schema initialization and additive index migration (`schemaInit.js`), never calling `DROP DATABASE`.
- Imports all 12 supplied CSV seed tables in FK order with reconciled mappings (`seedImporter.js`):
  - `RETURNS.csv` `condition` → `Returns.condition_status`
  - `USERS.csv` `GENERATE_BCRYPT_HASH_ON_SETUP` → `bcrypt` hash of `DEMO_SEED_PASSWORD`
  - Blank CSV cells → SQL `NULL`
- Guarantees ACID transactions (`transactionManager.js`) with explicit `COMMIT` and `ROLLBACK`, plus retryable MySQL lock-conflict tagging (`ER_LOCK_DEADLOCK`, `ER_LOCK_WAIT_TIMEOUT`).
- Prevents overselling across multiple processes using InnoDB row locks (`SELECT ... FOR UPDATE` ordered by `product_id` ascending) combined with conditional SQL stock updates (`inventoryRepository.js`).
- Implements atomic order creation, replenishment request persistence (without holding inventory locks), reliable DB-backed 2-hour pending-order expiry (`orderRepository.js`), return eligibility via `ORDER_DELIVERED` audit timestamps (`auditRepository.js`, `crudRepository.js`), and stock transfers.

## Documented Input / Output Interfaces

- `initializeSchema(targetDb)` → `{ database, tablesCreatedOrVerified, indexesApplied }`
- `seedDatabase({ dbName, demoPassword })` → `{ database, imported }`
- `createAllocatedOrderTransaction({ customerId, warehouseId, deliveryAddress, items, allocationMeta })` → `{ orderId, warehouseId, status, reservations, stockBefore, stockAfter, auditIds, transactionStatus, transactionDurationMs }`
- `createPendingReplenishmentOrderTransaction({ customerId, requestingWarehouseId, sourceWarehouseId, deliveryAddress, items, expiryMinutes })` → `{ orderId, warehouseId, status, items, replenishmentRequests, auditIds, transactionStatus }`
- `updateOrderStatusTransaction({ orderId, newStatus, actorUserId, expectedWarehouseId })` → `{ orderId, previousStatus, status, paymentStatus, auditId }`
- `expireOverduePendingOrders({ actorUserId })` → `{ expiredRequests, cancelledOrders }`
- `createReturnRequestTransaction({ orderItemId, quantity, customerId })` → `{ returnId, orderItemId, warehouseId, quantity, status, needsVerification, auditId }`
- `inspectReturnTransaction({ returnId, conditionStatus, disposition, targetWarehouseId, actorUserId, expectedWarehouseId })` → `{ returnId, conditionStatus, disposition, destinationWarehouseId, status, transferId, auditId }`
