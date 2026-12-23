const { calculateHaversineKm } = require('./haversine');
const { resolveAndValidateCustomerLocation } = require('./hubballiLocations');
const { MinHeap } = require('./minHeap');

const metrics = {
  evaluations: 0,
  allocatedCount: 0,
  replenishmentTriggeredCount: 0,
  splitOrdersCount: 0, // Must always remain 0 by business rule
  totalProcessingTimeMs: 0,
  lastOutcome: null,
};

/**
 * Evaluates all active Sub-Warehouses for single-warehouse order fulfillment.
 * Rules enforced:
 * 1. Never split one order across multiple warehouses.
 * 2. Every requested item must be ACTIVE and present in the sub-warehouse.
 * 3. After reservation, available_stock (= total - reserved - quarantined) must remain
 *    STRICTLY GREATER than product.reorder_threshold.
 * 4. Among eligible sub-warehouses, select the nearest one using Haversine distance.
 * 5. If none qualify, select the nearest active sub-warehouse to request replenishment from Main Warehouse.
 *
 * @param {{
 *   warehouses: Array<{ warehouse_id: number, name: string, type: string, latitude: number, longitude: number, status: string }>,
 *   inventoryRows: Array<{ warehouse_id: number, product_id: number, total_stock: number, reserved_stock: number, quarantined_stock: number, reorder_threshold: number, product_status?: string, product_name?: string }>,
 *   items: Array<{ productId: number, quantity: number }>,
 *   customerLocation: { localityPreset?: string, latitude?: number, longitude?: number }
 * }} params
 */
function evaluateSubWarehouses({ warehouses, inventoryRows, items, customerLocation }) {
  const startedNs = process.hrtime.bigint();
  const validatedLocation = resolveAndValidateCustomerLocation(customerLocation);

  if (!Array.isArray(items) || items.length === 0) {
    const err = new Error('Cannot allocate empty order items list.');
    err.statusCode = 400;
    throw err;
  }

  const normalizedItems = items.map((i) => ({
    productId: Number(i.productId),
    quantity: Number(i.quantity),
  }));

  for (const item of normalizedItems) {
    if (!Number.isInteger(item.productId) || !Number.isInteger(item.quantity) || item.quantity <= 0) {
      const err = new Error(`Invalid item specification for product ${item.productId}`);
      err.statusCode = 400;
      throw err;
    }
  }

  // Index inventory by `${warehouseId}:${productId}`
  const invMap = new Map();
  for (const row of inventoryRows) {
    invMap.set(`${Number(row.warehouse_id)}:${Number(row.product_id)}`, row);
  }

  const eligibleWarehouses = [];
  const rejectedWarehouses = [];

  const subWarehouses = warehouses.filter((w) => w.type === 'SUB');

  for (const wh of subWarehouses) {
    if (
      wh.latitude === undefined ||
      wh.latitude === null ||
      wh.longitude === undefined ||
      wh.longitude === null ||
      !Number.isFinite(Number(wh.latitude)) ||
      !Number.isFinite(Number(wh.longitude))
    ) {
      rejectedWarehouses.push({
        warehouseId: wh.warehouse_id,
        name: wh.name,
        address: wh.address,
        distanceKm: null,
        reasons: [
          {
            code: 'MISSING_COORDINATES',
            message: 'Warehouse latitude and longitude are required.',
          },
        ],
      });
      continue;
    }

    const distanceKm = calculateHaversineKm(
      validatedLocation.latitude,
      validatedLocation.longitude,
      wh.latitude,
      wh.longitude
    );

    if (wh.status !== 'ACTIVE') {
      rejectedWarehouses.push({
        warehouseId: wh.warehouse_id,
        name: wh.name,
        distanceKm,
        reasons: [{ code: 'WAREHOUSE_INACTIVE', message: `Warehouse status is ${wh.status}` }],
      });
      continue;
    }

    const reasons = [];
    const itemChecks = [];
    let totalShortfall = 0;

    for (const item of normalizedItems) {
      const inv = invMap.get(`${wh.warehouse_id}:${item.productId}`);
      if (!inv) {
        reasons.push({
          code: 'MISSING_INVENTORY_RECORD',
          productId: item.productId,
          message: `Product ${item.productId} is not stocked at ${wh.name}`,
        });
        totalShortfall += item.quantity;
        continue;
      }

      if (inv.product_status && inv.product_status !== 'ACTIVE') {
        reasons.push({
          code: 'PRODUCT_INACTIVE',
          productId: item.productId,
          message: `Product ${item.productId} is ${inv.product_status}`,
        });
        continue;
      }

      // Always derive available_stock directly rather than trusting stored column
      const availableStock =
        Number(inv.total_stock) - Number(inv.reserved_stock) - Number(inv.quarantined_stock);
      const reorderThreshold = Number(inv.reorder_threshold);
      const remainingAfter = availableStock - item.quantity;

      if (remainingAfter <= reorderThreshold) {
        const maxReservable = Math.max(0, availableStock - reorderThreshold - 1);
        const shortfall = Math.max(1, item.quantity - maxReservable);
        totalShortfall += shortfall;
        reasons.push({
          code: 'REORDER_THRESHOLD_OR_STOCK_VIOLATION',
          productId: item.productId,
          productName: inv.product_name || null,
          availableStock,
          requestedQuantity: item.quantity,
          remainingAfter,
          reorderThreshold,
          shortfall,
          message: `Remaining available (${remainingAfter}) must stay strictly above reorder threshold (${reorderThreshold})`,
        });
      } else {
        itemChecks.push({
          productId: item.productId,
          availableStock,
          requestedQuantity: item.quantity,
          remainingAfter,
          reorderThreshold,
        });
      }
    }

    if (reasons.length === 0) {
      eligibleWarehouses.push({
        warehouseId: wh.warehouse_id,
        name: wh.name,
        address: wh.address,
        distanceKm,
        itemChecks,
      });
    } else {
      rejectedWarehouses.push({
        warehouseId: wh.warehouse_id,
        name: wh.name,
        address: wh.address,
        distanceKm,
        totalShortfall,
        reasons,
      });
    }
  }

  const distanceComparator = (a, b) => {
    const distanceA = a.distanceKm === null ? Number.POSITIVE_INFINITY : a.distanceKm;
    const distanceB = b.distanceKm === null ? Number.POSITIVE_INFINITY : b.distanceKm;
    return distanceA - distanceB || a.warehouseId - b.warehouseId;
  };
  const eligibleHeap = new MinHeap(distanceComparator);
  const rejectedHeap = new MinHeap(distanceComparator);
  eligibleWarehouses.forEach((warehouse) => eligibleHeap.push(warehouse));
  rejectedWarehouses.forEach((warehouse) => rejectedHeap.push(warehouse));
  const sortedEligibleWarehouses = eligibleHeap.drain();
  const sortedRejectedWarehouses = rejectedHeap.drain();

  const selectedWarehouse =
    sortedEligibleWarehouses.length > 0 ? sortedEligibleWarehouses[0] : null;
  const requiresReplenishment = selectedWarehouse === null;

  // Pick nearest active sub-warehouse as replenishment requestor if none is immediately eligible
  const activeRejected = sortedRejectedWarehouses.filter(
    (r) => !r.reasons.some((reason) => reason.code === 'WAREHOUSE_INACTIVE')
  );
  const replenishmentTargetWarehouse =
    requiresReplenishment && activeRejected.length > 0 ? activeRejected[0] : null;

  const processingTimeMs = Number((Number(process.hrtime.bigint() - startedNs) / 1e6).toFixed(3));
  metrics.evaluations += 1;
  metrics.totalProcessingTimeMs += processingTimeMs;
  if (selectedWarehouse) {
    metrics.allocatedCount += 1;
  } else {
    metrics.replenishmentTriggeredCount += 1;
  }

  const outcome = {
    customerLocation: validatedLocation,
    splitOrderAllowed: false,
    selectedWarehouse,
    requiresReplenishment,
    replenishmentTargetWarehouse,
    eligibleWarehouses: sortedEligibleWarehouses,
    rejectedWarehouses: sortedRejectedWarehouses,
    processingTimeMs,
  };
  metrics.lastOutcome = outcome;

  return outcome;
}

/**
 * Ranks sub-warehouses by stock need using sorting so GOOD returned products
 * can be restocked or redirected where inventory headroom above threshold is lowest.
 *
 * @param {{
 *   warehouses: Array<{ warehouse_id: number, name: string, type: string, status: string }>,
 *   inventoryRows: Array<{ warehouse_id: number, product_id: number, total_stock: number, reserved_stock: number, quarantined_stock: number, reorder_threshold: number }>,
 *   productId: number
 * }} params
 */
function rankReturnStockRequirements({ warehouses, inventoryRows, productId }) {
  const pid = Number(productId);
  const subIds = new Set(
    warehouses.filter((w) => w.type === 'SUB' && w.status === 'ACTIVE').map((w) => Number(w.warehouse_id))
  );
  const whNames = new Map(warehouses.map((w) => [Number(w.warehouse_id), w.name]));

  const rankings = [];
  for (const row of inventoryRows) {
    const wid = Number(row.warehouse_id);
    if (!subIds.has(wid) || Number(row.product_id) !== pid) continue;

    const availableStock =
      Number(row.total_stock) - Number(row.reserved_stock) - Number(row.quarantined_stock);
    const reorderThreshold = Number(row.reorder_threshold);
    const headroomAboveThreshold = availableStock - reorderThreshold;
    const deficitScore = Math.max(0, reorderThreshold + 10 - availableStock);

    rankings.push({
      warehouseId: wid,
      warehouseName: whNames.get(wid) || `Warehouse ${wid}`,
      productId: pid,
      availableStock,
      reorderThreshold,
      headroomAboveThreshold,
      deficitScore,
    });
  }

  // Sort ascending by headroomAboveThreshold (lowest stock buffer first), then descending deficitScore
  rankings.sort(
    (a, b) =>
      a.headroomAboveThreshold - b.headroomAboveThreshold ||
      b.deficitScore - a.deficitScore ||
      a.warehouseId - b.warehouseId
  );

  return {
    productId: pid,
    recommendedWarehouse: rankings.length > 0 ? rankings[0] : null,
    rankings: rankings.map((entry, idx) => ({ rank: idx + 1, ...entry })),
  };
}

function getAllocationMetrics() {
  return {
    ...metrics,
    avgAllocationTimeMs:
      metrics.evaluations > 0 ? Number((metrics.totalProcessingTimeMs / metrics.evaluations).toFixed(3)) : 0,
  };
}

function resetAllocationMetrics() {
  metrics.evaluations = 0;
  metrics.allocatedCount = 0;
  metrics.replenishmentTriggeredCount = 0;
  metrics.splitOrdersCount = 0;
  metrics.totalProcessingTimeMs = 0;
  metrics.lastOutcome = null;
}

module.exports = {
  evaluateSubWarehouses,
  rankReturnStockRequirements,
  getAllocationMetrics,
  resetAllocationMetrics,
};
