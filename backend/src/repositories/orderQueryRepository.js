const E2 = require('../engines/E2-database');

async function listOrders({ customerId = null, warehouseId = null, status = null } = {}) {
  const pool = E2.getPool();
  const conditions = [];
  const params = [];

  if (customerId !== null && customerId !== undefined) {
    conditions.push('o.customer_id = ?');
    params.push(Number(customerId));
  }
  if (warehouseId !== null && warehouseId !== undefined) {
    conditions.push('o.warehouse_id = ?');
    params.push(Number(warehouseId));
  }
  if (status) {
    conditions.push('o.status = ?');
    params.push(status);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows] = await pool.execute(
    `SELECT o.order_id, o.customer_id, u.name AS customer_name, u.email AS customer_email,
            o.warehouse_id, w.name AS warehouse_name, o.order_date, o.status,
            o.payment_method, o.payment_status, o.delivery_address,
            COALESCE(SUM(oi.quantity * oi.unit_price), 0) AS order_total,
            COUNT(oi.order_item_id) AS item_count
     FROM Orders o
     JOIN Users u ON u.user_id = o.customer_id
     LEFT JOIN Warehouses w ON w.warehouse_id = o.warehouse_id
     LEFT JOIN Order_Items oi ON oi.order_id = o.order_id
     ${where}
     GROUP BY o.order_id
     ORDER BY o.order_date DESC, o.order_id DESC`,
    params
  );
  return rows;
}

async function listReturns({ customerId = null, warehouseId = null, status = null } = {}) {
  const pool = E2.getPool();
  const conditions = [];
  const params = [];

  if (customerId !== null && customerId !== undefined) {
    conditions.push('o.customer_id = ?');
    params.push(Number(customerId));
  }
  if (warehouseId !== null && warehouseId !== undefined) {
    conditions.push('r.warehouse_id = ?');
    params.push(Number(warehouseId));
  }
  if (status) {
    conditions.push('r.status = ?');
    params.push(status);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows] = await pool.execute(
    `SELECT r.return_id, r.order_item_id, oi.order_id, oi.product_id, p.name AS product_name,
            o.customer_id, u.name AS customer_name,
            r.warehouse_id, w.name AS warehouse_name, r.quantity,
            r.condition_status, r.disposition, r.request_date, r.inspection_date, r.status
     FROM Returns r
     JOIN Order_Items oi ON oi.order_item_id = r.order_item_id
     JOIN Orders o ON o.order_id = oi.order_id
     JOIN Users u ON u.user_id = o.customer_id
     JOIN Products p ON p.product_id = oi.product_id
     JOIN Warehouses w ON w.warehouse_id = r.warehouse_id
     ${where}
     ORDER BY r.request_date DESC, r.return_id DESC`,
    params
  );
  return rows;
}

async function listReplenishments({ warehouseId = null, status = null } = {}) {
  const pool = E2.getPool();
  const conditions = [];
  const params = [];

  if (warehouseId !== null && warehouseId !== undefined) {
    conditions.push('(rr.requesting_warehouse_id = ? OR rr.source_warehouse_id = ?)');
    params.push(Number(warehouseId), Number(warehouseId));
  }
  if (status) {
    conditions.push('rr.status = ?');
    params.push(status);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows] = await pool.execute(
    `SELECT rr.*, oi.order_id, oi.product_id, p.name AS product_name,
            rw.name AS requesting_warehouse_name, sw.name AS source_warehouse_name,
            o.status AS order_status
     FROM Replenishment_Requests rr
     JOIN Order_Items oi ON oi.order_item_id = rr.order_item_id
     JOIN Orders o ON o.order_id = oi.order_id
     JOIN Products p ON p.product_id = oi.product_id
     JOIN Warehouses rw ON rw.warehouse_id = rr.requesting_warehouse_id
     JOIN Warehouses sw ON sw.warehouse_id = rr.source_warehouse_id
     ${where}
     ORDER BY rr.requested_at DESC, rr.request_id DESC`,
    params
  );
  return rows;
}

async function listStockTransfers({ warehouseId = null } = {}) {
  const pool = E2.getPool();
  const params = [];
  let where = '';
  if (warehouseId !== null && warehouseId !== undefined) {
    where = 'WHERE (st.source_warehouse_id = ? OR st.target_warehouse_id = ?)';
    params.push(Number(warehouseId), Number(warehouseId));
  }
  const [rows] = await pool.execute(
    `SELECT st.*, sw.name AS source_warehouse_name, tw.name AS target_warehouse_name,
            p.name AS product_name
     FROM Stock_Transfers st
     JOIN Warehouses sw ON sw.warehouse_id = st.source_warehouse_id
     JOIN Warehouses tw ON tw.warehouse_id = st.target_warehouse_id
     JOIN Products p ON p.product_id = st.product_id
     ${where}
     ORDER BY st.created_at DESC, st.transfer_id DESC`,
    params
  );
  return rows;
}

async function listReservations({ warehouseId = null } = {}) {
  const pool = E2.getPool();
  const params = [];
  let where = '';
  if (warehouseId !== null && warehouseId !== undefined) {
    where = 'WHERE r.warehouse_id = ?';
    params.push(Number(warehouseId));
  }
  const [rows] = await pool.execute(
    `SELECT r.*, oi.order_id, oi.product_id, p.name AS product_name, w.name AS warehouse_name
     FROM Reservations r
     JOIN Order_Items oi ON oi.order_item_id = r.order_item_id
     JOIN Products p ON p.product_id = oi.product_id
     JOIN Warehouses w ON w.warehouse_id = r.warehouse_id
     ${where}
     ORDER BY r.reserved_at DESC, r.reservation_id DESC`,
    params
  );
  return rows;
}

async function getDashboardSummary(warehouseId = null) {
  const pool = E2.getPool();
  const orderWhere = warehouseId ? 'WHERE warehouse_id = ?' : '';
  const invWhere = warehouseId ? 'WHERE i.warehouse_id = ?' : '';
  const params = warehouseId ? [Number(warehouseId)] : [];

  const [orderStats] = await pool.execute(
    `SELECT status, COUNT(*) AS count FROM Orders ${orderWhere} GROUP BY status`,
    params
  );
  const [stockStats] = await pool.execute(
    `SELECT COALESCE(SUM(i.total_stock), 0) AS total_stock,
            COALESCE(SUM(i.reserved_stock), 0) AS reserved_stock,
            COALESCE(SUM(i.quarantined_stock), 0) AS quarantined_stock,
            COALESCE(SUM(i.total_stock - i.reserved_stock - i.quarantined_stock), 0) AS available_stock,
            SUM(CASE WHEN (i.total_stock - i.reserved_stock - i.quarantined_stock) <= p.reorder_threshold THEN 1 ELSE 0 END) AS low_stock_skus
     FROM Inventory i
     JOIN Products p ON p.product_id = i.product_id
     ${invWhere}`,
    params
  );
  const [pendingRepl] = await pool.execute(
    `SELECT COUNT(*) AS count FROM Replenishment_Requests WHERE status = 'PENDING'`
  );

  return {
    ordersByStatus: orderStats,
    inventoryTotals: stockStats[0],
    pendingReplenishments: Number(pendingRepl[0].count || 0),
  };
}

module.exports = {
  listOrders,
  listReturns,
  listReplenishments,
  listStockTransfers,
  listReservations,
  getDashboardSummary,
};
