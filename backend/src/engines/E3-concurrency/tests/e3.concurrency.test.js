const E3 = require('../index');

describe('E3 – Concurrency and Synchronization Engine', () => {
  beforeEach(() => {
    E3.resetConcurrencyMetrics();
  });

  test('prevents overselling under 20 simultaneous contending checkout operations', async () => {
    // Shared stock: 30 available, reorder_threshold = 8 -> max 21 units reservable.
    // 20 concurrent orders each requesting 5 units -> exactly 4 must succeed (20 units), 16 rejected.
    const state = { total: 30, reserved: 0, threshold: 8 };
    let oversoldCount = 0;

    const tasks = Array.from({ length: 20 }, (_, i) =>
      E3.coordinateInventoryOperation({
        lockKeys: E3.buildInventoryLockKeys(2, [1]),
        operation: async () => {
          // Simulate async DB read + write delay to expose races if mutex failed
          const availableBefore = state.total - state.reserved;
          await new Promise((r) => setTimeout(r, 3));
          if (availableBefore - 5 <= state.threshold) {
            const err = new Error(`Order ${i} rejected: threshold reached`);
            err.code = 'INSUFFICIENT_ELIGIBLE_STOCK';
            throw err;
          }
          state.reserved += 5;
          if (state.total - state.reserved <= state.threshold) {
            oversoldCount += 1;
          }
          return { orderIndex: i, reservedAfter: state.reserved };
        },
      })
    );

    const results = await Promise.allSettled(tasks);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(4);
    expect(rejected).toHaveLength(16);
    expect(state.reserved).toBe(20);
    expect(state.total - state.reserved).toBe(10);
    expect(oversoldCount).toBe(0);
    expect(E3.inventoryMutex.getActiveKeyCount()).toBe(0);
  });

  test('acquires multi-product locks in canonical sorted order without deadlocking', async () => {
    const orderA = E3.coordinateInventoryOperation({
      lockKeys: E3.buildInventoryLockKeys(2, [9, 3, 1]),
      operation: async () => 'A',
    });
    const orderB = E3.coordinateInventoryOperation({
      lockKeys: E3.buildInventoryLockKeys(2, [1, 9, 3]),
      operation: async () => 'B',
    });

    const [resA, resB] = await Promise.all([orderA, orderB]);
    expect(resA.result).toBe('A');
    expect(resB.result).toBe('B');
    expect(E3.inventoryMutex.getActiveKeyCount()).toBe(0);
  });

  test('retries retryable MySQL lock conflicts with exponential backoff and succeeds', async () => {
    let callCount = 0;
    const outcome = await E3.coordinateInventoryOperation({
      lockKeys: ['wh:3:prod:5'],
      maxRetries: 3,
      baseDelayMs: 5,
      operation: async () => {
        callCount += 1;
        if (callCount < 3) {
          const err = new Error('Deadlock found when trying to get lock');
          err.isRetryableLockError = true;
          err.code = 'ER_LOCK_DEADLOCK';
          throw err;
        }
        return { recoveredOnAttempt: callCount };
      },
    });

    expect(outcome.result.recoveredOnAttempt).toBe(3);
    expect(outcome.retries).toBe(2);
    expect(E3.getConcurrencyMetrics().retriedConflicts).toBe(2);
  });

  test('does not retain locks when operation throws non-retryable stock error', async () => {
    await expect(
      E3.coordinateInventoryOperation({
        lockKeys: ['wh:4:prod:2'],
        operation: async () => {
          const err = new Error('Insufficient stock');
          err.code = 'INSUFFICIENT_ELIGIBLE_STOCK';
          throw err;
        },
      })
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_ELIGIBLE_STOCK' });

    expect(E3.inventoryMutex.getActiveKeyCount()).toBe(0);
  });
});
