const { getPool } = require('./pool');
const { withTransaction } = require('./transactionManager');
const { createAuditRecord, getOrderDeliveredAudit } = require('./auditRepository');
const {
  lockInventoryRows,
  reserveStockAtomic,
  applyReturnDispositionAtomic,
  adjustStockAtomic,
  stockError,
} = require('./inventoryRepository');
const { expireOverduePendingOrders } = require('./orderRepository');

const RETURN_WINDOW_DAYS = 7;

/**
 * Creates a return request after validating order ownership, delivery status, and the 7-day window
 * based strictly on the ORDER_DELIVERED audit timestamp.
 *
 * Clarification #2: If no ORDER_DELIVERED audit timestamp exists, do NOT fall back to order_date
 * to auto-approve; instead record the return with status = 'NEEDS_VERIFICATION' for manual staff check.
 */
async function createReturnRequestTransaction({ orderItemId, quantity, customerId, dbName }) {
  return withTransaction(
    async (conn) => {
      const [rows] = await conn.execute(
        `SELECT oi.order_item_id, oi.order_id, oi.product_id, oi.quantity AS ordered_qty,
                o.customer_id, o.warehouse_id, o.status AS order_status
         FROM Order_Items oi
         JOIN Orders o ON o.order_id = oi.order_id
         WHERE oi.order_item_id = ?
         FOR UPDATE`,
        [Number(orderItemId)]
      );

      if (rows.length === 0) {
        const err = new Error(`Order item ${orderItemId} not found`);
        err.statusCode = 404;
        throw err;
      }

      const item = rows[0];
      if (Number(item.customer_id) !== Number(customerId)) {
        const err = new Error('Forbidden: cannot request return for another customer order');
        err.statusCode = 403;
        throw err;
      }
      if (item.order_status !== 'DELIVERED') {
        const err = new Error('Returns can only be requested for DELIVERED orders');
        err.statusCode = 400;
        throw err;
      }

      const [existingReturns] = await conn.execute(
        `SELECT COALESCE(SUM(quantity), 0) AS returned_qty
         FROM Returns
         WHERE order_item_id = ? AND status <> 'REJECTED'`,
        [Number(orderItemId)]
      );
      const alreadyReturned = Number(existingReturns[0].returned_qty || 0);
      const reqQty = Number(quantity);
      if (!Number.isInteger(reqQty) || reqQty <= 0 || alreadyReturned + reqQty > item.ordered_qty) {
        const err = new Error(
          `Invalid return quantity (${reqQty}); ordered=${item.ordered_qty}, alreadyReturned=${alreadyReturned}`
        );
        err.statusCode = 400;
        throw err;
      }

      const deliveryAudit = await getOrderDeliveredAudit(item.order_id, conn);
      let status = 'REQUESTED';
      let verificationFlag = false;

      if (!deliveryAudit) {
        status = 'NEEDS_VERIFICATION';
        verificationFlag = true;
      } else {
        const elapsedMs = Date.now() - deliveryAudit.deliveredAt.getTime();
        const maxMs = RETURN_WINDOW_DAYS * 24 * 60 * 60 * 1000;
        if (elapsedMs > maxMs) {
          const err = new Error('Return window expired: returns are only accepted within 7 days of delivery');
          err.statusCode = 400;
          err.code = 'RETURN_WINDOW_EXPIRED';
          throw err;
        }
      }

      const [retRes] = await conn.execute(
        `INSERT INTO Returns
         (order_item_id, warehouse_id, quantity, condition_status, disposition, status)
         VALUES (?, ?, ?, 'PENDING', 'PENDING', ?)`,
        [Number(orderItemId), item.warehouse_id, reqQty, status]
      );

      const auditId = await createAuditRecord(conn, {
        userId: Number(customerId),
        actionType: verificationFlag ? 'RETURN_FLAGGED_FOR_VERIFICATION' : 'RETURN_REQUESTED',
        entityType: 'RETURNS',
        entityId: retRes.insertId,
        details: {
          orderId: item.order_id,
          orderItemId: Number(orderItemId),
          warehouseId: item.warehouse_id,
          quantity: reqQty,
          deliveryAuditTimestampFound: Boolean(deliveryAudit),
        },
      });

      return {
        returnId: retRes.insertId,
        orderItemId: Number(orderItemId),
        warehouseId: item.warehouse_id,
        quantity: reqQty,
        status,
        needsVerification: verificationFlag,
        auditId,
      };
    },
    { dbName }
  );
}

/**
 * Staff inspection of a return:
 * - GOOD condition -> RESTOCK at original warehouse or REDIRECT to targetWarehouseId
 * - DAMAGED condition -> QUARANTINE at original warehouse (quarantined_stock incremented; never available)
 */
async function inspectReturnTransaction({
  returnId,
  conditionStatus,
  disposition,
  targetWarehouseId = null,
  actorUserId,
  expectedWarehouseId = null,
  dbName,
}) {
  return withTransaction(
    async (conn) => {
      const [rows] = await conn.execute(
        `SELECT r.*, oi.product_id, oi.order_id
         FROM Returns r
         JOIN Order_Items oi ON oi.order_item_id = r.order_item_id
         WHERE r.return_id = ?
         FOR UPDATE`,
        [Number(returnId)]
      );

      if (rows.length === 0) {
        const err = new Error(`Return ${returnId} not found`);
        err.statusCode = 404;
        throw err;
      }

      const ret = rows[0];
      if (expectedWarehouseId !== null && Number(ret.warehouse_id) !== Number(expectedWarehouseId)) {
        const err = new Error(`Forbidden: return ${returnId} belongs to warehouse ${ret.warehouse_id}`);
        err.statusCode = 403;
        throw err;
      }
      if (!['REQUESTED', 'NEEDS_VERIFICATION'].includes(ret.status)) {
        const err = new Error(`Return ${returnId} already processed with status ${ret.status}`);
        err.statusCode = 400;
        throw err;
      }

      if (conditionStatus === 'DAMAGED' && disposition !== 'QUARANTINE') {
        const err = new Error('Damaged returned products must use QUARANTINE disposition');
        err.statusCode = 400;
        throw err;
      }
      if (conditionStatus === 'GOOD' && !['RESTOCK', 'REDIRECT'].includes(disposition)) {
        const err = new Error('Good-condition returns must use RESTOCK or REDIRECT disposition');
        err.statusCode = 400;
        throw err;
      }

      const destinationWarehouseId =
        disposition === 'REDIRECT' && targetWarehouseId ? Number(targetWarehouseId) : Number(ret.warehouse_id);

      await lockInventoryRows(conn, destinationWarehouseId, [ret.product_id]);
      await applyReturnDispositionAtomic(conn, {
        warehouseId: destinationWarehouseId,
        productId: ret.product_id,
        quantity: ret.quantity,
        disposition,
      });

      const finalStatus = disposition === 'QUARANTINE' ? 'INSPECTED' : 'APPROVED';
      await conn.execute(
        `UPDATE Returns
         SET condition_status = ?, disposition = ?, inspection_date = NOW(), status = ?
         WHERE return_id = ?`,
        [conditionStatus, disposition, finalStatus, Number(returnId)]
      );

      let transferId = null;
      if (disposition === 'REDIRECT' && destinationWarehouseId !== Number(ret.warehouse_id)) {
        const [trRes] = await conn.execute(
          `INSERT INTO Stock_Transfers
           (source_warehouse_id, target_warehouse_id, product_id, quantity, status, completed_at)
           VALUES (?, ?, ?, ?, 'COMPLETED', NOW())`,
          [Number(ret.warehouse_id), destinationWarehouseId, ret.product_id, ret.quantity]
        );
        transferId = trRes.insertId;
      }

      const auditId = await createAuditRecord(conn, {
        userId: actorUserId,
        actionType: 'RETURN_INSPECTED',
        entityType: 'RETURNS',
        entityId: Number(returnId),
        details: {
          conditionStatus,
          disposition,
          originalWarehouseId: ret.warehouse_id,
          destinationWarehouseId,
          productId: ret.product_id,
          quantity: ret.quantity,
          transferId,
        },
      });

      return {
        returnId: Number(returnId),
        conditionStatus,
        disposition,
        destinationWarehouseId,
        status: finalStatus,
        transferId,
        auditId,
      };
    },
    { dbName }
  );
}

/**
 * Executes an atomic inter-warehouse stock transfer between two warehouses.
 */
async function executeStockTransferTransaction({ sourceWarehouseId, targetWarehouseId, productId, quantity, actorUserId, dbName }) {
  if (Number(sourceWarehouseId) === Number(targetWarehouseId)) {
    throw stockError('Source and target warehouses must differ', 'INVALID_TRANSFER_WAREHOUSE');
  }

  return withTransaction(
    async (conn) => {
      const whIds = [Number(sourceWarehouseId), Number(targetWarehouseId)].sort((a, b) => a - b);
      for (const wid of whIds) {
        await lockInventoryRows(conn, wid, [Number(productId)]);
      }

      await adjustStockAtomic(conn, {
        warehouseId: sourceWarehouseId,
        productId,
        totalDelta: -Number(quantity),
      });
      await adjustStockAtomic(conn, {
        warehouseId: targetWarehouseId,
        productId,
        totalDelta: Number(quantity),
      });

      const [trRes] = await conn.execute(
        `INSERT INTO Stock_Transfers
         (source_warehouse_id, target_warehouse_id, product_id, quantity, status, completed_at)
         VALUES (?, ?, ?, ?, 'COMPLETED', NOW())`,
        [Number(sourceWarehouseId), Number(targetWarehouseId), Number(productId), Number(quantity)]
      );

      const auditId = await createAuditRecord(conn, {
        userId: actorUserId,
        actionType: 'STOCK_TRANSFER_COMPLETED',
        entityType: 'STOCK_TRANSFERS',
        entityId: trRes.insertId,
        details: { sourceWarehouseId, targetWarehouseId, productId, quantity },
      });

      return {
        transferId: trRes.insertId,
        sourceWarehouseId: Number(sourceWarehouseId),
        targetWarehouseId: Number(targetWarehouseId),
        productId: Number(productId),
        quantity: Number(quantity),
        status: 'COMPLETED',
        auditId,
      };
    },
    { dbName }
  );
}

/**
 * Fulfills a pending replenishment request by transferring stock from source warehouse (Main)
 * to requesting sub-warehouse, reserving the order item, and confirming the order if all items are ready.
 * Runs DB-backed expiry check first so expired (>2h) requests can never be fulfilled.
 */
async function fulfillReplenishmentTransaction({ requestId, actorUserId, dbName }) {
  await expireOverduePendingOrders({ actorUserId: null, dbName });

  return withTransaction(
    async (conn) => {
      const [rows] = await conn.execute(
        `SELECT rr.*, oi.order_id, oi.product_id, oi.quantity AS ordered_qty, o.status AS order_status
         FROM Replenishment_Requests rr
         JOIN Order_Items oi ON oi.order_item_id = rr.order_item_id
         JOIN Orders o ON o.order_id = oi.order_id
         WHERE rr.request_id = ?
         FOR UPDATE`,
        [Number(requestId)]
      );

      if (rows.length === 0) {
        const err = new Error(`Replenishment request ${requestId} not found`);
        err.statusCode = 404;
        throw err;
      }

      const req = rows[0];
      if (req.status !== 'PENDING' || req.order_status !== 'PENDING_REPLENISHMENT') {
        const err = new Error(`Replenishment request ${requestId} cannot be fulfilled (status=${req.status}, orderStatus=${req.order_status})`);
        err.statusCode = 409;
        throw err;
      }

      const whIds = [Number(req.source_warehouse_id), Number(req.requesting_warehouse_id)].sort((a, b) => a - b);
      for (const wid of whIds) {
        await lockInventoryRows(conn, wid, [req.product_id]);
      }

      await adjustStockAtomic(conn, {
        warehouseId: req.source_warehouse_id,
        productId: req.product_id,
        totalDelta: -Number(req.quantity),
      });
      await adjustStockAtomic(conn, {
        warehouseId: req.requesting_warehouse_id,
        productId: req.product_id,
        totalDelta: Number(req.quantity),
      });

      await conn.execute(
        `INSERT INTO Stock_Transfers
         (source_warehouse_id, target_warehouse_id, product_id, quantity, status, completed_at)
         VALUES (?, ?, ?, ?, 'COMPLETED', NOW())`,
        [req.source_warehouse_id, req.requesting_warehouse_id, req.product_id, req.quantity]
      );

      await reserveStockAtomic(conn, {
        warehouseId: req.requesting_warehouse_id,
        productId: req.product_id,
        quantity: req.ordered_qty,
        enforceThreshold: false,
      });

      await conn.execute(
        `INSERT INTO Reservations (order_item_id, warehouse_id, quantity, status)
         VALUES (?, ?, ?, 'ACTIVE')`,
        [req.order_item_id, req.requesting_warehouse_id, req.ordered_qty]
      );

      await conn.execute(
        `UPDATE Replenishment_Requests SET status = 'FULFILLED', fulfilled_at = NOW() WHERE request_id = ?`,
        [Number(requestId)]
      );

      const [remainingPending] = await conn.execute(
        `SELECT COUNT(*) AS cnt
         FROM Replenishment_Requests rr
         JOIN Order_Items oi ON oi.order_item_id = rr.order_item_id
         WHERE oi.order_id = ? AND rr.status = 'PENDING'`,
        [req.order_id]
      );

      let newOrderStatus = req.order_status;
      if (Number(remainingPending[0].cnt) === 0) {
        await conn.execute(`UPDATE Orders SET status = 'CONFIRMED' WHERE order_id = ?`, [req.order_id]);
        newOrderStatus = 'CONFIRMED';
      }

      const auditId = await createAuditRecord(conn, {
        userId: actorUserId,
        actionType: 'REPLENISHMENT_FULFILLED',
        entityType: 'REPLENISHMENT_REQUESTS',
        entityId: Number(requestId),
        details: { orderId: req.order_id, newOrderStatus, quantity: req.quantity },
      });

      return {
        requestId: Number(requestId),
        orderId: req.order_id,
        newOrderStatus,
        status: 'FULFILLED',
        auditId,
      };
    },
    { dbName }
  );
}

/**
 * Simple parameterized CRUD helpers for Products, Warehouses, Users, and Roles.
 */
async function listProducts({ search = '', category = '', includeInactive = false } = {}, executor = getPool()) {
  const conditions = [];
  const params = [];
  if (!includeInactive) {
    conditions.push(`status = 'ACTIVE'`);
  }
  if (search) {
    conditions.push(`(name LIKE ? OR category LIKE ?)`);
    params.push(`%${search}%`, `%${search}%`);
  }
  if (category) {
    conditions.push(`category = ?`);
    params.push(category);
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows] = await executor.execute(
    `SELECT product_id, name, category, price, reorder_threshold, status
     FROM Products ${where} ORDER BY product_id ASC`,
    params
  );
  return rows;
}

async function getProductById(productId, executor = getPool()) {
  const [rows] = await executor.execute(
    `SELECT product_id, name, category, price, reorder_threshold, status FROM Products WHERE product_id = ?`,
    [Number(productId)]
  );
  return rows[0] || null;
}

async function createProduct({ name, category, price, reorderThreshold, status = 'ACTIVE' }, actorUserId = null, dbName) {
  return withTransaction(
    async (conn) => {
      const [res] = await conn.execute(
        `INSERT INTO Products (name, category, price, reorder_threshold, status) VALUES (?, ?, ?, ?, ?)`,
        [name, category, Number(price), Number(reorderThreshold), status]
      );
      const productId = res.insertId;
      // Ensure every existing warehouse has an initial zero-stock Inventory row for the new product
      await conn.execute(
        `INSERT INTO Inventory (warehouse_id, product_id, total_stock, reserved_stock, quarantined_stock)
         SELECT warehouse_id, ?, 0, 0, 0 FROM Warehouses`,
        [productId]
      );
      await createAuditRecord(conn, {
        userId: actorUserId,
        actionType: 'PRODUCT_CREATED',
        entityType: 'PRODUCTS',
        entityId: productId,
        details: { name, category, price, reorderThreshold },
      });
      return { product_id: productId, name, category, price: Number(price), reorder_threshold: Number(reorderThreshold), status };
    },
    { dbName }
  );
}

async function updateProduct(productId, fields, actorUserId = null, dbName) {
  return withTransaction(
    async (conn) => {
      const allowed = ['name', 'category', 'price', 'reorder_threshold', 'status'];
      const sets = [];
      const params = [];
      for (const key of allowed) {
        if (fields[key] !== undefined) {
          sets.push(`${key} = ?`);
          params.push(fields[key]);
        }
      }
      if (sets.length === 0) return getProductById(productId, conn);
      params.push(Number(productId));
      const [res] = await conn.execute(`UPDATE Products SET ${sets.join(', ')} WHERE product_id = ?`, params);
      if (res.affectedRows === 0) {
        const err = new Error(`Product ${productId} not found`);
        err.statusCode = 404;
        throw err;
      }
      await createAuditRecord(conn, {
        userId: actorUserId,
        actionType: 'PRODUCT_UPDATED',
        entityType: 'PRODUCTS',
        entityId: Number(productId),
        details: fields,
      });
      return getProductById(productId, conn);
    },
    { dbName }
  );
}

async function listWarehouses(executor = getPool()) {
  const [rows] = await executor.execute(
    `SELECT warehouse_id, name, type, latitude, longitude, address, status FROM Warehouses ORDER BY warehouse_id ASC`
  );
  return rows;
}

async function findUserByEmail(email, executor = getPool()) {
  const [rows] = await executor.execute(
    `SELECT u.user_id, u.role_id, r.role_name, u.name, u.email, u.password_hash, u.status, u.warehouse_id
     FROM Users u
     JOIN Roles r ON r.role_id = u.role_id
     WHERE u.email = ?`,
    [email]
  );
  return rows[0] || null;
}

async function findUserById(userId, executor = getPool()) {
  const [rows] = await executor.execute(
    `SELECT u.user_id, u.role_id, r.role_name, u.name, u.email, u.status, u.warehouse_id
     FROM Users u
     JOIN Roles r ON r.role_id = u.role_id
     WHERE u.user_id = ?`,
    [Number(userId)]
  );
  return rows[0] || null;
}

async function createUser({ roleId, name, email, passwordHash, warehouseId = null, status = 'ACTIVE' }, dbName) {
  return withTransaction(
    async (conn) => {
      const [res] = await conn.execute(
        `INSERT INTO Users (role_id, name, email, password_hash, status, warehouse_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [Number(roleId), name, email, passwordHash, status, warehouseId === null ? null : Number(warehouseId)]
      );
      const userId = res.insertId;
      await createAuditRecord(conn, {
        userId,
        actionType: 'USER_REGISTERED',
        entityType: 'USERS',
        entityId: userId,
        details: { roleId, email, warehouseId },
      });
      return findUserById(userId, conn);
    },
    { dbName }
  );
}

module.exports = {
  RETURN_WINDOW_DAYS,
  createReturnRequestTransaction,
  inspectReturnTransaction,
  executeStockTransferTransaction,
  fulfillReplenishmentTransaction,
  listProducts,
  getProductById,
  createProduct,
  updateProduct,
  listWarehouses,
  findUserByEmail,
  findUserById,
  createUser,
};
