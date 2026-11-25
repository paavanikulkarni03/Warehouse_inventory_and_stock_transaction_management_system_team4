# E2 – Database and Transaction Management Engine KPIs

| KPI | Target | Measured Value | Status |
|---|---|---|---|
| Successful transaction persistence rate | 100% on valid requests | NOT MEASURED | NOT RUN |
| Partial writes after forced/error rollback | 0 partial rows | NOT MEASURED | NOT RUN |
| Inventory integrity violations (`reserved + quarantined > total` or negative stock) | 0 violations | NOT MEASURED | NOT RUN |
| Overselling under concurrent E2 reservation stress test | 0 oversold units | NOT MEASURED | NOT RUN |
| Average transaction duration (ms) | < 100 ms local MySQL | NOT MEASURED | NOT RUN |

> Note: Values remain `NOT MEASURED` until `npm run test:e2` executes against `warehouse_inventory_test_db`.
