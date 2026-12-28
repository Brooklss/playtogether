/**
 * Whole game instances in one room, without a browser: the platform's real room
 * logic (RoomSession), the real DuelGame, and stand-ins for everything that
 * draws or makes sound (the test file mocks those modules with `standIn` and
 * the classes below). Time is vitest's fake time: `World.run` moves it on,
 * frame by frame, for everybody.
 */
import { vi } from 'vitest';
import { MemoryHub, MemoryTransport } from '../../src/platform/net/memoryTransport';
import { RoomSession } from '../../src/platform/net/session';
import type { Channel, Payload } from '../../src/platform/net/transport';
import type { GameContext, GameOptions, PlayerInfo } from '../../src/platform/types';
import type { DuelEvent, DuelState } from '../../src/games/duel/sim/types';
import { unpackInput } from '../../src/games/duel/sim/types';
import type { DuelGame } from '../../src/games/duel/game';
import { monkey, rng } from './netharness';

/** Fast data gets lost, important messages do not: like the real transport. */
class BadLine extends MemoryTransport {
  cut = false;
  bytes: Record<string, number> = {};
  constructor(hub: MemoryHub, id: string, private loss: () => number, private r: () => number) { super(hub, id); }
  send(channel: Channel, data: Payload, target?: string | string[]) {
    if (this.cut) return;
    if (data instanceof Uint8Array) this.bytes[channel] = (this.bytes[channel] ?? 0) + data.length;
    if (channel === 'bin' && this.r() < this.loss()) return;
    super.send(channel, data, target);
  }
  peers() { return this.cut ? [] : super.peers().filter((id) => !cutOff.has(id)); }
}
const cutOff = new Set<string>();

/** What a stand-in for the screen writes down. */
export interface Screen { events: DuelEvent[]; states: { tick: number; round: number; phase: string; x: [number, number] }[]; card: { isHost: boolean; onRematch(): void; onChange?(): void; winner: string } | null; toasts: string[]; views: number; /** Frames that showed a knockout replay. */ replayed: number }

export class Peer {
  session: RoomSession;
  line: BadLine;
  game: DuelGame | null = null;
  starting = false;
  gone = false;
  screen: Screen = { events: [], states: [], card: null, toasts: [], views: 0, replayed: 0 };
  handlers = new Map<string, ((d: unknown, from: string) => void)[]>();
  private turn = 0;
  private again = false;
  private player: (st: DuelState) => number;
  /** Chooses at once, or leaves the clock to run out. */
  eager = true;

  constructor(world: World, readonly name: string, public loadMs = 200, token = `tok-${name}`) {
    const n = world.nextId++;
    this.line = new BadLine(world.hub, `peer-${name}-${n}`, () => world.loss, rng(n + 77));
    this.session = new RoomSession(this.line, { name, color: '#ff0000', token }, 'duel');
    this.player = monkey(n * 13 + 5, 0);
    const s = this.session;
    s.onPlayerJoin.on((p) => this.game?.onPlayerJoin(p));
    s.onPlayerLeave.on((p) => this.game?.onPlayerLeave(p));
    s.onHostChanged.on(() => this.game?.onHostChanged());
    s.onGameStart.on(() => void this.start());
    s.onGameEnd.on(() => this.stop());
    s.onGameMessage.on((type, data, from) => {
      if (type === '__state') { if (this.game && from === s.state.hostId) this.game.applyState(data); return; }
      for (const fn of this.handlers.get(type) ?? []) fn(data, from);
    });
  }
  get id() { return this.line.selfId; }
  /** The insides of the game, for looking at. */
  get g() { return this.game as unknown as { at: string; plan: { serial: number; fighters: number[]; guestSide: number; cpu: boolean[]; stage: number }; sim: { state: DuelState }; ctrl: string[]; mySide: 0 | 1; watching: boolean; guestId: string | null; flow: { press(who: 0, a: string): void; seats: { who: string; fighter: number; locked: boolean }[]; step: string } | null; guest: { stats: { wrong: Record<string, number>; corrected: number; snapshots: number } } | null; host: { tick: number } | null; input: { read(s: string): unknown } }; }
  get state() { return this.g.sim.state; }

  private async start() {
    if (this.starting) { this.again = true; return; }
    this.again = false; this.stop(); this.starting = true;
    const { DuelGame } = await import('../../src/games/duel/game');
    const s = this.session, screen = this.screen;
    const ctx = {
      hud: { screen }, render: new Core(screen), assets: { ms: this.loadMs }, audio: standIn(), settings: { touchControls: 'off', fight: { binds: {}, rumble: false, blockToggle: false, holdClash: false, showInputs: false } },
      input: { enabled: true, setTouchLayout() {} }, loading: standIn(), seed: s.state.seed, options: { rounds: 1, time: '60', stage: 'random', alone: 'cpu', cpuSkill: 'normal', cpuFighter: 'random', ...s.state.options },
      toast: (m: string) => { screen.toasts.push(m); }, returnToLobby: () => s.endGame(),
      net: {
        get selfId() { return s.selfId; }, isHost: () => s.isHost, hostId: () => s.state.hostId, players: () => s.state.players,
        self: () => s.self ?? ({ id: s.selfId, token: '', name: this.name, color: '#fff', ready: false, joinOrder: 0, isHost: s.isHost } as PlayerInfo),
        send: (t: string, d: unknown, to?: string | string[]) => s.sendGame(t, d, to), sendToHost() {},
        on: (t: string, fn: (d: unknown, from: string) => void) => { this.handlers.set(t, [...(this.handlers.get(t) ?? []), fn]); }, ping: () => s.rtt,
      },
    } as unknown as GameContext;
    const game = (this.game = new DuelGame(ctx));
    this.g.input.read = () => { const side = this.g.mySide; return unpackInput(this.player(side === 0 ? this.state : mirrored(this.state))); };
    await game.init();
    this.starting = false;
    if (this.again && s.state.phase === 'ingame') void this.start();
  }
  stop() { this.game?.dispose(); this.game = null; this.handlers.clear(); }

  frame() {
    const { game } = this;
    if (!game || this.starting || this.gone) return;
    if (this.eager && this.g.at === 'select' && this.g.flow && this.turn % 40 === 7) this.g.flow.press(0, this.turn % 3 ? 'right' : 'ok');
    game.update(1 / 60);
    if (this.session.isHost && ++this.turn % 2 === 0 && this.line.peers().length) { const b = game.serializeState(); if (b) this.session.sendGame('__state', b); } else if (!this.session.isHost) this.turn++;
    game.render(1 / 60, 0);
  }
  /** Close the tab. */
  async leave() { this.gone = true; await this.session.leave(); this.stop(); }
}

/** The monkey always thinks it is fighter 0. */
const mirrored = (st: DuelState): DuelState => ({ ...st, fighters: [st.fighters[1], st.fighters[0]] });

export class World {
  hub = new MemoryHub(0);
  loss = 0;
  nextId = 1;
  peers: Peer[] = [];
  frames = 0;
  constructor(delay = 0, loss = 0) { this.hub.latencyMs = delay; this.loss = loss; cutOff.clear(); }
  async host(name: string, options: GameOptions = {}, loadMs?: number) {
    const p = new Peer(this, name, loadMs); this.peers.push(p);
    await p.session.create('ROOM01', 'duel', options);
    return p;
  }
  async join(name: string, loadMs?: number, token?: string) {
    const p = new Peer(this, name, loadMs, token); this.peers.push(p);
    const joined = p.session.join('ROOM01');
    let done = false; void joined.then(() => { done = true; });
    await this.until(() => done, 20, `${name} to get into the room`);
    return p;
  }
  async run(seconds: number) { const end = this.frames + Math.round(seconds * 60); while (this.frames < end) await this.frame(); }
  private async frame() {
    for (const p of this.peers) p.frame();
    this.frames++;
    await vi.advanceTimersByTimeAsync(this.frames % 3 ? 17 : 16);
  }
  async until(ok: () => boolean, seconds: number, what: string) {
    const end = this.frames + seconds * 60;
    while (!ok()) {
      if (this.frames >= end) throw new Error(`waited ${seconds} s for ${what}\n${this.peers.filter((p) => !p.gone).map((p) => `${p.name}: at ${p.game ? p.g.at : 'no game'} starting ${p.starting} host ${p.session.isHost} serial ${p.game && p.g.plan?.serial} ctrl ${p.game && p.g.ctrl} tick ${p.game && p.g.sim?.state.tick} phase ${p.game && p.g.sim?.state.phase} step ${p.game && p.g.flow?.step} seats ${p.game && JSON.stringify(p.g.flow?.seats)} toasts ${p.screen.toasts.join(' | ')}`).join('\n')}`);
      await this.frame();
    }
  }
  /** The line between two players goes dead for both, as when somebody's internet drops, and later comes back. */
  cut(p: Peer) { for (const q of this.peers) if (q !== p && !q.gone) { p.line.cut = true; cutOff.add(p.id); emit(q, 'leaveE', p.id); emit(p, 'leaveE', q.id); } }
  mend(p: Peer) { p.line.cut = false; cutOff.delete(p.id); for (const q of this.peers) if (q !== p && !q.gone) { emit(q, 'joinE', p.id); emit(p, 'joinE', q.id); } }
}
const emit = (p: Peer, which: 'joinE' | 'leaveE', id: string) => (p.line as unknown as Record<string, { emit(id: string): void }>)[which].emit(id);

/** The renderer: `setView` must live on the prototype, as in RenderCore. */
class Core {
  finish = {}; renderer = { toneMappingExposure: 1 }; hold = false;
  constructor(readonly screen: Screen) {}
  setView() {}
  render() {}
  async warm() {}
}

/** Anything at all: every property is a function that does nothing and returns nothing. */
export function standIn(own: Record<string, unknown> = {}): any {
  return new Proxy(own, { get: (t, k) => (k in t ? t[k as string] : k === 'then' ? undefined : () => undefined), set: (t, k, v) => { t[k as string] = v; return true; } });
}

// ------------------------------------------------------------------ the stand-ins for the game's own drawing

export const drawing = {
  stage: (names: { name: string; blurb: string }[]) => ({
    STAGES: names, loadStage: async () => {}, viewParts: async () => ({}),
    DuelView: class {
      heat = 0; insetLeft = 0; shot: unknown = null;
      constructor(private core: Core & { setView(s: unknown, c: unknown): void }) { core.setView({}, {}); core.screen.views++; }
      update(st: DuelState, events: DuelEvent[]) {
        const s = this.core.screen;
        if (this.shot) { s.replayed++; return; } // (the tape: not the match)
        s.events.push(...events);
        s.states.push({ tick: st.tick, round: st.round, phase: st.phase, x: [st.fighters[0].x, st.fighters[1].x] });
      }
      project() { return { x: 0, y: 0 }; }
      dispose() {}
    },
  }),
  hud: () => ({
    DuelHud: class {
      root = { style: {} }; plus = standIn({});
      private screen: Screen;
      constructor(parent: { screen: Screen }) {
        this.screen = parent.screen;
        const screen = this.screen;
        return standIn({ root: this.root, plus: this.plus, showMatchEnd: (c: Screen['card']) => { screen.card = c; }, hidePanel: () => { screen.card = null; } });
      }
    },
  }),
  selectset: () => ({ SelectSet: class { constructor() { let n = 0; return standIn({ heroes: [], cover: {}, addHero: () => ++n >= 7 }); } } }),
  select: () => ({ SelectScreen: class { constructor() { return standIn({ covered: () => 0 }); } } }),
  versus: () => ({ DOOR: 0.26, VersusGraphics: class { constructor() { const v: any = standIn({ shut: false, close: () => { v.shut = true; }, open: () => { v.shut = false; } }); return v; } } }),
  heroes: () => ({ cutCostume() {}, preloadHeroes: (a: { ms: number }) => new Promise((r) => setTimeout(r, a.ms)), preloadLineUp: (a: { ms: number }) => new Promise((r) => setTimeout(r, a.ms)) }),
  practice: () => ({ Practice: class { constructor() { return standIn({ root: { getBoundingClientRect: () => ({ width: 0, right: 0 }) }, partner: () => unpackInput(0) }); } } }),
  sound: () => ({ DuelSound: class { constructor() { return standIn(); } } }),
};
