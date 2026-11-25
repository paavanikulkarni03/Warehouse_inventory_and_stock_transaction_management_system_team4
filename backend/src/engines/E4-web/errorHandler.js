const { sendError } = require('./responseFormatter');

function notFoundHandler(req, res) {
  return sendError(res, {
    statusCode: 404,
    code: 'ROUTE_NOT_FOUND',
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

function errorHandler(err, _req, res, _next) {
  if (err && err.code === 'ER_DUP_ENTRY') {
    return sendError(res, {
      statusCode: 409,
      code: 'DUPLICATE_RECORD',
      message: 'A record with this unique value already exists.',
    });
  }

  const statusCode = Number(err?.statusCode) || 500;
  const code = err?.code || (statusCode >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR');
  const message =
    statusCode >= 500 && process.env.NODE_ENV === 'production'
      ? 'Internal server error'
      : err?.message || 'Unexpected error';

  return sendError(res, {
    statusCode,
    code,
    message,
    details: err?.details,
  });
}

module.exports = {
  notFoundHandler,
  errorHandler,
};
