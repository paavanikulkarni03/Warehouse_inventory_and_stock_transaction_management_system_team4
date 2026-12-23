class MinHeap {
  constructor(compare = (a, b) => a - b) {
    this.compare = compare;
    this.values = [];
  }

  get size() {
    return this.values.length;
  }

  peek() {
    return this.values[0];
  }

  push(value) {
    this.values.push(value);
    this.#siftUp(this.values.length - 1);
    return this.size;
  }

  pop() {
    if (this.size === 0) return undefined;
    const root = this.values[0];
    const last = this.values.pop();
    if (this.size > 0) {
      this.values[0] = last;
      this.#siftDown(0);
    }
    return root;
  }

  drain() {
    const result = [];
    while (this.size > 0) result.push(this.pop());
    return result;
  }

  #siftUp(index) {
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (this.compare(this.values[index], this.values[parent]) >= 0) break;
      [this.values[index], this.values[parent]] = [this.values[parent], this.values[index]];
      index = parent;
    }
  }

  #siftDown(index) {
    while (true) {
      const left = index * 2 + 1;
      const right = left + 1;
      let smallest = index;

      if (left < this.size && this.compare(this.values[left], this.values[smallest]) < 0) {
        smallest = left;
      }
      if (right < this.size && this.compare(this.values[right], this.values[smallest]) < 0) {
        smallest = right;
      }
      if (smallest === index) break;

      [this.values[index], this.values[smallest]] = [this.values[smallest], this.values[index]];
      index = smallest;
    }
  }
}

module.exports = {
  MinHeap,
};
