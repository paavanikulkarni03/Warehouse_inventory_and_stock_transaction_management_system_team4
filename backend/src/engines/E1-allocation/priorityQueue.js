const { MinHeap } = require('./minHeap');

class PriorityQueue {
  constructor(compare) {
    if (typeof compare !== 'function') {
      throw new TypeError('PriorityQueue requires a comparator.');
    }
    this.heap = new MinHeap(compare);
  }

  get size() {
    return this.heap.size;
  }

  peek() {
    return this.heap.peek();
  }

  enqueue(value) {
    this.heap.push(value);
  }

  dequeue() {
    return this.heap.pop();
  }

  drain() {
    return this.heap.drain();
  }
}

module.exports = {
  PriorityQueue,
};
