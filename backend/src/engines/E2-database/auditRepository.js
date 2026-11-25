const { getPool } = require('./pool');

/**
 * Inserts an immutable audit trail entry. userId may be null for system actions.
 * @param {import('mysql2/promise').PoolConnection|import('mysql2/promise').Pool} executor
 * @param {{ userId?: number|null, actionType: string, entityType: string, entityId: number, details?: string|object|null }} entry
 * @returns {Promise<number>} Inserted audit_id
 */
async function createAuditRecord(executor, { userId = null, actionType, entityType, entityId, details = null }) {
  const serializedDetails =
    details === null || details === undefined
      ? null
      : typeof details === 'string'
        ? details
        : JSON.stringify(details);

  const [res] = await executor.execute(
    `INSERT INTO Audit_Records (user_id, action_type, entity_type, entity_id, details)
     VALUES (?, ?, ?, ?, ?)`,
    [userId, actionType, entityType, entityId, serializedDetails]
  );
  return res.insertId;
}

/**
 * Fetches the authoritative delivery timestamp from ORDER_DELIVERED audit records.
 * Returns null if no ORDER_DELIVERED record exists.
 *
 * @param {number} orderId
 * @param {import('mysql2/promise').PoolConnection|import('mysql2/promise').Pool} [executor]
 * @returns {Promise<{ deliveredAt: Date, auditId: number } | null>}
 */
async function getOrderDeliveredAudit(orderId, executor = getPool()) {
  const [rows] = await executor.execute(
    `SELECT audit_id, timestamp
     FROM Audit_Records
     WHERE entity_type = 'ORDERS'
       AND entity_id = ?
       AND action_type = 'ORDER_DELIVERED'
     ORDER BY timestamp DESC, audit_id DESC
     LIMIT 1`,
    [orderId]
  );
  if (rows.length === 0) return null;
  return {
    auditId: rows[0].audit_id,
    deliveredAt: new Date(rows[0].timestamp),
  };
}

/**
 * Lists audit records with optional filters.
 * @param {{ entityType?: string, actionType?: string, userId?: number, limit?: number }} [filters]
 * @param {import('mysql2/promise').PoolConnection|import('mysql2/promise').Pool} [executor]
 */
async function listAuditRecords(filters = {}, executor = getPool()) {
  const conditions = [];
  const params = [];

  if (filters.entityType) {
    conditions.push('a.entity_type = ?');
    params.push(filters.entityType);
  }
  if (filters.actionType) {
    conditions.push('a.action_type = ?');
    params.push(filters.actionType);
  }
  if (filters.userId !== undefined && filters.userId !== null) {
    conditions.push('a.user_id = ?');
    params.push(Number(filters.userId));
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(Math.max(Number(filters.limit || 100), 1), 500);

  const [rows] = await executor.execute(
    `SELECT a.audit_id, a.user_id, u.name AS actor_name, a.action_type, a.entity_type,
            a.entity_id, a.details, a.timestamp
     FROM Audit_Records a
     LEFT JOIN Users u ON u.user_id = a.user_id
     ${whereClause}
     ORDER BY a.timestamp DESC, a.audit_id DESC
     LIMIT ${limit}`,
    params
  );
  return rows;
}

module.exports = {
  createAuditRecord,
  getOrderDeliveredAudit,
  listAuditRecords,
};
