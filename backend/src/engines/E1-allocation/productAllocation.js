const { binarySearchProduct } = require('./binarySearch');

function deriveAvailableStock(row) {
  if (
    row.total_stock !== undefined &&
    row.reserved_stock !== undefined &&
    row.quarantined_stock !== undefined
  ) {
    return (
      Number(row.total_stock) -
      Number(row.reserved_stock) -
      Number(row.quarantined_stock)
    );
  }
  return Number(row.available_stock);
}

function searchAndAllocateProduct({
  products,
  inventoryRows,
  productId,
  productName,
  quantity,
  warehouseId,
}) {
  const requestedQuantity = Number(quantity);
  if (!Number.isInteger(requestedQuantity) || requestedQuantity <= 0) {
    throw new TypeError('quantity must be a positive integer.');
  }

  const product = binarySearchProduct(products, { productId, productName });
  if (!product) {
    return {
      status: 'PRODUCT_NOT_FOUND',
      success: false,
      message: 'Product not found.',
      allocatedQuantity: 0,
      requestedQuantity,
    };
  }

  const rows = Array.isArray(inventoryRows) ? inventoryRows : [];
  const matchingRows = rows.filter(
    (row) => Number(row.product_id) === Number(product.product_id)
  );
  let inventoryRow = null;

  if (warehouseId !== undefined && warehouseId !== null && warehouseId !== '') {
    inventoryRow = matchingRows.find(
      (row) => Number(row.warehouse_id) === Number(warehouseId)
    );
  } else if (matchingRows.length === 1) {
    inventoryRow = matchingRows[0];
  } else if (matchingRows.length > 1) {
    inventoryRow = matchingRows.reduce((best, row) =>
      deriveAvailableStock(row) > deriveAvailableStock(best) ? row : best
    );
  }

  if (!inventoryRow) {
    return {
      status: 'INVENTORY_NOT_FOUND',
      success: false,
      message: `Inventory details not found for product ${product.product_id}.`,
      product,
      allocatedQuantity: 0,
      requestedQuantity,
    };
  }

  const availableStock = deriveAvailableStock(inventoryRow);
  if (!Number.isFinite(availableStock) || availableStock < 0) {
    throw new Error('Inventory stock values are invalid.');
  }

  if (availableStock < requestedQuantity) {
    return {
      status: 'INSUFFICIENT_STOCK',
      success: false,
      message: `Only ${availableStock} units are available.`,
      product,
      inventory: inventoryRow,
      availableStock,
      allocatedQuantity: 0,
      requestedQuantity,
    };
  }

  return {
    status: 'ALLOCATED',
    success: true,
    message: 'Requested quantity allocated successfully.',
    product,
    inventory: inventoryRow,
    availableStock,
    allocatedQuantity: requestedQuantity,
    remainingStock: availableStock - requestedQuantity,
    requestedQuantity,
  };
}

async function searchAndAllocateProductFromDatabase({
  productId,
  productName,
  quantity,
  warehouseId,
  dbName,
}) {
  const requestedQuantity = Number(quantity);
  if (!Number.isInteger(requestedQuantity) || requestedQuantity <= 0) {
    throw new TypeError('quantity must be a positive integer.');
  }

  const { withTransaction } = require('../E2-database/transactionManager');
  const transaction = await withTransaction(
    async (conn) => {
      const hasId = productId !== undefined && productId !== null && productId !== '';
      const hasName = productName !== undefined && productName !== null && productName !== '';
      if (hasId === hasName) {
        throw new TypeError('Provide exactly one of productId or productName.');
      }

      const orderClause = hasId ? 'ORDER BY product_id ASC' : 'ORDER BY name ASC';
      const [productRows] = await conn.execute(
        `SELECT product_id, name, category, price, reorder_threshold, status
         FROM Products
         ${orderClause}`
      );
      const product = binarySearchProduct(productRows, { productId, productName });
      if (!product) {
        return {
          status: 'PRODUCT_NOT_FOUND',
          success: false,
          message: 'Product not found.',
          allocatedQuantity: 0,
          requestedQuantity,
        };
      }

      const hasWarehouse = warehouseId !== undefined && warehouseId !== null && warehouseId !== '';
      const inventorySql = hasWarehouse
        ? `SELECT i.inventory_id, i.warehouse_id, i.product_id, i.total_stock,
                  i.reserved_stock, i.quarantined_stock,
                  (i.total_stock - i.reserved_stock - i.quarantined_stock) AS available_stock
           FROM Inventory i
           WHERE i.warehouse_id = ? AND i.product_id = ?
           FOR UPDATE`
        : `SELECT i.inventory_id, i.warehouse_id, i.product_id, i.total_stock,
                  i.reserved_stock, i.quarantined_stock,
                  (i.total_stock - i.reserved_stock - i.quarantined_stock) AS available_stock
           FROM Inventory i
           WHERE i.product_id = ?
           ORDER BY i.warehouse_id ASC
           FOR UPDATE`;
      const inventoryParams = hasWarehouse
        ? [Number(warehouseId), Number(product.product_id)]
        : [Number(product.product_id)];
      const [inventoryRows] = await conn.execute(inventorySql, inventoryParams);
      if (inventoryRows.length === 0) {
        return {
          status: 'INVENTORY_NOT_FOUND',
          success: false,
          message: `Inventory details not found for product ${product.product_id}.`,
          product,
          allocatedQuantity: 0,
          requestedQuantity,
        };
      }

      const inventoryRow = hasWarehouse
        ? inventoryRows[0]
        : inventoryRows.reduce((best, row) =>
            deriveAvailableStock(row) > deriveAvailableStock(best) ? row : best
          );
      const availableStock = deriveAvailableStock(inventoryRow);
      if (availableStock < requestedQuantity) {
        return {
          status: 'INSUFFICIENT_STOCK',
          success: false,
          message: `Only ${availableStock} units are available.`,
          product,
          inventory: inventoryRow,
          availableStock,
          allocatedQuantity: 0,
          requestedQuantity,
        };
      }

      const [updateResult] = await conn.execute(
        `UPDATE Inventory
         SET reserved_stock = reserved_stock + ?
         WHERE inventory_id = ?
           AND (total_stock - reserved_stock - quarantined_stock - ?) >= 0`,
        [requestedQuantity, inventoryRow.inventory_id, requestedQuantity]
      );
      if (updateResult.affectedRows !== 1) {
        throw new Error('Stock allocation failed because the inventory changed.');
      }

      return {
        status: 'ALLOCATED',
        success: true,
        message: 'Requested quantity allocated successfully.',
        product,
        inventory: inventoryRow,
        availableStock,
        allocatedQuantity: requestedQuantity,
        remainingStock: availableStock - requestedQuantity,
        requestedQuantity,
      };
    },
    dbName ? { dbName } : undefined
  );

  return transaction.result;
}

module.exports = {
  deriveAvailableStock,
  searchAndAllocateProduct,
  searchAndAllocateProductFromDatabase,
};
