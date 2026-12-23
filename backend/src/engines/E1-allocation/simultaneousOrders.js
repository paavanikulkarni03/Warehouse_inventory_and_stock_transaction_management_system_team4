const { PriorityQueue } = require('./priorityQueue');

function timestampToMicroseconds(value) {
  if (value instanceof Date) return BigInt(value.getTime()) * 1000n;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return BigInt(Math.trunc(value)) * 1000n;
  }
  if (typeof value !== 'string') {
    throw new TypeError('Order timestamp must be a Date, number, or ISO string.');
  }

  const match = value.trim().match(
    /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}:?\d{2})?$/
  );
  if (!match) {
    throw new TypeError(`Invalid order timestamp: ${value}`);
  }

  const milliseconds = Date.parse(`${match[1]}${match[3] || 'Z'}`);
  if (!Number.isFinite(milliseconds)) {
    throw new TypeError(`Invalid order timestamp: ${value}`);
  }
  const fraction = (match[2] || '').padEnd(6, '0');
  return BigInt(milliseconds) * 1000n + BigInt(fraction);
}

function compareOrders(a, b) {
  const timestampA =
    a.timestampValue !== undefined
      ? a.timestampValue
      : timestampToMicroseconds(a.timestamp);
  const timestampB =
    b.timestampValue !== undefined
      ? b.timestampValue
      : timestampToMicroseconds(b.timestamp);
  const timestampComparison =
    timestampA < timestampB ? -1 : timestampA > timestampB ? 1 : 0;
  if (timestampComparison !== 0) return timestampComparison;

  const quantityComparison = Number(a.quantity) - Number(b.quantity);
  if (quantityComparison !== 0) return quantityComparison;

  const orderIdA = BigInt(a.orderId);
  const orderIdB = BigInt(b.orderId);
  return orderIdA < orderIdB ? -1 : orderIdA > orderIdB ? 1 : 0;
}

function processSimultaneousOrders({ availableStock, orders }) {
  const stock = Number(availableStock);
  if (!Number.isInteger(stock) || stock < 0) {
    throw new TypeError('availableStock must be a non-negative integer.');
  }
  if (!Array.isArray(orders)) {
    throw new TypeError('orders must be an array.');
  }

  const normalized = orders.map((order) => {
    const quantity = Number(order.quantity);
    const orderId = BigInt(order.orderId);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new TypeError(`Invalid quantity for order ${order.orderId}.`);
    }
    timestampToMicroseconds(order.timestamp);
    return {
      ...order,
      orderId: order.orderId,
      quantity,
      timestampValue: timestampToMicroseconds(order.timestamp),
    };
  });

  const totalRequested = normalized.reduce((sum, order) => sum + order.quantity, 0);
  const queue = new PriorityQueue(compareOrders);
  normalized.forEach((order) => queue.enqueue(order));

  let remainingStock = stock;
  const allocations = [];
  const pending = [];

  while (queue.size > 0) {
    const order = queue.dequeue();
    if (order.quantity <= remainingStock) {
      remainingStock -= order.quantity;
      allocations.push({
        orderId: order.orderId,
        requestedQuantity: order.quantity,
        allocatedQuantity: order.quantity,
        status: 'ALLOCATED',
      });
    } else {
      pending.push({
        orderId: order.orderId,
        requestedQuantity: order.quantity,
        allocatedQuantity: 0,
        status: 'PENDING',
      });
    }
  }

  return {
    status: totalRequested <= stock ? 'ALL_FULFILLED' : pending.length === 0 ? 'ALLOCATED' : 'PARTIAL',
    availableStock: stock,
    totalRequested,
    remainingStock,
    allocations,
    pending,
  };
}

async function processSimultaneousOrdersFromDatabase({
  batchId,
  productId,
  warehouseId,
  orders,
  dbName,
}) {
  if (batchId === undefined || batchId === null || String(batchId).trim() === '') {
    throw new TypeError('batchId is required to define a simultaneous order batch.');
  }
  if (!Number.isInteger(Number(productId)) || !Number.isInteger(Number(warehouseId))) {
    throw new TypeError('productId and warehouseId must be integers.');
  }

  const { withTransaction } = require('../E2-database/transactionManager');
  const transaction = await withTransaction(
    async (conn) => {
      const lockKey = `e1-simultaneous:${String(batchId)}`;
      const [lockRows] = await conn.execute(
        'SELECT GET_LOCK(?, 10) AS acquired',
        [lockKey]
      );
      if (Number(lockRows[0]?.acquired) !== 1) {
        throw new Error(`Could not acquire simultaneous batch lock: ${batchId}`);
      }

      try {
        const [inventoryRows] = await conn.execute(
          `SELECT inventory_id, warehouse_id, product_id, total_stock,
                  reserved_stock, quarantined_stock,
                  (total_stock - reserved_stock - quarantined_stock) AS available_stock
           FROM Inventory
           WHERE warehouse_id = ? AND product_id = ?
           FOR UPDATE`,
          [Number(warehouseId), Number(productId)]
        );
        if (inventoryRows.length !== 1) {
          throw new Error(
            `Inventory row not found for warehouse ${warehouseId}, product ${productId}.`
          );
        }

        const inventory = inventoryRows[0];
        const availableStock =
          Number(inventory.total_stock) -
          Number(inventory.reserved_stock) -
          Number(inventory.quarantined_stock);
        const result = processSimultaneousOrders({ availableStock, orders });
        const totalAllocated = result.allocations.reduce(
          (sum, allocation) => sum + allocation.allocatedQuantity,
          0
        );

        if (totalAllocated > 0) {
          const [updateResult] = await conn.execute(
            `UPDATE Inventory
             SET reserved_stock = reserved_stock + ?
             WHERE inventory_id = ?
               AND (total_stock - reserved_stock - quarantined_stock - ?) >= 0`,
            [totalAllocated, inventory.inventory_id, totalAllocated]
          );
          if (updateResult.affectedRows !== 1) {
            throw new Error('Simultaneous stock allocation failed because inventory changed.');
          }
        }

        return {
          batchId: String(batchId),
          ...result,
        };
      } finally {
        await conn.execute('SELECT RELEASE_LOCK(?)', [lockKey]);
      }
    },
    dbName ? { dbName } : undefined
  );

  return {
    ...transaction.result,
    transactionStatus: transaction.transactionStatus,
    transactionDurationMs: transaction.durationMs,
  };
}

module.exports = {
  timestampToMicroseconds,
  compareOrders,
  processSimultaneousOrders,
  processSimultaneousOrdersFromDatabase,
};
