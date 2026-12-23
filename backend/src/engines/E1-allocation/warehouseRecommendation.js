const { calculateHaversineKm } = require('./haversine');
const { MinHeap } = require('./minHeap');
const { resolveAndValidateCustomerLocation } = require('./hubballiLocations');

function hasCoordinates(value) {
  return (
    value !== undefined &&
    value !== null &&
    value !== '' &&
    Number.isFinite(Number(value))
  );
}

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

function recommendNearestWarehouse({
  warehouses,
  inventoryRows,
  productId,
  quantity,
  customerLocation,
}) {
  const requestedQuantity = Number(quantity);
  if (!Number.isInteger(requestedQuantity) || requestedQuantity <= 0) {
    throw new TypeError('quantity must be a positive integer.');
  }

  const location = resolveAndValidateCustomerLocation(customerLocation);
  const heap = new MinHeap(
    (a, b) => a.distanceKm - b.distanceKm || a.warehouseId - b.warehouseId
  );
  const rejected = [];

  for (const warehouse of warehouses || []) {
    const warehouseId = Number(warehouse.warehouse_id);
    if (!hasCoordinates(warehouse.latitude) || !hasCoordinates(warehouse.longitude)) {
      rejected.push({
        warehouseId,
        name: warehouse.name,
        reason: 'MISSING_COORDINATES',
        message: 'Warehouse coordinates are missing.',
      });
      continue;
    }

    const distanceKm = calculateHaversineKm(
      location.latitude,
      location.longitude,
      warehouse.latitude,
      warehouse.longitude
    );
    const inventory = (inventoryRows || []).find(
      (row) =>
        Number(row.warehouse_id) === warehouseId &&
        (productId === undefined || Number(row.product_id) === Number(productId))
    );

    if (!inventory) {
      rejected.push({
        warehouseId,
        name: warehouse.name,
        distanceKm,
        reason: 'INVENTORY_NOT_FOUND',
      });
      continue;
    }

    const availableStock = deriveAvailableStock(inventory);
    if (!Number.isFinite(availableStock) || availableStock < 0) {
      rejected.push({
        warehouseId,
        name: warehouse.name,
        distanceKm,
        reason: 'INVALID_STOCK',
      });
      continue;
    }

    heap.push({
      warehouseId,
      name: warehouse.name,
      distanceKm,
      availableStock,
      sufficientStock: availableStock >= requestedQuantity,
    });
  }

  while (heap.size > 0) {
    const candidate = heap.pop();
    if (candidate.sufficientStock) {
      return {
        status: 'ALLOCATED',
        success: true,
        selectedWarehouse: candidate,
        rejectedWarehouses: rejected,
        message: `Allocated from nearest suitable warehouse ${candidate.name}.`,
      };
    }
    rejected.push({
      ...candidate,
      reason: 'INSUFFICIENT_STOCK',
    });
  }

  return {
    status: 'UNAVAILABLE',
    success: false,
    selectedWarehouse: null,
    rejectedWarehouses: rejected,
    message: 'No single warehouse has sufficient stock.',
  };
}

module.exports = {
  recommendNearestWarehouse,
};
