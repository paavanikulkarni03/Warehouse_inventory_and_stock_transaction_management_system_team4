const crypto = require('crypto');
const request = require('supertest');
const jwt = require('jsonwebtoken');

// Ephemeral test-only JWT secret (no hardcoded credentials in repo)
process.env.JWT_SECRET = crypto.randomBytes(24).toString('hex');

jest.mock('../../E2-database', () => ({
  healthCheck: jest.fn().mockResolvedValue({ ok: true, database: 'mock_test_db', version: '8.0.mock' }),
  findUserById: jest.fn(),
  findUserByEmail: jest.fn(),
  listProducts: jest.fn(),
  getProductById: jest.fn(),
  getSubWarehouseInventorySnapshot: jest.fn(),
  listWarehouses: jest.fn(),
  listInventory: jest.fn(),
  getOrderById: jest.fn(),
  getOrderDeliveredAudit: jest.fn(),
  expireOverduePendingOrders: jest.fn().mockResolvedValue({ result: { expiredRequests: 0, cancelledOrders: [] } }),
  updateOrderStatusTransaction: jest.fn(),
  createReturnRequestTransaction: jest.fn(),
  inspectReturnTransaction: jest.fn(),
  getTransactionMetrics: jest.fn().mockReturnValue({ started: 0, committed: 0, rolledBack: 0 }),
  closeAllPools: jest.fn(),
}));

jest.mock('../../../services/orderOrchestrator', () => ({
  placeOrderIntegrated: jest.fn(),
}));

const E2 = require('../../E2-database');
const E4 = require('../index');
const { placeOrderIntegrated } = require('../../../services/orderOrchestrator');
const { createApp } = require('../../../app');

describe('E4 – Web Request–Response Engine (API Contract & RBAC)', () => {
  const app = createApp();
  const makeToken = (userId) => jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: '1h' });

  beforeEach(() => {
    jest.clearAllMocks();
    E4.resetWebMetrics();
  });

  test('returns 200 on health check and Hubballi presets', async () => {
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.success).toBe(true);

    const presetsRes = await request(app).get('/api/warehouses/presets');
    expect(presetsRes.status).toBe(200);
    expect(presetsRes.body.data.city).toMatch(/Hubballi/i);
    expect(presetsRes.body.data.presets.length).toBeGreaterThanOrEqual(5);
  });

  test('returns 401 when protected endpoint is accessed without JWT', async () => {
    const res = await request(app).get('/api/orders');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  test('returns 403 when CUSTOMER attempts ADMIN product creation', async () => {
    E2.findUserById.mockResolvedValue({
      user_id: 6,
      role_id: 1,
      role_name: 'CUSTOMER',
      name: 'Demo Customer',
      email: 'customer@warehouse.demo',
      status: 'ACTIVE',
      warehouse_id: null,
    });

    const res = await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${makeToken(6)}`)
      .send({ name: 'Test Oil 1L', category: 'Sunflower Oil', price: 150, reorder_threshold: 5 });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  test('enforces customer order isolation (403 on another customer order)', async () => {
    E2.findUserById.mockResolvedValue({
      user_id: 6,
      role_id: 1,
      role_name: 'CUSTOMER',
      name: 'Customer A',
      email: 'a@warehouse.demo',
      status: 'ACTIVE',
      warehouse_id: null,
    });
    E2.getOrderById.mockResolvedValue({
      order_id: 1099,
      customer_id: 99,
      warehouse_id: 2,
      status: 'CONFIRMED',
    });

    const res = await request(app)
      .get('/api/orders/1099')
      .set('Authorization', `Bearer ${makeToken(6)}`);

    expect(res.status).toBe(403);
  });

  test('enforces salesperson warehouse isolation on status update', async () => {
    E2.findUserById.mockResolvedValue({
      user_id: 2,
      role_id: 2,
      role_name: 'SALESPERSON',
      name: 'Sub 1 Salesperson',
      email: 'sales.sub1@warehouse.demo',
      status: 'ACTIVE',
      warehouse_id: 2,
    });
    const forbiddenErr = new Error('Forbidden: order belongs to warehouse 3');
    forbiddenErr.statusCode = 403;
    E2.updateOrderStatusTransaction.mockRejectedValue(forbiddenErr);

    const res = await request(app)
      .patch('/api/orders/1002/status')
      .set('Authorization', `Bearer ${makeToken(2)}`)
      .send({ status: 'DELIVERED' });

    expect(res.status).toBe(403);
    expect(E2.updateOrderStatusTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ expectedWarehouseId: 2 })
    );
  });

  test('validates Hubballi location & COD on checkout and delegates to orchestrator', async () => {
    E2.findUserById.mockResolvedValue({
      user_id: 6,
      role_id: 1,
      role_name: 'CUSTOMER',
      name: 'Customer',
      email: 'customer@warehouse.demo',
      status: 'ACTIVE',
      warehouse_id: null,
    });

    // Reject missing Hubballi coordinates
    const badRes = await request(app)
      .post('/api/orders/checkout')
      .set('Authorization', `Bearer ${makeToken(6)}`)
      .send({
        deliveryAddress: 'Vidyanagar, Hubballi',
        paymentMethod: 'COD',
        items: [{ productId: 1, quantity: 2 }],
      });
    expect(badRes.status).toBe(400);

    // Reject non-COD payment
    const cardRes = await request(app)
      .post('/api/orders/checkout')
      .set('Authorization', `Bearer ${makeToken(6)}`)
      .send({
        deliveryAddress: 'Vidyanagar, Hubballi',
        localityPreset: 'vidyanagar',
        paymentMethod: 'CARD',
        items: [{ productId: 1, quantity: 2 }],
      });
    expect(cardRes.status).toBe(400);

    placeOrderIntegrated.mockResolvedValue({
      mode: 'ALLOCATED',
      order: { orderId: 1004, warehouseId: 2, status: 'CONFIRMED' },
      outcomes: {},
    });

    const okRes = await request(app)
      .post('/api/orders/checkout')
      .set('Authorization', `Bearer ${makeToken(6)}`)
      .send({
        deliveryAddress: 'Vidyanagar, Hubballi',
        localityPreset: 'vidyanagar',
        paymentMethod: 'COD',
        items: [{ productId: 1, quantity: 2 }],
      });
    expect(okRes.status).toBe(201);
    expect(okRes.body.data.order.warehouseId).toBe(2);
    expect(E4.getWebMetrics().totalRequests).toBe(3);
  });

  test('returns 404 for unknown routes', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
  });
});
