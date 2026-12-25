/**
 * Who picks what before a match: seats, cursors, countdowns, the computer's
 * reveal and the stage pick. It feeds the 3D line-up (selectset.ts) and the
 * graphics (select.ts), and it speaks to the other player.
 *
 * Online, side 0 and side 1 each belong to one peer. The guest sends its own
 * cursor ('ds' message `c`); the host sends the whole table (`sel`): step, both
 * seats, seconds left, stage. The host alone decides when a step ends, and the
 * plan of the match that comes out of it is the host's.
 */
import type { GameContext, PlayerInfo } from '../../../platform/types';
import { FIGHTERS, OUTFITS } from '../config/fighters';
import { STAGE_LIST } from '../config/stages';
import { SelectScreen, type SeatView } from './select';
import type { SelectSet } from './selectset';

export type SeatWho = 'local' | 'local2' | 'remote' | 'cpu' | 'none';
export interface Seat { who: SeatWho; fighter: number; outfit: number; locked: boolean }
export interface Pick { fighter: number; outfit: number }
type Step = 'fighter' | 'reveal' | 'stage' | 'done';

/** Host → everybody: the table as the host has it. `n` = serial of the match being prepared, `g` = the guest's side, `who` = their peer id (anybody else only watches). */
export interface SelMessage { k: 'sel'; n: number; g: 0 | 1; who: string; step: Step; seats: [number, number, number][]; left: number; stage: number; ask: boolean }
/** Guest → host: my cursor. */
export interface CursorMessage { k: 'c'; n: number; f: number; o: number; l: boolean }

const FIGHTER_SECONDS = 20, STAGE_SECONDS = 8;
/** If the other player never shows up on this screen, the clock starts anyway. */
const PATIENCE = 25;
const SEAT_LIGHT = ['#ff2d46', '#4cc4ff'];
const CPU_LIGHT = '#c3ccd8';
const CONFIRM_KEYS: Record<string, string> = { solo: 'J or Enter', p1: 'F', p2: 'Numpad 1, comma or Enter' };

type Act = 'left' | 'right' | 'up' | 'down' | 'ok' | 'back';
const KEYS: Record<'solo' | 'p1' | 'p2', Record<string, Act>> = {
  solo: { KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyJ: 'ok', KeyZ: 'ok', Enter: 'ok', NumpadEnter: 'ok', Space: 'ok', KeyK: 'back', KeyX: 'back', Backspace: 'back' },
  p1: { KeyA: 'left', KeyD: 'right', KeyW: 'up', KeyS: 'down', KeyF: 'ok', Space: 'ok', KeyG: 'back' },
  p2: { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Numpad1: 'ok', Comma: 'ok', Enter: 'ok', NumpadEnter: 'ok', Numpad2: 'back', Period: 'back', Backspace: 'back' },
};

/** Menu presses from keys and gamepads, one event per press. */
export class MenuInput {
  couch = false;
  private held: Act[][] = [];
  private repeat = [0, 0];
  constructor(private enabled: () => boolean, private on: (who: 0 | 1, a: Act) => void) { addEventListener('keydown', this.key); }

  private key = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (!this.enabled() || e.altKey || e.ctrlKey || e.metaKey || (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT'))) return;
    const a = this.couch ? KEYS.p1[e.code] : KEYS.solo[e.code], b = this.couch ? KEYS.p2[e.code] : undefined;
    if (!a && !b) return;
    e.preventDefault();
    if (e.repeat && (a ?? b) !== 'left' && (a ?? b) !== 'right') return;
    if (e.repeat && performance.now() - this.repeat[a ? 0 : 1] < 160) return;
    this.repeat[a ? 0 : 1] = performance.now();
    if (a) this.on(0, a); else this.on(1, b!);
  };

  /** Gamepads have no events: look at them once a tick. */
  poll() {
    const pads = [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p && p.connected);
    pads.forEach((p, i) => {
      const b = (n: number) => !!p.buttons[n]?.pressed, x = p.axes[0] ?? 0, y = p.axes[1] ?? 0, now: Act[] = [];
      if (b(14) || x < -0.5) now.push('left'); if (b(15) || x > 0.5) now.push('right');
      if (b(12) || y < -0.6) now.push('up'); if (b(13) || y > 0.6) now.push('down');
      if (b(0) || b(2) || b(9)) now.push('ok'); if (b(1) || b(3)) now.push('back');
      const was = this.held[i];
      this.held[i] = now;
      if (!was || !this.enabled()) return; // what was held when we came in does not count
      if (this.couch && i > 1) return;
      for (const a of now) if (!was.includes(a)) this.on(this.couch && i === 1 ? 1 : 0, a);
    });
  }
  dispose() { removeEventListener('keydown', this.key); }
}

export interface FlowSetup {
  seats: [Seat, Seat];
  /** The side of the (first) player on this device. */
  mine: 0 | 1;
  serial: number;
  /** The stage the lobby asked for, or -1: the host picks one. */
  stage: number;
  /** The fighter the lobby gave the computer, or -1 = a surprise. */
  cpuFighter: number;
  /** Peer id of whoever plays against the host. */
  guest: () => string | null;
}

export class SelectFlow {
  readonly screen: SelectScreen;
  seats: [Seat, Seat];
  mine: 0 | 1;
  serial: number;
  /** Neither seat is mine: somebody else plays the host, I look on. */
  watching = false;
  step: Step = 'fighter';
  stage: number;
  private stageFixed: boolean;
  private cpuFighter: number;
  private guest: () => string | null;
  private left = FIGHTER_SECONDS;
  private waited = 0;
  /** Host: the guest has been heard from on this screen. */
  private present = false;
  private beat = 0;
  private pause = 0;
  private roll = { at: 0, next: 0, hops: 0, goal: 0 };
  private lastTick = 0;
  private dirty = true;
  /** The picks are in: fighters with outfits, and the stage. Called once, on the host (or offline). */
  onDone: (picks: [Pick, Pick], stage: number) => void = () => {};
  onStageKnown: (stage: number) => void = () => {};

  constructor(private ctx: GameContext, readonly set: SelectSet, s: FlowSetup, touch: boolean) {
    this.seats = s.seats; this.mine = s.mine; this.serial = s.serial; this.stage = Math.max(0, s.stage); this.stageFixed = s.stage >= 0; this.cpuFighter = s.cpuFighter; this.guest = s.guest;
    this.screen = new SelectScreen(ctx.hud, {
      move: (d) => this.act(this.handOf(), d < 0 ? 'left' : 'right'),
      outfit: (d) => this.act(this.handOf(), d < 0 ? 'up' : 'down'),
      confirm: () => { const i = this.handOf(); if (this.step === 'fighter' && this.seats[i].locked) this.act(i, 'back'); else this.act(i, 'ok'); },
      back: () => this.act(this.handOf(), 'back'),
      tap: (x, y) => this.tap(x, y),
      stage: (i) => { if (this.step !== 'stage' || !this.host || this.pause > 0) return; if (this.stage === i) this.act(this.mine, 'ok'); else this.moveStage(i); },
    }, touch);
    this.screen.onLayout = () => { set.cover.bottom = this.screen.covered(); };
    this.point(true);
    this.screen.show(true);
    if (this.stageFixed) this.onStageKnown(this.stage);
  }

  private get host() { return this.ctx.net.isHost(); }
  private get online() { return this.seats.some((s) => s.who === 'remote'); }
  get couch() { return this.seats.some((s) => s.who === 'local2'); }

  /** Which seat the mouse and touch act for: the first of ours that has not decided. */
  private handOf(): 0 | 1 {
    const other = (1 - this.mine) as 0 | 1;
    return this.seats[other].who === 'local2' && this.seats[this.mine].locked && !this.seats[other].locked ? other : this.mine;
  }

  // ---------------------------------------------------------------- presses

  /** From MenuInput: 0 = the first player on this device, 1 = the second. */
  press(who: 0 | 1, a: Act) {
    const seat = who === 0 ? this.mine : ((1 - this.mine) as 0 | 1);
    if (who === 1 && this.seats[seat].who !== 'local2') return;
    this.act(seat, a);
  }

  private act(seat: 0 | 1, a: Act) {
    const s = this.seats[seat], sfx = this.ctx.audio;
    if (this.watching) return;
    if (this.step === 'stage') {
      if (!this.host || this.pause > 0) return;
      const n = STAGE_LIST.length;
      if (a === 'left' || a === 'up') this.moveStage((this.stage + n - 1) % n);
      else if (a === 'right' || a === 'down') this.moveStage((this.stage + 1) % n);
      else if (a === 'ok') this.finish();
      else if (!this.online) { // back to the fighters
        for (const q of this.seats) q.locked = false;
        if (this.seats[1 - this.mine].who === 'cpu') this.hideCpu();
        this.go('fighter');
        sfx.sfx('duelSwishS', 0.4);
      }
      return;
    }
    if (this.step !== 'fighter') return;
    if (a === 'back') { if (s.locked) { s.locked = false; sfx.sfx('duelSwishS', 0.4); this.changed(); } return; }
    if (s.locked) return;
    if (a === 'ok') { s.locked = true; sfx.sfx('duelReady', 0.7); this.changed(); return; }
    if (a === 'left' || a === 'right') { const n = FIGHTERS.length; this.choose(seat, (s.fighter + (a === 'left' ? n - 1 : 1)) % n); return; }
    const n = OUTFITS.length;
    s.outfit = (s.outfit + (a === 'up' ? n - 1 : 1)) % n;
    sfx.sfx('duelSwishS', 0.35, 1.4);
    this.changed();
  }

  private choose(seat: 0 | 1, fighter: number) {
    if (this.seats[seat].fighter === fighter) return;
    this.seats[seat].fighter = fighter;
    this.ctx.audio.sfx('duelReadyTick', 0.55, seat ? 0.84 : 1);
    this.changed();
  }

  private tap(x: number, y: number) {
    if (this.step !== 'fighter' || this.watching) return;
    const i = this.handOf(), f = this.set.pick(x, y);
    if (f >= 0 && !this.seats[i].locked) this.choose(i, f);
  }

  private moveStage(i: number) {
    if (i === this.stage) return;
    this.stage = i;
    this.ctx.audio.sfx('duelReadyTick', 0.55, 0.9);
    this.changed();
  }

  /** Something I decided changed: show it now, and tell the other side now. */
  private changed() { this.beat = 0; this.point(false); }

  // ---------------------------------------------------------------- steps

  private go(step: Step) {
    this.step = step;
    this.left = step === 'fighter' ? FIGHTER_SECONDS : STAGE_SECONDS;
    this.pause = 0; this.lastTick = 0; this.waited = 0;
    this.set.dim = step === 'stage' ? 1 : 0;
    this.changed();
  }

  private hideCpu() { const s = this.seats[1 - this.mine]; s.fighter = -1; s.locked = false; }

  private startReveal() {
    const s = this.seats[1 - this.mine], n = FIGHTERS.length, mine = this.seats[this.mine].fighter;
    let goal = this.cpuFighter;
    if (!(goal >= 0 && goal < n)) { goal = Math.floor(Math.random() * Math.max(1, n - 1)); if (n > 1 && goal >= mine) goal++; }
    // A few hops along the line, slower and slower, ending on the rival.
    const hops = this.cpuFighter >= 0 ? 1 : Math.min(9, n + 2);
    this.roll = { at: 0, next: 0.12, hops, goal };
    s.outfit = 0; s.locked = false;
    this.go('reveal');
  }

  private reveal(dt: number) {
    const s = this.seats[1 - this.mine], r = this.roll, n = FIGHTERS.length;
    r.at += dt;
    if (s.locked) { if (r.at > r.next) this.afterFighters(); return; }
    if (r.at < r.next) return;
    if (r.hops > 0) {
      s.fighter = ((r.goal - r.hops + 1) % n + n) % n;
      r.hops--;
      this.ctx.audio.sfx('duelReadyTick', 0.5, 0.8);
      r.next = r.at + 0.1 + (r.hops < 4 ? (4 - r.hops) * 0.055 : 0);
      if (r.hops === 0) r.next = r.at + 0.3;
      this.point(true);
      return;
    }
    s.locked = true; r.next = r.at + 1.15;
    this.ctx.audio.sfx('duelTaunt', 0.7);
    this.changed();
  }

  private afterFighters() { if (this.stageFixed || STAGE_LIST.length < 2) this.finish(); else this.go('stage'); }

  private finish() {
    if (this.pause > 0) return;
    this.pause = this.step === 'stage' ? 0.45 : 0.15;
    if (this.step === 'stage') { this.ctx.audio.sfx('duelReady', 0.8); this.screen.stageChosen(this.stage); }
    this.onStageKnown(this.stage);
  }

  /** One fixed step of the clocks. */
  update(dt: number) {
    if (this.step === 'done') return;
    if (this.host) this.hostClock(dt);
    else if (this.left > 0 && this.asked()) this.left = Math.max(0, this.left - dt);
    if ((this.beat -= dt) <= 0) { this.beat = this.host ? 0.25 : 0.4; this.send(); }
    // The last seconds are counted out loud.
    const s = Math.ceil(this.left);
    if (this.asked() && s <= 5 && s > 0 && s !== this.lastTick) { this.lastTick = s; this.ctx.audio.sfx('duelBeepSoon', 0.4, s === 1 ? 1.2 : 0.9); }
  }

  /** Is a countdown running? */
  private ask = false;
  private asked() { return this.host ? (this.step === 'stage' ? true : this.step === 'fighter' && this.online && (this.present || this.waited > PATIENCE)) : this.ask; }

  private hostClock(dt: number) {
    if (this.pause > 0) {
      if ((this.pause -= dt) > 0) return;
      this.step = 'done';
      this.onDone(this.seats.map((s) => ({ fighter: s.fighter, outfit: s.outfit })) as [Pick, Pick], this.stage);
      return;
    }
    if (this.step === 'reveal') { this.reveal(dt); return; }
    this.waited += dt;
    if (this.asked()) this.left = Math.max(0, this.left - dt);
    if (this.step === 'fighter') {
      if (this.asked() && this.left <= 0) { for (const s of this.seats) s.locked = true; this.changed(); }
      const [a, b] = this.seats, other = this.seats[1 - this.mine];
      if (other.who === 'cpu') { if (this.seats[this.mine].locked) this.startReveal(); }
      else if (other.who === 'none') { if (this.seats[this.mine].locked) this.finish(); }
      else if (a.locked && b.locked) { if ((this.settleT += dt) > 0.75) { this.settleT = 0; this.afterFighters(); } } else this.settleT = 0;
    } else if (this.step === 'stage' && this.left <= 0) this.finish();
  }
  private settleT = 0;

  // ---------------------------------------------------------------- the other player

  private send() {
    const net = this.ctx.net;
    if (!this.online) return;
    if (this.host) {
      const m: SelMessage = { k: 'sel', n: this.serial, g: (1 - this.mine) as 0 | 1, who: this.guest() ?? '', step: this.step, seats: this.seats.map((s) => [s.fighter, s.outfit, s.locked ? 1 : 0]) as [number, number, number][], left: Math.round(this.left * 10) / 10, stage: this.stage, ask: this.asked() };
      net.send('ds', m);
    } else if (!this.watching) {
      const s = this.seats[this.mine], m: CursorMessage = { k: 'c', n: this.serial, f: s.fighter, o: s.outfit, l: s.locked };
      net.send('ds', m, net.hostId());
    }
  }

  /** Host: the guest moved. */
  cursor(m: CursorMessage) {
    const s = this.seats[1 - this.mine];
    if (m.n !== this.serial || s.who !== 'remote') return;
    if (!this.present) { this.present = true; this.left = FIGHTER_SECONDS; }
    if (this.step !== 'fighter' || !Number.isInteger(m.f) || m.f < 0 || m.f >= FIGHTERS.length || !Number.isInteger(m.o) || m.o < 0 || m.o >= OUTFITS.length) return;
    if (s.fighter === m.f && s.outfit === m.o && s.locked === !!m.l) return;
    if (m.l && !s.locked) this.ctx.audio.sfx('duelReady', 0.5, 0.85);
    s.fighter = m.f; s.outfit = m.o; s.locked = !!m.l;
    this.changed();
  }

  /** Guest: the host's table. My own cursor stays mine until the step is over. */
  table(m: SelMessage) {
    if (m.n !== this.serial || !Array.isArray(m.seats)) return;
    if (this.mine !== m.g) { const s = this.seats; this.seats = [s[1], s[0]]; this.mine = m.g; }
    this.watching = m.who !== this.ctx.net.selfId;
    // Whatever happened to the connection before: there is a host over there, and me (or whoever plays them) here.
    this.seats[this.mine].who = this.watching ? 'remote' : 'local'; this.seats[1 - this.mine].who = 'remote';
    const ok = (t: [number, number, number]) => Number.isInteger(t?.[0]) && t[0] < FIGHTERS.length && t[1] >= 0 && t[1] < OUTFITS.length;
    for (const i of [0, 1] as const) {
      const t = m.seats[i], s = this.seats[i];
      if (!ok(t) || (i === this.mine && m.step === 'fighter' && !this.watching)) continue;
      if ((i !== this.mine || this.watching) && t[2] && !s.locked) this.ctx.audio.sfx('duelReady', 0.5, 0.85);
      s.fighter = t[0]; s.outfit = t[1]; s.locked = !!t[2];
    }
    const step = this.step;
    this.left = m.left; this.ask = !!m.ask; this.step = m.step === 'done' ? 'stage' : m.step;
    if (Number.isInteger(m.stage) && m.stage >= 0 && m.stage < STAGE_LIST.length) this.stage = m.stage;
    if (step !== this.step) { this.lastTick = 0; this.set.dim = this.step === 'stage' ? 1 : 0; }
    this.point(false);
  }

  /** Somebody took the empty (or the computer's) seat while we were choosing. */
  join(p: PlayerInfo, pick: Pick) {
    const s = this.seats[1 - this.mine];
    s.who = 'remote'; s.fighter = pick.fighter; s.outfit = pick.outfit; s.locked = false;
    this.present = false;
    this.ctx.toast(`${p.name} joined. Choose your fighters.`);
    this.go('fighter');
  }

  /** The other player is gone: the computer sits down there. `mine` may have become the host's side just now. */
  leave() {
    const s = this.seats[1 - this.mine];
    if (s.who !== 'remote') return;
    s.who = 'cpu';
    if (this.step === 'fighter' || this.step === 'reveal') { this.hideCpu(); this.go('fighter'); }
    else this.go(this.step === 'done' ? 'stage' : this.step); // they had chosen: the computer keeps that fighter
  }

  // ---------------------------------------------------------------- drawing

  private light(i: number): string {
    const w = this.seats[i].who, net = this.ctx.net;
    if (this.couch) return SEAT_LIGHT[i];
    if (w === 'local') return net.self().color || SEAT_LIGHT[i];
    if (w === 'remote') return this.person(i)?.color || SEAT_LIGHT[i];
    return CPU_LIGHT;
  }
  /** Who sits in a remote seat. */
  private person(i: number): PlayerInfo | undefined {
    const net = this.ctx.net, id = this.host || (this.watching && i === this.mine) ? this.guest() : net.hostId();
    return net.players().find((p) => p.id === id);
  }

  /** What outfit 3 is dyed with. */
  colour(i: number): string { const w = this.seats[i].who; return w === 'local' ? this.ctx.net.self().color : w === 'remote' ? this.person(i)?.color ?? '' : w === 'local2' ? SEAT_LIGHT[i] : '#9aa4b5'; }

  /** Move the lights and the graphics to where the cursors are. */
  private point(quiet: boolean) {
    this.dirty = true;
    this.seats.forEach((s, i) => this.set.point(i, s.fighter >= 0 && s.who !== 'none' ? { fighter: s.fighter, outfit: s.outfit, colour: this.colour(i), locked: s.locked, light: this.light(i) } : null, quiet));
  }

  /** Once per drawn frame. */
  draw(dt: number) {
    this.set.update(dt);
    if (this.dirty) { this.dirty = false; this.redraw(); }
    this.screen.time(this.asked() && this.step !== 'done' && this.pause <= 0 ? Math.ceil(this.left) : null);
    this.screen.tags(this.seats.map((s) => (s.fighter >= 0 && s.who !== 'none' ? this.copy(this.set.above(s.fighter)) : null)));
  }
  private copy(p: { x: number; y: number } | null) { return p ? { x: p.x, y: p.y } : null; }

  private redraw() {
    const { couch } = this, self = this.ctx.net.self(), solo = this.seats[1 - this.mine].who === 'cpu' || this.seats[1 - this.mine].who === 'none';
    const views = this.seats.map((s, i): SeatView | null => {
      if (s.who === 'none') return null;
      if (s.who === 'cpu' && s.fighter < 0) return null; // the controls have that side until the reveal
      const who = s.who === 'cpu' ? 'Computer' : couch ? `Player ${i + 1}` : s.who === 'local' ? self.name || 'You' : this.person(i)?.name ?? 'Rival';
      const status = s.locked ? 'Locked in' : s.who === 'cpu' ? 'Who will it be?' : 'Choosing';
      const k = i === this.mine ? 'p1' : 'p2';
      return { who, light: this.light(i), fighter: s.fighter, outfit: s.outfit, colour: this.colour(i), locked: s.locked, status, keys: couch ? (s.locked ? `${k === 'p1' ? 'G' : 'Numpad 2 or full stop'}: change` : `${k === 'p1' ? 'A D: fighter, W S: outfit' : 'Arrows: fighter and outfit'}, ${CONFIRM_KEYS[k]}: confirm`) : undefined };
    }) as [SeatView | null, SeatView | null];
    const hand = this.handOf(), choosing = this.step === 'fighter';
    this.screen.title(this.step === 'stage' ? 'Choose the stage' : 'Choose your fighter', this.step === 'stage' ? (this.host ? '' : `${this.person(1 - this.mine)?.name ?? 'The host'} is choosing`) : this.step === 'reveal' ? 'Your rival' : '');
    this.screen.draw(views, hand, choosing, couch ? 'Click a hero, or use your keys' : 'Left and right: fighter. Up and down: outfit. J or Enter: confirm. K: change your mind.');
    this.screen.pickStage(this.step === 'stage' ? this.stage : null, this.host, this.host ? (solo || couch ? 'Left and right to choose, J or Enter to fight. K goes back to the fighters.' : 'Left and right to choose, J or Enter to fight.') : 'The host picks the stage.');
  }

  dispose() { this.screen.dispose(); }
}
