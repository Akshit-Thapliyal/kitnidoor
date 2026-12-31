/** Hands out the item with the smallest key first. Keys and items sit in flat lists. */
export class Heap {
  #keys = new Float64Array(1024);
  #items = new Int32Array(1024);
  #size = 0;

  get size(): number {
    return this.#size;
  }
  /** The smallest key, or Infinity if the heap is empty. */
  get least(): number {
    return this.#size > 0 ? (this.#keys[0] ?? Infinity) : Infinity;
  }
  clear(): void {
    this.#size = 0;
  }

  push(key: number, item: number): void {
    if (this.#size === this.#keys.length) {
      const [keys, items] = [this.#keys, this.#items];
      this.#keys = new Float64Array(keys.length * 2);
      this.#items = new Int32Array(items.length * 2);
      this.#keys.set(keys);
      this.#items.set(items);
    }
    const [keys, items] = [this.#keys, this.#items];
    let at = this.#size++;
    while (at > 0) {
      const above = (at - 1) >> 1;
      if (keys[above]! <= key) break;
      keys[at] = keys[above]!;
      items[at] = items[above]!;
      at = above;
    }
    keys[at] = key;
    items[at] = item;
  }

  pop(): number {
    const [keys, items] = [this.#keys, this.#items];
    const first = items[0]!;
    const size = --this.#size;
    const key = keys[size]!;
    const item = items[size]!;
    let at = 0;
    for (;;) {
      let below = at * 2 + 1;
      if (below >= size) break;
      if (below + 1 < size && keys[below + 1]! < keys[below]!) below++;
      if (keys[below]! >= key) break;
      keys[at] = keys[below]!;
      items[at] = items[below]!;
      at = below;
    }
    keys[at] = key;
    items[at] = item;
    return first;
  }
}
