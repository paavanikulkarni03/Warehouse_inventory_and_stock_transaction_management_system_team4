const E2 = require('../engines/E2-database');
const E4 = require('../engines/E4-web');

async function getProducts(req, res, next) {
  try {
    const { search = '', category = '', includeInactive } = req.query;
    const rows = await E2.listProducts({
      search: String(search),
      category: String(category),
      includeInactive: includeInactive === 'true',
    });
    return E4.sendSuccess(res, { data: rows });
  } catch (err) {
    return next(err);
  }
}

async function getProductDetails(req, res, next) {
  try {
    const product = await E2.getProductById(req.params.id);
    if (!product) {
      return E4.sendError(res, { statusCode: 404, code: 'PRODUCT_NOT_FOUND', message: 'Product not found.' });
    }
    const { inventoryRows } = await E2.getSubWarehouseInventorySnapshot();
    const matching = inventoryRows.filter((r) => r.product_id === product.product_id);
    const totalReservableAcrossSubWarehouses = matching.reduce(
      (sum, r) => sum + Math.max(0, Number(r.available_stock) - Number(product.reorder_threshold) - 1),
      0
    );

    return E4.sendSuccess(res, {
      data: {
        ...product,
        inStock: totalReservableAcrossSubWarehouses > 0,
        maxSingleWarehouseAvailable: matching.reduce(
          (max, r) => Math.max(max, Math.max(0, Number(r.available_stock) - Number(product.reorder_threshold) - 1)),
          0
        ),
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function createProduct(req, res, next) {
  try {
    const { name, category, price, reorder_threshold, reorderThreshold, status = 'ACTIVE' } = req.body;
    const threshold = reorderThreshold ?? reorder_threshold;
    if (!name || !category || price === undefined || threshold === undefined) {
      throw E4.validationError('name, category, price, and reorder_threshold are required.');
    }
    const { result } = await E2.createProduct(
      { name, category, price: Number(price), reorderThreshold: Number(threshold), status },
      req.user.userId
    );
    return E4.sendSuccess(res, { statusCode: 201, message: 'Product created.', data: result });
  } catch (err) {
    return next(err);
  }
}

async function updateProduct(req, res, next) {
  try {
    const { result } = await E2.updateProduct(req.params.id, req.body, req.user.userId);
    return E4.sendSuccess(res, { message: 'Product updated.', data: result });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getProducts,
  getProductDetails,
  createProduct,
  updateProduct,
};
