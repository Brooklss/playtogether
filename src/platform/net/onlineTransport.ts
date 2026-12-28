/**
 * Online transport built so that joining (almost) never fails:
 *
 *  1. Everyone in a room meets on free public message relays. This works on
 *     any network that can open a secure WebSocket, so friends are in the
 *     lobby about a second after opening the link.
 *  2. In the background each pair tries a direct browser-to-browser link
 *     (WebRTC), which is faster. Traffic moves over as soon as it works.
 *  3. If a direct link is impossible or drops, traffic goes through the relay
 *     again without anyone being kicked. Important messages are numbered and
 *     confirmed, so none get lost while switching.
 *
 * Everything sent through a relay is encrypted with a key made from the room
 * code; the relays only see scrambled bytes on a scrambled topic name.
 */
import { Emitter, CHANNELS, type Channel, type Payload, type Transport, type TransportError, type TransportStatus } from './transport';
import { randomId } from '../storage';
import { MqttWire, PUBLIC_RELAYS, type Wire } from './wire';
import { steadyInterval } from './steadyTimer';

export interface TurnSettings {
  url: string;
  username: string;
  credential: string;
}

/** Public STUN servers (free) used to discover our public address. */
export const STUN_SERVERS = ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'];

const K = { HELLO: 1, SIGNAL: 2, REL: 3, ACK: 4, UNREL: 5, BYE: 6, PING: 7, PONG: 8 } as const;

const TICK_MS = 100;
/** Silence before a player counts as gone. Long enough to survive a tunnel. */
const PEER_TIMEOUT = 14000;
const HELLO_FAST = 1200;
const HELLO_SLOW = 5000;
/** Fast-changing game data over the relay is limited to this rate. */
const RELAY_INTERVAL = 62;

const enc = new TextEncoder();
const dec = new TextDecoder();
const json = (v: unknown) => enc.encode(JSON.stringify(v ?? null));
const unjson = (b: Uint8Array) => {
  try {
    return JSON.parse(dec.decode(b));
  } catch {
    return null;
  }
};
const rand32 = () => (crypto.getRandomValues(new Uint32Array(1))[0] >>> 0) || 1;

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function u32(v: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v >>> 0);
  return b;
}
const readU32 = (b: Uint8Array, at = 0) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(at);

/** Room code → secret topic name + encryption key. */
export async function roomKeys(code: string) {
  if (!crypto.subtle) throw new Error('Online play needs a secure page (https).');
  const base = await crypto.subtle.importKey('raw', enc.encode(`playtogether:${code}`), 'PBKDF2', false, ['deriveBits', 'deriveKey']);
  const params = (salt: string) => ({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 60000 });
  const [bits, key] = await Promise.all([
    crypto.subtle.deriveBits(params('topic/v2'), base, 128),
    crypto.subtle.deriveKey(params('key/v2'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
  ]);
  const topic = [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { topic: `ptg2/${topic}`, key };
}

/** Personal greeting: my id, your id as I know it, next number I expect, count. */
interface Greeting {
  l: number;
  s: number;
  n: number;
  q: number;
}

interface Link {
  id: string;
  /** Our / their random id for this connection, to notice restarts. */
  local: number;
  remote: number;
  /** Number of their last greeting (the same one arrives once per relay). */
  greeted: number;
  lastSeen: number;
  /** Relay index → when we last heard this peer there. */
  wires: Map<number, number>;
  /** Relay index → round trip to this peer there, and when it was measured. */
  wireRtt: Map<number, { ms: number; at: number }>;
  /** Relay in use (kept while it is about as fast as the fastest). */
  wire: number;
  // reliable stream
  outSeq: number;
  unacked: Map<number, { msg: Uint8Array; frame: Uint8Array; at: number; tries: number }>;
  inNext: number;
  inBuf: Map<number, Uint8Array>;
  // fast data
  lastFast: Map<string, number>;
  pendingFast: Map<string, Uint8Array>;
  fastSentAt: number;
  // round trips
  rttDirect: number;
  rttRelay: number;
  lastPing: number;
  // WebRTC
  pc: RTCPeerConnection | null;
  dcR: RTCDataChannel | null;
  dcU: RTCDataChannel | null;
  directOkAt: number;
  gen: string;
  attempts: number;
  nextAttempt: number;
  remoteReady: boolean;
  queuedCandidates: RTCIceCandidateInit[];
  outCandidates: RTCIceCandidateInit[];
}

export interface OnlineOptions {
  turn?: TurnSettings | null;
  /** Tests pass fake relays here. */
  wires?: () => Wire[];
  /** Tests can switch WebRTC off. */
  rtc?: boolean;
}

export class OnlineTransport implements Transport {
  readonly kind = 'online';
  readonly selfId = randomId(10);
  private wires: Wire[] = [];
  private links = new Map<string, Link>();
  private gone = new Map<string, number>();
  private handlers = new Map<Channel, Emitter<[any, string]>>();
  private joinE = new Emitter<[string]>();
  private leaveE = new Emitter<[string]>();
  private errorE = new Emitter<[TransportError]>();
  private statusE = new Emitter<[TransportStatus]>();
  private topic = '';
  private key: CryptoKey | null = null;
  private stopTimer: (() => void) | null = null;
  private lastTick = 0;
  private lastHello = 0;
  private startedAt = 0;
  private fastSeq = 0;
  private greetSeq = 0;
  /** Goodbye, encrypted in advance: a closing page has no time to do it. */
  private byePacket: Uint8Array | null = null;
  private seenSignals = new Set<string>();
  private groupOn = false;
  private left = false;
  private lastStatus = '';
  private sent = 0;
  private received = 0;

  constructor(private opts: OnlineOptions = {}) {}

  // ================================================================ joining

  async join(roomCode: string) {
    const k = await roomKeys(roomCode);
    if (this.left) return;
    this.topic = k.topic;
    this.key = k.key;
    this.byePacket = await this.seal(this.frame(K.BYE, new Uint8Array(0)));
    if (this.left) return;
    this.startedAt = this.lastTick = performance.now();
    this.wires = this.opts.wires?.() ?? PUBLIC_RELAYS.map((u) => new MqttWire(u));
    this.wires.forEach((w, i) => {
      w.onMessage = (topic, data) => void this.onRelay(i, topic, data);
      w.onOpen = () => {
        this.updateStatus();
        void this.hello([i]);
      };
      w.onClose = () => this.updateStatus();
      w.subscribe(`${this.topic}/all`);
      w.subscribe(`${this.topic}/p/${this.selfId}`);
      if (w.connected) w.onOpen();
    });
    this.stopTimer = steadyInterval(() => this.tick(), TICK_MS);
    if (typeof document !== 'undefined') {
      addEventListener('pagehide', this.onHide);
      addEventListener('pageshow', this.onWake);
      addEventListener('online', this.onWake);
      document.addEventListener('visibilitychange', this.onWake);
    }
    this.updateStatus();
  }

  private onHide = () => this.bye();

  /** Phone unlocked / Wi-Fi back: reconnect now instead of waiting. */
  private onWake = () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    for (const w of this.wires) w.kick();
    this.lastHello = 0;
    for (const l of this.links.values()) if (!this.isDirect(l)) l.nextAttempt = Math.min(l.nextAttempt, performance.now() + 500);
  };

  async leave() {
    if (this.left) return;
    this.left = true;
    this.stopTimer?.();
    if (typeof document !== 'undefined') {
      removeEventListener('pagehide', this.onHide);
      removeEventListener('pageshow', this.onWake);
      removeEventListener('online', this.onWake);
      document.removeEventListener('visibilitychange', this.onWake);
    }
    this.bye();
    for (const l of this.links.values()) this.closeRtc(l);
    this.links.clear();
    for (const w of this.wires) w.close();
  }

  private bye() {
    const f = this.frame(K.BYE, new Uint8Array(0));
    for (const l of this.links.values()) this.sendRaw(l, f, -1, true);
    if (this.byePacket) for (const i of this.openWires()) this.wires[i].publish(`${this.topic}/all`, this.byePacket);
  }

  // ================================================================ status

  private openWires() {
    return this.wires.flatMap((w, i) => (w.connected ? [i] : []));
  }

  status(): TransportStatus {
    const online = this.openWires().length > 0;
    const waited = performance.now() - this.startedAt;
    return {
      state: online ? 'online' : waited > 12000 ? 'offline' : 'connecting',
      relays: this.openWires().length,
      peers: this.links.size,
    };
  }

  private updateStatus() {
    const s = this.status();
    const key = JSON.stringify(s);
    if (key === this.lastStatus) return;
    this.lastStatus = key;
    this.statusE.emit(s);
  }

  onStatus(handler: (s: TransportStatus) => void) { this.statusE.on(handler); }

  /** How we currently reach a player. */
  pathOf(peerId: string): 'direct' | 'relay' {
    const l = this.links.get(peerId);
    return l && this.isDirect(l) ? 'direct' : 'relay';
  }

  // ================================================================ frames

  private frame(kind: number, body: Uint8Array): Uint8Array {
    const id = enc.encode(this.selfId);
    return concat(new Uint8Array([kind, id.length]), id, body);
  }

  private async seal(frame: Uint8Array) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return concat(iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key!, frame as BufferSource)));
  }

  private async relay(frame: Uint8Array, topic: string, wires: number[]) {
    if (!this.key || !wires.length) return;
    const out = await this.seal(frame);
    for (const i of wires) {
      this.wires[i].publish(topic, out);
      this.sent += out.length;
    }
  }

  private async onRelay(wire: number, _topic: string, data: Uint8Array) {
    if (!this.key || data.length < 30) return;
    let frame: Uint8Array;
    try {
      frame = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, this.key, data.slice(12)));
    } catch {
      return; // not ours, or corrupted
    }
    this.received += data.length;
    this.onFrame(frame, wire);
  }

  private onFrame(f: Uint8Array, wire: number) {
    if (this.left || f.length < 2 || f.length < 2 + f[1]) return;
    const kind = f[0];
    const from = dec.decode(f.subarray(2, 2 + f[1]));
    const body = f.subarray(2 + f[1]);
    if (!from || from === this.selfId) return;
    const now = performance.now();

    if (kind === K.BYE) {
      this.gone.set(from, now);
      const l = this.links.get(from);
      if (l) this.dropLink(l);
      return;
    }
    let l = this.links.get(from);
    if (!l) {
      // Only a greeting can open a connection. Ignore late echoes after "bye".
      if (kind !== K.HELLO || now - (this.gone.get(from) ?? -1e9) < 8000) return;
      l = this.makeLink(from);
      const h = unjson(body) as Greeting | null;
      if (h?.l) {
        l.remote = h.l;
        l.greeted = h.q;
      }
      l.wires.set(wire, now);
      this.greet(l);
      this.joinE.emit(from);
      this.updateStatus();
      return;
    }
    l.lastSeen = now;
    if (wire >= 0) l.wires.set(wire, now);

    switch (kind) {
      case K.HELLO: {
        const h = unjson(body) as Greeting | null;
        // A room-wide greeting has no ids: it only proves they are alive.
        if (!h?.l || h.q <= l.greeted) break;
        l.greeted = h.q;
        if (h.l !== l.remote) {
          // New to us, or they lost track of us and started counting afresh.
          l.remote = h.l;
          l.inNext = 1;
          l.inBuf.clear();
        }
        // Can we still supply every message they have not seen yet?
        const oldest = l.unacked.size ? Math.min(...l.unacked.keys()) : l.outSeq;
        const known = h.s === l.local;
        if (known ? oldest <= h.n : oldest === 1) {
          if (!known) this.greet(l);
        } else {
          const pending = [...l.unacked.values()].map((u) => u.msg);
          l.local = rand32();
          l.outSeq = 1;
          l.unacked.clear();
          this.greet(l);
          for (const m of pending) this.sendReliable(l, m);
          this.joinE.emit(from); // the session introduces itself again
        }
        break;
      }
      case K.SIGNAL:
        void this.onSignal(l, unjson(body));
        break;
      case K.REL: {
        if (body.length < 10) break;
        if (readU32(body) !== l.remote) {
          if (now - l.lastPing > 300) this.greet(l);
          break;
        }
        const seq = readU32(body, 4);
        if (seq >= l.inNext && seq < l.inNext + 4096) l.inBuf.set(seq, body.slice(8));
        while (l.inBuf.has(l.inNext)) {
          const m = l.inBuf.get(l.inNext)!;
          l.inBuf.delete(l.inNext);
          l.inNext++;
          this.deliver(m, from);
        }
        this.sendFrame(l, this.frame(K.ACK, concat(u32(l.remote), u32(l.inNext - 1))));
        break;
      }
      case K.ACK: {
        if (body.length < 8 || readU32(body) !== l.local) break;
        const upTo = readU32(body, 4);
        for (const s of l.unacked.keys()) if (s <= upTo) l.unacked.delete(s);
        break;
      }
      case K.UNREL: {
        if (body.length < 6) break;
        const seq = readU32(body);
        const msg = body.subarray(4);
        const key = fastKey(msg);
        if (seq <= (l.lastFast.get(key) ?? 0)) break; // older than what we have
        l.lastFast.set(key, seq);
        this.deliver(msg, from);
        break;
      }
      case K.PING:
        this.sendRaw(l, this.frame(K.PONG, concat(new Uint8Array([wire < 0 ? 1 : 0]), body)), wire);
        break;
      case K.PONG: {
        if (body.length < 9) break;
        const ms = now - new DataView(body.buffer, body.byteOffset + 1, 8).getFloat64(0);
        if (body[0] === 1 && wire < 0) {
          const first = !this.isDirect(l);
          l.directOkAt = now;
          l.rttDirect = l.rttDirect ? l.rttDirect * 0.7 + ms * 0.3 : ms;
          if (first) {
            l.attempts = 0;
            this.updateGroup();
          }
        } else if (body[0] === 0) {
          const was = l.wireRtt.get(wire)?.ms;
          const smooth = was ? was * 0.7 + ms * 0.3 : ms;
          l.wireRtt.set(wire, { ms: smooth, at: now });
          if (this.wiresFor(l)[0] === wire) l.rttRelay = smooth;
        }
        break;
      }
    }
  }

  /** [channel][isBinary][bytes] → the listeners of that channel. */
  private deliver(m: Uint8Array, from: string) {
    const ch = CHANNELS[m[0]];
    if (!ch) return;
    const data = m[1] ? m.slice(2) : unjson(m.subarray(2));
    this.handlers.get(ch)?.emit(data, from);
  }

  // ================================================================ links

  private makeLink(id: string): Link {
    const l: Link = {
      id, local: rand32(), remote: 0, greeted: 0, lastSeen: performance.now(), wires: new Map(), wireRtt: new Map(), wire: -1,
      outSeq: 1, unacked: new Map(), inNext: 1, inBuf: new Map(),
      lastFast: new Map(), pendingFast: new Map(), fastSentAt: 0,
      rttDirect: 0, rttRelay: 0, lastPing: 0,
      pc: null, dcR: null, dcU: null, directOkAt: -1e9, gen: '', attempts: 0, nextAttempt: performance.now() + 300,
      remoteReady: false, queuedCandidates: [], outCandidates: [],
    };
    this.links.set(id, l);
    return l;
  }

  private dropLink(l: Link) {
    if (!this.links.delete(l.id)) return;
    this.closeRtc(l);
    this.leaveE.emit(l.id);
    this.updateGroup();
    this.updateStatus();
  }

  private isDirect(l: Link) {
    return l.dcU?.readyState === 'open' && l.dcR?.readyState === 'open' && performance.now() - l.directOkAt < 3500;
  }

  /** Relays to reach this peer, best first. */
  private wiresFor(l: Link): number[] {
    const now = performance.now();
    const open = this.openWires();
    const good = open.filter((i) => now - (l.wires.get(i) ?? -1e9) < 16000);
    const list = good.length ? good : open;
    // Fastest first; one that stopped answering goes to the back. Relays not measured yet keep their order.
    const cost = (i: number) => {
      const r = l.wireRtt.get(i);
      return !r ? 5000 : now - r.at < 6000 ? r.ms : 10000;
    };
    list.sort((a, b) => cost(a) - cost(b));
    // Don't hop between two that are about equally fast.
    if (list.length && list[0] !== l.wire && !(list.includes(l.wire) && cost(l.wire) <= cost(list[0]) * 1.25 + 15)) l.wire = list[0];
    return [l.wire, ...list.filter((i) => i !== l.wire)].filter((i) => list.includes(i));
  }

  private async hello(wires = this.openWires()) {
    if (!wires.length) return;
    this.lastHello = performance.now();
    await this.relay(this.frame(K.HELLO, json({})), `${this.topic}/all`, wires);
  }

  /** Personal greeting: tells one peer which connection ids we use. */
  private greet(l: Link) {
    void this.relay(this.frame(K.HELLO, json({ l: l.local, s: l.remote, n: l.inNext, q: ++this.greetSeq } satisfies Greeting)), `${this.topic}/p/${l.id}`, this.openWires());
  }

  /** Send over a specific path (wire -1 = direct). */
  private sendRaw(l: Link, frame: Uint8Array, wire: number, reliable = false) {
    if (wire < 0) {
      const dc = reliable ? l.dcR : l.dcU;
      if (dc?.readyState !== 'open') return false;
      try {
        dc.send(frame as Uint8Array<ArrayBuffer>);
        this.sent += frame.length;
        return true;
      } catch {
        return false;
      }
    }
    void this.relay(frame, `${this.topic}/p/${l.id}`, [wire]);
    return true;
  }

  /** Send over the best path right now. */
  private sendFrame(l: Link, frame: Uint8Array, reliable = true, alternate = 0) {
    if (this.isDirect(l) && this.sendRaw(l, frame, -1, reliable)) return;
    const w = this.wiresFor(l);
    if (w.length) this.sendRaw(l, frame, w[alternate % w.length]);
  }

  // ================================================================ sending

  send(channel: Channel, data: Payload, target?: string | string[]) {
    if (this.left) return;
    const bin = data instanceof Uint8Array;
    const msg = concat(new Uint8Array([CHANNELS.indexOf(channel), bin ? 1 : 0]), bin ? (data as Uint8Array) : json(data));
    const ids = target === undefined ? [...this.links.keys()] : Array.isArray(target) ? target : [target];
    const links = ids.map((id) => this.links.get(id)).filter((l): l is Link => !!l);
    if (channel === 'bin') this.sendFast(links, msg);
    else for (const l of links) this.sendReliable(l, msg);
  }

  private sendReliable(l: Link, msg: Uint8Array) {
    const seq = l.outSeq++;
    const frame = this.frame(K.REL, concat(u32(l.local), u32(seq), msg));
    l.unacked.set(seq, { msg, frame, at: performance.now(), tries: 0 });
    this.sendFrame(l, frame);
  }

  /** Fast data: only the newest matters. Lost packets are simply replaced. */
  private sendFast(links: Link[], msg: Uint8Array) {
    const frame = this.frame(K.UNREL, concat(u32(++this.fastSeq), msg));
    const key = fastKey(msg);
    for (const l of links) {
      if (this.isDirect(l) && this.sendRaw(l, frame, -1)) continue;
      l.pendingFast.set(key, frame);
    }
    this.flushFast();
  }

  private flushFast() {
    const now = performance.now();
    const due = [...this.links.values()].filter((l) => l.pendingFast.size && now - l.fastSentAt >= RELAY_INTERVAL);
    if (!due.length) return;
    // The same packet for several relay players is published only once.
    const groups = new Map<Uint8Array, Link[]>();
    for (const l of due) {
      l.fastSentAt = now;
      for (const f of l.pendingFast.values()) {
        const g = groups.get(f);
        if (g) g.push(l);
        else groups.set(f, [l]);
      }
      l.pendingFast.clear();
    }
    for (const [frame, ls] of groups) {
      if (ls.length === 1) {
        const w = this.wiresFor(ls[0]);
        if (w.length) void this.relay(frame, `${this.topic}/p/${ls[0].id}`, [w[0]]);
      } else {
        const wires = new Set(ls.map((l) => this.wiresFor(l)[0]).filter((w) => w !== undefined));
        void this.relay(frame, `${this.topic}/fast`, [...wires]);
      }
    }
  }

  /** Listen to the shared fast topic only while someone needs the relay. */
  private updateGroup() {
    const need = [...this.links.values()].some((l) => !this.isDirect(l));
    if (need === this.groupOn) return;
    this.groupOn = need;
    for (const w of this.wires) {
      if (need) w.subscribe(`${this.topic}/fast`);
      else w.unsubscribe(`${this.topic}/fast`);
    }
  }

  // ================================================================ clockwork

  private tick() {
    const now = performance.now();
    // The computer slept or the phone paused this page: our silence is not
    // the other players' fault, so give them the same time again.
    const gap = now - this.lastTick;
    this.lastTick = now;
    if (gap > 3000) {
      for (const l of this.links.values()) l.lastSeen += gap;
      this.onWake();
    }
    for (const w of this.wires) (w as Partial<MqttWire>).poll?.();

    const settled = this.links.size > 0 && [...this.links.values()].every((l) => this.isDirect(l));
    if (now - this.lastHello > (settled || now - this.startedAt > 60000 ? HELLO_SLOW : HELLO_FAST)) void this.hello();

    for (const l of [...this.links.values()]) {
      if (now - l.lastSeen > PEER_TIMEOUT && this.openWires().length > 0) {
        this.dropLink(l);
        continue;
      }
      const direct = this.isDirect(l);
      if (now - l.lastPing > (direct ? 1000 : 1500)) {
        l.lastPing = now;
        const t = new Uint8Array(8);
        new DataView(t.buffer).setFloat64(0, now);
        const f = this.frame(K.PING, t);
        this.sendRaw(l, f, -1);
        if (!direct) {
          // Ask over every relay, so that we find out which is the fastest.
          for (const i of this.wiresFor(l)) this.sendRaw(l, f, i);
        }
      }
      const rtt = direct ? l.rttDirect : l.rttRelay;
      for (const u of l.unacked.values()) {
        const wait = Math.max(direct ? 300 : 700, rtt * 2.5) * Math.min(4, 1 + u.tries * 0.5);
        if (now - u.at < wait) continue;
        u.at = now;
        u.tries++;
        this.sendFrame(l, u.frame, true, u.tries);
      }
      if (!direct && now >= l.nextAttempt && this.openWires().length) this.tryDirect(l);
    }
    this.flushFast();
    this.updateGroup();
    this.updateStatus();
  }

  // ================================================================ WebRTC

  private get rtcOk() {
    return this.opts.rtc !== false && typeof RTCPeerConnection !== 'undefined';
  }

  private closeRtc(l: Link) {
    const pc = l.pc;
    l.pc = l.dcR = l.dcU = null;
    l.directOkAt = -1e9;
    l.remoteReady = false;
    l.queuedCandidates = [];
    l.outCandidates = [];
    if (pc) {
      pc.onicecandidate = pc.onconnectionstatechange = null;
      try { pc.close(); } catch { /* already closed */ }
    }
  }

  private makePc(l: Link, gen: string) {
    this.closeRtc(l);
    l.gen = gen;
    const t = this.opts.turn;
    const iceServers: RTCIceServer[] = [{ urls: STUN_SERVERS }];
    if (t?.url) iceServers.push({ urls: t.url, username: t.username, credential: t.credential });
    const pc = new RTCPeerConnection({ iceServers });
    l.pc = pc;
    const wire = (dc: RTCDataChannel) => {
      dc.binaryType = 'arraybuffer';
      dc.onmessage = (ev) => {
        if (l.pc !== pc) return;
        const b = new Uint8Array(ev.data as ArrayBuffer);
        this.received += b.length;
        this.onFrame(b, -1);
      };
      dc.onopen = () => { l.lastPing = 0; };
      return dc;
    };
    l.dcR = wire(pc.createDataChannel('r', { negotiated: true, id: 1 }));
    l.dcU = wire(pc.createDataChannel('u', { negotiated: true, id: 2, ordered: false, maxRetransmits: 0 }));
    pc.onicecandidate = (e) => {
      if (l.pc !== pc || !e.candidate) return;
      l.outCandidates.push(e.candidate.toJSON());
      if (l.outCandidates.length === 1) {
        setTimeout(() => {
          if (l.pc !== pc || !l.outCandidates.length) return;
          this.signal(l, { g: gen, c: l.outCandidates });
          l.outCandidates = [];
        }, 120);
      }
    };
    pc.onconnectionstatechange = () => {
      if (l.pc !== pc) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        l.directOkAt = -1e9;
        l.nextAttempt = Math.max(l.nextAttempt, performance.now() + 1500);
      }
    };
    return pc;
  }

  /** The peer with the smaller id makes the offer; the other one answers. */
  private tryDirect(l: Link) {
    l.attempts++;
    l.nextAttempt = performance.now() + Math.min(60000, 10000 * 1.6 ** (l.attempts - 1));
    if (!this.rtcOk || this.selfId > l.id) return;
    const gen = randomId(6);
    const pc = this.makePc(l, gen);
    pc.createOffer()
      .then((o) => pc.setLocalDescription(o))
      .then(() => { if (l.pc === pc) this.signal(l, { g: gen, d: pc.localDescription }); })
      .catch((e) => console.info('[net] direct offer failed', e));
  }

  private signal(l: Link, m: object) {
    const f = this.frame(K.SIGNAL, json({ ...m, id: randomId(8) }));
    void this.relay(f, `${this.topic}/p/${l.id}`, this.openWires());
  }

  private async onSignal(l: Link, m: { id?: string; g?: string; d?: RTCSessionDescriptionInit; c?: RTCIceCandidateInit[] } | null) {
    if (!m?.id || !m.g || !this.rtcOk) return;
    // The same signal arrives once per relay.
    if (this.seenSignals.has(m.id)) return;
    this.seenSignals.add(m.id);
    if (this.seenSignals.size > 500) this.seenSignals = new Set([...this.seenSignals].slice(-200));
    try {
      if (m.d?.type === 'offer') {
        const early = m.g === l.gen ? l.queuedCandidates : [];
        const pc = this.makePc(l, m.g);
        l.queuedCandidates = early;
        await pc.setRemoteDescription(m.d);
        await pc.setLocalDescription(await pc.createAnswer());
        if (l.pc !== pc) return;
        this.signal(l, { g: m.g, d: pc.localDescription });
        await this.addCandidates(l, pc);
      } else if (m.d?.type === 'answer' && m.g === l.gen && l.pc?.signalingState === 'have-local-offer') {
        const pc = l.pc;
        await pc.setRemoteDescription(m.d);
        if (l.pc === pc) await this.addCandidates(l, pc);
      } else if (m.c) {
        if (m.g !== l.gen) {
          // Candidates overtook their offer: keep them for it.
          if (this.selfId > l.id) {
            this.closeRtc(l);
            l.gen = m.g;
            l.queuedCandidates.push(...m.c);
          }
          return;
        }
        l.queuedCandidates.push(...m.c);
        if (l.pc && l.remoteReady) await this.addCandidates(l, l.pc);
      }
    } catch (e) {
      console.info('[net] direct setup failed, staying on the relay', e);
    }
  }

  private async addCandidates(l: Link, pc: RTCPeerConnection) {
    l.remoteReady = true;
    for (const c of l.queuedCandidates.splice(0)) {
      try { await pc.addIceCandidate(c); } catch { /* useless candidate */ }
    }
  }

  // ================================================================ Transport

  onMessage(channel: Channel, handler: (data: any, fromId: string) => void) {
    let e = this.handlers.get(channel);
    if (!e) this.handlers.set(channel, (e = new Emitter()));
    e.on(handler);
  }
  onPeerJoin(handler: (peerId: string) => void) { this.joinE.on(handler); }
  onPeerLeave(handler: (peerId: string) => void) { this.leaveE.on(handler); }
  onError(handler: (err: TransportError) => void) { this.errorE.on(handler); }
  peers() { return [...this.links.keys()]; }
  async ping(peerId: string) {
    const l = this.links.get(peerId);
    if (!l) return -1;
    return (this.isDirect(l) ? l.rttDirect : l.rttRelay) || -1;
  }
  stats() { return { sent: this.sent, received: this.received }; }
}

/**
 * Fast messages are grouped by channel + message type (binary messages start
 * with [length][type name], see packBinary) so only newer ones of the same
 * kind replace older ones.
 */
function fastKey(msg: Uint8Array): string {
  if (!msg[1]) return `${msg[0]}`;
  const n = Math.min(24, msg[2] ?? 0);
  return `${msg[0]}:${dec.decode(msg.subarray(3, 3 + n))}`;
}

/**
 * Quick network self-test: can we discover a public address via STUN?
 * If not, direct links will not work and the relay is used instead.
 */
export async function checkNatTraversal(timeoutMs = 4000): Promise<'ok' | 'blocked' | 'unsupported'> {
  if (typeof RTCPeerConnection === 'undefined') return 'unsupported';
  const pc = new RTCPeerConnection({ iceServers: [{ urls: STUN_SERVERS }] });
  pc.createDataChannel('probe');
  return new Promise((resolve) => {
    let done = false;
    const finish = (r: 'ok' | 'blocked') => {
      if (done) return;
      done = true;
      pc.close();
      resolve(r);
    };
    pc.onicecandidate = (e) => {
      if (e.candidate && / srflx /.test(e.candidate.candidate)) finish('ok');
      if (!e.candidate) finish('blocked');
    };
    pc.createOffer().then((o) => pc.setLocalDescription(o)).catch(() => finish('blocked'));
    setTimeout(() => finish('blocked'), timeoutMs);
  });
}
