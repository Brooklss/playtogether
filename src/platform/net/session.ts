/**
 * RoomSession: the platform's lobby/room logic on top of a Transport.
 *
 * - The room creator is the host and owns the authoritative `LobbyState`.
 * - Every peer greets new peers with `hello` (name, colour, token).
 * - The host assigns join order and broadcasts the lobby state on any change.
 * - Host migration: if the host disappears, the connected player with the
 *   lowest joinOrder becomes host (everyone computes the same answer).
 * - Reconnect: a player who comes back with the same token gets their old
 *   join order back, so games can give them their old slot.
 *
 * Game traffic is multiplexed: JSON on the 'game' channel as {t, d}; binary
 * on the 'bin' channel with a short type header (see packBinary).
 */
import { Emitter, type Transport, type TransportError } from './transport';
import type { GameOptions, PlayerInfo } from '../types';
import type { Profile } from '../storage';

export const PROTOCOL_VERSION = 1;

export interface LobbyState {
  hostId: string;
  epoch: number;
  phase: 'lobby' | 'ingame';
  gameId: string;
  options: GameOptions;
  seed: number;
  /** Increments every time the host starts a game. */
  sessionId: number;
  players: PlayerInfo[];
  nextJoinOrder: number;
}

export interface ChatMessage {
  fromId: string;
  name: string;
  color: string;
  text: string;
  system?: boolean;
}

type SysMsg =
  | { t: 'hello'; v: number; token: string; name: string; color: string }
  | { t: 'lobby'; s: LobbyState }
  | { t: 'ready'; ready: boolean }
  | { t: 'profile'; name: string; color: string }
  | { t: 'chat'; text: string }
  | { t: 'kick' };

const MAX_PLAYERS = 8;

export function packBinary(type: string, payload: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const out = new Uint8Array(1 + typeBytes.length + payload.length);
  out[0] = typeBytes.length;
  out.set(typeBytes, 1);
  out.set(payload, 1 + typeBytes.length);
  return out;
}

export function unpackBinary(bytes: Uint8Array): { type: string; payload: Uint8Array } | null {
  if (bytes.length < 1) return null;
  const n = bytes[0];
  if (bytes.length < 1 + n) return null;
  return {
    type: new TextDecoder().decode(bytes.subarray(1, 1 + n)),
    payload: bytes.subarray(1 + n),
  };
}

function cleanText(s: unknown, max: number): string {
  return String(s ?? '').replace(/[\u0000-\u001f]/g, '').slice(0, max).trim();
}

export class RoomSession {
  state: LobbyState;
  code = '';
  /** Latest round-trip time to the host (ms). */
  rtt = 0;
  readonly chatLog: ChatMessage[] = [];

  readonly onState = new Emitter<[LobbyState]>();
  readonly onPlayerJoin = new Emitter<[PlayerInfo]>();
  readonly onPlayerLeave = new Emitter<[PlayerInfo]>();
  readonly onHostChanged = new Emitter<[string]>();
  readonly onChat = new Emitter<[ChatMessage]>();
  readonly onGameStart = new Emitter<[LobbyState]>();
  readonly onGameEnd = new Emitter<[]>();
  readonly onKicked = new Emitter<[]>();
  readonly onNetError = new Emitter<[TransportError]>();
  /** (type, data, fromId) for game JSON and binary messages. */
  readonly onGameMessage = new Emitter<[string, any, string]>();

  /** Hellos received from peers (used by the host, and after migration). */
  private hellos = new Map<string, { token: string; name: string; color: string }>();
  /** Players who left recently, by token, so they can reclaim their join order. */
  private departed = new Map<string, PlayerInfo>();
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private lastSessionId = 0;
  private lastPhase: LobbyState['phase'] = 'lobby';

  constructor(public transport: Transport, private profile: Profile, defaultGameId: string) {
    this.state = {
      hostId: '',
      epoch: 0,
      phase: 'lobby',
      gameId: defaultGameId,
      options: {},
      seed: 1,
      sessionId: 0,
      players: [],
      nextJoinOrder: 0,
    };
  }

  get selfId() { return this.transport.selfId; }
  get isHost() { return this.state.hostId === this.selfId; }
  get self(): PlayerInfo | undefined { return this.state.players.find((p) => p.id === this.selfId); }
  player(id: string) { return this.state.players.find((p) => p.id === id); }

  /** Create a new room and become its host. */
  async create(code: string, gameId: string, options: GameOptions) {
    this.code = code;
    this.wire(); // listeners first: some transports report peers during join()
    await this.transport.join(code);
    this.state = {
      ...this.state,
      hostId: this.selfId,
      gameId,
      options,
      seed: (Math.random() * 2 ** 31) | 0,
      players: [this.makeSelf(0, true)],
      nextJoinOrder: 1,
    };
    this.emitState();
  }

  /** Join an existing room. Resolves once the host's lobby state arrives. */
  async join(code: string, timeoutMs = 25000): Promise<void> {
    this.code = code;
    this.wire();
    await this.transport.join(code);
    await new Promise<void>((resolve, reject) => {
      const started = performance.now();
      const check = setInterval(() => {
        if (this.state.hostId) {
          clearInterval(check);
          resolve();
        } else if (performance.now() - started > timeoutMs) {
          clearInterval(check);
          reject(new Error(this.transport.peers().length
            ? 'Found players in this room but could not reach the host.'
            : 'No one answered in this room. Check the code, and make sure the host still has the lobby open.'));
        }
      }, 100);
    });
  }

  async leave() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    await this.transport.leave();
  }

  private makeSelf(joinOrder: number, isHost: boolean): PlayerInfo {
    return {
      id: this.selfId,
      token: this.profile.token,
      name: this.profile.name,
      color: this.profile.color,
      ready: false,
      joinOrder,
      isHost,
    };
  }

  private wire() {
    const t = this.transport;
    t.onPeerJoin((id) => this.sendSys({ t: 'hello', v: PROTOCOL_VERSION, token: this.profile.token, name: this.profile.name, color: this.profile.color }, id));
    t.onPeerLeave((id) => this.handlePeerLeave(id));
    t.onError((e) => this.onNetError.emit(e));
    t.onMessage('sys', (msg: SysMsg, from) => this.handleSys(msg, from));
    t.onMessage('game', (msg: { t: string; d: any }, from) => {
      if (msg && typeof msg.t === 'string') this.onGameMessage.emit(msg.t, msg.d, from);
    });
    t.onMessage('bin', (bytes: Uint8Array, from) => {
      const m = unpackBinary(bytes);
      if (m) this.onGameMessage.emit(m.type, m.payload, from);
    });
    this.pingTimer = setInterval(async () => {
      if (!this.isHost && this.state.hostId) {
        const ms = await t.ping(this.state.hostId);
        if (ms >= 0) this.rtt = this.rtt ? this.rtt * 0.7 + ms * 0.3 : ms;
      } else {
        this.rtt = 0;
      }
    }, 2000);
  }

  private sendSys(msg: SysMsg, target?: string | string[]) {
    this.transport.send('sys', msg, target);
  }

  // ---------------------------------------------------------------- incoming

  private handleSys(msg: SysMsg, from: string) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.t) {
      case 'hello': {
        if (msg.v !== PROTOCOL_VERSION) {
          this.systemChat(`A player with a different game version tried to join. Ask them to refresh.`);
          return;
        }
        const info = { token: cleanText(msg.token, 40), name: cleanText(msg.name, 16) || 'Player', color: cleanText(msg.color, 9) };
        this.hellos.set(from, info);
        if (this.isHost) this.hostAddPlayer(from, info);
        break;
      }
      case 'lobby':
        this.acceptLobby(msg.s, from);
        break;
      case 'ready':
        if (this.isHost) this.hostUpdatePlayer(from, { ready: !!msg.ready });
        break;
      case 'profile':
        if (this.isHost) this.hostUpdatePlayer(from, { name: cleanText(msg.name, 16) || 'Player', color: cleanText(msg.color, 9) });
        break;
      case 'chat': {
        const p = this.player(from);
        const text = cleanText(msg.text, 200);
        if (p && text) this.pushChat({ fromId: from, name: p.name, color: p.color, text });
        break;
      }
      case 'kick':
        if (from === this.state.hostId) this.onKicked.emit();
        break;
    }
  }

  private acceptLobby(s: LobbyState, from: string) {
    if (!s || !Array.isArray(s.players)) return;
    // Only accept state from whoever claims to be host, and never go back in epoch.
    if (s.hostId !== from) return;
    if (s.epoch < this.state.epoch) return;
    const prevHost = this.state.hostId;
    const wasHost = this.isHost;
    const prevIds = new Set(this.state.players.map((p) => p.id));
    this.state = s;
    const nowIds = new Set(s.players.map((p) => p.id));
    for (const p of s.players) if (!prevIds.has(p.id) && p.id !== this.selfId && prevHost) this.onPlayerJoin.emit(p);
    if (prevHost && prevHost !== s.hostId && !(wasHost && s.hostId === this.selfId)) this.onHostChanged.emit(s.hostId);
    void nowIds;
    this.emitState();
  }

  /** Detect game start/end transitions and notify listeners. */
  private emitState() {
    this.onState.emit(this.state);
    if (this.state.phase === 'ingame' && (this.lastPhase !== 'ingame' || this.state.sessionId !== this.lastSessionId)) {
      this.lastPhase = 'ingame';
      this.lastSessionId = this.state.sessionId;
      this.onGameStart.emit(this.state);
    } else if (this.state.phase === 'lobby' && this.lastPhase === 'ingame') {
      this.lastPhase = 'lobby';
      this.onGameEnd.emit();
    }
  }

  private handlePeerLeave(id: string) {
    this.hellos.delete(id);
    const p = this.player(id);
    if (!p) return;
    this.state = { ...this.state, players: this.state.players.filter((x) => x.id !== id) };
    this.departed.set(p.token, p);
    this.systemChat(`${p.name} left`);
    this.onPlayerLeave.emit(p);

    if (id === this.state.hostId) {
      // Host migration: lowest joinOrder among remaining players wins.
      const next = [...this.state.players].sort((a, b) => a.joinOrder - b.joinOrder)[0];
      if (!next) return;
      this.state = {
        ...this.state,
        hostId: next.id,
        epoch: this.state.epoch + 1,
        players: this.state.players.map((x) => ({ ...x, isHost: x.id === next.id })),
      };
      this.systemChat(`${next.name} is now the host`);
      this.onHostChanged.emit(next.id);
      if (next.id === this.selfId) this.broadcastLobby();
      else this.onState.emit(this.state);
    } else if (this.isHost) {
      this.broadcastLobby();
    } else {
      this.onState.emit(this.state);
    }
  }

  // ---------------------------------------------------------------- host side

  private hostAddPlayer(id: string, info: { token: string; name: string; color: string }) {
    const existing = this.player(id);
    if (existing) return;
    if (this.state.players.length >= MAX_PLAYERS) {
      this.sendSys({ t: 'kick' }, id);
      return;
    }
    // Same token as a connected player (e.g. duplicated tab): make it unique.
    let token = info.token;
    if (this.state.players.some((p) => p.token === token)) token = `${token}~${id.slice(0, 4)}`;
    const back = this.departed.get(token);
    const joinOrder = back ? back.joinOrder : this.state.nextJoinOrder;
    const player: PlayerInfo = { id, token, name: this.uniqueName(info.name, id), color: info.color, ready: false, joinOrder, isHost: false };
    this.state = {
      ...this.state,
      players: [...this.state.players, player],
      nextJoinOrder: back ? this.state.nextJoinOrder : this.state.nextJoinOrder + 1,
    };
    this.departed.delete(token);
    this.systemChat(back ? `${player.name} reconnected` : `${player.name} joined`);
    this.onPlayerJoin.emit(player);
    this.broadcastLobby();
  }

  /** Adds " 2", " 3"… when another player already uses this name. */
  private uniqueName(name: string, id: string): string {
    const taken = (n: string) => this.state.players.some((p) => p.id !== id && p.name === n);
    if (!taken(name)) return name;
    for (let i = 2; ; i++) {
      const candidate = `${name.slice(0, 13)} ${i}`;
      if (!taken(candidate)) return candidate;
    }
  }

  private hostUpdatePlayer(id: string, patch: Partial<PlayerInfo>) {
    if (!this.player(id)) return;
    if (patch.name) patch = { ...patch, name: this.uniqueName(patch.name, id) };
    this.state = { ...this.state, players: this.state.players.map((p) => (p.id === id ? { ...p, ...patch } : p)) };
    this.broadcastLobby();
  }

  broadcastLobby() {
    if (!this.isHost) return;
    this.sendSys({ t: 'lobby', s: this.state });
    this.emitState();
  }

  // ---------------------------------------------------------------- local actions

  setReady(ready: boolean) {
    if (this.isHost) this.hostUpdatePlayer(this.selfId, { ready });
    else this.sendSys({ t: 'ready', ready }, this.state.hostId);
  }

  setProfile(name: string, color: string) {
    this.profile.name = name;
    this.profile.color = color;
    if (this.isHost) this.hostUpdatePlayer(this.selfId, { name, color });
    else this.sendSys({ t: 'profile', name, color }, this.state.hostId);
  }

  chat(text: string) {
    const clean = cleanText(text, 200);
    if (!clean) return;
    this.sendSys({ t: 'chat', text: clean });
    const me = this.self;
    this.pushChat({ fromId: this.selfId, name: me?.name ?? this.profile.name, color: me?.color ?? this.profile.color, text: clean });
  }

  private pushChat(m: ChatMessage) {
    this.chatLog.push(m);
    if (this.chatLog.length > 100) this.chatLog.shift();
    this.onChat.emit(m);
  }

  systemChat(text: string) {
    this.pushChat({ fromId: '', name: '', color: '#aaa', text, system: true });
  }

  /** Host: change game / options while in the lobby. */
  configure(gameId: string, options: GameOptions) {
    if (!this.isHost) return;
    this.state = { ...this.state, gameId, options };
    this.broadcastLobby();
  }

  startGame() {
    if (!this.isHost) return;
    this.state = {
      ...this.state,
      phase: 'ingame',
      sessionId: this.state.sessionId + 1,
      seed: (Math.random() * 2 ** 31) | 0,
      players: this.state.players.map((p) => ({ ...p, ready: false })),
    };
    this.broadcastLobby();
  }

  endGame() {
    if (!this.isHost) return;
    this.state = { ...this.state, phase: 'lobby' };
    this.broadcastLobby();
  }

  kick(id: string) {
    if (!this.isHost || id === this.selfId) return;
    this.sendSys({ t: 'kick' }, id);
  }

  // ---------------------------------------------------------------- game traffic

  sendGame(type: string, data: unknown, target?: string | string[]) {
    if (data instanceof Uint8Array) this.transport.send('bin', packBinary(type, data), target);
    else this.transport.send('game', { t: type, d: data }, target);
  }
}

/** Short, easy to read room codes (no 0/O/1/I confusion). */
export function makeRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
}

export function normalizeRoomCode(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}
