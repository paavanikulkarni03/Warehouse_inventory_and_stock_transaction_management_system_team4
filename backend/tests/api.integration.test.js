const crypto = require('crypto');
const request = require('supertest');
const config = require('../src/config/env');
const E2 = require('../src/engines/E2-database');
const { createApp } = require('../src/app');

jest.setTimeout(30000);

describe('Full End-to-End API Integration Tests (Real MySQL Test DB)', () => {
  const app = createApp();
  const testDb = config.db.testDatabase;
  const ephemeralDemoPassword =
    config.seed.demoPassword && !config.seed.demoPassword.startsWith('REPLACE_WITH_')
      ? config.seed.demoPassword
      : crypto.randomBytes(12).toString('hex');

  beforeAll(async () => {
    if (!process.env.JWT_SECRET || process.env.JWT_SECRET.startsWith('REPLACE_WITH_')) {
      process.env.JWT_SECRET = crypto.randomBytes(24).toString('hex');
    }
    await E2.initializeSchema(testDb);
  });

  beforeEach(async () => {
    await E2.resetTestDatabase({ demoPassword: ephemeralDemoPassword });
  });

  afterAll(async () => {
    await E2.closeAllPools();
  });

  test('valid registration, duplicate email rejection, invalid password, and login', async () => {
    const regPassword = crypto.randomBytes(8).toString('hex');
    const regRes = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Hubballi Buyer', email: 'buyer.hubballi@example.test', password: regPassword });
    expect(regRes.status).toBe(201);
    expect(regRes.body.data.token).toBeTruthy();

    const dupRes = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Duplicate', email: 'buyer.hubballi@example.test', password: regPassword });
    expect(dupRes.status).toBe(409);

    const badLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'buyer.hubballi@example.test', password: 'wrong-password' });
    expect(badLogin.status).toBe(401);

    const okLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'buyer.hubballi@example.test', password: regPassword });
    expect(okLogin.status).toBe(200);
  });

  test('full customer-to-order-to-delivery-to-return lifecycle against Hubballi warehouses', async () => {
    const custLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'customer@warehouse.demo', password: ephemeralDemoPassword });
    const custToken = custLogin.body.data.token;

    const searchRes = await request(app).get('/api/products?search=Sunflower');
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.length).toBeGreaterThanOrEqual(2);

    const checkoutRes = await request(app)
      .post('/api/orders/checkout')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        deliveryAddress: 'Vidyanagar Main Road, Hubballi, Karnataka',
        localityPreset: 'vidyanagar',
        paymentMethod: 'COD',
        items: [{ productId: 1, quantity: 3 }],
      });
    expect(checkoutRes.status).toBe(201);
    expect(checkoutRes.body.data.mode).toBe('ALLOCATED');
    const orderId = checkoutRes.body.data.order.orderId;
    const orderItemId = checkoutRes.body.data.order.items[0].orderItemId;

    // Assigned salesperson (Sub-Warehouse 1 = warehouse_id 2) delivers order
    const salesLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'sales.sub1@warehouse.demo', password: ephemeralDemoPassword });
    const salesToken = salesLogin.body.data.token;

    const deliverRes = await request(app)
      .patch(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${salesToken}`)
      .send({ status: 'DELIVERED' });
    expect(deliverRes.status).toBe(200);
    expect(deliverRes.body.data.paymentStatus).toBe('PAID');

    // Customer submits return within 7 days
    const retRes = await request(app)
      .post('/api/returns')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ orderItemId, quantity: 1 });
    expect(retRes.status).toBe(201);

    // Staff checks E1 return ranking and restocks GOOD return
    const rankRes = await request(app)
      .get(`/api/returns/${retRes.body.data.returnId}/recommendations`)
      .set('Authorization', `Bearer ${salesToken}`);
    expect(rankRes.status).toBe(200);
    expect(rankRes.body.data.rankings.length).toBe(3);

    const inspRes = await request(app)
      .patch(`/api/returns/${retRes.body.data.returnId}/inspect`)
      .set('Authorization', `Bearer ${salesToken}`)
      .send({ conditionStatus: 'GOOD', disposition: 'RESTOCK' });
    expect(inspRes.status).toBe(200);
  });
});
