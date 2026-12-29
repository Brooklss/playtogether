/** Phones as gamepads: what a phone sends, in the shape of the browser's own `Gamepad`, so every game and menu reads it without knowing. */
import { BUTTONS, emptyState, type PadState } from './wire';
import type { PadLike } from '../input/pads';

/** A press is shown for at least this long, and let go for at least this long before the next one: every reader sees both, also at 30 frames a second. */
const DOWN_MS = 34, UP_MS = 34;
/** Nothing heard for so long: let everything go, rather than run into a wall. */
const SILENT_MS = 700;
const OWED_MAX = 3;
/** Real gamepads have the numbers 0 to 3. */
const FIRST_INDEX = 16;

export class VirtualPad implements PadLike {
  readonly mapping = 'standard';
  /** One of its own per phone: a game that gives pads to players knows who came back. */
  readonly id: string;
  connected = true;
  private state: PadState = emptyState();
  private heard = -Infinity;
  private first = true;
  private out = new Array<boolean>(BUTTONS).fill(false);
  private since = new Array<number>(BUTTONS).fill(-Infinity);
  private owed = new Array<number>(BUTTONS).fill(0);
  readonly vibrationActuator: { playEffect(type: string, o: object): Promise<unknown> };

  constructor(readonly index: number, shake: (strength: number, ms: number) => void, private now: () => number = () => performance.now()) {
    this.id = `Phone controller ${index - FIRST_INDEX + 1}`;
    this.vibrationActuator = { playEffect: async (_t, o) => {
      const e = o as { duration?: number; strongMagnitude?: number; weakMagnitude?: number };
      shake(Math.max(e.strongMagnitude ?? 0, (e.weakMagnitude ?? 0) * 0.7), e.duration ?? 0);
    } };
  }

  receive(s: PadState) {
    for (let i = 0; i < BUTTONS; i++) {
      const more = this.first ? 0 : (s.presses[i] - this.state.presses[i]) & 255;
      // (a jump of half the range or more is an old message that came late)
      if (more && more < 128) this.owed[i] = Math.min(OWED_MAX, this.owed[i] + more);
    }
    this.first = false;
    this.state = s;
    this.heard = this.now();
  }

  private get silent() { return this.now() - this.heard > SILENT_MS; }
  get axes(): readonly number[] { return this.silent ? [0, 0, 0, 0] : this.state.axes; }
  get buttons(): readonly { pressed: boolean; value: number }[] {
    const t = this.now(), silent = this.silent;
    return this.out.map((_, i) => {
      const held = !silent && !!(this.state.held & (1 << i)), age = t - this.since[i];
      const turn = (on: boolean) => { this.out[i] = on; this.since[i] = t; };
      if (silent) this.owed[i] = 0;
      if (this.out[i]) { if (age >= DOWN_MS && (this.owed[i] > 0 || !held)) turn(false); }
      else if (this.owed[i] > 0) { if (age >= UP_MS) { this.owed[i]--; turn(true); } }
      else if (held) turn(true);
      return { pressed: this.out[i], value: this.out[i] ? 1 : 0 };
    });
  }
}

const pads = new Map<string, VirtualPad>();
let installed = false;

/** Adds the phones to what `navigator.getGamepads()` returns. */
function install() {
  if (installed || typeof navigator === 'undefined') return;
  installed = true;
  // (not every browser offers gamepads on a page without https; phones work all the same)
  const real = navigator.getGamepads?.bind(navigator);
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => {
    let own: (PadLike | null)[] = [];
    try { own = real ? [...real()] as (PadLike | null)[] : []; } catch { /* blocked */ }
    return [...own, ...pads.values()];
  } });
}

export function addPhone(key: string, seat: number, shake: (strength: number, ms: number) => void): VirtualPad {
  install();
  const p = new VirtualPad(FIRST_INDEX + seat, shake);
  pads.set(key, p);
  return p;
}
/**
 * A television's remote, which the app hands over key by key (android/, MainActivity): a gamepad with
 * a d-pad, OK, Back and Menu. `show(false)` puts it away, so that it takes no player's place while phones play.
 */
export function addRemote() {
  install();
  const pad = new VirtualPad(FIRST_INDEX + 8, () => {}), s = emptyState();
  pad.receive(s);
  let shown = true;
  pads.set('remote', pad);
  return {
    key(i: number, down: boolean) {
      if (!(i >= 0 && i < BUTTONS)) return;
      const bit = 1 << i;
      const presses = s.presses.slice();
      if (down && !(s.held & bit)) presses[i] = (presses[i] + 1) & 255;
      s.presses = presses; s.held = down ? s.held | bit : s.held & ~bit;
      pad.receive({ ...s });
    },
    show(on: boolean) { if (on !== shown) { shown = on; if (on) pads.set('remote', pad); else pads.delete('remote'); } },
  };
}
export function removePhone(key: string) { const p = pads.get(key); if (p) p.connected = false; pads.delete(key); }
