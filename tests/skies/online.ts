/**
 * Two whole games of Kindred Skies on two pretend computers: the real game code on a clock we
 * move ourselves, with a line that is slow, uneven and loses packets. Only drawing, sound and
 * the keyboard are left out (tests/skies-online.test.ts swaps those for the stand-ins below).
 */
import type { SkiesGame } from '../../src/games/skies/game';
import type { HeroLook } from '../../src/games/skies/view/heroes';
import type { PlayerControls } from '../../src/games/skies/input';

const clock = { now: 1000 };
export const now = () => clock.now;
export const FRAME = 1000 / 60;
const idle = (): PlayerControls => ({ mx: 0, my: 0, camX: 0, camY: 0, jump: false, jumpPressed: false, dashPressed: false, abilityPressed: false, swapPressed: false });

// ---- stand-ins
export class FakeInput {
  held = idle();
  touchRoot = null;
  enabled = () => true;
  read() {
    const c = { ...this.held };
    this.held.jumpPressed = this.held.dashPressed = this.held.abilityPressed = this.held.swapPressed = false;
    return c;
  }
  padCount() { return 0; }
  buildTouch() {}
  dispose() {}
}
export class FakeHeroView {
  look: HeroLook | null = null;
  constructor(_r: unknown, readonly id: number) {}
  update(_dt: number, look: HeroLook) { this.look = { ...look }; }
  dispose() {}
}
/** Does nothing, whatever you ask of it. */
export class Quiet {
  views: unknown[] = [];
  camera = { position: { x: 0, y: 0, z: 0 } };
  /** Forward is -z, like at the start of the level. */
  toWorld(x: number, y: number) { return [x, -y]; }
  constructor() {
    return new Proxy(this, { get: (t, k) => (k in t ? (t as never)[k] : k === 'then' ? undefined : () => undefined), set: (t, k, v) => { (t as never as Record<PropertyKey, unknown>)[k] = v; return true; } });
  }
}

export interface Line {
  /** Round trip in ms, and how much later than that a packet may come (each way). */
  rtt: number;
  jitter?: number;
  loss?: number;
  /** ms between fast packets of one kind (the relay lets about 16 a second through). */
  gap?: number;
}

/** Same numbers every run. */
function dice(seed: number) {
  let a = seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export class Side {
  game!: SkiesGame;
  on = new Map<string, ((d: unknown, from: string) => void)[]>();
  stateAcc = 0;
  acc = 0;
  waiting = new Map<string, Uint8Array>();
  lastFast = -1e9;
  newest = new Map<string, number>();
  constructor(readonly id: string, readonly host: boolean) {}
  /* eslint-disable @typescript-eslint/no-explicit-any */
  get g(): any { return this.game; }
  get keys(): PlayerControls { return this.g.input.held; }
  look(hero: 0 | 1): HeroLook { return this.g.heroViews[hero].look; }
}

export class Pair {
  host = new Side('host', true);
  guest = new Side('guest', false);
  mail: { at: number; to: Side; type: string; data: unknown; seq: number }[] = [];
  private rand = dice(7);
  private seq = 0;
  private lastReliable = new Map<Side, number>();

  constructor(private Game: typeof SkiesGame, public line: Line, private stateRate = 20) {}

  /** The host plays Rook unless told otherwise. */
  async start(hostHero = '0') {
    const people = [this.host, this.guest].map((s) => ({ id: s.id, token: s.id, name: s.id, color: '#fff', ready: true, joinOrder: 0, isHost: s.host }));
    for (const s of [this.host, this.guest]) {
      const other = s === this.host ? this.guest : this.host;
      const quiet = new Quiet();
      const net = {
        selfId: s.id, isHost: () => s.host, hostId: () => 'host', players: () => people, self: () => people[s.host ? 0 : 1],
        ping: () => (s.host ? 0 : this.line.rtt),
        on: (t: string, fn: (d: unknown, from: string) => void) => s.on.set(t, [...(s.on.get(t) ?? []), fn]),
        send: (t: string, d: unknown) => this.send(s, other, t, d),
        sendToHost: (t: string, d: unknown) => { if (s.host) for (const f of s.on.get(t) ?? []) f(d, s.id); else this.send(s, other, t, d); },
      };
      const render = new Proxy({ preset: { shadows: 'none' }, splitWide: true }, { get: (t, k) => (k in t ? (t as any)[k] : () => null), set: () => true });
      s.game = new this.Game({ hud: null, render, net, input: { enabled: true, setTouchLayout() {} }, audio: quiet, loading: quiet, settings: {}, options: { hostHero }, seed: 1, assets: null, toast() {}, returnToLobby() {} } as never);
      await s.game.init();
    }
    this.run(1.5);
  }

  private send(from: Side, to: Side, type: string, d: unknown) {
    if (d instanceof Uint8Array) {
      if (!this.line.gap) return this.post(to, type, d.slice(), false);
      from.waiting.set(type, d.slice());
      this.flush(from, to);
    } else this.post(to, type, JSON.parse(JSON.stringify(d)), true);
  }
  private flush(from: Side, to: Side) {
    if (clock.now - from.lastFast < (this.line.gap ?? 0) - 0.01 || !from.waiting.size) return;
    from.lastFast = clock.now;
    for (const [t, d] of from.waiting) this.post(to, t, d, false);
    from.waiting.clear();
  }
  private post(to: Side, type: string, data: unknown, reliable: boolean) {
    if (!reliable && this.rand() < (this.line.loss ?? 0)) return;
    let at = clock.now + this.line.rtt / 2 + this.rand() * (this.line.jitter ?? 0);
    if (reliable) this.lastReliable.set(to, (at = Math.max(at, this.lastReliable.get(to) ?? 0)));
    this.mail.push({ at, to, type, data, seq: reliable ? 0 : ++this.seq });
  }

  /** One picture on both computers. */
  frame() {
    clock.now += FRAME;
    const due = this.mail.filter((m) => m.at <= clock.now).sort((a, b) => a.at - b.at);
    this.mail = this.mail.filter((m) => m.at > clock.now);
    for (const m of due) {
      // Fast packets that were overtaken are thrown away, like the real transport does.
      if (m.seq) { if (m.seq < (m.to.newest.get(m.type) ?? 0)) continue; m.to.newest.set(m.type, m.seq); }
      if (m.type === '__state') m.to.game.applyState(m.data as Uint8Array);
      else for (const f of m.to.on.get(m.type) ?? []) f(m.data, m.to === this.host ? 'guest' : 'host');
    }
    for (const s of [this.host, this.guest]) {
      s.game.update(1 / 60);
      if (s.host && (s.stateAcc += 1 / 60) >= 1 / this.stateRate - 1e-6) {
        s.stateAcc = 0;
        const b = s.game.serializeState();
        if (b) this.send(s, this.guest, '__state', b);
      }
      s.game.render(1 / 60, 0);
    }
  }
  run(seconds: number, each?: (i: number) => void) {
    for (let i = 0; i < Math.round(seconds * 60); i++) { this.frame(); each?.(i); }
  }
  /** Put a hero somewhere, on the computer that moves it. */
  put(hero: 0 | 1, x: number, y: number, z: number) {
    for (const s of [this.host, this.guest]) s.g.heroes[hero].place([x, y, z], 0);
  }
}

/** Biggest and typical change of speed from one picture to the next (0 = perfectly smooth). */
export function shake(at: number[]) {
  const v = at.slice(1).map((x, i) => x - at[i]);
  const j = v.slice(1).map((x, i) => Math.abs(x - v[i]));
  return { max: Math.max(...j), mean: j.reduce((a, b) => a + b, 0) / j.length };
}
