const E1 = require('../index');

describe('E1 – Searching and Allocation Engine (Hubballi)', () => {
  const sampleWarehouses = [
    { warehouse_id: 1, name: 'Main Warehouse', type: 'MAIN', latitude: 15.3615, longitude: 75.0848, address: 'Gokul Road, Hubballi', status: 'ACTIVE' },
    { warehouse_id: 2, name: 'Sub-Warehouse 1', type: 'SUB', latitude: 15.3692, longitude: 75.1217, address: 'Vidyanagar, Hubballi', status: 'ACTIVE' },
    { warehouse_id: 3, name: 'Sub-Warehouse 2', type: 'SUB', latitude: 15.3665, longitude: 75.1436, address: 'Keshwapur, Hubballi', status: 'ACTIVE' },
    { warehouse_id: 4, name: 'Sub-Warehouse 3', type: 'SUB', latitude: 15.3442, longitude: 75.1342, address: 'Old Hubballi, Hubballi', status: 'ACTIVE' },
  ];

  const baseInventory = [
    // Product 1 (threshold 8): WH2 has 15 (avail 15), WH3 has 30 (avail 30), WH4 has 40 (avail 40)
    { warehouse_id: 2, product_id: 1, total_stock: 15, reserved_stock: 0, quarantined_stock: 0, reorder_threshold: 8, product_status: 'ACTIVE', product_name: 'Fortune Sunflower Oil 1L' },
    { warehouse_id: 3, product_id: 1, total_stock: 30, reserved_stock: 0, quarantined_stock: 0, reorder_threshold: 8, product_status: 'ACTIVE', product_name: 'Fortune Sunflower Oil 1L' },
    { warehouse_id: 4, product_id: 1, total_stock: 40, reserved_stock: 0, quarantined_stock: 0, reorder_threshold: 8, product_status: 'ACTIVE', product_name: 'Fortune Sunflower Oil 1L' },
    // Product 2 (threshold 5): WH2 has 20, WH3 has 6 (cannot fulfill >5), WH4 has 25
    { warehouse_id: 2, product_id: 2, total_stock: 20, reserved_stock: 0, quarantined_stock: 0, reorder_threshold: 5, product_status: 'ACTIVE', product_name: 'Saffola Sunflower Oil 1L' },
    { warehouse_id: 3, product_id: 2, total_stock: 6, reserved_stock: 0, quarantined_stock: 0, reorder_threshold: 5, product_status: 'ACTIVE', product_name: 'Saffola Sunflower Oil 1L' },
    { warehouse_id: 4, product_id: 2, total_stock: 25, reserved_stock: 0, quarantined_stock: 0, reorder_threshold: 5, product_status: 'ACTIVE', product_name: 'Saffola Sunflower Oil 1L' },
  ];

  beforeEach(() => {
    E1.resetAllocationMetrics();
  });

  test('validates Hubballi presets and rejects missing or outside-Hubballi coordinates', () => {
    const preset = E1.resolveAndValidateCustomerLocation({ localityPreset: 'vidyanagar' });
    expect(preset.latitude).toBe(15.3692);
    expect(preset.longitude).toBe(75.1217);
    expect(preset.distanceNote).toMatch(/estimated/i);

    expect(() => E1.resolveAndValidateCustomerLocation({})).toThrow(/required/i);
    // Reject Bengaluru coordinates explicitly
    expect(() =>
      E1.resolveAndValidateCustomerLocation({ latitude: 12.9716, longitude: 77.5946 })
    ).toThrow(/outside the Hubballi service area/i);
  });

  test('selects nearest eligible Hubballi sub-warehouse and never splits multi-item orders', () => {
    // Customer near Keshwapur (WH3 is nearest, WH2 next, WH4 farthest), requesting 8 of P1 & 2 of P2.
    // WH2 rejects P1 (15 - 8 = 7 <= 8 threshold).
    // WH3 rejects P2 (6 - 2 = 4 <= 5 threshold).
    // Only WH4 can fulfill BOTH items without splitting!
    const decision = E1.evaluateSubWarehouses({
      warehouses: sampleWarehouses,
      inventoryRows: baseInventory,
      items: [
        { productId: 1, quantity: 8 },
        { productId: 2, quantity: 2 },
      ],
      customerLocation: { localityPreset: 'keshwapur' },
    });

    expect(decision.splitOrderAllowed).toBe(false);
    expect(decision.requiresReplenishment).toBe(false);
    expect(decision.selectedWarehouse.warehouseId).toBe(4);
    expect(decision.eligibleWarehouses).toHaveLength(1);
    expect(decision.rejectedWarehouses).toHaveLength(2);
    expect(decision.rejectedWarehouses[0].reasons[0].code).toBe('REORDER_THRESHOLD_OR_STOCK_VIOLATION');
  });

  test('picks nearest warehouse when multiple sub-warehouses are eligible', () => {
    const decision = E1.evaluateSubWarehouses({
      warehouses: sampleWarehouses,
      inventoryRows: baseInventory,
      items: [{ productId: 1, quantity: 5 }],
      customerLocation: { localityPreset: 'vidyanagar' },
    });

    expect(decision.selectedWarehouse.warehouseId).toBe(2); // Vidyanagar Sub-Warehouse 1 (0 km)
    expect(decision.eligibleWarehouses.map((w) => w.warehouseId)).toEqual([2, 3, 4]);
  });

  test('triggers replenishment when no sub-warehouse satisfies strict > reorder_threshold rule', () => {
    const decision = E1.evaluateSubWarehouses({
      warehouses: sampleWarehouses,
      inventoryRows: baseInventory,
      items: [{ productId: 1, quantity: 35 }], // Max available is 40 at WH4 -> 40-35=5 <= 8 threshold
      customerLocation: { localityPreset: 'old_hubballi' },
    });

    expect(decision.selectedWarehouse).toBeNull();
    expect(decision.requiresReplenishment).toBe(true);
    expect(decision.replenishmentTargetWarehouse.warehouseId).toBe(4); // Nearest to Old Hubballi
  });

  test('ranks sub-warehouses by inventory need using sorting for return-stock redirection', () => {
    const result = E1.rankReturnStockRequirements({
      warehouses: sampleWarehouses,
      inventoryRows: baseInventory,
      productId: 1,
    });

    // WH2 headroom = 15 - 8 = 7; WH3 headroom = 30 - 8 = 22; WH4 headroom = 40 - 8 = 32
    expect(result.recommendedWarehouse.warehouseId).toBe(2);
    expect(result.rankings.map((r) => r.warehouseId)).toEqual([2, 3, 4]);
  });

  test('uses binary search for product ID and name, then allocates actual inventory', () => {
    const products = [
      { product_id: 2, name: 'Saffola Sunflower Oil 1L' },
      { product_id: 1, name: 'Fortune Sunflower Oil 1L' },
    ];
    const inventoryRows = [
      { warehouse_id: 2, product_id: 1, total_stock: 20, reserved_stock: 0, quarantined_stock: 0 },
    ];

    expect(E1.binarySearchProduct(products, { productId: 1 }).name).toBe(
      'Fortune Sunflower Oil 1L'
    );
    expect(E1.binarySearchProduct(products, { productName: 'saffola sunflower oil 1l' }).product_id).toBe(
      2
    );

    const allocation = E1.searchAndAllocateProduct({
      products,
      inventoryRows,
      productId: 1,
      quantity: 5,
      warehouseId: 2,
    });
    expect(allocation.status).toBe('ALLOCATED');
    expect(allocation.allocatedQuantity).toBe(5);
    expect(allocation.remainingStock).toBe(15);

    const missing = E1.searchAndAllocateProduct({
      products,
      inventoryRows,
      productId: 99,
      quantity: 5,
    });
    expect(missing.status).toBe('PRODUCT_NOT_FOUND');

    const insufficient = E1.searchAndAllocateProduct({
      products,
      inventoryRows,
      productId: 1,
      quantity: 21,
      warehouseId: 2,
    });
    expect(insufficient.status).toBe('INSUFFICIENT_STOCK');
    expect(insufficient.allocatedQuantity).toBe(0);
  });

  test('uses a min-heap to skip nearer insufficient warehouses', () => {
    const warehouses = [
      { warehouse_id: 10, name: 'A', latitude: 15.3692, longitude: 75.1217 },
      { warehouse_id: 11, name: 'B', latitude: 15.3665, longitude: 75.1436 },
      { warehouse_id: 12, name: 'C', latitude: 15.3442, longitude: 75.1342 },
    ];
    const inventoryRows = [
      { warehouse_id: 10, product_id: 1, available_stock: 5 },
      { warehouse_id: 11, product_id: 1, available_stock: 20 },
      { warehouse_id: 12, product_id: 1, available_stock: 30 },
    ];

    const result = E1.recommendNearestWarehouse({
      warehouses,
      inventoryRows,
      productId: 1,
      quantity: 15,
      customerLocation: { localityPreset: 'vidyanagar' },
    });

    expect(result.status).toBe('ALLOCATED');
    expect(result.selectedWarehouse.warehouseId).toBe(11);
    expect(result.rejectedWarehouses[0].reason).toBe('INSUFFICIENT_STOCK');

    const unavailable = E1.recommendNearestWarehouse({
      warehouses,
      inventoryRows,
      productId: 1,
      quantity: 31,
      customerLocation: { localityPreset: 'vidyanagar' },
    });
    expect(unavailable.status).toBe('UNAVAILABLE');
    expect(unavailable.selectedWarehouse).toBeNull();

    const missingCoordinates = E1.recommendNearestWarehouse({
      warehouses: [
        { warehouse_id: 20, name: 'Missing coordinates' },
      ],
      inventoryRows: [],
      productId: 1,
      quantity: 1,
      customerLocation: { localityPreset: 'vidyanagar' },
    });
    expect(missingCoordinates.status).toBe('UNAVAILABLE');
    expect(missingCoordinates.rejectedWarehouses[0].reason).toBe('MISSING_COORDINATES');
  });

  test('prioritizes simultaneous orders by timestamp, quantity, then order ID', () => {
    const result = E1.processSimultaneousOrders({
      availableStock: 10,
      orders: [
        {
          orderId: 2,
          quantity: 6,
          timestamp: '2026-12-17T10:30:15.123457Z',
        },
        {
          orderId: 1,
          quantity: 7,
          timestamp: '2026-12-17T10:30:15.123456Z',
        },
      ],
    });

    expect(result.allocations.map((allocation) => allocation.orderId)).toEqual([1]);
    expect(result.pending.map((order) => order.orderId)).toEqual([2]);
    expect(result.remainingStock).toBe(3);

    const tieResult = E1.processSimultaneousOrders({
      availableStock: 10,
      orders: [
        {
          orderId: 9,
          quantity: 7,
          timestamp: '2026-12-17T10:30:15.123456Z',
        },
        {
          orderId: 8,
          quantity: 6,
          timestamp: '2026-12-17T10:30:15.123456Z',
        },
      ],
    });
    expect(tieResult.allocations.map((allocation) => allocation.orderId)).toEqual([8]);

    const orderIdTieResult = E1.processSimultaneousOrders({
      availableStock: 10,
      orders: [
        {
          orderId: 20,
          quantity: 6,
          timestamp: '2026-12-17T10:30:15.123456Z',
        },
        {
          orderId: 19,
          quantity: 6,
          timestamp: '2026-12-17T10:30:15.123456Z',
        },
      ],
    });
    expect(orderIdTieResult.allocations.map((allocation) => allocation.orderId)).toEqual([19]);

    const allFulfilled = E1.processSimultaneousOrders({
      availableStock: 10,
      orders: [
        {
          orderId: 30,
          quantity: 4,
          timestamp: '2026-12-17T10:30:15.123456Z',
        },
        {
          orderId: 31,
          quantity: 6,
          timestamp: '2026-12-17T10:30:15.123457Z',
        },
      ],
    });
    expect(allFulfilled.status).toBe('ALL_FULFILLED');
    expect(allFulfilled.allocations).toHaveLength(2);
    expect(allFulfilled.remainingStock).toBe(0);
  });
});
