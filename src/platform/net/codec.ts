/**
 * Tiny binary writer/reader for compact network messages (snapshots, inputs).
 * Little-endian. The writer grows automatically.
 */
export class BinWriter {
  private buf: ArrayBuffer;
  private view: DataView;
  offset = 0;

  constructor(initialSize = 256) {
    this.buf = new ArrayBuffer(initialSize);
    this.view = new DataView(this.buf);
  }

  private ensure(n: number) {
    if (this.offset + n <= this.buf.byteLength) return;
    let size = this.buf.byteLength * 2;
    while (size < this.offset + n) size *= 2;
    const next = new ArrayBuffer(size);
    new Uint8Array(next).set(new Uint8Array(this.buf, 0, this.offset));
    this.buf = next;
    this.view = new DataView(next);
  }

  u8(v: number) { this.ensure(1); this.view.setUint8(this.offset, v); this.offset += 1; return this; }
  i8(v: number) { this.ensure(1); this.view.setInt8(this.offset, v); this.offset += 1; return this; }
  u16(v: number) { this.ensure(2); this.view.setUint16(this.offset, v, true); this.offset += 2; return this; }
  i16(v: number) { this.ensure(2); this.view.setInt16(this.offset, v, true); this.offset += 2; return this; }
  u32(v: number) { this.ensure(4); this.view.setUint32(this.offset, v, true); this.offset += 4; return this; }
  f32(v: number) { this.ensure(4); this.view.setFloat32(this.offset, v, true); this.offset += 4; return this; }
  /** Unsigned value quantized: stores round(v/step) clamped to u16. */
  q16(v: number, step: number) { return this.u16(Math.max(0, Math.min(65535, Math.round(v / step)))); }
  /** Signed value quantized to i16. */
  qi16(v: number, step: number) { return this.i16(Math.max(-32768, Math.min(32767, Math.round(v / step)))); }
  str(s: string) {
    const bytes = new TextEncoder().encode(s);
    this.u16(bytes.length);
    this.ensure(bytes.length);
    new Uint8Array(this.buf, this.offset, bytes.length).set(bytes);
    this.offset += bytes.length;
    return this;
  }

  /** Copy of the written bytes. */
  finish(): Uint8Array {
    return new Uint8Array(this.buf.slice(0, this.offset));
  }
}

export class BinReader {
  private view: DataView;
  offset = 0;

  constructor(private bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get remaining() { return this.bytes.byteLength - this.offset; }
  u8() { const v = this.view.getUint8(this.offset); this.offset += 1; return v; }
  i8() { const v = this.view.getInt8(this.offset); this.offset += 1; return v; }
  u16() { const v = this.view.getUint16(this.offset, true); this.offset += 2; return v; }
  i16() { const v = this.view.getInt16(this.offset, true); this.offset += 2; return v; }
  u32() { const v = this.view.getUint32(this.offset, true); this.offset += 4; return v; }
  f32() { const v = this.view.getFloat32(this.offset, true); this.offset += 4; return v; }
  q16(step: number) { return this.u16() * step; }
  qi16(step: number) { return this.i16() * step; }
  str() {
    const len = this.u16();
    const s = new TextDecoder().decode(this.bytes.subarray(this.offset, this.offset + len));
    this.offset += len;
    return s;
  }
}

/** Normalise whatever a transport hands us (ArrayBuffer, typed array) to Uint8Array. */
export function toBytes(data: unknown): Uint8Array | null {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return null;
}
