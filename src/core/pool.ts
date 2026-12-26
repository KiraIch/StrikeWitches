/** Fixed-size object pool. When full, the oldest active entry is recycled (01 §1.2). */
export interface PoolItem {
  active: boolean;
  order: number;
}

export class Pool<T extends PoolItem> {
  readonly items: T[];
  private counter = 0;

  constructor(size: number, create: () => T) {
    this.items = Array.from({ length: size }, create);
  }

  acquire(): T {
    let pick = this.items[0]!;
    for (const item of this.items) {
      if (!item.active) {
        pick = item;
        break;
      }
      if (item.order < pick.order) pick = item;
    }
    pick.active = true;
    pick.order = ++this.counter;
    return pick;
  }

  release(item: T): void {
    item.active = false;
  }

  get activeCount(): number {
    return this.items.reduce((n, i) => n + (i.active ? 1 : 0), 0);
  }
}
