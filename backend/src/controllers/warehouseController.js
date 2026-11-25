const E1 = require('../engines/E1-allocation');
const E2 = require('../engines/E2-database');
const E4 = require('../engines/E4-web');

async function getWarehouses(_req, res, next) {
  try {
    const rows = await E2.listWarehouses();
    return E4.sendSuccess(res, { data: rows });
  } catch (err) {
    return next(err);
  }
}

async function getHubballiPresets(_req, res) {
  return E4.sendSuccess(res, {
    data: {
      city: 'Hubballi, Karnataka, India',
      bounds: E1.HUBBALLI_BOUNDS,
      presets: E1.HUBBALLI_LOCALITY_PRESETS,
      distanceNote: 'Distances are estimated straight-line Haversine distances (km) within Hubballi.',
    },
  });
}

async function createWarehouse(req, res, next) {
  try {
    const { name, type, latitude, longitude, address, status = 'ACTIVE' } = req.body;
    if (!name || !['MAIN', 'SUB'].includes(type)) {
      throw E4.validationError('name and type (MAIN or SUB) are required.');
    }
    const { result } = await E2.withTransaction(async (conn) => {
      const [ins] = await conn.execute(
        `INSERT INTO Warehouses (name, type, latitude, longitude, address, status) VALUES (?, ?, ?, ?, ?, ?)`,
        [name, type, latitude ?? null, longitude ?? null, address ?? null, status]
      );
      const warehouseId = ins.insertId;
      await conn.execute(
        `INSERT INTO Inventory (warehouse_id, product_id, total_stock, reserved_stock, quarantined_stock)
         SELECT ?, product_id, 0, 0, 0 FROM Products`,
        [warehouseId]
      );
      await E2.createAuditRecord(conn, {
        userId: req.user.userId,
        actionType: 'WAREHOUSE_CREATED',
        entityType: 'WAREHOUSES',
        entityId: warehouseId,
        details: { name, type, address },
      });
      return { warehouse_id: warehouseId, name, type, latitude, longitude, address, status };
    });
    return E4.sendSuccess(res, { statusCode: 201, message: 'Warehouse created.', data: result });
  } catch (err) {
    return next(err);
  }
}

async function updateWarehouse(req, res, next) {
  try {
    const allowed = ['name', 'type', 'latitude', 'longitude', 'address', 'status'];
    const sets = [];
    const params = [];
    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        sets.push(`${key} = ?`);
        params.push(req.body[key]);
      }
    }
    if (sets.length === 0) {
      throw E4.validationError('No updatable fields provided.');
    }
    const { result } = await E2.withTransaction(async (conn) => {
      params.push(Number(req.params.id));
      const [upd] = await conn.execute(`UPDATE Warehouses SET ${sets.join(', ')} WHERE warehouse_id = ?`, params);
      if (upd.affectedRows === 0) {
        const err = new Error('Warehouse not found.');
        err.statusCode = 404;
        throw err;
      }
      await E2.createAuditRecord(conn, {
        userId: req.user.userId,
        actionType: 'WAREHOUSE_UPDATED',
        entityType: 'WAREHOUSES',
        entityId: Number(req.params.id),
        details: req.body,
      });
      const [rows] = await conn.execute(`SELECT * FROM Warehouses WHERE warehouse_id = ?`, [Number(req.params.id)]);
      return rows[0];
    });
    return E4.sendSuccess(res, { message: 'Warehouse updated.', data: result });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getWarehouses,
  getHubballiPresets,
  createWarehouse,
  updateWarehouse,
};
