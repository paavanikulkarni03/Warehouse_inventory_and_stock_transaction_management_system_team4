const metrics = {
  totalRequests: 0,
  succeeded: 0,
  clientErrors: 0,
  serverErrors: 0,
  unauthorizedDenied: 0,
  statusCodes: {},
  totalResponseTimeMs: 0,
};

function sendSuccess(res, { statusCode = 200, message = 'OK', data = null, meta = undefined } = {}) {
  const payload = { success: true, message, data };
  if (meta !== undefined) {
    payload.meta = meta;
  }
  return res.status(statusCode).json(payload);
}

function sendError(res, { statusCode = 500, code = 'INTERNAL_ERROR', message = 'Internal server error', details = undefined } = {}) {
  const errorObj = { code, message };
  if (details !== undefined) {
    errorObj.details = details;
  }
  return res.status(statusCode).json({
    success: false,
    error: errorObj,
  });
}

function requestMetricsMiddleware(req, res, next) {
  const startedNs = process.hrtime.bigint();
  metrics.totalRequests += 1;

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedNs) / 1e6;
    metrics.totalResponseTimeMs += durationMs;
    const code = res.statusCode;
    metrics.statusCodes[code] = (metrics.statusCodes[code] || 0) + 1;

    if (code >= 200 && code < 400) {
      metrics.succeeded += 1;
    } else if (code >= 400 && code < 500) {
      metrics.clientErrors += 1;
      if (code === 401 || code === 403) {
        metrics.unauthorizedDenied += 1;
      }
    } else if (code >= 500) {
      metrics.serverErrors += 1;
    }
  });

  next();
}

function getWebMetrics() {
  return {
    ...metrics,
    avgResponseTimeMs:
      metrics.totalRequests > 0
        ? Number((metrics.totalResponseTimeMs / metrics.totalRequests).toFixed(2))
        : 0,
  };
}

function resetWebMetrics() {
  metrics.totalRequests = 0;
  metrics.succeeded = 0;
  metrics.clientErrors = 0;
  metrics.serverErrors = 0;
  metrics.unauthorizedDenied = 0;
  metrics.statusCodes = {};
  metrics.totalResponseTimeMs = 0;
}

module.exports = {
  sendSuccess,
  sendError,
  requestMetricsMiddleware,
  getWebMetrics,
  resetWebMetrics,
};
