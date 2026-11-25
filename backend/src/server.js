const config = require('./config/env');
const { createApp } = require('./app');
const E2 = require('./engines/E2-database');
const E3 = require('./engines/E3-concurrency');

const app = createApp();

const server = app.listen(config.port, () => {
  console.log(`Warehouse Inventory API listening on http://localhost:${config.port} (${config.nodeEnv})`);
});

// Reliable DB-backed 2-hour pending replenishment expiry scheduler
const scheduler = E3.startReplenishmentExpiryScheduler(
  () => E2.expireOverduePendingOrders({ actorUserId: null }),
  config.replenishment.pollIntervalMs
);

async function shutdown() {
  scheduler.stop();
  server.close(async () => {
    await E2.closeAllPools();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
