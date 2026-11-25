const E2 = require('../engines/E2-database');
const E4 = require('../engines/E4-web');

async function getInventory(req, res, next) {
  try {
    let targetWarehouseId = req.query.warehouseId ? Number(req.query.warehouseId) : null;

    if (req.user.role === 'SALESPERSON') {
      if (!req.user.warehouseId) {
        return E4.sendError(res, { statusCode: 403, code: 'NO_ASSIGNED_WAREHOUSE', message: 'Staff account has no assigned warehouse.' });
      }
      targetWarehouseId = req.user.warehouseId;
    } else if (req.user.role === 'WAREHOUSE_MANAGER') {
      // Main Warehouse (id=1) manager or sub-warehouse manager scoped to their warehouse unless querying assigned
      if (req.user.warehouseId && req.user.warehouseId !== 1) {
        targetWarehouseId = req.user.warehouseId;
      } else if (!targetWarehouseId && req.user.warehouseId) {
        targetWarehouseId = req.user.warehouseId;
      }
    }

    const rows = await E2.listInventory(targetWarehouseId);
    return E4.sendSuccess(res, { data: rows });
  } catch (err) {
    return next(err);
  }
}

async function adjustInventory(req, res, next) {
  try {
    const productId = Number(req.body.productId);
    const totalDelta = Number(req.body.totalDelta || 0);
    const quarantinedDelta = Number(req.body.quarantinedDelta || 0);
    let warehouseId = req.body.warehouseId ? Number(req.body.warehouseId) : req.user.warehouseId;

    if (req.user.role === 'WAREHOUSE_MANAGER' && req.user.warehouseId !== 1) {
      if (req.body.warehouseId && Number(req.body.warehouseId) !== req.user.warehouseId) {
        return E4.sendError(res, {
          statusCode: 403,
          code: 'WAREHOUSE_SCOPE_VIOLATION',
          message: 'Warehouse manager can only modify their assigned warehouse inventory.',
        });
      }
      warehouseId = req.user.warehouseId;
    }

    if (!Number.isInteger(warehouseId) || !Number.isInteger(productId)) {
      throw E4.validationError('Valid warehouseId and productId are required.');
    }

    const { result } = await E2.withTransaction(async (conn) => {
      await E2.lockInventoryRows(conn, warehouseId, [productId]);
      await E2.adjustStockAtomic(conn, { warehouseId, productId, totalDelta, quarantinedDelta });
      await E2.createAuditRecord(conn, {
        userId: req.user.userId,
        actionType: 'INVENTORY_ADJUSTED',
        entityType: 'INVENTORY',
        entityId: productId,
        details: { warehouseId, productId, totalDelta, quarantinedDelta, reason: req.body.reason || 'Manual adjustment' },
      });
      const rows = await E2.listInventory(warehouseId, conn);
      return rows.find((r) => r.product_id === productId);
    });

    return E4.sendSuccess(res, { message: 'Inventory adjusted.', data: result });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getInventory,
  adjustInventory,
};
