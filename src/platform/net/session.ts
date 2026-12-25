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
 * - Joining never gives up. If nobody is in the room, the first visitor opens
 *   it, and if two hosts ever meet (one was offline for a while) both apply
 *   the same rule (`outranks`) to agree on one, and the rooms merge.
 *
 * Game traffic is multiplexed: JSON on the 'game' channel as {t, d}; binary
 * on the 'bin' channel with a short type header (see packBinary).
 */
import { Emitter, type Transport, type TransportError } from './transport';
import type { GameOptions, PlayerInfo } from '../types';
import type { Profile } from '../storage';

// 3: Crownbreakers' snapshots and select messages changed shape; players on older pages are asked to refresh.
export const PROTOCOL_VERSION = 3;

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
  /** When this host opened the room (ms). Settles ties between two hosts. */
  since: number;
}

/** Which of two hosts keeps the room? Same answer on every computer. */
export function outranks(a: LobbyState, b: LobbyState): boolean {
  if (a.phase !== b.phase) return a.phase === 'ingame';
  if (a.epoch !== b.epoch) return a.epoch > b.epoch;
  if (a.players.length !== b.players.length) return a.players.length > b.players.length;
  if (a.since !== b.since) return a.since < b.since;
  return a.hostId < b.hostId;
}

export type JoinStep = 'connecting' | 'offline' | 'searching' | 'found';

export interface JoinOptions {
  /** How long to look for others before opening the room ourselves. */
  aloneMs?: number;
  /** Game settings to use if we end up opening the room. */
  options?: GameOptions;
  onStep?: (s: JoinStep) => void;
}

export interface ChatMessage {
  fromId: string;
  name: string;
  color: string;
  text: string;
  system?: boolean;
}

type SysMsg =
  | { t: 'hello'; v: number; token: string; name: string; color: string; looks?: Record<string, number> }
  | { t: 'lobby'; s: LobbyState }
  | { t: 'ready'; ready: boolean }
  | { t: 'profile'; name: string; color: string }
  | { t: 'chat'; text: string }
  /** "I'm back": their page had to reload while the game was starting. */
  | { t: 'back' }
  | { t: 'kick' };

const MAX_PLAYERS = 8;
/** The host repeats the lobby state this often, so any mix-up heals itself. */
const HEARTBEAT_MS = 4000;
/** Somebody who misses the start by less than this gets a new start. */
const RESTART_MS = 30_000;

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

/** What a peer tells us about itself. */
interface Hello { token: string; name: string; color: string; looks: Record<string, number> }

/** Picked looks per game id, as sent by a peer: a few whole numbers. */
function cleanLooks(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!v || typeof v !== 'object') return out;
  for (const [k, n] of Object.entries(v as Record<string, unknown>).slice(0, 16)) {
    if (typeof n === 'number' && Number.isFinite(n)) out[cleanText(k, 24)] = Math.max(-1, Math.min(0x3fffffff, Math.floor(n)));
  }
  return out;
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
  private hellos = new Map<string, Hello>();
  /** Players who left recently, by token, so they can reclaim their join order. */
  private departed = new Map<string, PlayerInfo>();
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private lastSessionId = 0;
  private lastPhase: LobbyState['phase'] = 'lobby';
  private startedAt = 0;
  /** Host: players who came in after the running game started. */
  private missedStart = new Set<string>();
  /** False while we only assume who the new host is and haven't heard from them. */
  private hostConfirmed = false;
  private lastBeat = 0;
  private left = false;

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
      since: 0,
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
    this.openRoom(gameId, options);
  }

  /**
   * Join a room by its code. Keeps trying until the host answers. If nobody is
   * there we open the room, so a shared link always works: whoever comes first
   * waits for the others.
   */
  async join(code: string, o: JoinOptions = {}): Promise<'joined' | 'opened'> {
    this.code = code;
    this.wire();
    o.onStep?.('connecting');
    await this.transport.join(code);
    const aloneMs = o.aloneMs ?? 9000;
    let onlineAt = 0;
    let foundAt = 0;
    let step: JoinStep = 'connecting';
    return new Promise((resolve, reject) => {
      const finish = (fn: () => void) => {
        clearInterval(timer);
        fn();
      };
      const check = () => {
        if (this.left) return finish(() => reject(new Error('cancelled')));
        if (this.state.hostId) return finish(() => resolve('joined'));
        const now = performance.now();
        const net = this.transport.status?.().state ?? 'online';
        const peers = this.transport.peers();
        if (net === 'online') onlineAt ||= now;
        else onlineAt = 0;
        if (peers.length) foundAt ||= now;
        else foundAt = 0;
        const next: JoinStep = peers.length ? 'found' : net === 'online' ? 'searching' : net;
        if (next !== step) o.onStep?.((step = next));
        const alone = !peers.length && onlineAt && now - onlineAt > aloneMs;
        // Several guests but no host (it left before we came): lowest id opens.
        const leaderless = foundAt && now - foundAt > Math.min(aloneMs, 5000) && peers.every((p) => this.selfId < p);
        if (alone || leaderless) {
          this.openRoom(this.state.gameId, o.options ?? {});
          finish(() => resolve('opened'));
        }
      };
      const timer = setInterval(check, 100);
      check();
    });
  }

  /** Become the host of this room with everybody who is already here. */
  private openRoom(gameId: string, options: GameOptions) {
    this.state = {
      ...this.state,
      hostId: this.selfId,
      gameId,
      options,
      seed: (Math.random() * 2 ** 31) | 0,
      players: [this.makeSelf(0, true, gameId)],
      nextJoinOrder: 1,
      since: Date.now(),
    };
    this.hostConfirmed = true;
    this.emitState();
    this.adoptPeers();
  }

  /** Host: make sure everyone who greeted us is in the player list. */
  private adoptPeers() {
    for (const [id, info] of this.hellos) this.hostAddPlayer(id, info);
  }

  async leave() {
    this.left = true;
    if (this.pingTimer) clearInterval(this.pingTimer);
    await this.transport.leave();
  }

  private makeSelf(joinOrder: number, isHost: boolean, gameId: string): PlayerInfo {
    return {
      id: this.selfId,
      token: this.profile.token,
      name: this.profile.name,
      color: this.profile.color,
      look: this.profile.looks?.[gameId] ?? -1,
      ready: true,
      joinOrder,
      isHost,
    };
  }

  private wire() {
    const t = this.transport;
    t.onPeerJoin((id) => this.sayHello(id));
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
      if (this.isHost && performance.now() - this.lastBeat > HEARTBEAT_MS && t.peers().length) {
        this.lastBeat = performance.now();
        this.sendSys({ t: 'lobby', s: this.state });
      }
      if (!this.isHost && this.state.hostId) {
        const ms = await t.ping(this.state.hostId);
        if (ms >= 0) this.rtt = this.rtt ? this.rtt * 0.7 + ms * 0.3 : ms;
      } else {
        this.rtt = 0;
      }
    }, 1000);
  }

  private sayHello(id: string) {
    this.sendSys({ t: 'hello', v: PROTOCOL_VERSION, token: this.profile.token, name: this.profile.name, color: this.profile.color, looks: this.profile.looks }, id);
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
        const info: Hello = { token: cleanText(msg.token, 40), name: cleanText(msg.name, 16) || 'Player', color: cleanText(msg.color, 9), looks: cleanLooks(msg.looks) };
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
      case 'back':
        if (this.isHost && this.player(from)) {
          const missed = this.missedStart.has(from) && performance.now() - this.startedAt < RESTART_MS;
          if (this.state.phase === 'lobby' || missed) this.startGame();
        }
        break;
      case 'kick':
        if (from === this.state.hostId) this.onKicked.emit();
        break;
    }
  }

  private acceptLobby(s: LobbyState, from: string) {
    if (!s || !Array.isArray(s.players)) return;
    // Only accept state from whoever claims to be host.
    if (s.hostId !== from) return;
    const cur = this.state;
    const prevHost = cur.hostId;
    if (prevHost && prevHost !== from && this.hostConfirmed) {
      const alive = this.isHost || this.transport.peers().includes(prevHost);
      if (alive && !outranks(s, cur)) {
        // Two hosts met and we keep the room: tell the other one.
        if (this.isHost) this.sendSys({ t: 'lobby', s: cur }, from);
        return;
      }
    }
    // The host doesn't list us (yet): introduce ourselves again.
    if (!s.players.some((p) => p.id === this.selfId)) this.sayHello(from);
    this.hostConfirmed = true;
    if (JSON.stringify(s) === JSON.stringify(cur)) return;
    const prevIds = new Set(cur.players.map((p) => p.id));
    this.state = s;
    for (const p of s.players) if (!prevIds.has(p.id) && p.id !== this.selfId && prevHost) this.onPlayerJoin.emit(p);
    if (prevHost && prevHost !== s.hostId) this.onHostChanged.emit(s.hostId);
    this.emitState();
  }

  /** Detect game start/end transitions and notify listeners. */
  private emitState() {
    this.onState.emit(this.state);
    if (this.state.phase === 'ingame' && (this.lastPhase !== 'ingame' || this.state.sessionId !== this.lastSessionId)) {
      this.lastPhase = 'ingame';
      this.lastSessionId = this.state.sessionId;
      this.startedAt = performance.now();
      this.missedStart.clear();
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
      this.hostConfirmed = next.id === this.selfId;
      this.systemChat(`${next.name} is now the host`);
      this.onHostChanged.emit(next.id);
      if (next.id === this.selfId) {
        this.adoptPeers();
        this.broadcastLobby();
      } else {
        this.onState.emit(this.state);
      }
    } else if (this.isHost) {
      this.broadcastLobby();
    } else {
      this.onState.emit(this.state);
    }
  }

  // ---------------------------------------------------------------- host side

  private hostAddPlayer(id: string, info: Hello) {
    if (id === this.selfId) return;
    if (this.player(id)) {
      // Already in: they only lost the connection for a moment.
      this.sendSys({ t: 'lobby', s: this.state }, id);
      return;
    }
    if (this.state.players.length >= MAX_PLAYERS) {
      this.sendSys({ t: 'kick' }, id);
      return;
    }
    // Same token as a connected player (e.g. duplicated tab): make it unique.
    let token = info.token;
    if (this.state.players.some((p) => p.token === token)) token = `${token}~${id.slice(0, 4)}`;
    const back = this.departed.get(token);
    const joinOrder = back ? back.joinOrder : this.state.nextJoinOrder;
    const player: PlayerInfo = { id, token, name: this.uniqueName(info.name, id), color: info.color, look: info.looks[this.state.gameId] ?? -1, ready: true, joinOrder, isHost: false };
    this.state = {
      ...this.state,
      players: [...this.state.players, player],
      nextJoinOrder: back ? this.state.nextJoinOrder : this.state.nextJoinOrder + 1,
    };
    this.departed.delete(token);
    if (this.state.phase === 'ingame') this.missedStart.add(id);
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
    this.lastBeat = performance.now();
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
    // Another game: everyone's picked look for that game applies.
    const players = gameId === this.state.gameId ? this.state.players : this.state.players.map((p) => ({
      ...p, look: (p.id === this.selfId ? this.profile.looks : this.hellos.get(p.id)?.looks)?.[gameId] ?? -1,
    }));
    this.state = { ...this.state, gameId, options, players };
    this.broadcastLobby();
  }

  startGame() {
    if (!this.isHost) return;
    this.state = {
      ...this.state,
      phase: 'ingame',
      sessionId: this.state.sessionId + 1,
      seed: (Math.random() * 2 ** 31) | 0,
    };
    this.broadcastLobby();
  }

  /** Our page had to reload while the game was starting: start (again) with us in it. */
  startWithMe() {
    if (this.isHost) {
      if (this.state.phase === 'lobby') this.startGame();
    } else this.sendSys({ t: 'back' }, this.state.hostId);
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

/** Accepts a code or a whole pasted invite link. */
export function normalizeRoomCode(s: string): string {
  const link = /[?&]room=([A-Za-z0-9]+)/.exec(s);
  if (link) s = link[1];
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}
