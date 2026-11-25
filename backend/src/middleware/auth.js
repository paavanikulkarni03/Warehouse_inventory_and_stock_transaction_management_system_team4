const jwt = require('jsonwebtoken');
const config = require('../config/env');
const E2 = require('../engines/E2-database');

function getConfiguredJwtSecret() {
  const secret = process.env.JWT_SECRET || config.auth.jwtSecret;
  if (!secret || secret.startsWith('REPLACE_WITH_')) {
    const err = new Error('JWT_SECRET is not configured in .env.');
    err.statusCode = 500;
    err.code = 'JWT_NOT_CONFIGURED';
    throw err;
  }
  return secret;
}

/**
 * Signs a short payload JWT containing userId only.
 * Role and warehouse assignment are always re-resolved from MySQL on each request.
 */
function signAuthToken(user) {
  return jwt.sign({ userId: user.user_id }, getConfiguredJwtSecret(), {
    expiresIn: config.auth.jwtExpiresIn,
  });
}

/**
 * Verifies Bearer JWT and loads the authoritative user record (role & warehouse_id) from MySQL.
 */
async function authenticate(req, _res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      err.code = 'UNAUTHORIZED';
      throw err;
    }

    const token = authHeader.slice(7).trim();
    let decoded;
    try {
      decoded = jwt.verify(token, getConfiguredJwtSecret());
    } catch (_jwtErr) {
      const err = new Error('Invalid or expired authentication token.');
      err.statusCode = 401;
      err.code = 'INVALID_TOKEN';
      throw err;
    }

    const user = await E2.findUserById(decoded.userId);
    if (!user || user.status !== 'ACTIVE') {
      const err = new Error('Account not found or inactive.');
      err.statusCode = 401;
      err.code = 'ACCOUNT_INACTIVE';
      throw err;
    }

    req.user = {
      userId: user.user_id,
      roleId: user.role_id,
      role: user.role_name,
      name: user.name,
      email: user.email,
      warehouseId: user.warehouse_id,
    };
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Role-based access control middleware.
 * @param {...string} allowedRoles
 */
function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      err.code = 'UNAUTHORIZED';
      return next(err);
    }
    if (!allowedRoles.includes(req.user.role)) {
      const err = new Error(`Forbidden: requires role [${allowedRoles.join(', ')}].`);
      err.statusCode = 403;
      err.code = 'FORBIDDEN';
      return next(err);
    }
    return next();
  };
}

module.exports = {
  getConfiguredJwtSecret,
  signAuthToken,
  authenticate,
  authorize,
};
