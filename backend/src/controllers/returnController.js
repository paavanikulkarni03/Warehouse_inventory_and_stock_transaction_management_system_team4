const E1 = require('../engines/E1-allocation');
const E2 = require('../engines/E2-database');
const E4 = require('../engines/E4-web');
const orderQueryRepo = require('../repositories/orderQueryRepository');

async function listReturns(req, res, next) {
  try {
    const filters = { status: req.query.status || null };
    if (req.user.role === 'CUSTOMER') {
      filters.customerId = req.user.userId;
    } else if (req.user.role === 'SALESPERSON' || (req.user.role === 'WAREHOUSE_MANAGER' && req.user.warehouseId !== 1)) {
      filters.warehouseId = req.user.warehouseId;
    }
    const rows = await orderQueryRepo.listReturns(filters);
    return E4.sendSuccess(res, { data: rows });
  } catch (err) {
    return next(err);
  }
}

async function requestReturn(req, res, next) {
  try {
    const { orderItemId, quantity } = E4.validateReturnRequestInput(req.body);
    const { result } = await E2.createReturnRequestTransaction({
      orderItemId,
      quantity,
      customerId: req.user.userId,
    });

    const message = result.needsVerification
      ? 'Return submitted and flagged for staff verification (delivery audit timestamp unavailable).'
      : 'Return request submitted within 7-day delivery window.';

    return E4.sendSuccess(res, { statusCode: 201, message, data: result });
  } catch (err) {
    return next(err);
  }
}

async function getReturnRecommendations(req, res, next) {
  try {
    const pool = E2.getPool();
    const [retRows] = await pool.execute(
      `SELECT r.return_id, oi.product_id
       FROM Returns r
       JOIN Order_Items oi ON oi.order_item_id = r.order_item_id
       WHERE r.return_id = ?`,
      [Number(req.params.id)]
    );
    if (retRows.length === 0) {
      return E4.sendError(res, { statusCode: 404, code: 'RETURN_NOT_FOUND', message: 'Return not found.' });
    }

    const { warehouses, inventoryRows } = await E2.getSubWarehouseInventorySnapshot(pool);
    const ranking = E1.rankReturnStockRequirements({
      warehouses,
      inventoryRows,
      productId: retRows[0].product_id,
    });

    return E4.sendSuccess(res, { data: ranking });
  } catch (err) {
    return next(err);
  }
}

async function inspectReturn(req, res, next) {
  try {
    const { conditionStatus, disposition, targetWarehouseId } = E4.validateReturnInspectionInput(req.body);
    const expectedWarehouseId =
      req.user.role === 'SALESPERSON' || (req.user.role === 'WAREHOUSE_MANAGER' && req.user.warehouseId !== 1)
        ? req.user.warehouseId
        : null;

    const { result } = await E2.inspectReturnTransaction({
      returnId: req.params.id,
      conditionStatus,
      disposition,
      targetWarehouseId,
      actorUserId: req.user.userId,
      expectedWarehouseId,
    });

    return E4.sendSuccess(res, { message: 'Return inspection recorded.', data: result });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listReturns,
  requestReturn,
  getReturnRecommendations,
  inspectReturn,
};
