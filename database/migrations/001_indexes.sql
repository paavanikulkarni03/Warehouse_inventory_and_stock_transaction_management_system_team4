-- Additive performance indexes for Warehouse Inventory and Stock Transaction Management System.
-- Preserves the exact 12-table structure defined in database/schema/schema_mysql8.sql.
-- Safe to run multiple times via E2 schemaInit.js (checks information_schema before creating each index).

CREATE INDEX idx_users_role_warehouse ON Users (role_id, warehouse_id);
CREATE INDEX idx_orders_customer_date ON Orders (customer_id, order_date);
CREATE INDEX idx_orders_warehouse_status ON Orders (warehouse_id, status);
CREATE INDEX idx_reservations_order_item_status ON Reservations (order_item_id, status);
CREATE INDEX idx_replenishment_status_deadline ON Replenishment_Requests (status, deadline_at);
CREATE INDEX idx_returns_warehouse_status ON Returns (warehouse_id, status);
CREATE INDEX idx_stock_transfers_status ON Stock_Transfers (status, target_warehouse_id);
CREATE INDEX idx_audit_entity_action_time ON Audit_Records (entity_type, entity_id, action_type, timestamp);
