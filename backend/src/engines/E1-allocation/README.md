# E1 – Searching and Allocation Engine

## Responsibilities

- Validates Hubballi delivery locations using validated locality presets or explicit coordinates within Hubballi bounds (`hubballiLocations.js`) — never fabricates fallback coordinates.
- Computes estimated straight-line distances (km) between the customer's Hubballi location and Hubballi sub-warehouses using the Haversine formula (`haversine.js`).
- Evaluates all active sub-warehouses for single-warehouse order fulfillment (`allocator.js`):
  - Never splits an order across multiple warehouses.
  - Enforces full-cart availability and strict `available_stock - quantity > reorder_threshold`.
  - Returns sorted eligible warehouses, rejected warehouses with detailed reasons, distances, and the selected nearest warehouse (or `requiresReplenishment = true` with nearest active sub-warehouse).
- Ranks sub-warehouse return-stock needs using sorting (`rankReturnStockRequirements`) to guide `RESTOCK` vs `REDIRECT` decisions.
- Searches products with Binary Search by product ID or name.
- Allocates a product from inventory data, or from MySQL through an explicit transaction with
  `SELECT ... FOR UPDATE`.
- Recommends the nearest warehouse with sufficient stock using Haversine distances and a Min-Heap.
- Processes simultaneous orders with a Priority Queue ordered by timestamp (microsecond precision),
  quantity, and order ID. Database batch processing uses a named batch lock plus row-level locking.

## Documented Input / Output Interfaces

- `resolveAndValidateCustomerLocation({ localityPreset, latitude, longitude })`
  → `{ source, localityName, latitude, longitude, distanceNote }`
- `evaluateSubWarehouses({ warehouses, inventoryRows, items, customerLocation })`
  → `{ customerLocation, splitOrderAllowed: false, selectedWarehouse, requiresReplenishment, replenishmentTargetWarehouse, eligibleWarehouses, rejectedWarehouses, processingTimeMs }`
- `rankReturnStockRequirements({ warehouses, inventoryRows, productId })`
  → `{ productId, recommendedWarehouse, rankings }`
- `binarySearchProduct(products, { productId | productName })`
  → matching product or `null`
- `searchAndAllocateProduct({ products, inventoryRows, productId | productName, quantity, warehouseId? })`
  → allocation result with `ALLOCATED`, `INSUFFICIENT_STOCK`, or `PRODUCT_NOT_FOUND`
- `searchAndAllocateProductFromDatabase({ productId | productName, quantity, warehouseId?, dbName? })`
  → MySQL transaction result using row-level locking
- `recommendNearestWarehouse({ warehouses, inventoryRows, productId, quantity, customerLocation })`
  → nearest sufficient warehouse or `UNAVAILABLE`
- `processSimultaneousOrders({ availableStock, orders })`
  → priority-ordered allocations and pending orders
- `processSimultaneousOrdersFromDatabase({ batchId, productId, warehouseId, orders, dbName? })`
  → MySQL transaction result using a batch lock and `SELECT ... FOR UPDATE`
