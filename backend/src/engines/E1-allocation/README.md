# E1 – Searching and Allocation Engine

## Responsibilities

- Validates Hubballi delivery locations using validated locality presets or explicit coordinates within Hubballi bounds (`hubballiLocations.js`) — never fabricates fallback coordinates.
- Computes estimated straight-line distances (km) between the customer's Hubballi location and Hubballi sub-warehouses using the Haversine formula (`haversine.js`).
- Evaluates all active sub-warehouses for single-warehouse order fulfillment (`allocator.js`):
  - Never splits an order across multiple warehouses.
  - Enforces full-cart availability and strict `available_stock - quantity > reorder_threshold`.
  - Returns sorted eligible warehouses, rejected warehouses with detailed reasons, distances, and the selected nearest warehouse (or `requiresReplenishment = true` with nearest active sub-warehouse).
- Ranks sub-warehouse return-stock needs using sorting (`rankReturnStockRequirements`) to guide `RESTOCK` vs `REDIRECT` decisions.

## Documented Input / Output Interfaces

- `resolveAndValidateCustomerLocation({ localityPreset, latitude, longitude })`
  → `{ source, localityName, latitude, longitude, distanceNote }`
- `evaluateSubWarehouses({ warehouses, inventoryRows, items, customerLocation })`
  → `{ customerLocation, splitOrderAllowed: false, selectedWarehouse, requiresReplenishment, replenishmentTargetWarehouse, eligibleWarehouses, rejectedWarehouses, processingTimeMs }`
- `rankReturnStockRequirements({ warehouses, inventoryRows, productId })`
  → `{ productId, recommendedWarehouse, rankings }`
