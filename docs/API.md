# REST API Documentation (E4 – Web Request–Response Engine)

Base URL: `http://localhost:4000/api`

All responses use standardized JSON envelopes:
- **Success:** `{ "success": true, "message": "...", "data": ... }`
- **Error:** `{ "success": false, "error": { "code": "...", "message": "...", "details": ... } }`

Authentication uses `Authorization: Bearer <JWT>`. Identity, role, and warehouse assignment are always derived from the verified JWT + MySQL `Users` table — never trusted from request bodies.

---

## 1. Health & Hubballi Reference

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | API and MySQL pool health check |
| `GET` | `/api/warehouses` | Public | Lists Main and Sub-Warehouses in Hubballi |
| `GET` | `/api/warehouses/presets` | Public | Lists validated Hubballi locality presets & bounds |

---

## 2. Authentication

| Method | Endpoint | Auth | Status Codes | Description |
|---|---|---|---|---|
| `POST` | `/api/auth/register` | Public | `201`, `400`, `409` | Register a `CUSTOMER` account (bcrypt hash) |
| `POST` | `/api/auth/login` | Public | `200`, `400`, `401` | Authenticate and return JWT + profile |
| `GET` | `/api/auth/me` | Any JWT | `200`, `401` | Return verified DB user identity & role |

---

## 3. Products & Inventory

| Method | Endpoint | Auth | Status Codes | Description |
|---|---|---|---|---|
| `GET` | `/api/products?search=&category=` | Public | `200` | Search & filter active products |
| `GET` | `/api/products/:id` | Public | `200`, `404` | Product details & single-warehouse max availability |
| `POST` | `/api/products` | `ADMIN` | `201`, `400`, `403` | Create product & initialize warehouse inventory rows |
| `PUT` | `/api/products/:id` | `ADMIN` | `200`, `403`, `404` | Update product |
| `GET` | `/api/inventory` | `SALESPERSON`, `WAREHOUSE_MANAGER`, `ADMIN` | `200`, `403` | View inventory with derived `available_stock` (warehouse-scoped for staff) |
| `PATCH` | `/api/inventory/adjust` | `WAREHOUSE_MANAGER`, `ADMIN` | `200`, `403`, `409` | Atomic stock adjustment (enforces non-negative constraints) |

---

## 4. Orders & Checkout (E1 + E2 + E3 Integration)

| Method | Endpoint | Auth | Status Codes | Description |
|---|---|---|---|---|
| `POST` | `/api/orders/checkout` | `CUSTOMER` | `201`, `400`, `401`, `403`, `409` | COD checkout with Hubballi `localityPreset` or `latitude`/`longitude`; invokes E1 + E3 + E2 |
| `GET` | `/api/orders` | Authenticated | `200`, `401`, `403` | Customer sees own orders; Salesperson/Sub-Manager sees assigned warehouse orders |
| `GET` | `/api/orders/:id` | Authenticated | `200`, `403`, `404` | Order details, derived `line_total`, reservations, and `delivered_at` audit timestamp |
| `PATCH` | `/api/orders/:id/status` | `SALESPERSON`, `WAREHOUSE_MANAGER`, `ADMIN` | `200`, `400`, `403`, `404` | Update order status; `DELIVERED` commits reserved stock & logs `ORDER_DELIVERED` audit record |

---

## 5. Returns, Replenishment & Stock Transfers

| Method | Endpoint | Auth | Status Codes | Description |
|---|---|---|---|---|
| `GET` | `/api/returns` | Authenticated | `200` | Role-scoped return list |
| `POST` | `/api/returns` | `CUSTOMER` | `201`, `400`, `403`, `404` | Request return within 7 days of `ORDER_DELIVERED` audit timestamp (flags `NEEDS_VERIFICATION` if missing) |
| `GET` | `/api/returns/:id/recommendations` | `SALESPERSON`, `WAREHOUSE_MANAGER`, `ADMIN` | `200`, `404` | E1 sorted ranking of sub-warehouse stock need for return redirection |
| `PATCH` | `/api/returns/:id/inspect` | `SALESPERSON`, `WAREHOUSE_MANAGER`, `ADMIN` | `200`, `400`, `403`, `404` | Record inspection: `GOOD`→`RESTOCK`/`REDIRECT`, `DAMAGED`→`QUARANTINE` |
| `GET` | `/api/replenishments` | `SALESPERSON`, `WAREHOUSE_MANAGER`, `ADMIN` | `200` | Expires overdue (>2h) requests in DB first, then lists requests |
| `POST` | `/api/replenishments/:id/fulfill` | `WAREHOUSE_MANAGER` (Main), `ADMIN` | `200`, `403`, `409` | Transfers stock from Main Warehouse, reserves, and confirms pending order |
| `POST` | `/api/replenishments/expire-overdue` | `WAREHOUSE_MANAGER`, `ADMIN` | `200` | Manual trigger for DB-backed 2-hour pending order expiry |
| `GET` | `/api/transfers` | `SALESPERSON`, `WAREHOUSE_MANAGER`, `ADMIN` | `200` | List inter-warehouse stock transfers |
| `POST` | `/api/transfers` | `WAREHOUSE_MANAGER`, `ADMIN` | `201`, `403`, `409` | Atomic stock transfer between warehouses |

---

## 6. Admin & Engine Reports

| Method | Endpoint | Auth | Status Codes | Description |
|---|---|---|---|---|
| `GET` | `/api/roles` | `ADMIN` | `200`, `403` | List roles |
| `GET` | `/api/users` | `ADMIN` | `200`, `403` | List users |
| `POST` | `/api/users` | `ADMIN` | `201`, `403`, `409` | Create staff or customer user |
| `PATCH` | `/api/users/:id` | `ADMIN` | `200`, `403`, `404` | Update user role, warehouse assignment, or status |
| `GET` | `/api/audits` | `ADMIN` | `200`, `403` | View immutable `Audit_Records` |
| `GET` | `/api/reservations` | `SALESPERSON`, `WAREHOUSE_MANAGER`, `ADMIN` | `200`, `403` | View stock reservations |
| `GET` | `/api/reports/summary` | `WAREHOUSE_MANAGER`, `ADMIN` | `200`, `403` | Inventory & order aggregates |
| `GET` | `/api/reports/engines` | `WAREHOUSE_MANAGER`, `ADMIN` | `200`, `403` | Live E1–E4 partial outcome & KPI metrics |
