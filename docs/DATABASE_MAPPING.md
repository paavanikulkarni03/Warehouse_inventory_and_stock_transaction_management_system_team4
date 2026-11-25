# Database Schema & CSV Mapping Documentation

## 1. Preserved 12-Table Relational Schema

The MySQL 8.0 InnoDB schema in `database/schema/schema_mysql8.sql` is preserved without modifying table or column definitions:

1. `Roles`
2. `Users`
3. `Products` (6 columns preserved: `product_id`, `name`, `category`, `price`, `reorder_threshold`, `status`)
4. `Warehouses`
5. `Inventory` (unique `(warehouse_id, product_id)`, non-negative checks, `reserved_stock + quarantined_stock <= total_stock`)
6. `Orders`
7. `Order_Items` (unique `(order_id, product_id)`)
8. `Returns` (references `order_item_id` and `warehouse_id`; no redundant `order_id`)
9. `Reservations` (references `order_item_id` and `warehouse_id`)
10. `Replenishment_Requests` (references `order_item_id`, `requesting_warehouse_id`, `source_warehouse_id`)
11. `Stock_Transfers` (references `source_warehouse_id`, `target_warehouse_id`, `product_id`)
12. `Audit_Records` (nullable `user_id` for system-generated actions; polymorphic `entity_id`)

`available_stock` (`total_stock - reserved_stock - quarantined_stock`) and `line_total` (`quantity * unit_price`) are derived in queries/application logic and are never stored as independently editable columns.

---

## 2. Reconciled CSV-to-SQL Mappings

| Source CSV | CSV Column | Target SQL Table.Column | Transformation Rule |
|---|---|---|---|
| `RETURNS.csv` | `condition` | `Returns.condition_status` | Renamed to avoid MySQL reserved keyword `CONDITION`; values (`GOOD`, `DAMAGED`) preserved |
| `USERS.csv` | `password_hash` | `Users.password_hash` | Placeholder `GENERATE_BCRYPT_HASH_ON_SETUP` is replaced with a `bcrypt` hash of `DEMO_SEED_PASSWORD` during seed import |
| `USERS.csv` | `warehouse_id` | `Users.warehouse_id` | Empty string `""` (Admin, Customer) mapped to SQL `NULL` |
| `RETURNS.csv` | `inspection_date` | `Returns.inspection_date` | Empty string `""` mapped to SQL `NULL` |
| `REPLENISHMENT_REQUESTS.csv` | `fulfilled_at` | `Replenishment_Requests.fulfilled_at` | Empty string `""` mapped to SQL `NULL` |
| `STOCK_TRANSFERS.csv` | `completed_at` | `Stock_Transfers.completed_at` | Empty string `""` mapped to SQL `NULL` |
| `AUDIT_RECORDS.csv` | `user_id` | `Audit_Records.user_id` | Empty string `""` (system actions) mapped to SQL `NULL` |

---

## 3. Return Eligibility & Audit-Driven Delivery Timestamp

- `Orders` does not define a separate `delivered_at` column in `schema_mysql8.sql`.
- Every transition of an order to `DELIVERED` atomically inserts an `Audit_Records` entry (`action_type = 'ORDER_DELIVERED'`, `entity_type = 'ORDERS'`, `entity_id = order_id`).
- Return eligibility calculates the 7-day window strictly from that `ORDER_DELIVERED` audit timestamp.
- If no `ORDER_DELIVERED` audit record exists for a delivered order, the system **does not** fall back to `Orders.order_date` to auto-approve; it flags the return for manual staff verification.

---

## 4. Customer Checkout Coordinates

- `Orders` stores `delivery_address` (`VARCHAR(500)`) and does not include latitude/longitude columns.
- E1 accepts validated Hubballi locality preset coordinates or validated user-supplied latitude/longitude during checkout (never arbitrary fallback coordinates) and treats Haversine distances as straight-line estimates.
- Selected warehouse, distance estimates, and rejection diagnostics are recorded in `Audit_Records.details`.

---

## 5. Additive Migration (`database/migrations/001_indexes.sql`)

To support indexed lookups for order history, warehouse order queues, replenishment deadline polling, and `ORDER_DELIVERED` audit lookups without altering table columns or constraints, `001_indexes.sql` adds eight secondary B-tree indexes idempotently during schema initialization.
