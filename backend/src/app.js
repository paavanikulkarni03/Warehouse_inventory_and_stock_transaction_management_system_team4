const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const config = require('./config/env');
const E2 = require('./engines/E2-database');
const E4 = require('./engines/E4-web');

const authRoutes = require('./routes/authRoutes');
const productRoutes = require('./routes/productRoutes');
const warehouseRoutes = require('./routes/warehouseRoutes');
const inventoryRoutes = require('./routes/inventoryRoutes');
const orderRoutes = require('./routes/orderRoutes');
const returnRoutes = require('./routes/returnRoutes');
const replenishmentRoutes = require('./routes/replenishmentRoutes');
const transferRoutes = require('./routes/transferRoutes');
const adminRoutes = require('./routes/adminRoutes');

function createApp() {
  const app = express();

  app.use(helmet());
  app.use(cors({ origin: config.frontendUrl, credentials: false }));
  app.use(express.json({ limit: '1mb' }));
  app.use(E4.requestMetricsMiddleware);

  app.get('/api/health', async (_req, res) => {
    try {
      const dbHealth = await E2.healthCheck();
      return E4.sendSuccess(res, {
        message: 'Service healthy',
        data: { status: 'UP', service: 'warehouse-inventory-api', db: dbHealth },
      });
    } catch (err) {
      return E4.sendError(res, {
        statusCode: 503,
        code: 'DB_UNAVAILABLE',
        message: 'API running, database connection unavailable (configure .env credentials).',
        details: err.message,
      });
    }
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/products', productRoutes);
  app.use('/api/warehouses', warehouseRoutes);
  app.use('/api/inventory', inventoryRoutes);
  app.use('/api/orders', orderRoutes);
  app.use('/api/returns', returnRoutes);
  app.use('/api/replenishments', replenishmentRoutes);
  app.use('/api/transfers', transferRoutes);
  app.use('/api', adminRoutes);

  app.use(E4.notFoundHandler);
  app.use(E4.errorHandler);

  return app;
}

module.exports = { createApp };
