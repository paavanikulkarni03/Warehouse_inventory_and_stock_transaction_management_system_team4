const E2 = require('../engines/E2-database');

async function listRoles() {
  const pool = E2.getPool();
  const [rows] = await pool.execute(`SELECT role_id, role_name, description FROM Roles ORDER BY role_id ASC`);
  return rows;
}

async function listUsers() {
  const pool = E2.getPool();
  const [rows] = await pool.execute(
    `SELECT u.user_id, u.role_id, r.role_name, u.name, u.email, u.status, u.warehouse_id, w.name AS warehouse_name
     FROM Users u
     JOIN Roles r ON r.role_id = u.role_id
     LEFT JOIN Warehouses w ON w.warehouse_id = u.warehouse_id
     ORDER BY u.user_id ASC`
  );
  return rows;
}

async function updateUserAccount(userId, { roleId, warehouseId, status }, actorUserId) {
  return E2.withTransaction(async (conn) => {
    const sets = [];
    const params = [];
    if (roleId !== undefined) {
      sets.push('role_id = ?');
      params.push(Number(roleId));
    }
    if (warehouseId !== undefined) {
      sets.push('warehouse_id = ?');
      params.push(warehouseId === null || warehouseId === '' ? null : Number(warehouseId));
    }
    if (status !== undefined) {
      sets.push('status = ?');
      params.push(status);
    }
    if (sets.length > 0) {
      params.push(Number(userId));
      const [res] = await conn.execute(`UPDATE Users SET ${sets.join(', ')} WHERE user_id = ?`, params);
      if (res.affectedRows === 0) {
        const err = new Error(`User ${userId} not found`);
        err.statusCode = 404;
        throw err;
      }
      await E2.createAuditRecord(conn, {
        userId: actorUserId,
        actionType: 'USER_UPDATED',
        entityType: 'USERS',
        entityId: Number(userId),
        details: { roleId, warehouseId, status },
      });
    }
    return E2.findUserById(userId, conn);
  });
}

module.exports = {
  listRoles,
  listUsers,
  updateUserAccount,
};
