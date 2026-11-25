const config = require('../../config/env');
const { getPool } = require('./pool');
const { withTransaction } = require('./transactionManager');
const { createAuditRecord } = require('./auditRepository');
const {
  lockInventoryRows,
  reserveStockAtomic,
  releaseReservedStockAtomic,
  commitFulfilledStockAtomic,
  stockError,
} = require('./inventoryRepository');

/**
 * Atomically creates a confirmed COD order, order items, reservations, inventory locks/updates,
 * and audit records inside a single InnoDB ACID transaction.
 *
 * @param {{
 *   customerId: number,
 *   warehouseId: number,
 *   deliveryAddress: string,
 *   items: Array<{ productId: number, quantity: number }>,
 *   allocationMeta?: object,
 *   dbName?: string,
 *   injectFailureBeforeCommit?: boolean
 * }} payload
 */
async function createAllocatedOrderTransaction(payload) {
  const {
    customerId,
    warehouseId,
    deliveryAddress,
    items,
    allocationMeta = null,
    dbName,
    injectFailureBeforeCommit = false,
  } = payload;

  if (!Array.isArray(items) || items.length === 0) {
    throw stockError('Order must contain at least one item', 'EMPTY_ORDER_ITEMS');
  }

  const { result, transactionStatus, durationMs } = await withTransaction(
    async (conn) => {
      const productIds = items.map((item) => Number(item.productId));
      const lockedRows = await lockInventoryRows(conn, warehouseId, productIds);
      const byProduct = new Map(lockedRows.map((row) => [row.product_id, row]));

      const beforeSnapshots = [];
      for (const item of items) {
        const pid = Number(item.productId);
        const qty = Number(item.quantity);
        const row = byProduct.get(pid);
        if (!row) {
          throw stockError(`Product ${pid} not found in warehouse ${warehouseId} inventory`, 'INVENTORY_NOT_FOUND');
        }
        if (row.product_status !== 'ACTIVE') {
          throw stockError(`Product ${pid} is inactive`, 'PRODUCT_INACTIVE');
        }
        if (!Number.isInteger(qty) || qty <= 0) {
          throw stockError(`Invalid quantity for product ${pid}`, 'INVALID_QUANTITY');
        }
        const remainingAfter = row.available_stock - qty;
        if (remainingAfter <= row.reorder_threshold) {
          throw stockError(
            `Warehouse ${warehouseId} cannot fulfill product ${pid}: remaining available (${remainingAfter}) must stay strictly above reorder threshold (${row.reorder_threshold})`,
            'INSUFFICIENT_ELIGIBLE_STOCK',
            { warehouseId, productId: pid, available: row.available_stock, requested: qty, reorderThreshold: row.reorder_threshold }
          );
        }
        beforeSnapshots.push({
          productId: pid,
          totalStock: row.total_stock,
          reservedStock: row.reserved_stock,
          quarantinedStock: row.quarantined_stock,
          availableStock: row.available_stock,
          unitPrice: row.price,
        });
      }

      const [orderRes] = await conn.execute(
        `INSERT INTO Orders (customer_id, warehouse_id, status, payment_method, payment_status, delivery_address)
         VALUES (?, ?, 'CONFIRMED', 'COD', 'PENDING', ?)`,
        [Number(customerId), Number(warehouseId), deliveryAddress]
      );
      const orderId = orderRes.insertId;

      const createdItems = [];
      const reservations = [];
      for (const item of items) {
        const pid = Number(item.productId);
        const qty = Number(item.quantity);
        const row = byProduct.get(pid);

        const [itemRes] = await conn.execute(
          `INSERT INTO Order_Items (order_id, product_id, quantity, unit_price)
           VALUES (?, ?, ?, ?)`,
          [orderId, pid, qty, row.price]
        );
        const orderItemId = itemRes.insertId;

        await reserveStockAtomic(conn, {
          warehouseId,
          productId: pid,
          quantity: qty,
          enforceThreshold: true,
        });

        const [resvRes] = await conn.execute(
          `INSERT INTO Reservations (order_item_id, warehouse_id, quantity, status)
           VALUES (?, ?, ?, 'ACTIVE')`,
          [orderItemId, Number(warehouseId), qty]
        );

        createdItems.push({ orderItemId, productId: pid, quantity: qty, unitPrice: row.price });
        reservations.push({ reservationId: resvRes.insertId, orderItemId, warehouseId: Number(warehouseId), quantity: qty, status: 'ACTIVE' });
      }

      if (injectFailureBeforeCommit) {
        throw new Error('INJECTED_TRANSACTION_FAILURE_FOR_ROLLBACK_TEST');
      }

      const afterRows = await lockInventoryRows(conn, warehouseId, productIds);
      const afterSnapshots = afterRows.map((row) => ({
        productId: row.product_id,
        totalStock: row.total_stock,
        reservedStock: row.reserved_stock,
        quarantinedStock: row.quarantined_stock,
        availableStock: row.available_stock,
      }));

      const orderAuditId = await createAuditRecord(conn, {
        userId: Number(customerId),
        actionType: 'ORDER_CREATED',
        entityType: 'ORDERS',
        entityId: orderId,
        details: {
          warehouseId: Number(warehouseId),
          paymentMethod: 'COD',
          allocationMeta,
          items: createdItems,
        },
      });

      const reservationAuditIds = [];
      for (const r of reservations) {
        const auditId = await createAuditRecord(conn, {
          userId: Number(customerId),
          actionType: 'RESERVATION_CREATED',
          entityType: 'RESERVATIONS',
          entityId: r.reservationId,
          details: { orderId, warehouseId: Number(warehouseId), quantity: r.quantity },
        });
        reservationAuditIds.push(auditId);
      }

      return {
        orderId,
        warehouseId: Number(warehouseId),
        status: 'CONFIRMED',
        paymentMethod: 'COD',
        paymentStatus: 'PENDING',
        items: createdItems,
        reservations,
        stockBefore: beforeSnapshots,
        stockAfter: afterSnapshots,
        auditIds: [orderAuditId, ...reservationAuditIds],
      };
    },
    { dbName }
  );

  return {
    ...result,
    transactionStatus,
    transactionDurationMs: durationMs,
  };
}

/**
 * Creates a PENDING_REPLENISHMENT order + Replenishment_Requests with a 2-hour DB deadline.
 * Critically, this NEVER holds inventory locks or open transactions while waiting for replenishment.
 *
 * @param {{
 *   customerId: number,
 *   requestingWarehouseId: number,
 *   sourceWarehouseId?: number,
 *   deliveryAddress: string,
 *   items: Array<{ productId: number, quantity: number, shortfallQuantity?: number }>,
 *   expiryMinutes?: number,
 *   allocationMeta?: object,
 *   dbName?: string
 * }} payload
 */
async function createPendingReplenishmentOrderTransaction(payload) {
  const {
    customerId,
    requestingWarehouseId,
    sourceWarehouseId = 1,
    deliveryAddress,
    items,
    expiryMinutes = config.replenishment.expiryMinutes,
    allocationMeta = null,
    dbName,
  } = payload;

  const { result, transactionStatus, durationMs } = await withTransaction(
    async (conn) => {
      const productIds = items.map((i) => Number(i.productId));
      const placeholders = productIds.map(() => '?').join(', ');
      const [products] = await conn.execute(
        `SELECT product_id, price, status FROM Products WHERE product_id IN (${placeholders})`,
        productIds
      );
      const productMap = new Map(products.map((p) => [p.product_id, p]));

      const [orderRes] = await conn.execute(
        `INSERT INTO Orders (customer_id, warehouse_id, status, payment_method, payment_status, delivery_address)
         VALUES (?, ?, 'PENDING_REPLENISHMENT', 'COD', 'PENDING', ?)`,
        [Number(customerId), Number(requestingWarehouseId), deliveryAddress]
      );
      const orderId = orderRes.insertId;

      const createdItems = [];
      const replenishmentRequests = [];

      for (const item of items) {
        const pid = Number(item.productId);
        const qty = Number(item.quantity);
        const product = productMap.get(pid);
        if (!product || product.status !== 'ACTIVE') {
          throw stockError(`Product ${pid} is unavailable`, 'PRODUCT_INACTIVE');
        }

        const [itemRes] = await conn.execute(
          `INSERT INTO Order_Items (order_id, product_id, quantity, unit_price)
           VALUES (?, ?, ?, ?)`,
          [orderId, pid, qty, product.price]
        );
        const orderItemId = itemRes.insertId;
        createdItems.push({ orderItemId, productId: pid, quantity: qty, unitPrice: product.price });

        const reqQty = Number(item.shortfallQuantity || qty);
        const [repRes] = await conn.execute(
          `INSERT INTO Replenishment_Requests
           (order_item_id, requesting_warehouse_id, source_warehouse_id, quantity, status, deadline_at)
           VALUES (?, ?, ?, ?, 'PENDING', DATE_ADD(NOW(), INTERVAL ? MINUTE))`,
          [orderItemId, Number(requestingWarehouseId), Number(sourceWarehouseId), reqQty, Number(expiryMinutes)]
        );
        replenishmentRequests.push({
          requestId: repRes.insertId,
          orderItemId,
          requestingWarehouseId: Number(requestingWarehouseId),
          sourceWarehouseId: Number(sourceWarehouseId),
          quantity: reqQty,
          status: 'PENDING',
        });
      }

      const auditId = await createAuditRecord(conn, {
        userId: Number(customerId),
        actionType: 'ORDER_PENDING_REPLENISHMENT',
        entityType: 'ORDERS',
        entityId: orderId,
        details: {
          requestingWarehouseId: Number(requestingWarehouseId),
          sourceWarehouseId: Number(sourceWarehouseId),
          expiryMinutes,
          allocationMeta,
          replenishmentRequests,
        },
      });

      return {
        orderId,
        warehouseId: Number(requestingWarehouseId),
        status: 'PENDING_REPLENISHMENT',
        items: createdItems,
        replenishmentRequests,
        auditIds: [auditId],
      };
    },
    { dbName }
  );

  return {
    ...result,
    transactionStatus,
    transactionDurationMs: durationMs,
  };
}

/**
 * Updates order status inside an ACID transaction.
 * When transitioning to DELIVERED:
 * - Commits reserved stock (decrements total_stock & reserved_stock)
 * - Marks active reservations FULFILLED
 * - Sets COD payment_status to PAID
 * - ALWAYS creates an ORDER_DELIVERED audit record (used for the 7-day return window)
 */
async function updateOrderStatusTransaction({ orderId, newStatus, actorUserId, expectedWarehouseId = null, dbName }) {
  return withTransaction(
    async (conn) => {
      const [orders] = await conn.execute(
        `SELECT order_id, customer_id, warehouse_id, status, payment_status
         FROM Orders WHERE order_id = ? FOR UPDATE`,
        [Number(orderId)]
      );
      if (orders.length === 0) {
        const err = new Error(`Order ${orderId} not found`);
        err.statusCode = 404;
        throw err;
      }

      const order = orders[0];
      if (expectedWarehouseId !== null && Number(order.warehouse_id) !== Number(expectedWarehouseId)) {
        const err = new Error(`Forbidden: order ${orderId} does not belong to warehouse ${expectedWarehouseId}`);
        err.statusCode = 403;
        throw err;
      }

      const allowedTransitions = {
        PENDING_REPLENISHMENT: ['CONFIRMED', 'CANCELLED'],
        CONFIRMED: ['PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'],
        PROCESSING: ['SHIPPED', 'DELIVERED', 'CANCELLED'],
        SHIPPED: ['DELIVERED'],
        DELIVERED: [],
        CANCELLED: [],
      };

      const validNext = allowedTransitions[order.status] || [];
      if (!validNext.includes(newStatus)) {
        const err = new Error(`Invalid order status transition: ${order.status} -> ${newStatus}`);
        err.statusCode = 400;
        throw err;
      }

      let paymentStatus = order.payment_status;
      if (newStatus === 'DELIVERED') {
        paymentStatus = 'PAID';
        const [items] = await conn.execute(
          `SELECT oi.order_item_id, oi.product_id, oi.quantity, r.reservation_id, r.warehouse_id
           FROM Order_Items oi
           JOIN Reservations r ON r.order_item_id = oi.order_item_id AND r.status = 'ACTIVE'
           WHERE oi.order_id = ?
           ORDER BY oi.product_id ASC
           FOR UPDATE`,
          [Number(orderId)]
        );

        if (items.length > 0) {
          await lockInventoryRows(conn, order.warehouse_id, items.map((i) => i.product_id));
          for (const item of items) {
            await commitFulfilledStockAtomic(conn, {
              warehouseId: item.warehouse_id,
              productId: item.product_id,
              quantity: item.quantity,
            });
            await conn.execute(`UPDATE Reservations SET status = 'FULFILLED' WHERE reservation_id = ?`, [item.reservation_id]);
          }
        }
      } else if (newStatus === 'CANCELLED') {
        const [items] = await conn.execute(
          `SELECT oi.order_item_id, oi.product_id, oi.quantity, r.reservation_id, r.warehouse_id
           FROM Order_Items oi
           JOIN Reservations r ON r.order_item_id = oi.order_item_id AND r.status = 'ACTIVE'
           WHERE oi.order_id = ?
           ORDER BY oi.product_id ASC
           FOR UPDATE`,
          [Number(orderId)]
        );
        if (items.length > 0) {
          await lockInventoryRows(conn, order.warehouse_id, items.map((i) => i.product_id));
          for (const item of items) {
            await releaseReservedStockAtomic(conn, {
              warehouseId: item.warehouse_id,
              productId: item.product_id,
              quantity: item.quantity,
            });
            await conn.execute(`UPDATE Reservations SET status = 'RELEASED' WHERE reservation_id = ?`, [item.reservation_id]);
          }
        }
      }

      await conn.execute(`UPDATE Orders SET status = ?, payment_status = ? WHERE order_id = ?`, [
        newStatus,
        paymentStatus,
        Number(orderId),
      ]);

      const actionType = newStatus === 'DELIVERED' ? 'ORDER_DELIVERED' : `ORDER_${newStatus}`;
      const auditId = await createAuditRecord(conn, {
        userId: actorUserId,
        actionType,
        entityType: 'ORDERS',
        entityId: Number(orderId),
        details: { previousStatus: order.status, newStatus, paymentStatus },
      });

      return {
        orderId: Number(orderId),
        previousStatus: order.status,
        status: newStatus,
        paymentStatus,
        auditId,
      };
    },
    { dbName }
  );
}

/**
 * Reliable database-backed expiry processor for pending replenishment orders older than deadline_at (2 hours).
 * Safe to invoke periodically AND on-demand before fulfilling replenishment requests.
 *
 * @param {{ actorUserId?: number|null, dbName?: string }} [options]
 */
async function expireOverduePendingOrders({ actorUserId = null, dbName } = {}) {
  return withTransaction(
    async (conn) => {
      const [overdue] = await conn.execute(
        `SELECT rr.request_id, rr.order_item_id, oi.order_id, rr.deadline_at
         FROM Replenishment_Requests rr
         JOIN Order_Items oi ON oi.order_item_id = rr.order_item_id
         JOIN Orders o ON o.order_id = oi.order_id
         WHERE rr.status = 'PENDING'
           AND rr.deadline_at <= NOW()
           AND o.status = 'PENDING_REPLENISHMENT'
         FOR UPDATE`
      );

      if (overdue.length === 0) {
        return { expiredRequests: 0, cancelledOrders: [] };
      }

      const orderIds = [...new Set(overdue.map((r) => r.order_id))];
      const reqIds = overdue.map((r) => r.request_id);

      const reqPlaceholders = reqIds.map(() => '?').join(', ');
      await conn.execute(
        `UPDATE Replenishment_Requests SET status = 'EXPIRED' WHERE request_id IN (${reqPlaceholders})`,
        reqIds
      );

      const cancelledOrders = [];
      for (const oid of orderIds) {
        const [upd] = await conn.execute(
          `UPDATE Orders SET status = 'CANCELLED' WHERE order_id = ? AND status = 'PENDING_REPLENISHMENT'`,
          [oid]
        );
        if (upd.affectedRows === 1) {
          await createAuditRecord(conn, {
            userId: actorUserId,
            actionType: 'ORDER_CANCELLED_REPLENISHMENT_TIMEOUT',
            entityType: 'ORDERS',
            entityId: oid,
            details: { reason: 'Replenishment deadline exceeded (2 hours)' },
          });
          cancelledOrders.push(oid);
        }
      }

      return {
        expiredRequests: reqIds.length,
        cancelledOrders,
      };
    },
    { dbName }
  );
}

/**
 * Retrieves full order details including items and derived line_total.
 * @param {number} orderId
 * @param {import('mysql2/promise').PoolConnection|import('mysql2/promise').Pool} [executor]
 */
async function getOrderById(orderId, executor = getPool()) {
  const [orders] = await executor.execute(
    `SELECT o.*, u.name AS customer_name, u.email AS customer_email, w.name AS warehouse_name
     FROM Orders o
     JOIN Users u ON u.user_id = o.customer_id
     LEFT JOIN Warehouses w ON w.warehouse_id = o.warehouse_id
     WHERE o.order_id = ?`,
    [Number(orderId)]
  );
  if (orders.length === 0) return null;

  const [items] = await executor.execute(
    `SELECT oi.order_item_id, oi.order_id, oi.product_id, p.name AS product_name, p.category,
            oi.quantity, oi.unit_price, (oi.quantity * oi.unit_price) AS line_total
     FROM Order_Items oi
     JOIN Products p ON p.product_id = oi.product_id
     WHERE oi.order_id = ?
     ORDER BY oi.order_item_id ASC`,
    [Number(orderId)]
  );

  const [reservations] = await executor.execute(
    `SELECT r.*
     FROM Reservations r
     JOIN Order_Items oi ON oi.order_item_id = r.order_item_id
     WHERE oi.order_id = ?`,
    [Number(orderId)]
  );

  const [replenishments] = await executor.execute(
    `SELECT rr.*
     FROM Replenishment_Requests rr
     JOIN Order_Items oi ON oi.order_item_id = rr.order_item_id
     WHERE oi.order_id = ?`,
    [Number(orderId)]
  );

  const orderTotal = items.reduce((sum, item) => sum + Number(item.line_total), 0);

  return {
    ...orders[0],
    order_total: Number(orderTotal.toFixed(2)),
    items,
    reservations,
    replenishments,
  };
}

module.exports = {
  createAllocatedOrderTransaction,
  createPendingReplenishmentOrderTransaction,
  updateOrderStatusTransaction,
  expireOverduePendingOrders,
  getOrderById,
};
