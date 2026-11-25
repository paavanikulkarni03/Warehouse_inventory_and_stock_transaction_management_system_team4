const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const isTest = process.env.NODE_ENV === 'test';

const config = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isTest,
  port: Number(process.env.PORT || 4000),
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || '',
    password: process.env.DB_PASSWORD || '',
    database: isTest
      ? process.env.DB_TEST_NAME || 'warehouse_inventory_test_db'
      : process.env.DB_NAME || 'warehouse_inventory_db',
    devDatabase: process.env.DB_NAME || 'warehouse_inventory_db',
    testDatabase: process.env.DB_TEST_NAME || 'warehouse_inventory_test_db',
    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 10),
  },
  auth: {
    jwtSecret: process.env.JWT_SECRET || '',
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
    bcryptSaltRounds: Number(process.env.BCRYPT_SALT_ROUNDS || 10),
  },
  seed: {
    demoPassword: process.env.DEMO_SEED_PASSWORD || '',
  },
  replenishment: {
    expiryMinutes: Number(process.env.REPLENISHMENT_EXPIRY_MINUTES || 120),
    pollIntervalMs: Number(process.env.REPLENISHMENT_EXPIRY_POLL_MS || 60000),
  },
};

module.exports = config;
