/**
 * Crownbreakers controls: keyboard, gamepads and on-screen touch buttons.
 * Each tick the game asks for what one player holds (`read`), as a
 * FighterInput. Double taps (dashes) and "direction + button" moves are
 * worked out by the simulation from these held states; feel.ts, in between,
 * forgives small slips of timing.
 *
 * Which key does what is in platform/input/fightbinds.ts, where players' own
 * keys are applied (Settings, Controls). The defaults:
 *
 *  One player:      A/D or ←/→ move, W/↑ jump, S/↓ crouch,
 *                   J or Z light, K or X heavy, L or C special, Space or Shift block.
 *  Two on one keyboard:
 *    Player 1:      WASD, F light, G heavy, H special, Space or Left Shift block.
 *    Player 2:      arrows, , . / or Numpad 1 2 3 light/heavy/special, M, Numpad 0, Enter or Right Shift block.
 *  Gamepads:        d-pad or left stick, Ⓐ jump, Ⓧ light, Ⓨ heavy, Ⓑ special, RB/RT block,
 *                   LB dash, LT dodge, View (held) the move list, Menu pause.
 *                   With two players, a pad belongs to whoever presses a button on it (platform/input/pads.ts).
 *  Touch:           a stick on the left, buttons on the right (touchpad.ts).
 *  Hold Tab:        the move list.
 */
import { FIGHT_ACTIONS, FIGHT_DEFAULTS, fightBound, keyLabels, padLabels, type FightAction, type FightLabels, type FightSettings, type FightSlot } from '../../platform/input/fightbinds';
import { anyPadButton, connectedPads, padDirs, padDown, padFamily, PadSeats, rumblePad, type PadDirs, type PadFamily, type PadLike } from '../../platform/input/pads';
import { CALM, FEEL, Feel, NO_RAW, type Raw, type Situation } from './feel';
import { NO_INPUT, type FighterInput } from './sim/types';
import { TouchPad, type TouchAction } from './touchpad';

export type Slot = FightSlot;
export type Device = 'keys' | 'pad' | 'touch';
const SLOTS: Slot[] = ['solo', 'p1', 'p2'];
const PLAYER: Record<Slot, 0 | 1> = { solo: 0, p1: 0, p2: 1 };
const BUTTONS = ['light', 'heavy', 'special', 'block', 'dash', 'dodge', 'both', 'burst'] as const;

export class DuelInput {
  /** Keys held right now. */
  private keys = new Set<string>();
  /** Keys pressed since the last read, so a very quick tap is never missed. */
  private tapped = new Set<string>();
  private touch: TouchPad | null = null;
  private feel: Record<Slot, Feel> = { solo: new Feel(), p1: new Feel(), p2: new Feel() };
  /** What each key set was last played with, so the prompts can show the right buttons. */
  readonly device: Record<Slot, Device> = { solo: 'keys', p1: 'keys', p2: 'keys' };
  /** Whose letters to print on the buttons. */
  readonly family: Record<Slot, PadFamily> = { solo: 'xbox', p1: 'xbox', p2: 'xbox' };
  /** False while the pause menu is open (set by the game). */
  enabled = () => true;
  /** The player's settings (set by the game). They may change at any time. */
  settings: () => FightSettings = () => FIGHT_DEFAULTS;
  /** Two players on this device. */
  couch = false;

  readonly seats = new PadSeats();
  private pads: PadLike[] = [];
  private dirs = new Map<number, PadDirs>();
  /** Pads somebody has pressed a button on: a pad lying about (or a mouse that calls itself one) never plays. */
  private awake = new Set<number>();
  /** Buttons that were down when the menu closed: they closed it, and count again once let go. */
  private mute = new Map<number, Set<number>>();
  private away = false;
  /** Counts the ticks that were read (the menus start afresh after a fight). */
  reads = 0;
  /** A pad came, went, or found its player (for a message). */
  onPad: (what: 'joined' | 'lost', player: 0 | 1, pad: PadLike | null) => void = () => {};

  /** The keys in use, looked up once per change of the settings. */
  private table: { from: string; codes: Record<Slot, Record<FightAction, string[]>>; pad: Record<FightAction, number[]>; all: Set<string> } | null = null;
  private bound() {
    const s = this.settings(), from = JSON.stringify(s.binds);
    if (this.table?.from === from) return this.table;
    const of = <T>(set: Slot | 'pad') => Object.fromEntries(FIGHT_ACTIONS.map((a) => [a.id, fightBound(s, set, a.id)])) as Record<FightAction, T[]>;
    const codes = { solo: of<string>('solo'), p1: of<string>('p1'), p2: of<string>('p2') };
    return (this.table = { from, codes, pad: of<number>('pad'), all: new Set(SLOTS.flatMap((k) => Object.values(codes[k]).flat())) });
  }

  private onKeyDown = (e: KeyboardEvent) => {
    // Only the keys this game reacts to get preventDefault.
    if (typingInField(e) || !this.bound().all.has(e.code)) return;
    if (!this.enabled()) return;
    e.preventDefault();
    const c = this.bound().codes;
    if (this.couch) for (const s of ['p1', 'p2'] as const) if (!c[s].moves.includes(e.code) && Object.values(c[s]).flat().includes(e.code)) this.seats.onKeys[PLAYER[s]] = true;
    if (!this.keys.has(e.code)) this.tapped.add(e.code);
    this.keys.add(e.code);
  };
  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    // Stops Space/Enter from "clicking" a focused HUD button.
    if (this.bound().all.has(e.code) && !typingInField(e) && this.enabled()) e.preventDefault();
  };
  private onBlur = () => {
    this.keys.clear();
    this.tapped.clear();
    this.touch?.release();
  };

  constructor() {
    addEventListener('keydown', this.onKeyDown);
    addEventListener('keyup', this.onKeyUp);
    addEventListener('blur', this.onBlur);
  }

  /** Look at the gamepads. Called for every read; cheap. */
  private look() {
    this.pads = connectedPads();
    for (const i of this.awake) if (!this.pads.some((p) => p.index === i)) { this.awake.delete(i); this.dirs.delete(i); if (!this.couch) this.onPad('lost', 0, null); }
    for (const p of this.pads) if (!this.awake.has(p.index) && anyPadButton(p)) { this.awake.add(p.index); if (!this.couch) this.onPad('joined', 0, p); }
    if (this.couch) {
      const { joined, lost } = this.seats.update(this.pads);
      for (const s of lost) this.onPad('lost', s, null);
      for (const [p, s] of joined) this.onPad('joined', s, p);
    }
    // Nobody is prompted for a pad they no longer hold.
    for (const s of SLOTS) if (this.device[s] === 'pad' && !this.padsOf(s).length) this.device[s] = 'keys';
  }
  private padsOf(slot: Slot) {
    return this.pads.filter((p) => (slot === 'solo' ? this.awake.has(p.index) : this.seats.of(p.index) === PLAYER[slot]));
  }
  /** Every pad in play and its player, for the menus. */
  padPlayers(): { pad: PadLike; who: 0 | 1 }[] {
    this.look();
    return this.pads.flatMap((pad) => { const who = this.couch ? this.seats.of(pad.index) : this.awake.has(pad.index) ? 0 : null; return who === null ? [] : [{ pad, who }]; });
  }

  padCount() {
    return connectedPads().length;
  }

  /** True while the move list is asked for. */
  get movesHeld() {
    if (!this.enabled()) { this.away = true; return false; }
    const b = this.bound(), moves = this.couch ? [...b.codes.p1.moves, ...b.codes.p2.moves] : b.codes.solo.moves;
    return moves.some((c) => this.keys.has(c)) || this.pads.some((p) => b.pad.moves.some((i) => padDown(p, i)));
  }

  /** What one player holds, on whatever they hold it. */
  private raw(slot: Slot): Raw {
    this.reads++;
    const b = this.bound(), codes = b.codes[slot], r: Raw = { ...NO_RAW };
    const key = (a: FightAction) => codes[a].some((c) => this.keys.has(c) || this.tapped.has(c));
    let left = key('left'), right = key('right');
    r.up = key('up'); r.down = key('down');
    for (const a of BUTTONS) r[a] = key(a);
    if (left || right || r.up || r.down || BUTTONS.some((a) => r[a])) this.device[slot] = 'keys';

    this.look();
    if (!this.enabled()) this.away = true;
    else if (this.away) { this.away = false; for (const p of this.pads) this.mute.set(p.index, new Set(p.buttons.flatMap((_, i) => (padDown(p, i) ? [i] : [])))); }
    for (const p of this.padsOf(slot)) {
      const quiet = this.mute.get(p.index);
      if (quiet) { for (const i of quiet) if (!padDown(p, i)) quiet.delete(i); if (!quiet.size) this.mute.delete(p.index); }
      const d = padDirs(p, this.dirs.get(p.index)), on = (a: FightAction) => b.pad[a].some((i) => padDown(p, i) && !quiet?.has(i));
      this.dirs.set(p.index, d);
      if (d.x || d.up || d.down || anyPadButton(p)) { this.device[slot] = 'pad'; this.family[slot] = padFamily(p.id); }
      left ||= d.x < 0; right ||= d.x > 0;
      r.up ||= d.up || on('up'); r.down ||= d.down || on('down');
      for (const a of BUTTONS) r[a] ||= on(a);
    }

    if (slot === 'solo' && this.touch) {
      if (this.touch.active) this.device.solo = 'touch';
      const d = this.touch.takeDirs();
      left ||= d.x < 0; right ||= d.x > 0; r.up ||= d.up; r.down ||= d.down;
      for (const a of ['light', 'heavy', 'special', 'block', 'dash', 'dodge'] as TouchAction[]) r[a] ||= this.touch.held(a);
      this.touch.seen();
    }
    // A tap counts for one tick only; clear the taps of this slot's keys.
    for (const c of Object.values(codes).flat()) this.tapped.delete(c);
    r.x = left === right ? 0 : left ? -1 : 1;
    return r;
  }

  /**
   * What one player holds this tick. `slot` picks the key set; gamepads: in
   * 'solo' every pad counts, in 'p1'/'p2' the pad of that player. Touch only
   * counts for 'solo'. `now` = what their fighter is doing.
   */
  read(slot: Slot, now: Situation = CALM): FighterInput {
    const raw = this.raw(slot);
    if (!this.enabled()) { this.feel[slot].reset(); return NO_INPUT; }
    const s = this.settings();
    return this.feel[slot].step(raw, now, { tap: FEEL.tap[this.device[slot] === 'pad' ? 'pad' : this.device[slot]], blockToggle: s.blockToggle, holdClash: s.holdClash });
  }

  /** Names of the controls a player is using. */
  labels(slot: Slot, device: 'keys' | 'pad' = 'keys'): FightLabels {
    return device === 'pad' ? padLabels(this.settings(), this.family[slot]) : keyLabels(this.settings(), slot);
  }

  /** Shake the pad of a player, if they play with one. */
  rumble(slot: Slot, strong: number, weak: number, ms: number) {
    if (!this.settings().rumble || this.device[slot] !== 'pad') return;
    for (const p of this.padsOf(slot)) rumblePad(p, strong, weak, ms);
  }

  /** On-screen stick (left) and buttons (right). Call with null to remove them. */
  buildTouch(parent: HTMLElement | null) {
    this.touch?.dispose();
    this.touch = parent ? new TouchPad(parent) : null;
  }

  /** See TouchPad.seeThrough. */
  seeThrough(boxes: Parameters<TouchPad['seeThrough']>[0]) { this.touch?.seeThrough(boxes); }

  dispose() {
    removeEventListener('keydown', this.onKeyDown);
    removeEventListener('keyup', this.onKeyUp);
    removeEventListener('blur', this.onBlur);
    this.buildTouch(null);
  }
}

function typingInField(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}

/** Should on-screen buttons show? Follows the "Touch buttons" setting. */
export function wantsTouch(mode: 'auto' | 'on' | 'off') {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches);
}
