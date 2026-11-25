const E2 = require('../engines/E2-database');
const E4 = require('../engines/E4-web');
const orderQueryRepo = require('../repositories/orderQueryRepository');

async function listTransfers(req, res, next) {
  try {
    const warehouseId =
      req.user.role === 'SALESPERSON' || (req.user.role === 'WAREHOUSE_MANAGER' && req.user.warehouseId !== 1)
        ? req.user.warehouseId
        : null;
    const rows = await orderQueryRepo.listStockTransfers({ warehouseId });
    return E4.sendSuccess(res, { data: rows });
  } catch (err) {
    return next(err);
  }
}

async function createTransfer(req, res, next) {
  try {
    const sourceWarehouseId = Number(req.body.sourceWarehouseId);
    const targetWarehouseId = Number(req.body.targetWarehouseId);
    const productId = Number(req.body.productId);
    const quantity = Number(req.body.quantity);

    if (!sourceWarehouseId || !targetWarehouseId || !productId || !Number.isInteger(quantity) || quantity <= 0) {
      throw E4.validationError('sourceWarehouseId, targetWarehouseId, productId, and positive quantity are required.');
    }

    if (req.user.role === 'WAREHOUSE_MANAGER' && req.user.warehouseId !== 1 && sourceWarehouseId !== req.user.warehouseId) {
      return E4.sendError(res, {
        statusCode: 403,
        code: 'WAREHOUSE_SCOPE_VIOLATION',
        message: 'Sub-warehouse manager can only initiate outbound transfers from their assigned warehouse.',
      });
    }

    const { result } = await E2.executeStockTransferTransaction({
      sourceWarehouseId,
      targetWarehouseId,
      productId,
      quantity,
      actorUserId: req.user.userId,
    });

    return E4.sendSuccess(res, { statusCode: 201, message: 'Stock transfer completed.', data: result });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listTransfers,
  createTransfer,
};
