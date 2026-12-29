/**
 * Same-Wi-Fi transport: every player talks to the small server one of them runs
 * (`npm run lan`, scripts/lan.mjs), which passes messages on inside the room.
 * Nothing leaves the local network, so there is no relay to be slow.
 *
 * Wire format (the server's side is in scripts/lan.mjs):
 *   text frames, JSON:    → {t:'join', room, id} {t:'leave'} {t:'ping', n}
 *                         ← {t:'peers', ids} {t:'join', id} {t:'leave', id} {t:'pong', n}
 *   binary frames:        → [channel][kind][number of targets][targets…][payload]
 *                         ← [channel][kind][from][payload]
 *   kind 0 = JSON as UTF-8, 1 = raw bytes; ids are ID_LENGTH ASCII characters.
 *
 * Fast-changing data ('bin') also gets a second road where the browser allows it: a WebRTC
 * data channel straight to each player, unordered and never re-sent. The WebSocket is TCP, so
 * on poor Wi-Fi one lost packet holds back everything behind it until it has been sent again;
 * on the data channel a lost update is simply skipped and the next one shows. The WebSocket
 * carries the handshake for it (channel number SIGNAL) and stays the fallback.
 *   data channel packets: [sequence, 2 bytes][kind][payload]
 */
import { CHANNELS, Emitter, type Channel, type Payload, type Transport, type TransportError, type TransportStatus } from './transport';
import { randomId } from '../storage';

const ID_LENGTH = 10;
const RETRY_MS = 1000;
/** Reliable messages kept while the connection is being made again. */
const QUEUE_MAX = 600;
/** Internal channel number for the data channels' handshake (after the three in CHANNELS). */
const SIGNAL = 3;
/** Larger fast messages go by WebSocket: split across many packets, one loss would cost the whole message. */
const FAST_MAX = 12000;

interface Link { pc: RTCPeerConnection; dc: RTCDataChannel | null; seen: number }
interface Signal { sdp?: RTCSessionDescriptionInit | null; ice?: RTCIceCandidateInit }

/** What the local server writes into the page it serves. */
export interface LanInfo { url: string; /** This page is the screen of the television app (android/). */ tv?: boolean }
export const lanInfo = (): LanInfo | null => (globalThis as { __LAN__?: LanInfo }).__LAN__ ?? null;

const enc = new TextEncoder(), dec = new TextDecoder();
const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 127);

export class LanTransport implements Transport {
  readonly kind = 'wifi';
  readonly selfId = randomId(ID_LENGTH);
  private ws: WebSocket | null = null;
  private room: string | null = null;
  private known = new Set<string>();
  private handlers = new Map<Channel, Emitter<[any, string]>>();
  private joinE = new Emitter<[string]>();
  private leaveE = new Emitter<[string]>();
  private errorE = new Emitter<[TransportError]>();
  private statusE = new Emitter<[TransportStatus]>();
  private queue: Uint8Array<ArrayBuffer>[] = [];
  private pings = new Map<number, (ms: number) => void>();
  private pingN = 0;
  private rtt = -1;
  private beat: ReturnType<typeof setInterval> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private sent = 0;
  private received = 0;
  private failures = 0;
  private links = new Map<string, Link>();
  private seq = 0;
  private fastSent = 0;
  private fastGot = 0;

  /** `url` is the server's WebSocket address; by default the page's own host. */
  constructor(private url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/lan`) {}

  join(roomCode: string): Promise<void> {
    this.room = roomCode;
    return new Promise((done, fail) => {
      let settled = false;
      const timer = setTimeout(() => { if (!settled) { settled = true; fail(new Error('Could not reach the game on this Wi-Fi. Is the computer that started it still running it?')); } }, 8000);
      this.connect(() => { if (!settled) { settled = true; clearTimeout(timer); done(); } });
      this.beat = setInterval(() => void this.measure(), 2000);
    });
  }

  private connect(onReady?: () => void) {
    if (this.room === null) return;
    const ws = new WebSocket(this.url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => { ws.send(JSON.stringify({ t: 'join', room: this.room, id: this.selfId })); };
    ws.onmessage = (ev) => {
      if (ws !== this.ws) return;
      if (typeof ev.data === 'string') this.control(ev.data, onReady);
      else this.incoming(new Uint8Array(ev.data as ArrayBuffer));
    };
    ws.onclose = () => {
      if (ws !== this.ws) return;
      this.ws = null;
      for (const id of [...this.known]) { this.known.delete(id); this.unlink(id); this.leaveE.emit(id); }
      this.emitStatus();
      if (this.room === null) return;
      if (++this.failures === 3) this.errorE.emit({ code: 'relay-failed', message: 'Lost the game on this Wi-Fi. Trying again…' });
      this.retry = setTimeout(() => this.connect(onReady), RETRY_MS);
    };
    ws.onerror = () => { /* onclose follows */ };
  }

  private control(text: string, onReady?: () => void) {
    let m: { t?: string; ids?: string[]; id?: string; n?: number };
    try { m = JSON.parse(text); } catch { return; }
    this.received += text.length;
    if (m.t === 'peers' && Array.isArray(m.ids)) {
      this.failures = 0;
      for (const id of m.ids) this.meet(id);
      // Whatever was said while the connection was down goes out now, in order.
      const waiting = this.queue; this.queue = [];
      for (const f of waiting) this.ws?.send(f);
      this.emitStatus();
      onReady?.();
    } else if (m.t === 'join' && typeof m.id === 'string') this.meet(m.id);
    else if (m.t === 'leave' && typeof m.id === 'string') { this.unlink(m.id); if (this.known.delete(m.id)) { this.leaveE.emit(m.id); this.emitStatus(); } }
    else if (m.t === 'pong' && typeof m.n === 'number') { this.pings.get(m.n)?.(0); this.pings.delete(m.n); }
  }

  private meet(id: string) {
    if (id === this.selfId || this.known.has(id)) return;
    this.known.add(id);
    this.joinE.emit(id);
    this.emitStatus();
    this.link(id);
  }

  private incoming(frame: Uint8Array) {
    if (frame.length < 2 + ID_LENGTH) return;
    this.received += frame.length;
    let from = '';
    for (let i = 0; i < ID_LENGTH; i++) from += String.fromCharCode(frame[2 + i]);
    const body = frame.subarray(2 + ID_LENGTH);
    if (frame[0] === SIGNAL) { try { void this.signalIn(from, JSON.parse(dec.decode(body)) as Signal); } catch { /* not ours */ } return; }
    const channel = CHANNELS[frame[0]];
    if (!channel) return;
    this.meet(from);
    let data: unknown;
    if (frame[1] === 1) data = body.slice();
    else try { data = JSON.parse(dec.decode(body)); } catch { return; }
    this.handlers.get(channel)?.emit(data, from);
  }

  // ------------------------------------------------------------ the direct road for fast data

  /** Start a data channel to a player. The one with the smaller id makes the offer. */
  private link(id: string) {
    if (typeof RTCPeerConnection === 'undefined' || this.links.has(id)) return;
    let pc: RTCPeerConnection;
    try { pc = new RTCPeerConnection({ iceServers: [] }); } catch { return; } // same network: no helper servers needed
    const l: Link = { pc, dc: null, seen: -1 };
    this.links.set(id, l);
    const adopt = (dc: RTCDataChannel) => {
      dc.binaryType = 'arraybuffer';
      dc.onopen = () => { l.dc = dc; l.seen = -1; };
      dc.onclose = () => { if (l.dc === dc) l.dc = null; };
      dc.onmessage = (ev) => this.fastIn(id, l, new Uint8Array(ev.data as ArrayBuffer));
    };
    pc.onicecandidate = (e) => { if (e.candidate) this.signalOut(id, { ice: e.candidate.toJSON() }); };
    pc.ondatachannel = (e) => adopt(e.channel);
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') l.dc = null; };
    if (this.selfId < id) {
      adopt(pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 }));
      void pc.createOffer().then((o) => pc.setLocalDescription(o)).then(() => this.signalOut(id, { sdp: pc.localDescription })).catch(() => { /* the WebSocket carries on */ });
    }
  }

  private unlink(id: string) {
    const l = this.links.get(id);
    if (!l) return;
    this.links.delete(id);
    l.dc = null;
    try { l.pc.close(); } catch { /* already closed */ }
  }

  private async signalIn(from: string, m: Signal) {
    if (!this.known.has(from)) return;
    if (!this.links.has(from)) this.link(from);
    const l = this.links.get(from);
    if (!l) return;
    try {
      if (m.sdp) {
        await l.pc.setRemoteDescription(m.sdp);
        if (m.sdp.type === 'offer') { await l.pc.setLocalDescription(await l.pc.createAnswer()); this.signalOut(from, { sdp: l.pc.localDescription }); }
      } else if (m.ice) await l.pc.addIceCandidate(m.ice);
    } catch { /* the WebSocket carries on */ }
  }

  private signalOut(to: string, m: Signal) {
    const frame = this.frame(SIGNAL, 0, enc.encode(JSON.stringify(m)), [to]);
    if (this.ws?.readyState === 1) this.ws.send(frame);
  }

  private fastIn(from: string, l: Link, packet: Uint8Array) {
    if (packet.length < 3) return;
    this.received += packet.length;
    // Unordered and unrepeated: an update older than one already shown is of no use.
    const n = (packet[0] << 8) | packet[1];
    if (l.seen >= 0) { const ahead = (n - l.seen) & 0xffff; if (ahead === 0 || ahead > 0x8000) return; }
    l.seen = n;
    this.fastGot++;
    const body = packet.subarray(3);
    let data: unknown;
    if (packet[2] === 1) data = body.slice();
    else try { data = JSON.parse(dec.decode(body)); } catch { return; }
    this.handlers.get('bin')?.emit(data, from);
  }

  /** Is fast data to this player going by the direct road right now? */
  fast(peerId: string) { return this.links.get(peerId)?.dc?.readyState === 'open'; }
  /** Fast messages sent and shown by the direct road (for the stats overlay and tests). */
  fastStats() { return { sent: this.fastSent, received: this.fastGot, peers: [...this.links.values()].filter((l) => l.dc?.readyState === 'open').length }; }

  private frame(channel: number, kind: number, body: Uint8Array, to: string[]) {
    const frame = new Uint8Array(3 + to.length * ID_LENGTH + body.length);
    frame[0] = channel; frame[1] = kind; frame[2] = to.length;
    to.forEach((id, i) => frame.set(ascii(id.padEnd(ID_LENGTH).slice(0, ID_LENGTH)), 3 + i * ID_LENGTH));
    frame.set(body, 3 + to.length * ID_LENGTH);
    return frame;
  }

  async leave() {
    this.room = null;
    if (this.beat) clearInterval(this.beat);
    if (this.retry) clearTimeout(this.retry);
    this.beat = this.retry = null;
    const ws = this.ws;
    this.ws = null;
    try { ws?.send(JSON.stringify({ t: 'leave' })); ws?.close(); } catch { /* already gone */ }
    for (const id of [...this.links.keys()]) this.unlink(id);
    this.known.clear();
    this.queue = [];
  }

  send(channel: Channel, data: Payload, target?: string | string[]) {
    let to = target === undefined ? [] : Array.isArray(target) ? target : [target];
    if (target !== undefined && !to.length) return;
    const raw = data instanceof Uint8Array, body = raw ? (data as Uint8Array) : enc.encode(JSON.stringify(data));
    if (channel === 'bin' && this.links.size && body.length <= FAST_MAX) {
      // The direct road for whoever has one; the WebSocket for the rest.
      const everyone = target === undefined, wanted = everyone ? [...this.known] : to, rest: string[] = [];
      let packet: Uint8Array<ArrayBuffer> | null = null;
      for (const id of wanted) {
        const dc = this.links.get(id)?.dc;
        if (dc?.readyState === 'open' && dc.bufferedAmount < 65536) {
          if (!packet) { this.seq = (this.seq + 1) & 0xffff; packet = new Uint8Array(3 + body.length); packet[0] = this.seq >> 8; packet[1] = this.seq & 255; packet[2] = raw ? 1 : 0; packet.set(body, 3); }
          try { dc.send(packet); this.sent += packet.length; this.fastSent++; continue; } catch { /* fall through to the WebSocket */ }
        }
        rest.push(id);
      }
      if (!rest.length) return;
      if (!(everyone && rest.length === wanted.length)) to = rest;
    }
    const frame = this.frame(CHANNELS.indexOf(channel), raw ? 1 : 0, body, to);
    this.sent += frame.length;
    if (this.ws?.readyState === 1 && !this.queue.length) this.ws.send(frame);
    // Fast data is only worth sending fresh; everything else waits for the connection.
    else if (channel !== 'bin' && this.queue.length < QUEUE_MAX) this.queue.push(frame);
  }

  onMessage(channel: Channel, handler: (data: any, fromId: string) => void) {
    if (!this.handlers.has(channel)) this.handlers.set(channel, new Emitter());
    this.handlers.get(channel)!.on(handler);
  }
  onPeerJoin(handler: (peerId: string) => void) { this.joinE.on(handler); }
  onPeerLeave(handler: (peerId: string) => void) { this.leaveE.on(handler); }
  onError(handler: (err: TransportError) => void) { this.errorE.on(handler); }
  peers() { return [...this.known]; }

  /** To the server and back. */
  private measure(): Promise<number> {
    const ws = this.ws;
    if (ws?.readyState !== 1) return Promise.resolve(-1);
    return new Promise((done) => {
      const n = ++this.pingN, t0 = performance.now();
      const timer = setTimeout(() => { this.pings.delete(n); done(-1); }, 3000);
      this.pings.set(n, () => { clearTimeout(timer); this.rtt = performance.now() - t0; done(this.rtt); });
      ws.send(JSON.stringify({ t: 'ping', n }));
    });
  }

  /** Every message passes through the server once each way, so a player is about two such trips away. */
  async ping(_peerId: string) {
    const one = this.rtt >= 0 ? this.rtt : await this.measure();
    return one < 0 ? -1 : one * 2;
  }

  stats() { return { sent: this.sent, received: this.received }; }
  status(): TransportStatus { return { state: this.ws?.readyState === 1 ? 'online' : this.failures >= 3 ? 'offline' : 'connecting', relays: this.ws?.readyState === 1 ? 1 : 0, peers: this.known.size }; }
  onStatus(handler: (s: TransportStatus) => void) { this.statusE.on(handler); }
  private emitStatus() { this.statusE.emit(this.status()); }
  pathOf(_peerId: string): 'direct' | 'relay' { return 'direct'; }
}
