/**
 * BroadcastChannel transport: connects tabs of the same browser on the same
 * computer without any network. Great for testing multiplayer locally:
 * open two tabs with `?net=local`.
 */
import { Emitter, payloadSize, type Channel, type Payload, type Transport, type TransportError } from './transport';
import { randomId } from '../storage';
import { steadyInterval } from './steadyTimer';

interface Envelope {
  from: string;
  to?: string[];
  kind: 'hello' | 'welcome' | 'bye' | 'msg' | 'ping' | 'pong';
  channel?: Channel;
  data?: any;
  bin?: boolean;
}

export class BroadcastTransport implements Transport {
  readonly kind = 'local-tabs';
  readonly selfId = randomId(10);
  private bc: BroadcastChannel | null = null;
  private known = new Map<string, number>(); // peerId -> last seen
  private handlers = new Map<Channel, Emitter<[any, string]>>();
  private joinE = new Emitter<[string]>();
  private leaveE = new Emitter<[string]>();
  private errorE = new Emitter<[TransportError]>();
  private stopTimer: (() => void) | null = null;
  private pings = new Map<string, (ms: number) => void>();
  private sent = 0;
  private received = 0;

  async join(roomCode: string) {
    this.bc = new BroadcastChannel(`pt-room-${roomCode}`);
    this.bc.onmessage = (ev) => this.handle(ev.data as Envelope);
    this.post({ from: this.selfId, kind: 'hello' });
    // Heartbeat so closed tabs are detected (worker timer survives hidden tabs).
    this.stopTimer = steadyInterval(() => {
      this.post({ from: this.selfId, kind: 'ping', data: 0 });
      const now = performance.now();
      for (const [id, seen] of this.known) {
        if (now - seen > 5000) {
          this.known.delete(id);
          this.leaveE.emit(id);
        }
      }
    }, 1000);
    addEventListener('pagehide', this.onHide);
  }

  private onHide = () => this.post({ from: this.selfId, kind: 'bye' });

  async leave() {
    this.post({ from: this.selfId, kind: 'bye' });
    this.stopTimer?.();
    this.stopTimer = null;
    removeEventListener('pagehide', this.onHide);
    this.bc?.close();
    this.bc = null;
    this.known.clear();
  }

  private post(e: Envelope) {
    this.bc?.postMessage(e);
  }

  private see(id: string) {
    const isNew = !this.known.has(id);
    this.known.set(id, performance.now());
    if (isNew) this.joinE.emit(id);
  }

  private handle(e: Envelope) {
    if (e.from === this.selfId) return;
    if (e.to && !e.to.includes(this.selfId)) return;
    switch (e.kind) {
      case 'hello':
        this.see(e.from);
        this.post({ from: this.selfId, kind: 'welcome', to: [e.from] });
        break;
      case 'welcome':
        this.see(e.from);
        break;
      case 'bye':
        if (this.known.delete(e.from)) this.leaveE.emit(e.from);
        break;
      case 'ping':
        this.see(e.from);
        if (e.data) this.post({ from: this.selfId, kind: 'pong', to: [e.from], data: e.data });
        break;
      case 'pong': {
        const cb = this.pings.get(e.from);
        if (cb) cb(performance.now() - e.data);
        this.pings.delete(e.from);
        break;
      }
      case 'msg': {
        if (!this.known.has(e.from)) this.see(e.from);
        const data = e.bin ? new Uint8Array(e.data) : e.data;
        this.received += payloadSize(data);
        this.handlers.get(e.channel!)?.emit(data, e.from);
        break;
      }
    }
  }

  send(channel: Channel, data: Payload, target?: string | string[]) {
    const bin = data instanceof Uint8Array;
    this.sent += payloadSize(data);
    this.post({
      from: this.selfId,
      kind: 'msg',
      channel,
      to: target === undefined ? undefined : Array.isArray(target) ? target : [target],
      bin,
      data: bin ? (data as Uint8Array).slice().buffer : data,
    });
  }

  onMessage(channel: Channel, handler: (data: any, fromId: string) => void) {
    let e = this.handlers.get(channel);
    if (!e) this.handlers.set(channel, (e = new Emitter()));
    e.on(handler);
  }
  onPeerJoin(handler: (peerId: string) => void) { this.joinE.on(handler); }
  onPeerLeave(handler: (peerId: string) => void) { this.leaveE.on(handler); }
  onError(handler: (err: TransportError) => void) { this.errorE.on(handler); }
  peers() { return [...this.known.keys()]; }
  ping(peerId: string) {
    return new Promise<number>((resolve) => {
      this.pings.set(peerId, resolve);
      this.post({ from: this.selfId, kind: 'ping', to: [peerId], data: performance.now() });
      setTimeout(() => resolve(-1), 2000);
    });
  }
  stats() { return { sent: this.sent, received: this.received }; }
}
