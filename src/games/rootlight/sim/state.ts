/** Writes or reads the whole game state as plain numbers: one function per thing does both. */
export class StateIO {
  buf: Float64Array = new Float64Array(1024);
  at = 0;
  reading = false;

  startWrite() { this.at = 0; this.reading = false; }
  startRead(b: Float64Array) { this.buf = b; this.at = 0; this.reading = true; }
  /** Number. */
  n(v: number): number {
    if (this.reading) return this.buf[this.at++];
    if (this.at >= this.buf.length) {
      const big = new Float64Array(this.buf.length * 2);
      big.set(this.buf);
      this.buf = big;
    }
    this.buf[this.at++] = v;
    return v;
  }
  /** Yes/no. */
  b(v: boolean): boolean { return this.n(v ? 1 : 0) === 1; }
  take() { return this.buf.slice(0, this.at); }
}
