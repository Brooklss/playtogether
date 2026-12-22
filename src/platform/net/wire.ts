/**
 * Wire = one connection to a public message relay (publish / subscribe).
 *
 * `MqttWire` is a very small MQTT 3.1.1 client over secure WebSockets: only
 * QoS 0 publish/subscribe, keep-alive and automatic reconnect. That is all we
 * need, and it is ~100x smaller than a full MQTT library.
 */

export interface Wire {
  readonly name: string;
  readonly connected: boolean;
  onOpen: () => void;
  onClose: () => void;
  onMessage: (topic: string, payload: Uint8Array) => void;
  subscribe(topic: string): void;
  unsubscribe(topic: string): void;
  publish(topic: string, payload: Uint8Array): void;
  /** Reconnect right away (e.g. the phone was unlocked). */
  kick(): void;
  close(): void;
}

/**
 * Free public relays, best first. All of them are used to find each other;
 * game data goes through the first one both players can reach.
 */
export const PUBLIC_RELAYS = [
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://broker.emqx.io:8084/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];

const KEEPALIVE_S = 25;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function str(s: string): number[] {
  const b = encoder.encode(s);
  return [b.length >> 8, b.length & 255, ...b];
}

export function mqttPacket(header: number, body: ArrayLike<number>): Uint8Array {
  const len: number[] = [];
  let n = body.length;
  do {
    let d = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) d |= 128;
    len.push(d);
  } while (n > 0);
  const out = new Uint8Array(1 + len.length + body.length);
  out[0] = header;
  out.set(len, 1);
  out.set(body, 1 + len.length);
  return out;
}

/** Splits a byte stream into MQTT packets (messages may arrive in pieces). */
export class MqttParser {
  private buf: Uint8Array = new Uint8Array(0);

  push(chunk: Uint8Array): { type: number; body: Uint8Array }[] {
    if (this.buf.length) {
      const joined = new Uint8Array(this.buf.length + chunk.length);
      joined.set(this.buf);
      joined.set(chunk, this.buf.length);
      this.buf = joined;
    } else {
      this.buf = chunk;
    }
    const out: { type: number; body: Uint8Array }[] = [];
    let at = 0;
    for (;;) {
      if (this.buf.length - at < 2) break;
      let i = at + 1;
      let len = 0;
      let mul = 1;
      let complete = false;
      while (i < this.buf.length && i < at + 5) {
        const d = this.buf[i++];
        len += (d & 127) * mul;
        mul *= 128;
        if (!(d & 128)) {
          complete = true;
          break;
        }
      }
      if (!complete || this.buf.length - i < len) break;
      out.push({ type: this.buf[at] >> 4, body: this.buf.subarray(i, i + len) });
      at = i + len;
    }
    this.buf = this.buf.slice(at);
    return out;
  }
}

export class MqttWire implements Wire {
  readonly name: string;
  connected = false;
  onOpen = () => {};
  onClose = () => {};
  onMessage: (topic: string, payload: Uint8Array) => void = () => {};

  private ws: WebSocket | null = null;
  private topics = new Set<string>();
  private closed = false;
  private retry = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private openTimer: ReturnType<typeof setTimeout> | null = null;
  private lastRx = 0;
  private lastPing = 0;
  private packetId = 1;

  constructor(private url: string) {
    this.name = new URL(url).hostname;
    this.connect();
  }

  private connect() {
    if (this.closed) return;
    this.drop();
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url, 'mqtt');
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    ws.binaryType = 'arraybuffer';
    const parser = new MqttParser();
    this.openTimer = setTimeout(() => {
      if (!this.connected && this.ws === ws) this.fail();
    }, 12000);
    ws.onopen = () => {
      const id = `pt${Math.random().toString(36).slice(2, 14)}`;
      ws.send(mqttPacket(0x10, [...str('MQTT'), 4, 2, 0, KEEPALIVE_S * 2, ...str(id)]) as BufferSource);
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      this.lastRx = performance.now();
      for (const p of parser.push(new Uint8Array(ev.data as ArrayBuffer))) this.handle(p.type, p.body);
    };
    ws.onerror = () => { if (this.ws === ws) this.fail(); };
    ws.onclose = () => { if (this.ws === ws) this.fail(); };
  }

  private handle(type: number, b: Uint8Array) {
    if (type === 2) {
      if (b[1] !== 0) return this.fail();
      this.connected = true;
      this.retry = 0;
      this.lastPing = performance.now();
      if (this.openTimer) clearTimeout(this.openTimer);
      for (const t of this.topics) this.sendSubscribe(t);
      this.onOpen();
    } else if (type === 3) {
      const n = (b[0] << 8) | b[1];
      this.onMessage(decoder.decode(b.subarray(2, 2 + n)), b.slice(2 + n));
    }
  }

  private drop() {
    if (this.openTimer) clearTimeout(this.openTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.openTimer = this.retryTimer = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
      try { ws.close(); } catch { /* already closed */ }
    }
    if (this.connected) {
      this.connected = false;
      this.onClose();
    }
  }

  private fail() {
    this.drop();
    this.scheduleRetry();
  }

  private scheduleRetry() {
    if (this.closed || this.retryTimer) return;
    const wait = Math.min(15000, 500 * 2 ** this.retry++) * (0.8 + Math.random() * 0.4);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connect();
    }, wait);
  }

  /** Call about once a second: keep-alive and dead-connection detection. */
  poll() {
    if (!this.connected) return;
    const now = performance.now();
    if (now - this.lastPing > KEEPALIVE_S * 400) {
      // No answer to the previous ping at all: the connection is dead.
      if (this.lastRx < this.lastPing - 1000) return this.fail();
      this.lastPing = now;
      this.raw(mqttPacket(0xc0, []));
    }
  }

  kick() {
    if (!this.connected) {
      this.retry = 0;
      this.connect();
    } else {
      this.lastPing = 0;
      this.lastRx = performance.now();
      this.poll();
    }
  }

  private raw(p: Uint8Array) {
    if (this.ws?.readyState === 1) this.ws.send(p as BufferSource);
  }

  private sendSubscribe(topic: string) {
    const id = (this.packetId = (this.packetId % 65535) + 1);
    this.raw(mqttPacket(0x82, [id >> 8, id & 255, ...str(topic), 0]));
  }

  subscribe(topic: string) {
    if (this.topics.has(topic)) return;
    this.topics.add(topic);
    if (this.connected) this.sendSubscribe(topic);
  }

  unsubscribe(topic: string) {
    if (!this.topics.delete(topic) || !this.connected) return;
    const id = (this.packetId = (this.packetId % 65535) + 1);
    this.raw(mqttPacket(0xa2, [id >> 8, id & 255, ...str(topic)]));
  }

  publish(topic: string, payload: Uint8Array) {
    if (!this.connected) return;
    // Congested uplink: drop instead of queueing old game data for seconds.
    if ((this.ws?.bufferedAmount ?? 0) > 256 * 1024) return;
    const t = str(topic);
    const body = new Uint8Array(t.length + payload.length);
    body.set(t);
    body.set(payload, t.length);
    this.raw(mqttPacket(0x30, body));
  }

  close() {
    this.closed = true;
    // Give a goodbye message in the send buffer a moment to leave.
    const ws = this.ws;
    if (this.connected && ws) {
      this.raw(mqttPacket(0xe0, []));
      this.ws = null;
      this.connected = false;
      ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
      setTimeout(() => ws.close(), 250);
    }
    this.drop();
  }
}
