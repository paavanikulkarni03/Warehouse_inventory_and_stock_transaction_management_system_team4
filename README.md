# Warehouse Inventory and Stock Transaction Management System

Academic MVP integrating **five independent engineering engines** inside one unified Node.js/Express + React + MySQL 8.0 repository, serving **Hubballi, Karnataka, India** (1 Main Warehouse + 3 Sub-Warehouses).

## Five Engineering Engines

1. **E1 – Searching and Allocation Engine** (`backend/src/engines/E1-allocation/`): Hubballi locality validation, Haversine straight-line distance estimation, single-warehouse fulfillment, strict `available_stock - qty > reorder_threshold` rule, and return-stock ranking via sorting.
2. **E2 – Database and Transaction Management Engine** (`backend/src/engines/E2-database/`): `mysql2/promise` pool, idempotent MySQL 8.0 schema & CSV seed importer, ACID transactions, deterministic `SELECT ... FOR UPDATE` row locking, conditional SQL stock updates, `ORDER_DELIVERED` audit timestamps, and DB-backed 2-hour expiry.
3. **E3 – Concurrency and Synchronization Engine** (`backend/src/engines/E3-concurrency/`): In-process canonical keyed async mutexes, bounded exponential-backoff retries on MySQL lock conflicts, and non-blocking replenishment scheduling.
4. **E4 – Web Request–Response Engine** (`backend/src/engines/E4-web/`): Standardized JSON envelopes, input validation, centralized error handling, and API metrics integrated with routes, controllers, auth/RBAC middleware, and repositories.
5. **E5 – Requirements and Verification Engine** (`backend/src/engines/E5-verification/`): 20-requirement traceability matrix and automated verification/KPI reporting under `test-reports/`.

---

## Local Setup Instructions

### 1. Prerequisites
- Node.js 20+ (verified on v24.15.0)
- MySQL 8.0 Server (and optionally MySQL Workbench 8.0 & Postman)

### 2. Configure Environment (`.env`)
Copy `.env.example` to `.env` (already ignored by `.gitignore`) and fill in your personal local values:
```ini
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=your_mysql_user
DB_PASSWORD=your_mysql_password
DB_NAME=warehouse_inventory_db
DB_TEST_NAME=warehouse_inventory_test_db
JWT_SECRET=your_long_random_jwt_secret
DEMO_SEED_PASSWORD=your_local_demo_password
```
> Never commit `.env` or real credentials to Git.

### 3. Install Dependencies
```bash
npm run install:all
```

### 4. Initialize MySQL 8.0 Schema & Seed Data
```bash
npm run db:setup
```
This runs non-destructive schema creation (`CREATE DATABASE IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`, additive indexes in `database/migrations/001_indexes.sql`) and imports all 12 CSVs with bcrypt hashes generated from `DEMO_SEED_PASSWORD` in `.env`.

**Seeded Demo Accounts (emails in `database/seeds/csv_tables/USERS.csv`):**
- Admin: `admin@warehouse.demo`
- Main Warehouse Manager: `manager.main@warehouse.demo`
- Sub-Warehouse 1 Salesperson (Vidyanagar): `sales.sub1@warehouse.demo`
- Sub-Warehouse 2 Salesperson (Keshwapur): `sales.sub2@warehouse.demo`
- Sub-Warehouse 3 Salesperson (Old Hubballi): `sales.sub3@warehouse.demo`
- Customer: `customer@warehouse.demo`
*(Password for all seeded demo accounts is whatever you set for `DEMO_SEED_PASSWORD` in your local `.env`.)*

### 5. Run the Application
```bash
# Terminal 1 (Backend API on http://localhost:4000)
npm run dev:backend

# Terminal 2 (Frontend Vite/React on http://localhost:5173)
npm run dev:frontend
```

---

## Testing & Verification Commands

- **Unit & API Contract Tests (E1, E3, E4, E5 — no DB credentials required):**
  ```bash
  npm run test:unit
  ```
- **Generate E5 Verification Report (`test-reports/`):**
  ```bash
  npm run report:e5
  ```
- **Real MySQL 8.0 Integration Tests (runs against isolated `warehouse_inventory_test_db`):**
  ```bash
  npm run test:e2
  npm run test:integration
  ```
- **Frontend Production Build Check:**
  ```bash
  npm run build:frontend
  ```
- **Playwright Browser E2E Tests (requires running MySQL, backend, frontend, and `@playwright/test`):**
  ```bash
  npx --prefix frontend playwright test
  ```

---

## Inspection Tools

- **MySQL Workbench:** Connect to `127.0.0.1:3306` and inspect `warehouse_inventory_db` across all 12 tables (`schema_mysql8.sql`).
- **Postman:** Import `docs/POSTMAN_COLLECTION.json` and see `docs/API.md` for all endpoint contracts.

---

## GitHub Branch Workflow

The repository is structured for a single GitHub repository supporting:
- `main`
- `feature/E1-allocation`
- `feature/E2-database`
- `feature/E3-concurrency`
- `feature/E4-web`
- `feature/E5-testing`
