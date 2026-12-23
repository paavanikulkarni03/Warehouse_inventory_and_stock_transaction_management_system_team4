const crypto = require('crypto');
const bcrypt = require('bcrypt');
const config = require('../../../config/env');
const E2 = require('../index');

jest.setTimeout(30000);

describe('E2 – Database and Transaction Management Engine (MySQL 8.0)', () => {
  const testDb = config.db.testDatabase;
  const ephemeralTestPassword =
    config.seed.demoPassword && !config.seed.demoPassword.startsWith('REPLACE_WITH_')
      ? config.seed.demoPassword
      : crypto.randomBytes(12).toString('hex');

  beforeAll(async () => {
    await E2.initializeSchema(testDb);
  });

  beforeEach(async () => {
    await E2.resetTestDatabase({ demoPassword: ephemeralTestPassword });
    E2.resetTransactionMetrics();
  });

  afterAll(async () => {
    await E2.closeAllPools();
  });

  test('initializes 12 tables and imports reconciled seed data with valid bcrypt hashes', async () => {
    const pool = E2.getPool(testDb);
    const [tables] = await pool.query('SHOW TABLES');
    expect(tables).toHaveLength(12);

    const [invRows] = await pool.query('SELECT COUNT(*) AS cnt FROM Inventory');
    expect(invRows[0].cnt).toBe(36);

    const [retRows] = await pool.query('SELECT return_id, condition_status, disposition FROM Returns ORDER BY return_id');
    expect(retRows).toEqual([
      { return_id: 4001, condition_status: 'GOOD', disposition: 'RESTOCK' },
      { return_id: 4002, condition_status: 'DAMAGED', disposition: 'QUARANTINE' },
    ]);

    const admin = await E2.findUserByEmail('admin@warehouse.demo', pool);
    expect(admin).toBeTruthy();
    expect(admin.warehouse_id).toBeNull();
    expect(await bcrypt.compare(ephemeralTestPassword, admin.password_hash)).toBe(true);
  });

  test('atomically creates allocated order, reservations, inventory updates, and audit records', async () => {
    // Sub-Warehouse 2 (warehouse_id=2): product 1 has total=46, reserved=0, quarantined=0, reorder_threshold=8
    const outcome = await E2.createAllocatedOrderTransaction({
      customerId: 6,
      warehouseId: 2,
      deliveryAddress: 'Vidyanagar, Hubballi, Karnataka',
      items: [{ productId: 1, quantity: 5 }],
      dbName: testDb,
    });

    expect(outcome.transactionStatus).toBe('COMMITTED');
    expect(outcome.orderId).toBeGreaterThan(1000);
    expect(outcome.reservations).toHaveLength(1);
    expect(outcome.stockBefore[0].availableStock).toBe(46);
    expect(outcome.stockAfter[0].reservedStock).toBe(5);
    expect(outcome.stockAfter[0].availableStock).toBe(41);
    expect(outcome.auditIds.length).toBeGreaterThanOrEqual(2);

    const order = await E2.getOrderById(outcome.orderId, E2.getPool(testDb));
    expect(order.status).toBe('CONFIRMED');
    expect(order.order_total).toBe(5 * 145);
  });

  test('enforces strict > reorder_threshold rule and rolls back completely on violation', async () => {
    const pool = E2.getPool(testDb);
    const [beforeOrders] = await pool.query('SELECT COUNT(*) AS cnt FROM Orders');
    const [beforeResv] = await pool.query('SELECT COUNT(*) AS cnt FROM Reservations');

    // Sub-Warehouse 2 product 2: available=30, reorder_threshold=8. Requesting 22 leaves 8 (not > 8) -> must fail
    await expect(
      E2.createAllocatedOrderTransaction({
        customerId: 6,
        warehouseId: 2,
        deliveryAddress: 'Keshwapur, Hubballi, Karnataka',
        items: [{ productId: 2, quantity: 22 }],
        dbName: testDb,
      })
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_ELIGIBLE_STOCK' });

    const [afterOrders] = await pool.query('SELECT COUNT(*) AS cnt FROM Orders');
    const [afterResv] = await pool.query('SELECT COUNT(*) AS cnt FROM Reservations');
    expect(afterOrders[0].cnt).toBe(beforeOrders[0].cnt);
    expect(afterResv[0].cnt).toBe(beforeResv[0].cnt);
  });

  test('leaves zero partial writes when transaction fails before commit', async () => {
    const pool = E2.getPool(testDb);
    const [beforeOrders] = await pool.query('SELECT COUNT(*) AS cnt FROM Orders');
    const [beforeInv] = await pool.query(
      'SELECT reserved_stock FROM Inventory WHERE warehouse_id = 2 AND product_id = 1'
    );

    await expect(
      E2.createAllocatedOrderTransaction({
        customerId: 6,
        warehouseId: 2,
        deliveryAddress: 'Deshpande Nagar, Hubballi, Karnataka',
        items: [{ productId: 1, quantity: 3 }],
        injectFailureBeforeCommit: true,
        dbName: testDb,
      })
    ).rejects.toThrow('INJECTED_TRANSACTION_FAILURE_FOR_ROLLBACK_TEST');

    const [afterOrders] = await pool.query('SELECT COUNT(*) AS cnt FROM Orders');
    const [afterInv] = await pool.query(
      'SELECT reserved_stock FROM Inventory WHERE warehouse_id = 2 AND product_id = 1'
    );
    expect(afterOrders[0].cnt).toBe(beforeOrders[0].cnt);
    expect(afterInv[0].reserved_stock).toBe(beforeInv[0].reserved_stock);
  });

  test('prevents overselling under concurrent MySQL InnoDB reservations (SELECT FOR UPDATE)', async () => {
    // Sub-Warehouse 2 product 1: total=46, reorder_threshold=8 -> max reservable = 37 units.
    // 6 concurrent orders each requesting 15 units -> at most 2 orders (30 units) can succeed!
    const attempts = Array.from({ length: 6 }, (_, idx) =>
      E2.createAllocatedOrderTransaction({
        customerId: 6,
        warehouseId: 2,
        deliveryAddress: `Concurrent Customer #${idx + 1}, Hubballi, Karnataka`,
        items: [{ productId: 1, quantity: 15 }],
        dbName: testDb,
      })
    );

    const results = await Promise.allSettled(attempts);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled.length).toBe(2);
    expect(rejected.length).toBe(4);

    const pool = E2.getPool(testDb);
    const [inv] = await pool.query(
      'SELECT total_stock, reserved_stock, quarantined_stock, (total_stock - reserved_stock - quarantined_stock) AS available_stock FROM Inventory WHERE warehouse_id = 2 AND product_id = 1'
    );
    expect(inv[0].reserved_stock).toBe(30);
    expect(inv[0].available_stock).toBe(16);
    expect(inv[0].available_stock).toBeGreaterThan(8);
  });

  test('creates pending replenishment without locks and cancels overdue orders (>2h) via DB check', async () => {
    const pending = await E2.createPendingReplenishmentOrderTransaction({
      customerId: 6,
      requestingWarehouseId: 2,
      sourceWarehouseId: 1,
      deliveryAddress: 'Unkal, Hubballi, Karnataka',
      items: [{ productId: 2, quantity: 25, shortfallQuantity: 25 }],
      expiryMinutes: -5, // Already expired in DB for deterministic expiry test
      dbName: testDb,
    });

    expect(pending.status).toBe('PENDING_REPLENISHMENT');
    const pool = E2.getPool(testDb);
    const [inv] = await pool.query(
      'SELECT reserved_stock FROM Inventory WHERE warehouse_id = 2 AND product_id = 2'
    );
    expect(inv[0].reserved_stock).toBe(0);

    const { result: expiryResult } = await E2.expireOverduePendingOrders({ dbName: testDb });
    expect(expiryResult.cancelledOrders).toContain(pending.orderId);

    const updatedOrder = await E2.getOrderById(pending.orderId, pool);
    expect(updatedOrder.status).toBe('CANCELLED');
  });

  test('tracks ORDER_DELIVERED audit timestamp for 7-day return window and quarantines damaged returns', async () => {
    const order = await E2.createAllocatedOrderTransaction({
      customerId: 6,
      warehouseId: 2,
      deliveryAddress: 'Gokul Road, Hubballi, Karnataka',
      items: [{ productId: 3, quantity: 2 }],
      dbName: testDb,
    });

    const { result: delivered } = await E2.updateOrderStatusTransaction({
      orderId: order.orderId,
      newStatus: 'DELIVERED',
      actorUserId: 2,
      expectedWarehouseId: 2,
      dbName: testDb,
    });
    expect(delivered.status).toBe('DELIVERED');
    expect(delivered.paymentStatus).toBe('PAID');

    const orderItemId = order.items[0].orderItemId;
    const { result: retReq } = await E2.createReturnRequestTransaction({
      orderItemId,
      quantity: 1,
      customerId: 6,
      dbName: testDb,
    });
    expect(retReq.status).toBe('REQUESTED');
    expect(retReq.needsVerification).toBe(false);

    const { result: inspected } = await E2.inspectReturnTransaction({
      returnId: retReq.returnId,
      conditionStatus: 'DAMAGED',
      disposition: 'QUARANTINE',
      actorUserId: 2,
      expectedWarehouseId: 2,
      dbName: testDb,
    });
    expect(inspected.status).toBe('INSPECTED');

    const pool = E2.getPool(testDb);
    const [inv] = await pool.query(
      'SELECT total_stock, reserved_stock, quarantined_stock, (total_stock - reserved_stock - quarantined_stock) AS available_stock FROM Inventory WHERE warehouse_id = 2 AND product_id = 3'
    );
    // Initial WH2 P3 total=33. Delivered 2 -> total=31, available=31. Quarantined 1 -> total=32, quarantined=1, available=31.
    expect(inv[0].total_stock).toBe(32);
    expect(inv[0].quarantined_stock).toBe(1);
    expect(inv[0].available_stock).toBe(31);
  });

  test('flags return as NEEDS_VERIFICATION if ORDER_DELIVERED audit record is missing', async () => {
    const pool = E2.getPool(testDb);
    // Remove ORDER_DELIVERED audit record for seeded delivered order 1001
    await pool.execute(
      `DELETE FROM Audit_Records WHERE entity_type = 'ORDERS' AND entity_id = 1001 AND action_type = 'ORDER_DELIVERED'`
    );

    const { result: retReq } = await E2.createReturnRequestTransaction({
      orderItemId: 2001,
      quantity: 1,
      customerId: 6,
      dbName: testDb,
    });
    expect(retReq.status).toBe('NEEDS_VERIFICATION');
    expect(retReq.needsVerification).toBe(true);
  });
});
