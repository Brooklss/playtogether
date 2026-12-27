/** Menu presses for the select screen, from keys and gamepads: one event per press, repeating while a direction is held. */
import { fightBound, type FightAction, type FightSlot } from '../../../platform/input/fightbinds';
import { PAD, padDirs, padDown, type PadDirs } from '../../../platform/input/pads';
import type { DuelInput } from '../input';

export type Act = 'left' | 'right' | 'up' | 'down' | 'ok' | 'back';
/** The fighting keys work in the menu too, whatever they are; these do as well, unless they were given another job. */
const FROM: [FightAction, Act][] = [['left', 'left'], ['right', 'right'], ['up', 'up'], ['down', 'down'], ['light', 'ok'], ['heavy', 'back']];
const EXTRA: Record<FightSlot, Record<string, Act>> = {
  solo: { Enter: 'ok', NumpadEnter: 'ok', Space: 'ok', Backspace: 'back' },
  p1: { Space: 'ok' },
  p2: { Enter: 'ok', NumpadEnter: 'ok', Backspace: 'back' },
};
const FIRST = 0.38, AGAIN = 0.13;

export class MenuInput {
  private held = new Map<number, { acts: Act[]; dirs: PadDirs; next: number; view: boolean }>();
  private repeat = [0, 0];
  private t = 0;
  private reads = 0;
  /** The players are at the line-up, where View swaps their pads. */
  choosing = () => true;
  constructor(private input: DuelInput, private on: (who: 0 | 1, a: Act) => void) { addEventListener('keydown', this.key); }

  get couch() { return this.input.couch; }
  set couch(on: boolean) { this.input.couch = on; }

  private act(slot: FightSlot, code: string): Act | undefined {
    const s = this.input.settings();
    return FROM.find(([a]) => fightBound(s, slot, a).includes(code))?.[1] ?? EXTRA[slot][code];
  }

  private key = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (!this.input.enabled() || e.altKey || e.ctrlKey || e.metaKey || (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT'))) return;
    const a = this.act(this.couch ? 'p1' : 'solo', e.code), b = this.couch ? this.act('p2', e.code) : undefined;
    if (!a && !b) return;
    e.preventDefault();
    if (e.repeat && (a ?? b) !== 'left' && (a ?? b) !== 'right') return;
    if (e.repeat && performance.now() - this.repeat[a ? 0 : 1] < 160) return;
    this.repeat[a ? 0 : 1] = performance.now();
    if (a) { this.input.device[this.couch ? 'p1' : 'solo'] = 'keys'; this.on(0, a); } else { this.input.device.p2 = 'keys'; this.on(1, b!); }
  };

  /** Gamepads have no events: look at them once a tick. */
  poll(dt = 1 / 60) {
    this.t += dt;
    // Back from a fight: what is held now does not count until it is pressed again.
    if (this.input.reads !== this.reads) { this.reads = this.input.reads; this.held.clear(); }
    const seen = new Set<number>();
    for (const { pad, who } of this.input.padPlayers()) {
      seen.add(pad.index);
      const was = this.held.get(pad.index), dirs = padDirs(pad, was?.dirs), acts: Act[] = [];
      if (dirs.x) acts.push(dirs.x < 0 ? 'left' : 'right');
      if (dirs.up) acts.push('up');
      if (dirs.down) acts.push('down');
      if (padDown(pad, PAD.a) || padDown(pad, PAD.x)) acts.push('ok');
      if (padDown(pad, PAD.b) || padDown(pad, PAD.y)) acts.push('back');
      const fresh = was ? acts.filter((a) => !was.acts.includes(a)) : [];
      const next = fresh.length || !was ? this.t + FIRST : was.next;
      const view = padDown(pad, PAD.view);
      this.held.set(pad.index, { acts, dirs, next, view });
      if (!was || !this.input.enabled()) continue; // what was held when we came in, or when the pad found its player, does not count
      if (acts.length) this.input.device[this.couch ? (who ? 'p2' : 'p1') : 'solo'] = 'pad';
      for (const a of fresh) this.on(who, a);
      if (view && !was.view && this.couch && this.choosing()) { this.input.seats.swap(); this.input.onPad('joined', this.input.seats.of(pad.index)!, pad); continue; }
      const run = acts.find((a) => a === 'left' || a === 'right');
      if (run && !fresh.length && this.t >= next) { this.held.get(pad.index)!.next = this.t + AGAIN; this.on(who, run); }
    }
    for (const i of this.held.keys()) if (!seen.has(i)) this.held.delete(i);
  }

  /** The keys of this screen in words, for whatever the player holds. */
  names(who: 0 | 1): { ok: string; back: string; move: string; outfit: string } {
    const slot: FightSlot = this.couch ? (who ? 'p2' : 'p1') : 'solo';
    if (this.input.device[slot] === 'pad') { const f = this.input.family[slot], b = f === 'playstation' ? ['✕', '○'] : f === 'nintendo' ? ['Ⓑ', 'Ⓐ'] : ['Ⓐ', 'Ⓑ']; return { ok: b[0], back: b[1], move: 'Left and right', outfit: 'up and down' }; }
    const k = this.input.labels(slot), one = (s: string) => s.split(' / ')[0], enter = Object.keys(EXTRA[slot]).find((c) => c === 'Enter' && this.act(slot, c) === 'ok');
    return { ok: `${one(k.light)}${enter ? ' or Enter' : ''}`, back: one(k.heavy), move: one(k.move), outfit: `${one(k.jump)} ${one(k.crouch)}` };
  }

  dispose() { removeEventListener('keydown', this.key); }
}
