const E2 = require('../engines/E2-database');
const E4 = require('../engines/E4-web');
const { placeOrderIntegrated } = require('../services/orderOrchestrator');
const orderQueryRepo = require('../repositories/orderQueryRepository');

async function checkout(req, res, next) {
  try {
    const validated = E4.validateCheckoutInput(req.body);
    const result = await placeOrderIntegrated({
      customerId: req.user.userId,
      deliveryAddress: validated.deliveryAddress,
      customerLocation: validated.customerLocation,
      items: validated.items,
    });

    const msg =
      result.mode === 'ALLOCATED'
        ? 'Order confirmed and stock reserved at nearest eligible Hubballi sub-warehouse.'
        : 'No sub-warehouse had sufficient stock above reorder threshold; order placed as PENDING_REPLENISHMENT (2-hour window).';

    return E4.sendSuccess(res, {
      statusCode: 201,
      message: msg,
      data: result,
    });
  } catch (err) {
    return next(err);
  }
}

async function listOrders(req, res, next) {
  try {
    const { status } = req.query;
    const filters = { status: status || null };

    if (req.user.role === 'CUSTOMER') {
      filters.customerId = req.user.userId;
    } else if (req.user.role === 'SALESPERSON') {
      if (!req.user.warehouseId) {
        return E4.sendError(res, { statusCode: 403, code: 'NO_ASSIGNED_WAREHOUSE', message: 'Salesperson has no assigned warehouse.' });
      }
      filters.warehouseId = req.user.warehouseId;
    } else if (req.user.role === 'WAREHOUSE_MANAGER') {
      if (req.user.warehouseId && req.user.warehouseId !== 1) {
        filters.warehouseId = req.user.warehouseId;
      } else if (req.query.warehouseId) {
        filters.warehouseId = Number(req.query.warehouseId);
      }
    } else if (req.query.warehouseId) {
      filters.warehouseId = Number(req.query.warehouseId);
    }

    const orders = await orderQueryRepo.listOrders(filters);
    return E4.sendSuccess(res, { data: orders });
  } catch (err) {
    return next(err);
  }
}

async function getOrderDetails(req, res, next) {
  try {
    // Check DB-backed expiry before returning order status
    await E2.expireOverduePendingOrders({ actorUserId: null });
    const order = await E2.getOrderById(req.params.id);
    if (!order) {
      return E4.sendError(res, { statusCode: 404, code: 'ORDER_NOT_FOUND', message: 'Order not found.' });
    }

    if (req.user.role === 'CUSTOMER' && Number(order.customer_id) !== req.user.userId) {
      return E4.sendError(res, { statusCode: 403, code: 'FORBIDDEN', message: 'You can view your own orders only.' });
    }
    if (req.user.role === 'SALESPERSON' && Number(order.warehouse_id) !== Number(req.user.warehouseId)) {
      return E4.sendError(res, { statusCode: 403, code: 'FORBIDDEN', message: 'Order belongs to another warehouse.' });
    }
    if (
      req.user.role === 'WAREHOUSE_MANAGER' &&
      req.user.warehouseId &&
      req.user.warehouseId !== 1 &&
      Number(order.warehouse_id) !== Number(req.user.warehouseId)
    ) {
      return E4.sendError(res, { statusCode: 403, code: 'FORBIDDEN', message: 'Order belongs to another warehouse.' });
    }

    const deliveryAudit = await E2.getOrderDeliveredAudit(order.order_id);
    return E4.sendSuccess(res, {
      data: {
        ...order,
        delivered_at: deliveryAudit ? deliveryAudit.deliveredAt : null,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function updateOrderStatus(req, res, next) {
  try {
    const newStatus = String(req.body.status || '').trim().toUpperCase();
    if (!newStatus) {
      throw E4.validationError('status is required.');
    }

    const expectedWarehouseId =
      req.user.role === 'SALESPERSON' || (req.user.role === 'WAREHOUSE_MANAGER' && req.user.warehouseId !== 1)
        ? req.user.warehouseId
        : null;

    const { result } = await E2.updateOrderStatusTransaction({
      orderId: req.params.id,
      newStatus,
      actorUserId: req.user.userId,
      expectedWarehouseId,
    });

    return E4.sendSuccess(res, { message: `Order status updated to ${newStatus}.`, data: result });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  checkout,
  listOrders,
  getOrderDetails,
  updateOrderStatus,
};
