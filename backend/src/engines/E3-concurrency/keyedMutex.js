/**
 * In-process Keyed Async Mutex Manager.
 * Acquires locks in canonical lexicographical key order to guarantee deadlock freedom
 * across multi-item concurrent operations within a Node.js process.
 *
 * Multi-process note: E3 complements MySQL InnoDB row-level locks (E2 SELECT ... FOR UPDATE).
 * Even when multiple backend instances run concurrently, E2 guarantees database-level safety.
 */
class KeyedMutex {
  constructor() {
    this.queues = new Map();
  }

  /**
   * Acquires a single key lock and returns a release callback.
   * @param {string} key
   * @returns {Promise<() => void>}
   */
  acquireOne(key) {
    let entry = this.queues.get(key);
    if (!entry) {
      entry = { locked: false, waiters: [] };
      this.queues.set(key, entry);
    }

    if (!entry.locked) {
      entry.locked = true;
      return Promise.resolve(() => this._releaseOne(key));
    }

    return new Promise((resolve) => {
      entry.waiters.push(() => resolve(() => this._releaseOne(key)));
    });
  }

  _releaseOne(key) {
    const entry = this.queues.get(key);
    if (!entry) return;
    if (entry.waiters.length > 0) {
      const next = entry.waiters.shift();
      next();
    } else {
      entry.locked = false;
      this.queues.delete(key);
    }
  }

  /**
   * Acquires all specified keys in sorted canonical order, executes `fn`,
   * and guarantees release in reverse order even if `fn` throws.
   *
   * @template T
   * @param {string[]} keys
   * @param {() => Promise<T>} fn
   * @returns {Promise<T>}
   */
  async withLocks(keys, fn) {
    const sortedKeys = [...new Set(keys.map(String))].sort();
    const releases = [];
    try {
      for (const key of sortedKeys) {
        releases.push(await this.acquireOne(key));
      }
      return await fn();
    } finally {
      for (let i = releases.length - 1; i >= 0; i -= 1) {
        releases[i]();
      }
    }
  }

  getActiveKeyCount() {
    return this.queues.size;
  }
}

module.exports = { KeyedMutex };
