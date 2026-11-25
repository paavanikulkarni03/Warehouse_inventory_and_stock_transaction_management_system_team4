const bcrypt = require('bcrypt');
const config = require('../config/env');
const E2 = require('../engines/E2-database');
const E4 = require('../engines/E4-web');
const { signAuthToken } = require('../middleware/auth');

function sanitizeUser(user) {
  return {
    userId: user.user_id,
    roleId: user.role_id,
    role: user.role_name,
    name: user.name,
    email: user.email,
    status: user.status,
    warehouseId: user.warehouse_id,
  };
}

async function register(req, res, next) {
  try {
    const { name, email, password } = E4.validateRegisterInput(req.body);
    const existing = await E2.findUserByEmail(email);
    if (existing) {
      return E4.sendError(res, {
        statusCode: 409,
        code: 'EMAIL_ALREADY_REGISTERED',
        message: 'An account with this email already exists.',
      });
    }

    const passwordHash = await bcrypt.hash(password, config.auth.bcryptSaltRounds);
    // Role 1 = CUSTOMER; registration never grants staff/admin roles or warehouse assignment
    const { result: user } = await E2.createUser({
      roleId: 1,
      name,
      email,
      passwordHash,
      warehouseId: null,
      status: 'ACTIVE',
    });

    const token = signAuthToken(user);
    return E4.sendSuccess(res, {
      statusCode: 201,
      message: 'Customer registered successfully.',
      data: { token, user: sanitizeUser(user) },
    });
  } catch (err) {
    return next(err);
  }
}

async function login(req, res, next) {
  try {
    const { email, password } = E4.validateLoginInput(req.body);
    const user = await E2.findUserByEmail(email);
    if (!user || user.status !== 'ACTIVE') {
      return E4.sendError(res, {
        statusCode: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      });
    }

    const matches = await bcrypt.compare(password, user.password_hash);
    if (!matches) {
      return E4.sendError(res, {
        statusCode: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      });
    }

    const token = signAuthToken(user);
    return E4.sendSuccess(res, {
      statusCode: 200,
      message: 'Login successful.',
      data: { token, user: sanitizeUser(user) },
    });
  } catch (err) {
    return next(err);
  }
}

async function me(req, res) {
  return E4.sendSuccess(res, {
    statusCode: 200,
    message: 'Authenticated user profile.',
    data: { user: req.user },
  });
}

module.exports = {
  register,
  login,
  me,
};
