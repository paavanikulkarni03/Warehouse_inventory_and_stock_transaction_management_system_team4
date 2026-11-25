const E1 = require('../E1-allocation');

function validationError(message, details = undefined) {
  const err = new Error(message);
  err.statusCode = 400;
  err.code = 'VALIDATION_ERROR';
  err.details = details;
  return err;
}

function validateRegisterInput(body = {}) {
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');

  if (name.length < 2 || name.length > 120) {
    throw validationError('Name must be between 2 and 120 characters.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw validationError('A valid email address is required.');
  }
  if (password.length < 6 || password.length > 100) {
    throw validationError('Password must be between 6 and 100 characters.');
  }
  return { name, email, password };
}

function validateLoginInput(body = {}) {
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!email || !password) {
    throw validationError('Email and password are required.');
  }
  return { email, password };
}

function validateCheckoutInput(body = {}) {
  const deliveryAddress = String(body.deliveryAddress || '').trim();
  if (deliveryAddress.length < 5 || deliveryAddress.length > 500) {
    throw validationError('Delivery address must be between 5 and 500 characters.');
  }

  const paymentMethod = String(body.paymentMethod || 'COD').trim().toUpperCase();
  if (paymentMethod !== 'COD') {
    throw validationError('Only Cash on Delivery (COD) is supported for this MVP.');
  }

  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw validationError('Cart items cannot be empty.');
  }

  const seenProducts = new Set();
  const items = body.items.map((item) => {
    const productId = Number(item.productId);
    const quantity = Number(item.quantity);
    if (!Number.isInteger(productId) || productId <= 0) {
      throw validationError(`Invalid productId: ${item.productId}`);
    }
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw validationError(`Quantity for product ${productId} must be a positive integer.`);
    }
    if (seenProducts.has(productId)) {
      throw validationError(`Duplicate product ${productId} in checkout items; combine quantities.`);
    }
    seenProducts.add(productId);
    return { productId, quantity };
  });

  const customerLocation = E1.resolveAndValidateCustomerLocation({
    localityPreset: body.localityPreset,
    latitude: body.latitude,
    longitude: body.longitude,
  });

  return {
    deliveryAddress,
    paymentMethod,
    items,
    customerLocation: {
      localityPreset: body.localityPreset,
      latitude: customerLocation.latitude,
      longitude: customerLocation.longitude,
    },
  };
}

function validateReturnRequestInput(body = {}) {
  const orderItemId = Number(body.orderItemId);
  const quantity = Number(body.quantity);
  if (!Number.isInteger(orderItemId) || orderItemId <= 0) {
    throw validationError('Valid orderItemId is required.');
  }
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw validationError('Return quantity must be a positive integer.');
  }
  return { orderItemId, quantity };
}

function validateReturnInspectionInput(body = {}) {
  const conditionStatus = String(body.conditionStatus || body.condition || '').trim().toUpperCase();
  const disposition = String(body.disposition || '').trim().toUpperCase();
  const targetWarehouseId = body.targetWarehouseId ? Number(body.targetWarehouseId) : null;

  if (!['GOOD', 'DAMAGED'].includes(conditionStatus)) {
    throw validationError('conditionStatus must be GOOD or DAMAGED.');
  }
  if (!['RESTOCK', 'REDIRECT', 'QUARANTINE'].includes(disposition)) {
    throw validationError('disposition must be RESTOCK, REDIRECT, or QUARANTINE.');
  }
  if (disposition === 'REDIRECT' && (!Number.isInteger(targetWarehouseId) || targetWarehouseId <= 0)) {
    throw validationError('targetWarehouseId is required when disposition is REDIRECT.');
  }
  return { conditionStatus, disposition, targetWarehouseId };
}

module.exports = {
  validationError,
  validateRegisterInput,
  validateLoginInput,
  validateCheckoutInput,
  validateReturnRequestInput,
  validateReturnInspectionInput,
};
