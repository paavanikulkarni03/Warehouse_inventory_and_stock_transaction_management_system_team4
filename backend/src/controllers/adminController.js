const bcrypt = require('bcrypt');
const config = require('../config/env');
const E1 = require('../engines/E1-allocation');
const E2 = require('../engines/E2-database');
const E3 = require('../engines/E3-concurrency');
const E4 = require('../engines/E4-web');
const userRepo = require('../repositories/userRepository');
const orderQueryRepo = require('../repositories/orderQueryRepository');

async function getRoles(_req, res, next) {
  try {
    const roles = await userRepo.listRoles();
    return E4.sendSuccess(res, { data: roles });
  } catch (err) {
    return next(err);
  }
}

async function getUsers(_req, res, next) {
  try {
    const users = await userRepo.listUsers();
    return E4.sendSuccess(res, { data: users });
  } catch (err) {
    return next(err);
  }
}

async function createStaffOrUser(req, res, next) {
  try {
    const { name, email, password, roleId, warehouseId = null } = req.body;
    if (!name || !email || !password || !roleId) {
      throw E4.validationError('name, email, password, and roleId are required.');
    }
    const existing = await E2.findUserByEmail(String(email).trim().toLowerCase());
    if (existing) {
      return E4.sendError(res, { statusCode: 409, code: 'EMAIL_EXISTS', message: 'Email already exists.' });
    }
    const passwordHash = await bcrypt.hash(String(password), config.auth.bcryptSaltRounds);
    const { result } = await E2.createUser({
      roleId: Number(roleId),
      name: String(name).trim(),
      email: String(email).trim().toLowerCase(),
      passwordHash,
      warehouseId: warehouseId === '' || warehouseId === null ? null : Number(warehouseId),
    });
    return E4.sendSuccess(res, { statusCode: 201, message: 'User created.', data: result });
  } catch (err) {
    return next(err);
  }
}

async function updateUser(req, res, next) {
  try {
    const { result } = await userRepo.updateUserAccount(req.params.id, req.body, req.user.userId);
    return E4.sendSuccess(res, { message: 'User updated.', data: result });
  } catch (err) {
    return next(err);
  }
}

async function getAudits(req, res, next) {
  try {
    const rows = await E2.listAuditRecords({
      entityType: req.query.entityType,
      actionType: req.query.actionType,
      userId: req.query.userId,
      limit: req.query.limit || 100,
    });
    return E4.sendSuccess(res, { data: rows });
  } catch (err) {
    return next(err);
  }
}

async function getReservations(req, res, next) {
  try {
    const warehouseId =
      req.user.role === 'SALESPERSON' || (req.user.role === 'WAREHOUSE_MANAGER' && req.user.warehouseId !== 1)
        ? req.user.warehouseId
        : req.query.warehouseId || null;
    const rows = await orderQueryRepo.listReservations({ warehouseId });
    return E4.sendSuccess(res, { data: rows });
  } catch (err) {
    return next(err);
  }
}

async function getReportsSummary(req, res, next) {
  try {
    const warehouseId =
      req.user.role === 'WAREHOUSE_MANAGER' && req.user.warehouseId !== 1
        ? req.user.warehouseId
        : req.query.warehouseId
          ? Number(req.query.warehouseId)
          : null;
    const summary = await orderQueryRepo.getDashboardSummary(warehouseId);
    return E4.sendSuccess(res, { data: summary });
  } catch (err) {
    return next(err);
  }
}

async function getEngineMetrics(_req, res) {
  return E4.sendSuccess(res, {
    data: {
      E1: E1.getAllocationMetrics(),
      E2: E2.getTransactionMetrics(),
      E3: E3.getConcurrencyMetrics(),
      E4: E4.getWebMetrics(),
    },
  });
}

module.exports = {
  getRoles,
  getUsers,
  createStaffOrUser,
  updateUser,
  getAudits,
  getReservations,
  getReportsSummary,
  getEngineMetrics,
};
