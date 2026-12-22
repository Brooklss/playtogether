/** Everything disposable a view creates, so `dispose()` can free it all at once. */
export class Bin {
  private items = new Set<{ dispose(): void }>();

  add<T extends { dispose(): void }>(x: T): T {
    this.items.add(x);
    return x;
  }

  dispose() {
    for (const x of this.items) x.dispose();
    this.items.clear();
  }
}
