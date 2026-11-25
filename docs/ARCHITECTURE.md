# System Architecture

## Overview

The Warehouse Inventory and Stock Transaction Management System serves **Hubballi, Karnataka, India** with **1 Main Warehouse** (Gokul Road Industrial Area) and **3 Sub-Warehouses** (Vidyanagar, Keshwapur, Old Hubballi). All five engineering engines reside inside a single integrated repository:

1. **E1 – Searching and Allocation Engine (`backend/src/engines/E1-allocation/`)**
   - Validates Hubballi locality presets or explicit coordinates inside Hubballi bounds (`15.25–15.50 N`, `75.00–75.25 E`) without fabricating fallback coordinates.
   - Evaluates single-warehouse fulfillment across all active sub-warehouses using the Haversine formula (estimated straight-line distance) and strict threshold enforcement (`available_stock - quantity > reorder_threshold`).
   - Ranks sub-warehouse return-stock requirements using sorting (`rankReturnStockRequirements`).

2. **E2 – Database and Transaction Management Engine (`backend/src/engines/E2-database/`)**
   - Manages the MySQL 8.0 InnoDB pool (`mysql2/promise`), schema initialization, additive index migration, and reconciled CSV seeding.
   - Guarantees ACID transactions (`COMMIT`/`ROLLBACK`), deterministic row-level `SELECT ... FOR UPDATE` locking (sorted by `product_id`), and conditional SQL updates to prevent overselling across single or multiple backend processes.
   - Logs immutable `Audit_Records`, including mandatory `ORDER_DELIVERED` timestamps for the 7-day return window.

3. **E3 – Concurrency and Synchronization Engine (`backend/src/engines/E3-concurrency/`)**
   - Coordinates simultaneous checkout requests in-process via canonical keyed async mutexes (`wh:<warehouseId>:prod:<productId>`) and retries retryable MySQL lock conflicts (`ER_LOCK_DEADLOCK`, `ER_LOCK_WAIT_TIMEOUT`) with exponential backoff.
   - Guarantees zero locks or open transactions are held while waiting for asynchronous replenishment from Main Warehouse.
   - Schedules periodic DB-backed 2-hour pending-order expiry checks alongside on-demand DB checks.

4. **E4 – Web Request–Response Engine (`backend/src/engines/E4-web/`)**
   - Standardizes JSON envelopes, input validation, HTTP error mapping, and live request/latency/auth-denial telemetry across Express routes, controllers, middleware, and repositories.

5. **E5 – Requirements and Verification Engine (`backend/src/engines/E5-verification/`)**
   - Maintains the 20-requirement traceability matrix and generates honest KPI/test verification reports under `test-reports/`.
