/**
 * Gamepads, behind one small interface: which are connected, what is held on
 * them, whose pad is whose, and rumble. Tests (and anything else) can put a
 * scripted pad in place of the real ones by overriding `navigator.getGamepads`.
 */

/** The parts of the browser's `Gamepad` that games read. */
export interface PadLike {
  readonly index: number;
  readonly id: string;
  readonly connected: boolean;
  readonly mapping?: string;
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
  readonly vibrationActuator?: { playEffect?(type: string, o: object): Promise<unknown> } | null;
}

/** The standard mapping's button numbers. */
export const PAD = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, start: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15 } as const;

export function connectedPads(): PadLike[] {
  if (typeof navigator === 'undefined') return [];
  return ([...(navigator.getGamepads?.() ?? [])] as (PadLike | null)[]).filter((p): p is PadLike => !!p && p.connected);
}

/** Triggers report how far they are pulled; some browsers only call the very end "pressed". */
export const padDown = (p: PadLike, i: number) => { const b = p.buttons[i]; return !!b && (b.pressed || b.value > 0.35); };
export const anyPadButton = (p: PadLike) => p.buttons.some((_, i) => padDown(p, i));

/** The stick has to go this far to count, and come back this far to stop: no flicker at the edge. Up asks for more, so walking never hops. */
export const STICK = { on: 0.5, off: 0.34, upOn: 0.62, upOff: 0.45 };
export interface PadDirs { x: -1 | 0 | 1; up: boolean; down: boolean }

/** Stick and d-pad as eight directions. `was` = the answer of the last look at the same pad. */
export function padDirs(p: PadLike, was: PadDirs = { x: 0, up: false, down: false }): PadDirs {
  const ax = p.axes[0] ?? 0, ay = p.axes[1] ?? 0;
  const left = padDown(p, PAD.left) || ax < -(was.x < 0 ? STICK.off : STICK.on);
  const right = padDown(p, PAD.right) || ax > (was.x > 0 ? STICK.off : STICK.on);
  return {
    x: left === right ? 0 : left ? -1 : 1,
    up: padDown(p, PAD.up) || ay < -(was.up ? STICK.upOff : STICK.upOn),
    down: padDown(p, PAD.down) || ay > (was.down ? STICK.off : STICK.on),
  };
}

export type PadFamily = 'xbox' | 'playstation' | 'nintendo';
export function padFamily(id: string): PadFamily {
  if (/054c|playstation|dualshock|dualsense|wireless controller/i.test(id) && !/xbox/i.test(id)) return 'playstation';
  if (/057e|nintendo|joy-?con|switch/i.test(id)) return 'nintendo';
  return 'xbox';
}
const COMMON = ['D-pad↑', 'D-pad↓', 'D-pad←', 'D-pad→', 'Home'];
const PAD_NAMES: Record<PadFamily, string[]> = {
  xbox: ['Ⓐ', 'Ⓑ', 'Ⓧ', 'Ⓨ', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', ...COMMON],
  playstation: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', ...COMMON],
  // (the same places, other letters)
  nintendo: ['Ⓑ', 'Ⓐ', 'Ⓨ', 'Ⓧ', 'L', 'R', 'ZL', 'ZR', '–', '+', 'L3', 'R3', ...COMMON],
};
export const padButtonName = (i: number, family: PadFamily = 'xbox') => PAD_NAMES[family][i] ?? `B${i + 1}`;

/** A short shake. Does nothing where the browser or the pad cannot. */
export function rumblePad(p: PadLike, strong: number, weak: number, ms: number) {
  try {
    void p.vibrationActuator?.playEffect?.('dual-rumble', { startDelay: 0, duration: ms, strongMagnitude: strong, weakMagnitude: weak })?.catch?.(() => {});
  } catch { /* not this pad */ }
}

/**
 * Two players, some pads: whoever presses a button on a pad has it. The first
 * press goes to the player without a pad, and to the one who is not already
 * playing on the keyboard.
 */
export class PadSeats {
  private seat: [number, number] = [-1, -1];
  private last: [string, string] = ['', ''];
  /** Who has been using the keyboard. */
  readonly onKeys: [boolean, boolean] = [false, false];

  /** Look at the pads; returns what changed. */
  update(pads: readonly PadLike[]): { joined: [PadLike, 0 | 1][]; lost: (0 | 1)[] } {
    const joined: [PadLike, 0 | 1][] = [], lost: (0 | 1)[] = [];
    for (const s of [0, 1] as const) if (this.seat[s] >= 0 && !pads.some((p) => p.index === this.seat[s])) { this.seat[s] = -1; lost.push(s); }
    for (const p of pads) {
      if (this.seat.includes(p.index) || !anyPadButton(p)) continue;
      const free = ([0, 1] as const).filter((s) => this.seat[s] < 0);
      if (!free.length) continue;
      // Back after a pulled cable: the same player again. Else whoever is not on the keys.
      const s = free.find((q) => this.last[q] === p.id && this.last[1 - q] !== p.id) ?? free.find((q) => !this.onKeys[q]) ?? free[0];
      this.seat[s] = p.index; this.last[s] = p.id;
      joined.push([p, s]);
    }
    return { joined, lost };
  }
  /** Which player holds this pad; null = nobody yet. */
  of(index: number): 0 | 1 | null { const s = this.seat.indexOf(index); return s < 0 ? null : (s as 0 | 1); }
  /** The players change places. */
  swap() { this.seat.reverse(); this.last.reverse(); }
}
