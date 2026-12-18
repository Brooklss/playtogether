/**
 * In-memory transport: all peers live in the same JS context and share a hub.
 * Used by unit tests, and for offline solo play (a room with only yourself).
 * Optional artificial latency lets tests exercise prediction/interpolation.
 */
import { Emitter, payloadSize, type Channel, type Payload, type Transport, type TransportError } from './transport';
import { randomId } from '../storage';

export class MemoryHub {
  rooms = new Map<string, Set<MemoryTransport>>();
  constructor(public latencyMs = 0) {}
}

export class MemoryTransport implements Transport {
  readonly kind = 'memory';
  readonly selfId: string;
  private room: string | null = null;
  private handlers = new Map<Channel, Emitter<[any, string]>>();
  private joinE = new Emitter<[string]>();
  private leaveE = new Emitter<[string]>();
  private errorE = new Emitter<[TransportError]>();
  private sent = 0;
  private received = 0;

  constructor(private hub: MemoryHub = new MemoryHub(), id?: string) {
    this.selfId = id ?? randomId(10);
  }

  async join(roomCode: string) {
    this.room = roomCode;
    let set = this.hub.rooms.get(roomCode);
    if (!set) this.hub.rooms.set(roomCode, (set = new Set()));
    const others = [...set];
    set.add(this);
    for (const o of others) {
      o.joinE.emit(this.selfId);
      this.joinE.emit(o.selfId);
    }
  }

  async leave() {
    if (!this.room) return;
    const set = this.hub.rooms.get(this.room);
    set?.delete(this);
    for (const o of set ?? []) o.leaveE.emit(this.selfId);
    this.room = null;
  }

  private emitter(channel: Channel) {
    let e = this.handlers.get(channel);
    if (!e) this.handlers.set(channel, (e = new Emitter()));
    return e;
  }

  send(channel: Channel, data: Payload, target?: string | string[]) {
    if (!this.room) return;
    const targets = target === undefined ? null : new Set(Array.isArray(target) ? target : [target]);
    const size = payloadSize(data);
    // Clone to mimic a real wire (no shared references between peers).
    const copy = data instanceof Uint8Array ? data.slice() : JSON.parse(JSON.stringify(data ?? null));
    for (const peer of this.hub.rooms.get(this.room) ?? []) {
      if (peer === this || (targets && !targets.has(peer.selfId))) continue;
      this.sent += size;
      const deliver = () => {
        if (peer.room !== this.room) return;
        peer.received += size;
        peer.emitter(channel).emit(copy, this.selfId);
      };
      if (this.hub.latencyMs > 0) setTimeout(deliver, this.hub.latencyMs);
      else deliver();
    }
  }

  onMessage(channel: Channel, handler: (data: any, fromId: string) => void) { this.emitter(channel).on(handler); }
  onPeerJoin(handler: (peerId: string) => void) { this.joinE.on(handler); }
  onPeerLeave(handler: (peerId: string) => void) { this.leaveE.on(handler); }
  onError(handler: (err: TransportError) => void) { this.errorE.on(handler); }
  peers() {
    return [...(this.hub.rooms.get(this.room ?? '') ?? [])].filter((p) => p !== this).map((p) => p.selfId);
  }
  async ping() { return this.hub.latencyMs * 2; }
  stats() { return { sent: this.sent, received: this.received }; }
}
