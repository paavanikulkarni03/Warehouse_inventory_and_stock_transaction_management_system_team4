# E4 – Web Request–Response Engine

## Responsibilities

- Provides standardized JSON success and error envelopes (`responseFormatter.js`).
- Tracks HTTP request, error, unauthorized rejection, and latency metrics (`requestMetricsMiddleware`, `getWebMetrics`).
- Validates API inputs including registration, login, Hubballi delivery location + COD checkout, return requests, and return inspection rules (`validators.js`).
- Centralizes 404 and error handling (`errorHandler.js`), converting MySQL duplicate constraints and domain errors into accurate HTTP status codes (`200`, `201`, `400`, `401`, `403`, `404`, `409`, `500`).
- Integrates with `routes/`, `controllers/`, `middleware/`, `services/`, and `repositories/` without bypassing E1, E2, or E3.
