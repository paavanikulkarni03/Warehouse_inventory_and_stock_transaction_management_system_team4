const config = require('../../../config/env');
const { seedDatabase } = require('../seedImporter');
const { closeAllPools } = require('../pool');

async function main() {
  const targetDb = process.argv[2] || config.db.database;
  try {
    const result = await seedDatabase({ dbName: targetDb });
    console.log('Seed import completed:', JSON.stringify(result, null, 2));
  } finally {
    await closeAllPools();
  }
}

main().catch((err) => {
  console.error('Failed to seed database:', err.message);
  process.exit(1);
});
