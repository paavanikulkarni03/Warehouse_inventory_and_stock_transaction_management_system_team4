const E2 = require('../engines/E2-database');
const E4 = require('../engines/E4-web');
const orderQueryRepo = require('../repositories/orderQueryRepository');

async function listReplenishments(req, res, next) {
  try {
    // Reliable DB-backed expiry check before listing
    await E2.expireOverduePendingOrders({ actorUserId: null });

    const filters = { status: req.query.status || null };
    if (req.user.role === 'SALESPERSON' || (req.user.role === 'WAREHOUSE_MANAGER' && req.user.warehouseId !== 1)) {
      filters.warehouseId = req.user.warehouseId;
    }
    const rows = await orderQueryRepo.listReplenishments(filters);
    return E4.sendSuccess(res, { data: rows });
  } catch (err) {
    return next(err);
  }
}

async function fulfillReplenishment(req, res, next) {
  try {
    if (req.user.role === 'WAREHOUSE_MANAGER' && req.user.warehouseId !== 1) {
      return E4.sendError(res, {
        statusCode: 403,
        code: 'MAIN_WAREHOUSE_OR_ADMIN_REQUIRED',
        message: 'Only Main Warehouse Manager or Admin can fulfill replenishment transfers from Main Warehouse.',
      });
    }

    const { result } = await E2.fulfillReplenishmentTransaction({
      requestId: req.params.id,
      actorUserId: req.user.userId,
    });

    return E4.sendSuccess(res, { message: 'Replenishment fulfilled and order confirmed.', data: result });
  } catch (err) {
    return next(err);
  }
}

async function expireOverdue(req, res, next) {
  try {
    const { result } = await E2.expireOverduePendingOrders({ actorUserId: req.user.userId });
    return E4.sendSuccess(res, { message: 'Overdue pending replenishment orders processed.', data: result });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listReplenishments,
  fulfillReplenishment,
  expireOverdue,
};
