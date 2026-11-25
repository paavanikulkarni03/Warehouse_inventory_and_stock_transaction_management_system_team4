const config = require('../../../config/env');
const { initializeSchema } = require('../schemaInit');

async function main() {
  const targetDb = process.argv[2] || config.db.database;
  const result = await initializeSchema(targetDb);
  console.log('Database schema initialized:', JSON.stringify(result, null, 2));
}

main().catch((err) => {
  console.error('Failed to initialize database schema:', err.message);
  process.exit(1);
});
