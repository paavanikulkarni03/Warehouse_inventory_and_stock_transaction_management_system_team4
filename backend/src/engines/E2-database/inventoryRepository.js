const { getPool } = require('./pool');

/**
 * Creates a structured stock constraint error for rollback & conflict detection.
 */
function stockError(message, code = 'INSUFFICIENT_ELIGIBLE_STOCK', details = {}) {
  const err = new Error(message);
  err.code = code;
  err.statusCode = 409;
  err.details = details;
  return err;
}

/**
 * Lists inventory rows for a specific warehouse (or all warehouses) with derived available_stock.
 * @param {number|null} [warehouseId]
 * @param {import('mysql2/promise').PoolConnection|import('mysql2/promise').Pool} [executor]
 */
async function listInventory(warehouseId = null, executor = getPool()) {
  const params = [];
  let whereClause = '';
  if (warehouseId !== null && warehouseId !== undefined) {
    whereClause = 'WHERE i.warehouse_id = ?';
    params.push(Number(warehouseId));
  }

  const [rows] = await executor.execute(
    `SELECT i.inventory_id, i.warehouse_id, w.name AS warehouse_name, w.type AS warehouse_type,
            i.product_id, p.name AS product_name, p.category, p.price, p.reorder_threshold, p.status AS product_status,
            i.total_stock, i.reserved_stock, i.quarantined_stock,
            (i.total_stock - i.reserved_stock - i.quarantined_stock) AS available_stock,
            i.last_updated
     FROM Inventory i
     JOIN Warehouses w ON w.warehouse_id = i.warehouse_id
     JOIN Products p ON p.product_id = i.product_id
     ${whereClause}
     ORDER BY i.warehouse_id ASC, i.product_id ASC`,
    params
  );
  return rows;
}

/**
 * Returns active sub-warehouses and their current product inventory for E1 candidate evaluation.
 * @param {import('mysql2/promise').PoolConnection|import('mysql2/promise').Pool} [executor]
 */
async function getSubWarehouseInventorySnapshot(executor = getPool()) {
  const [warehouses] = await executor.execute(
    `SELECT warehouse_id, name, type, latitude, longitude, address, status
     FROM Warehouses
     WHERE type = 'SUB' AND status = 'ACTIVE'
     ORDER BY warehouse_id ASC`
  );

  const [inventoryRows] = await executor.execute(
    `SELECT i.warehouse_id, i.product_id, i.total_stock, i.reserved_stock, i.quarantined_stock,
            (i.total_stock - i.reserved_stock - i.quarantined_stock) AS available_stock,
            p.name AS product_name, p.price, p.reorder_threshold, p.status AS product_status
     FROM Inventory i
     JOIN Warehouses w ON w.warehouse_id = i.warehouse_id
     JOIN Products p ON p.product_id = i.product_id
     WHERE w.type = 'SUB' AND w.status = 'ACTIVE'
     ORDER BY i.warehouse_id ASC, i.product_id ASC`
  );

  return { warehouses, inventoryRows };
}

/**
 * Acquires InnoDB row-level FOR UPDATE locks on Inventory rows in deterministic product_id order
 * to prevent deadlocks across concurrent multi-item transactions.
 *
 * @param {import('mysql2/promise').PoolConnection} conn
 * @param {number} warehouseId
 * @param {number[]} productIds
 */
async function lockInventoryRows(conn, warehouseId, productIds) {
  const sortedIds = [...new Set(productIds.map(Number))].sort((a, b) => a - b);
  if (sortedIds.length === 0) return [];

  const placeholders = sortedIds.map(() => '?').join(', ');
  const [rows] = await conn.execute(
    `SELECT i.inventory_id, i.warehouse_id, i.product_id,
            i.total_stock, i.reserved_stock, i.quarantined_stock,
            (i.total_stock - i.reserved_stock - i.quarantined_stock) AS available_stock,
            p.name AS product_name, p.price, p.reorder_threshold, p.status AS product_status
     FROM Inventory i
     JOIN Products p ON p.product_id = i.product_id
     WHERE i.warehouse_id = ? AND i.product_id IN (${placeholders})
     ORDER BY i.product_id ASC
     FOR UPDATE`,
    [Number(warehouseId), ...sortedIds]
  );
  return rows;
}

/**
 * Atomically reserves stock inside an active InnoDB transaction using a conditional UPDATE.
 * Enforces: available_stock - quantity > reorder_threshold (strictly greater) when enforceThreshold is true.
 *
 * @param {import('mysql2/promise').PoolConnection} conn
 * @param {{ warehouseId: number, productId: number, quantity: number, enforceThreshold?: boolean }} params
 */
async function reserveStockAtomic(conn, { warehouseId, productId, quantity, enforceThreshold = true }) {
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty <= 0) {
    throw stockError(`Invalid reservation quantity: ${quantity}`, 'INVALID_QUANTITY');
  }

  const thresholdClause = enforceThreshold
    ? 'AND (i.total_stock - i.reserved_stock - i.quarantined_stock - ?) > p.reorder_threshold'
    : 'AND (i.total_stock - i.reserved_stock - i.quarantined_stock - ?) >= 0';

  const [result] = await conn.execute(
    `UPDATE Inventory i
     JOIN Products p ON p.product_id = i.product_id
     SET i.reserved_stock = i.reserved_stock + ?
     WHERE i.warehouse_id = ?
       AND i.product_id = ?
       AND p.status = 'ACTIVE'
       ${thresholdClause}`,
    [qty, Number(warehouseId), Number(productId), qty]
  );

  if (result.affectedRows !== 1) {
    throw stockError(
      `Cannot reserve ${qty} units of product ${productId} at warehouse ${warehouseId}: threshold or stock check failed`,
      'INSUFFICIENT_ELIGIBLE_STOCK',
      { warehouseId, productId, quantity: qty, enforceThreshold }
    );
  }
}

/**
 * Releases reserved stock (e.g., on order cancellation).
 * @param {import('mysql2/promise').PoolConnection} conn
 * @param {{ warehouseId: number, productId: number, quantity: number }} params
 */
async function releaseReservedStockAtomic(conn, { warehouseId, productId, quantity }) {
  const qty = Number(quantity);
  const [result] = await conn.execute(
    `UPDATE Inventory
     SET reserved_stock = reserved_stock - ?
     WHERE warehouse_id = ? AND product_id = ? AND reserved_stock >= ?`,
    [qty, Number(warehouseId), Number(productId), qty]
  );
  if (result.affectedRows !== 1) {
    throw stockError(
      `Cannot release ${qty} reserved units for product ${productId} at warehouse ${warehouseId}`,
      'RESERVATION_RELEASE_FAILED'
    );
  }
}

/**
 * Commits reserved stock on delivery: decrements both total_stock and reserved_stock.
 * @param {import('mysql2/promise').PoolConnection} conn
 * @param {{ warehouseId: number, productId: number, quantity: number }} params
 */
async function commitFulfilledStockAtomic(conn, { warehouseId, productId, quantity }) {
  const qty = Number(quantity);
  const [result] = await conn.execute(
    `UPDATE Inventory
     SET total_stock = total_stock - ?,
         reserved_stock = reserved_stock - ?
     WHERE warehouse_id = ?
       AND product_id = ?
       AND reserved_stock >= ?
       AND total_stock >= ?
       AND (total_stock - ?) >= (reserved_stock - ? + quarantined_stock)`,
    [qty, qty, Number(warehouseId), Number(productId), qty, qty, qty, qty]
  );
  if (result.affectedRows !== 1) {
    throw stockError(
      `Cannot fulfill ${qty} reserved units for product ${productId} at warehouse ${warehouseId}`,
      'STOCK_FULFILLMENT_FAILED'
    );
  }
}

/**
 * Applies physical return inspection disposition to inventory.
 * - RESTOCK / REDIRECT: adds to total_stock (increases available_stock)
 * - QUARANTINE: adds to both total_stock and quarantined_stock (never available_stock)
 *
 * @param {import('mysql2/promise').PoolConnection} conn
 * @param {{ warehouseId: number, productId: number, quantity: number, disposition: 'RESTOCK'|'REDIRECT'|'QUARANTINE' }} params
 */
async function applyReturnDispositionAtomic(conn, { warehouseId, productId, quantity, disposition }) {
  const qty = Number(quantity);
  if (disposition === 'QUARANTINE') {
    const [res] = await conn.execute(
      `UPDATE Inventory
       SET total_stock = total_stock + ?,
           quarantined_stock = quarantined_stock + ?
       WHERE warehouse_id = ? AND product_id = ?`,
      [qty, qty, Number(warehouseId), Number(productId)]
    );
    if (res.affectedRows !== 1) {
      throw stockError(`Inventory row missing for quarantine at warehouse ${warehouseId}, product ${productId}`, 'INVENTORY_NOT_FOUND');
    }
    return;
  }

  if (disposition === 'RESTOCK' || disposition === 'REDIRECT') {
    const [res] = await conn.execute(
      `UPDATE Inventory
       SET total_stock = total_stock + ?
       WHERE warehouse_id = ? AND product_id = ?`,
      [qty, Number(warehouseId), Number(productId)]
    );
    if (res.affectedRows !== 1) {
      throw stockError(`Inventory row missing for ${disposition} at warehouse ${warehouseId}, product ${productId}`, 'INVENTORY_NOT_FOUND');
    }
    return;
  }

  throw stockError(`Unsupported return disposition: ${disposition}`, 'INVALID_DISPOSITION');
}

/**
 * Adjusts total_stock (and optionally quarantined_stock) safely via conditional SQL update.
 * @param {import('mysql2/promise').PoolConnection} conn
 * @param {{ warehouseId: number, productId: number, totalDelta?: number, quarantinedDelta?: number }} params
 */
async function adjustStockAtomic(conn, { warehouseId, productId, totalDelta = 0, quarantinedDelta = 0 }) {
  const tDelta = Number(totalDelta);
  const qDelta = Number(quarantinedDelta);
  const [res] = await conn.execute(
    `UPDATE Inventory
     SET total_stock = total_stock + ?,
         quarantined_stock = quarantined_stock + ?
     WHERE warehouse_id = ?
       AND product_id = ?
       AND (total_stock + ?) >= 0
       AND (quarantined_stock + ?) >= 0
       AND (reserved_stock + quarantined_stock + ?) <= (total_stock + ?)`,
    [tDelta, qDelta, Number(warehouseId), Number(productId), tDelta, qDelta, qDelta, tDelta]
  );
  if (res.affectedRows !== 1) {
    throw stockError(
      `Stock adjustment violates non-negative or reservation constraints at warehouse ${warehouseId}, product ${productId}`,
      'INVALID_STOCK_ADJUSTMENT'
    );
  }
}

module.exports = {
  stockError,
  listInventory,
  getSubWarehouseInventorySnapshot,
  lockInventoryRows,
  reserveStockAtomic,
  releaseReservedStockAtomic,
  commitFulfilledStockAtomic,
  applyReturnDispositionAtomic,
  adjustStockAtomic,
};
