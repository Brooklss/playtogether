/**
 * What a phone that is used as a controller and the screen say to each other.
 *
 *   phone → screen   'sys' {t:'hello', key, name}     who it is (key: the same phone after a refresh)
 *                    'bin' packState()                 everything it holds, on every change and again and again
 *   screen → phone   'sys' {t:'seat', n, layout}       its number, and the buttons to show
 *                    'sys' {t:'full'}                  no seat left
 *                    'bin' {buzz: [strength, ms]}      shake
 *
 * A state is complete in itself, so a lost one costs nothing. It also carries how
 * often each button has been pressed: a tap that fell between two states that
 * arrived is still seen.
 */

/** Buttons are numbered as on a standard gamepad (see input/pads.ts). */
export const BUTTONS = 16;
export interface PadState {
  /** Bit i = button i is down. */
  held: number;
  /** Left stick x, y and right stick x, y, -1..1, down is positive. */
  axes: [number, number, number, number];
  /** Presses so far per button, 0..255 and round again. */
  presses: Uint8Array;
}
const SIZE = 1 + 2 + 4 + BUTTONS, VERSION = 1;
export const emptyState = (): PadState => ({ held: 0, axes: [0, 0, 0, 0], presses: new Uint8Array(BUTTONS) });

export function packState(s: PadState): Uint8Array {
  const b = new Uint8Array(SIZE);
  b[0] = VERSION; b[1] = s.held & 255; b[2] = (s.held >> 8) & 255;
  s.axes.forEach((v, i) => { b[3 + i] = Math.round(Math.max(-1, Math.min(1, v || 0)) * 127) & 255; });
  b.set(s.presses, 7);
  return b;
}
/** Null for anything that is not a state: it comes from another device. */
export function readState(b: unknown): PadState | null {
  if (!(b instanceof Uint8Array) || b.length !== SIZE || b[0] !== VERSION) return null;
  const axis = (i: number) => Math.max(-1, (b[3 + i] << 24 >> 24) / 127);
  return { held: b[1] | (b[2] << 8), axes: [axis(0), axis(1), axis(2), axis(3)], presses: b.slice(7, 7 + BUTTONS) };
}

export type PadIcon = 'fist' | 'hammer' | 'shield' | 'star' | 'dash' | 'dodge' | 'jump' | 'sword' | 'spark' | 'swap' | 'gas' | 'brake' | 'drift' | 'item' | 'behind' | 'call' | 'ok' | 'back';
/**
 * One button on the phone. x and y are its middle in thumb units from the bottom right corner: one unit is a
 * CSS pixel on an ordinary phone, about 0.17 mm. A resting thumb covers an arc of some 120 to 250 units around
 * that corner, so that is where buttons go; those pressed one after the other are neighbours.
 */
export interface PhoneButton { i: number; label: string; icon?: PadIcon; x: number; y: number; r: number; /** Drawn in the accent colour. */ main?: boolean }
export interface PhoneLayout {
  /** 'dpad' = eight clear directions (fighting, 2D); 'stick' = how far counts too (driving, 3D); 'menu' = a ring of arrows. */
  move: 'dpad' | 'stick' | 'menu';
  /** Dragging anywhere free on the right turns the camera (right stick). */
  look?: boolean;
  buttons: PhoneButton[];
  /** Pairs of neighbours that a thumb on the seam between them presses together. */
  pairs?: [number, number][];
  /** Buttons that stay down while the thumb that holds them slides on to others (the gas pedal). */
  keep?: number[];
  /** Seldom needed: small, along the top, out of the thumbs' way. */
  top?: { i: number; label: string }[];
  /** Filled in by the platform: the game's name and accent colour. */
  title?: string;
  accent?: string;
}

/** Colour of each phone, on the phone itself and in the list on the screen. */
export const PAD_COLORS = ['#ff5468', '#45aeff', '#3ddc84', '#ffb938'];

/** For menus everywhere. */
export const MENU_LAYOUT: PhoneLayout = { move: 'menu', buttons: [{ i: 0, label: 'OK', icon: 'ok', x: 92, y: 118, r: 54, main: true }, { i: 1, label: 'Back', icon: 'back', x: 196, y: 88, r: 40 }] };
/** For a game that has not said what it needs. */
export const PLAIN_LAYOUT: PhoneLayout = { move: 'stick', look: true, buttons: [
  { i: 0, label: 'A', x: 82, y: 86, r: 46, main: true }, { i: 1, label: 'B', x: 180, y: 70, r: 38 }, { i: 2, label: 'X', x: 158, y: 156, r: 38 }, { i: 3, label: 'Y', x: 66, y: 186, r: 38 }] };

/** Room codes for pairing: short, and without letters that look alike. */
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const makeScreenCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => LETTERS[n % LETTERS.length]).join('');
export const cleanScreenCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
export const padRoom = (code: string) => `PAD${code}`;
