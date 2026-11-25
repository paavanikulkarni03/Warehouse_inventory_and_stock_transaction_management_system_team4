const E1 = require('../engines/E1-allocation');
const E2 = require('../engines/E2-database');
const E3 = require('../engines/E3-concurrency');

/**
 * Orchestrates end-to-end order placement across E1 (Allocation), E3 (Concurrency), and E2 (Database):
 * 1. Validates Hubballi delivery location and runs E1 against current sub-warehouse snapshot.
 * 2. If an eligible sub-warehouse exists, acquires E3 coordination locks and executes E2 atomic reservation.
 *    If a concurrent writer depleted that warehouse in the meantime, performs one fresh E1 re-evaluation.
 * 3. If no sub-warehouse qualifies, creates a PENDING_REPLENISHMENT order via E2 without holding any locks.
 */
async function placeOrderIntegrated({ customerId, deliveryAddress, customerLocation, items, dbName }) {
  const pool = E2.getPool(dbName);
  const productIds = items.map((i) => Number(i.productId));

  // Initial E1 evaluation (validates Hubballi location even if replenishment is needed)
  let snapshot = await E2.getSubWarehouseInventorySnapshot(pool);
  let allocation = E1.evaluateSubWarehouses({
    warehouses: snapshot.warehouses,
    inventoryRows: snapshot.inventoryRows,
    items,
    customerLocation,
  });

  // Up to 2 attempts if concurrent request depleted selected warehouse between snapshot & lock
  for (let pass = 0; pass < 2; pass += 1) {
    if (allocation.selectedWarehouse) {
      const targetWh = allocation.selectedWarehouse;
      const lockKeys = E3.buildInventoryLockKeys(targetWh.warehouseId, productIds);

      try {
        const coordinated = await E3.coordinateInventoryOperation({
          lockKeys,
          operation: () =>
            E2.createAllocatedOrderTransaction({
              customerId,
              warehouseId: targetWh.warehouseId,
              deliveryAddress,
              items,
              allocationMeta: {
                distanceKm: targetWh.distanceKm,
                distanceNote: allocation.customerLocation.distanceNote,
                customerLocation: allocation.customerLocation,
              },
              dbName,
            }),
        });

        return {
          mode: 'ALLOCATED',
          order: coordinated.result,
          outcomes: {
            E1: allocation,
            E2: {
              orderId: coordinated.result.orderId,
              transactionStatus: coordinated.result.transactionStatus,
              reservations: coordinated.result.reservations,
              stockBefore: coordinated.result.stockBefore,
              stockAfter: coordinated.result.stockAfter,
              auditIds: coordinated.result.auditIds,
              durationMs: coordinated.result.transactionDurationMs,
            },
            E3: {
              attempts: coordinated.attempts,
              retries: coordinated.retries,
              durationMs: coordinated.durationMs,
            },
          },
        };
      } catch (err) {
        if (err.code === 'INSUFFICIENT_ELIGIBLE_STOCK' && pass === 0) {
          snapshot = await E2.getSubWarehouseInventorySnapshot(pool);
          allocation = E1.evaluateSubWarehouses({
            warehouses: snapshot.warehouses,
            inventoryRows: snapshot.inventoryRows,
            items,
            customerLocation,
          });
          continue;
        }
        throw err;
      }
    }
    break;
  }

  // No sub-warehouse eligible -> non-blocking replenishment from Main Warehouse (warehouse_id = 1)
  if (!allocation.replenishmentTargetWarehouse) {
    const err = new Error('No active sub-warehouses are available to receive replenishment.');
    err.statusCode = 503;
    throw err;
  }

  E3.recordNonBlockingReplenishment();
  const targetWh = allocation.replenishmentTargetWarehouse;
  const shortfallMap = new Map(
    (targetWh.reasons || [])
      .filter((r) => r.productId)
      .map((r) => [Number(r.productId), Number(r.shortfall || 0)])
  );

  const itemsWithShortfall = items.map((item) => ({
    productId: Number(item.productId),
    quantity: Number(item.quantity),
    shortfallQuantity: Math.max(shortfallMap.get(Number(item.productId)) || Number(item.quantity), Number(item.quantity)),
  }));

  const pendingOrder = await E2.createPendingReplenishmentOrderTransaction({
    customerId,
    requestingWarehouseId: targetWh.warehouseId,
    sourceWarehouseId: 1,
    deliveryAddress,
    items: itemsWithShortfall,
    allocationMeta: {
      distanceKm: targetWh.distanceKm,
      distanceNote: allocation.customerLocation.distanceNote,
      customerLocation: allocation.customerLocation,
      rejectedWarehouses: allocation.rejectedWarehouses,
    },
    dbName,
  });

  return {
    mode: 'PENDING_REPLENISHMENT',
    order: pendingOrder,
    outcomes: {
      E1: allocation,
      E2: {
        orderId: pendingOrder.orderId,
        transactionStatus: pendingOrder.transactionStatus,
        replenishmentRequests: pendingOrder.replenishmentRequests,
        auditIds: pendingOrder.auditIds,
        durationMs: pendingOrder.transactionDurationMs,
      },
      E3: {
        locksHeldWhileWaiting: false,
        nonBlockingReplenishment: true,
      },
    },
  };
}

module.exports = {
  placeOrderIntegrated,
};
