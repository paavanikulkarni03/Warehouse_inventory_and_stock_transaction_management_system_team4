const fs = require('fs');
const path = require('path');
const bcrypt = require('bcrypt');
const { parse } = require('csv-parse/sync');
const config = require('../../config/env');
const { assertSafeDbName, getPool } = require('./pool');

const CSV_DIR = path.resolve(__dirname, '../../../../database/seeds/csv_tables');

/**
 * Converts blank CSV cells to SQL NULL.
 * @param {string|null|undefined} value
 * @returns {string|null}
 */
function nullIfEmpty(value) {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * Reads and parses a supplied CSV file into objects.
 * @param {string} filename
 * @returns {Array<Record<string, string>>}
 */
function readCsv(filename) {
  const fullPath = path.join(CSV_DIR, filename);
  const raw = fs.readFileSync(fullPath, 'utf8');
  return parse(raw, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });
}

/**
 * Seeds all 12 relational tables in strict foreign-key dependency order.
 * Reconciles CSV differences:
 * - RETURNS.csv `condition` -> Returns.condition_status
 * - USERS.csv `GENERATE_BCRYPT_HASH_ON_SETUP` -> real bcrypt hash of DEMO_SEED_PASSWORD
 * - Empty nullable fields -> SQL NULL
 *
 * @param {{ dbName?: string, demoPassword?: string }} [options]
 * @returns {Promise<{ database: string, imported: Record<string, number> }>}
 */
async function seedDatabase(options = {}) {
  const dbName = assertSafeDbName(options.dbName || config.db.database);
  const demoPassword = options.demoPassword || config.seed.demoPassword;
  if (!demoPassword || demoPassword.startsWith('REPLACE_WITH_')) {
    throw new Error('DEMO_SEED_PASSWORD must be configured in .env (non-placeholder) before seeding Users.');
  }
  const pool = getPool(dbName);
  const conn = await pool.getConnection();
  const imported = {};

  try {
    await conn.beginTransaction();

    const demoHash = await bcrypt.hash(demoPassword, config.auth.bcryptSaltRounds);

    // 1. Roles
    const roles = readCsv('ROLES.csv');
    for (const r of roles) {
      await conn.execute(
        `INSERT IGNORE INTO Roles (role_id, role_name, description) VALUES (?, ?, ?)`,
        [Number(r.role_id), r.role_name, nullIfEmpty(r.description)]
      );
    }
    imported.Roles = roles.length;

    // 2. Warehouses
    const warehouses = readCsv('WAREHOUSES.csv');
    for (const w of warehouses) {
      await conn.execute(
        `INSERT IGNORE INTO Warehouses (warehouse_id, name, type, latitude, longitude, address, status)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          Number(w.warehouse_id),
          w.name,
          w.type,
          Number(w.latitude),
          Number(w.longitude),
          nullIfEmpty(w.address),
          w.status,
        ]
      );
    }
    imported.Warehouses = warehouses.length;

    // 3. Users (bcrypt hash generation + nullable warehouse_id)
    const users = readCsv('USERS.csv');
    for (const u of users) {
      const passwordHash =
        u.password_hash === 'GENERATE_BCRYPT_HASH_ON_SETUP' || !u.password_hash.startsWith('$2')
          ? demoHash
          : u.password_hash;
      const whId = nullIfEmpty(u.warehouse_id);
      await conn.execute(
        `INSERT IGNORE INTO Users (user_id, role_id, name, email, password_hash, status, warehouse_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          Number(u.user_id),
          Number(u.role_id),
          u.name,
          u.email,
          passwordHash,
          u.status,
          whId === null ? null : Number(whId),
        ]
      );
    }
    imported.Users = users.length;

    // 4. Products (6 columns preserved)
    const products = readCsv('PRODUCTS.csv');
    for (const p of products) {
      await conn.execute(
        `INSERT IGNORE INTO Products (product_id, name, category, price, reorder_threshold, status)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          Number(p.product_id),
          p.name,
          p.category,
          Number(p.price),
          Number(p.reorder_threshold),
          p.status,
        ]
      );
    }
    imported.Products = products.length;

    // 5. Inventory
    const inventory = readCsv('INVENTORY.csv');
    for (const inv of inventory) {
      await conn.execute(
        `INSERT IGNORE INTO Inventory (inventory_id, warehouse_id, product_id, total_stock, reserved_stock, quarantined_stock, last_updated)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          Number(inv.inventory_id),
          Number(inv.warehouse_id),
          Number(inv.product_id),
          Number(inv.total_stock),
          Number(inv.reserved_stock),
          Number(inv.quarantined_stock),
          inv.last_updated,
        ]
      );
    }
    imported.Inventory = inventory.length;

    // 6. Orders
    const orders = readCsv('ORDERS.csv');
    for (const o of orders) {
      const whId = nullIfEmpty(o.warehouse_id);
      await conn.execute(
        `INSERT IGNORE INTO Orders (order_id, customer_id, warehouse_id, order_date, status, payment_method, payment_status, delivery_address)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          Number(o.order_id),
          Number(o.customer_id),
          whId === null ? null : Number(whId),
          o.order_date,
          o.status,
          o.payment_method,
          o.payment_status,
          o.delivery_address,
        ]
      );
    }
    imported.Orders = orders.length;

    // 7. Order_Items
    const orderItems = readCsv('ORDER_ITEMS.csv');
    for (const oi of orderItems) {
      await conn.execute(
        `INSERT IGNORE INTO Order_Items (order_item_id, order_id, product_id, quantity, unit_price)
         VALUES (?, ?, ?, ?, ?)`,
        [
          Number(oi.order_item_id),
          Number(oi.order_id),
          Number(oi.product_id),
          Number(oi.quantity),
          Number(oi.unit_price),
        ]
      );
    }
    imported.Order_Items = orderItems.length;

    // 8. Reservations
    const reservations = readCsv('RESERVATIONS.csv');
    for (const res of reservations) {
      await conn.execute(
        `INSERT IGNORE INTO Reservations (reservation_id, order_item_id, warehouse_id, quantity, status, reserved_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          Number(res.reservation_id),
          Number(res.order_item_id),
          Number(res.warehouse_id),
          Number(res.quantity),
          res.status,
          res.reserved_at,
        ]
      );
    }
    imported.Reservations = reservations.length;

    // 9. Returns (maps CSV `condition` -> SQL `condition_status`)
    const returns = readCsv('RETURNS.csv');
    for (const ret of returns) {
      const conditionStatus = ret.condition_status ?? ret.condition;
      await conn.execute(
        `INSERT IGNORE INTO Returns (return_id, order_item_id, warehouse_id, quantity, condition_status, disposition, request_date, inspection_date, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          Number(ret.return_id),
          Number(ret.order_item_id),
          Number(ret.warehouse_id),
          Number(ret.quantity),
          conditionStatus,
          ret.disposition,
          ret.request_date,
          nullIfEmpty(ret.inspection_date),
          ret.status,
        ]
      );
    }
    imported.Returns = returns.length;

    // 10. Replenishment_Requests
    const replenishments = readCsv('REPLENISHMENT_REQUESTS.csv');
    for (const rep of replenishments) {
      await conn.execute(
        `INSERT IGNORE INTO Replenishment_Requests
         (request_id, order_item_id, requesting_warehouse_id, source_warehouse_id, quantity, status, requested_at, deadline_at, fulfilled_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          Number(rep.request_id),
          Number(rep.order_item_id),
          Number(rep.requesting_warehouse_id),
          Number(rep.source_warehouse_id),
          Number(rep.quantity),
          rep.status,
          rep.requested_at,
          rep.deadline_at,
          nullIfEmpty(rep.fulfilled_at),
        ]
      );
    }
    imported.Replenishment_Requests = replenishments.length;

    // 11. Stock_Transfers
    const transfers = readCsv('STOCK_TRANSFERS.csv');
    for (const st of transfers) {
      await conn.execute(
        `INSERT IGNORE INTO Stock_Transfers
         (transfer_id, source_warehouse_id, target_warehouse_id, product_id, quantity, status, created_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          Number(st.transfer_id),
          Number(st.source_warehouse_id),
          Number(st.target_warehouse_id),
          Number(st.product_id),
          Number(st.quantity),
          st.status,
          st.created_at,
          nullIfEmpty(st.completed_at),
        ]
      );
    }
    imported.Stock_Transfers = transfers.length;

    // 12. Audit_Records
    const audits = readCsv('AUDIT_RECORDS.csv');
    for (const a of audits) {
      const uid = nullIfEmpty(a.user_id);
      await conn.execute(
        `INSERT IGNORE INTO Audit_Records (audit_id, user_id, action_type, entity_type, entity_id, details, timestamp)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          Number(a.audit_id),
          uid === null ? null : Number(uid),
          a.action_type,
          a.entity_type,
          Number(a.entity_id),
          nullIfEmpty(a.details),
          a.timestamp,
        ]
      );
    }
    imported.Audit_Records = audits.length;

    await conn.commit();
    return { database: dbName, imported };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Resets and re-seeds ONLY the isolated test database. Refuses to run against dev database.
 * @returns {Promise<{ database: string, imported: Record<string, number> }>}
 */
async function resetTestDatabase(options = {}) {
  const testDb = assertSafeDbName(config.db.testDatabase);
  if (testDb === config.db.devDatabase) {
    throw new Error('Safety guard: DB_TEST_NAME must not match DB_NAME');
  }

  const pool = getPool(testDb);
  const conn = await pool.getConnection();
  try {
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    const tablesInReverseOrder = [
      'Audit_Records',
      'Stock_Transfers',
      'Replenishment_Requests',
      'Returns',
      'Reservations',
      'Order_Items',
      'Orders',
      'Inventory',
      'Products',
      'Users',
      'Warehouses',
      'Roles',
    ];
    for (const table of tablesInReverseOrder) {
      await conn.query(`TRUNCATE TABLE \`${table}\``);
    }
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');
  } finally {
    conn.release();
  }

  return seedDatabase({ dbName: testDb, demoPassword: options.demoPassword });
}

module.exports = {
  seedDatabase,
  resetTestDatabase,
  readCsv,
  nullIfEmpty,
};
