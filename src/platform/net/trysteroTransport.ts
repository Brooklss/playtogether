/**
 * Online transport: WebRTC data channels between browsers, with Trystero
 * finding peers through free public Nostr relays (no server of our own).
 *
 * Every peer connects directly to every other peer (mesh). That is what makes
 * host migration possible: when the host leaves, everyone is still connected.
 */
import { Emitter, payloadSize, CHANNELS, type Channel, type Payload, type Transport, type TransportError } from './transport';
import { toBytes } from './codec';

type TrysteroModule = typeof import('trystero');
type Room = ReturnType<TrysteroModule['joinRoom']>;

export interface TurnSettings {
  url: string;
  username: string;
  credential: string;
}

/** Unique per app so we never collide with other Trystero apps on the relays. */
const APP_ID = 'playtogether.games/v1';

/** Public STUN servers (free) used to discover our public address. */
export const STUN_SERVERS = ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'];

export class TrysteroTransport implements Transport {
  readonly kind = 'webrtc';
  selfId = '';
  private room: Room | null = null;
  private actions = new Map<Channel, { send: (d: any, o?: any) => Promise<void> }>();
  private handlers = new Map<Channel, Emitter<[any, string]>>();
  private joinE = new Emitter<[string]>();
  private leaveE = new Emitter<[string]>();
  private errorE = new Emitter<[TransportError]>();
  private sent = 0;
  private received = 0;

  constructor(private turn: TurnSettings | null) {}

  async join(roomCode: string) {
    const trystero = await import('trystero');
    const turnConfig = this.turn?.url
      ? [{ urls: this.turn.url, username: this.turn.username, credential: this.turn.credential }]
      : undefined;
    const room = trystero.joinRoom(
      {
        appId: APP_ID,
        // Each tab is its own identity (tabs would otherwise share one).
        identity: 'none',
        maxUsers: 8,
        rtcConfig: { iceServers: [{ urls: STUN_SERVERS }] },
        turnConfig,
      },
      `room-${roomCode}`,
    );
    this.room = room;

    for (const ch of CHANNELS) {
      const action = room.makeAction<any>(ch);
      this.actions.set(ch, action);
      action.onMessage((data: any, ctx: { peerId: string }) => {
        const payload = ch === 'bin' ? toBytes(data) : data;
        if (payload === null) return;
        this.received += payloadSize(payload);
        this.handlers.get(ch)?.emit(payload, ctx.peerId);
      });
    }
    room.onPeerJoin(({ peerId }) => this.joinE.emit(peerId));
    room.onPeerLeave(({ peerId }) => this.leaveE.emit(peerId));
    room.onError((err) => {
      console.warn('[net]', err.code, err.message);
      if (err.code === 'peer-connect-failed') {
        this.errorE.emit({ code: 'peer-connect-failed', message: err.message, peerId: err.peerId, turnConfigured: err.turnConfigured });
      } else if (err.code === 'relay-failed') {
        this.errorE.emit({ code: 'relay-failed', message: err.message });
      }
    });
    const self = await room.getSelf();
    this.selfId = self.peerId;
  }

  async leave() {
    const r = this.room;
    this.room = null;
    await r?.leave();
  }

  send(channel: Channel, data: Payload, target?: string | string[]) {
    const action = this.actions.get(channel);
    if (!action) return;
    const n = this.room ? Object.keys(this.room.getPeers()).length : 0;
    const fanout = target === undefined ? n : Array.isArray(target) ? target.length : 1;
    this.sent += payloadSize(data) * fanout;
    action.send(data, target === undefined ? undefined : { target }).catch(() => {
      /* peer vanished mid-send: the leave handler deals with it */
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
  peers() { return this.room ? Object.keys(this.room.getPeers()) : []; }
  async ping(peerId: string) {
    try {
      return this.room ? await this.room.ping(peerId) : -1;
    } catch {
      return -1;
    }
  }
  stats() { return { sent: this.sent, received: this.received }; }
}

/**
 * Quick network self-test: can we discover a public address via STUN?
 * If not, UDP is probably blocked and direct P2P will likely fail.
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
