/**
 * Crownbreakers' own controls: the keys of one player, of two on one keyboard,
 * and the gamepad buttons; what players changed; and the checks on them. Pure
 * data and functions, shared by the game and the Settings screen.
 */
import { canBind, codeName, MAX_BINDS } from './bindings';
import { padButtonName, type PadFamily } from './pads';

export type FightSlot = 'solo' | 'p1' | 'p2';
export type FightSet = FightSlot | 'pad';
export type FightAction = 'left' | 'right' | 'up' | 'down' | 'light' | 'heavy' | 'special' | 'block' | 'dash' | 'dodge' | 'both' | 'burst' | 'moves';
type Code = string | number;
type Table = Record<FightAction, Code[]>;

export interface FightSettings {
  /** Only what the player changed; everything else follows the defaults. */
  binds: Partial<Record<FightSet, Partial<Record<FightAction, Code[]>>>>;
  rumble: boolean;
  /** Press Block once to raise the guard, again to lower it. */
  blockToggle: boolean;
  /** In a clash, holding Light or Heavy shoves by itself. */
  holdClash: boolean;
  /** Training: list what the game read. */
  showInputs: boolean;
}
export const FIGHT_DEFAULTS: FightSettings = { binds: {}, rumble: true, blockToggle: false, holdClash: false, showInputs: false };

export const FIGHT_ACTIONS: { id: FightAction; label: string }[] = [
  { id: 'left', label: 'Move left' }, { id: 'right', label: 'Move right' }, { id: 'up', label: 'Jump' }, { id: 'down', label: 'Crouch' },
  { id: 'light', label: 'Light' }, { id: 'heavy', label: 'Heavy' }, { id: 'special', label: 'Special' }, { id: 'block', label: 'Block' },
  { id: 'dash', label: 'Dash (one press)' }, { id: 'dodge', label: 'Dodge (one press)' },
  { id: 'both', label: 'Light + Heavy' }, { id: 'burst', label: 'Block + Special' }, { id: 'moves', label: 'Move list (hold)' },
];

/**
 * Two on one keyboard: the letters of player 1 and player 2 share no column of
 * the usual key matrix, so neither can make the other's keys disappear (see
 * `ghosts`). Nobody's first block key is Shift: tapping it five times (which
 * parrying does) makes Windows ask about Sticky Keys.
 */
export const FIGHT_BINDS: Record<FightSet, Table> = {
  solo: {
    left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'],
    light: ['KeyJ', 'KeyZ'], heavy: ['KeyK', 'KeyX'], special: ['KeyL', 'KeyC'], block: ['Space', 'ShiftLeft', 'ShiftRight'],
    dash: [], dodge: [], both: [], burst: [], moves: ['Tab'],
  },
  p1: {
    left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'],
    light: ['KeyF'], heavy: ['KeyG'], special: ['KeyH'], block: ['Space', 'ShiftLeft'],
    dash: [], dodge: [], both: [], burst: [], moves: ['Tab'],
  },
  p2: {
    left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'],
    light: ['Comma', 'Numpad1'], heavy: ['Period', 'Numpad2'], special: ['Slash', 'Numpad3'], block: ['KeyM', 'Numpad0', 'Enter', 'ShiftRight'],
    dash: [], dodge: [], both: [], burst: [], moves: [],
  },
  // The stick and the d-pad always move (up = jump).
  pad: {
    left: [], right: [], up: [0], down: [],
    light: [2], heavy: [3], special: [1], block: [5, 7],
    dash: [4], dodge: [6], both: [], burst: [], moves: [8],
  },
};

/** Everything for one hand; the thumb has Light, and every direction leaves a finger for Heavy and Special. */
export const ONE_HAND: Record<'left' | 'right', Partial<Record<FightAction, string[]>>> = {
  left: {
    left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'], light: ['Space'], heavy: ['KeyR'], special: ['KeyE'], block: ['KeyV'],
    dash: ['KeyQ'], dodge: ['KeyC'], both: ['KeyF'], burst: ['KeyT'], moves: ['Tab'],
  },
  right: {
    left: ['KeyJ'], right: ['KeyL'], up: ['KeyI'], down: ['KeyK'], light: ['Space'], heavy: ['KeyY'], special: ['KeyU'], block: ['KeyN'],
    dash: ['KeyP'], dodge: ['KeyM'], both: ['KeyH'], burst: ['KeyO'], moves: ['Backslash', 'Tab'],
  },
};
export type Preset = 'standard' | 'left' | 'right';

/** Put a preset on the one-player keys. A hand that does everything also gets the two helps that spare it. */
export function applyPreset(f: FightSettings, p: Preset) {
  if (p === 'standard') delete f.binds.solo;
  else f.binds.solo = structuredClone(ONE_HAND[p]);
  f.blockToggle = f.holdClash = p !== 'standard';
}
export function presetOf(f: FightSettings): Preset | null {
  const now = JSON.stringify(FIGHT_ACTIONS.map((a) => fightBound(f, 'solo', a.id)));
  const as = (t: Partial<Table>) => JSON.stringify(FIGHT_ACTIONS.map((a) => t[a.id]));
  return now === as(FIGHT_BINDS.solo) ? 'standard' : now === as(ONE_HAND.left) ? 'left' : now === as(ONE_HAND.right) ? 'right' : null;
}

/** Start always opens the menu; stick and d-pad always move. */
export const canBindFight = (code: Code) => (typeof code === 'string' ? canBind(code) : Number.isInteger(code) && code >= 0 && code !== 9 && !(code >= 12 && code <= 15));

export function fightBound(f: Pick<FightSettings, 'binds'>, set: FightSet, id: FightAction): Code[] {
  const own: unknown = f.binds?.[set]?.[id];
  if (!Array.isArray(own)) return FIGHT_BINDS[set][id];
  return own.filter((c): c is Code => typeof c === (set === 'pad' ? 'number' : 'string') && canBindFight(c as Code)).slice(0, MAX_BINDS);
}

/** Player 1 and player 2 share a keyboard, so a key can only be one of theirs. */
const together = (set: FightSet): FightSet[] => (set === 'p1' || set === 'p2' ? ['p1', 'p2'] : [set]);

/** Who else uses this key. The move list may be on both players' keys, and nowhere else. */
export function conflictOf(f: Pick<FightSettings, 'binds'>, set: FightSet, id: FightAction, code: Code): { set: FightSet; id: FightAction } | null {
  for (const s of together(set)) for (const a of FIGHT_ACTIONS) {
    if ((s !== set || a.id !== id) && !(id === 'moves' && a.id === 'moves') && fightBound(f, s, a.id).includes(code)) return { set: s, id: a.id };
  }
  return null;
}

/**
 * Put `code` on an action in place of `old` (null = as an extra one). Whoever
 * had it gets `old` in exchange; that one is returned, for the warning.
 */
export function bindFight(f: Pick<FightSettings, 'binds'>, set: FightSet, id: FightAction, old: Code | null, code: Code): { set: FightSet; id: FightAction } | null {
  if (!canBindFight(code) || code === old) return null;
  const mine = [...fightBound(f, set, id)];
  if (mine.includes(code)) {
    if (old !== null) put(f, set, id, mine.filter((c) => c !== old));
    return null;
  }
  const at = old === null ? -1 : mine.indexOf(old);
  if (at < 0 && mine.length >= MAX_BINDS) return null;
  const from = conflictOf(f, set, id, code);
  if (from) put(f, from.set, from.id, fightBound(f, from.set, from.id).flatMap((c) => (c !== code ? [c] : old !== null ? [old] : [])));
  if (at >= 0) mine[at] = code; else mine.push(code);
  put(f, set, id, mine);
  return from;
}
export function unbindFight(f: Pick<FightSettings, 'binds'>, set: FightSet, id: FightAction, code: Code) {
  put(f, set, id, fightBound(f, set, id).filter((c) => c !== code));
}
function put(f: Pick<FightSettings, 'binds'>, set: FightSet, id: FightAction, codes: Code[]) {
  f.binds[set] = { ...f.binds[set], [id]: codes };
}

/** Whatever is in the browser's store, as settings that work. */
export function readFightSettings(raw: unknown): FightSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<FightSettings>, binds: FightSettings['binds'] = {};
  for (const set of ['solo', 'p1', 'p2', 'pad'] as const) {
    const own = r.binds && typeof r.binds === 'object' ? r.binds[set] : null;
    if (own && typeof own === 'object' && !Array.isArray(own)) binds[set] = { ...own };
  }
  const flag = (k: 'rumble' | 'blockToggle' | 'holdClash' | 'showInputs') => (typeof r[k] === 'boolean' ? r[k]! : FIGHT_DEFAULTS[k]);
  return { binds, rumble: flag('rumble'), blockToggle: flag('blockToggle'), holdClash: flag('holdClash'), showInputs: flag('showInputs') };
}

// ------------------------------------------------------------------ names

const SHORT: Record<string, string> = { ShiftLeft: 'L-Shift', ShiftRight: 'R-Shift', ControlLeft: 'L-Ctrl', ControlRight: 'R-Ctrl', AltLeft: 'L-Alt', AltRight: 'R-Alt', CapsLock: 'Caps', Backspace: 'Bksp', NumpadEnter: 'NumEnter' };
/** A name that fits on a key cap, never with a space in it. */
export const capName = (code: string) => SHORT[code] ?? codeName(code).replace(/^Num /, 'Num').replace(/\s+/g, '-');

/** What to call the controls of one player, alternatives joined by " / ". */
export type FightLabels = Record<'move' | 'jump' | 'crouch' | 'light' | 'heavy' | 'special' | 'block' | 'moves', string> & { /** One-press dash and dodge, '' if they have no button. */ dash: string; dodge: string };

export function keyLabels(f: Pick<FightSettings, 'binds'>, slot: FightSlot): FightLabels {
  const names = (id: FightAction) => (fightBound(f, slot, id) as string[]).map(capName);
  const l = (id: FightAction) => names(id).slice(0, 2).join(' / ') || '–';
  const left = names('left'), right = names('right');
  const move = Array.from({ length: Math.min(2, Math.max(left.length, right.length, 1)) }, (_, i) => `${left[i] ?? left[0] ?? '–'} ${right[i] ?? right[0] ?? '–'}`).join(' / ');
  return { move, jump: l('up'), crouch: l('down'), light: l('light'), heavy: l('heavy'), special: l('special'), block: l('block'), moves: l('moves'), dash: names('dash')[0] ?? '', dodge: names('dodge')[0] ?? '' };
}
export function padLabels(f: Pick<FightSettings, 'binds'>, family: PadFamily = 'xbox'): FightLabels {
  const l = (id: FightAction, ...more: string[]) => [...(fightBound(f, 'pad', id) as number[]).slice(0, 2).map((i) => padButtonName(i, family)), ...more].join(' / ') || '–';
  const one = (id: FightAction) => { const i = (fightBound(f, 'pad', id) as number[])[0]; return i === undefined ? '' : padButtonName(i, family); };
  return { move: 'Stick / D-pad', jump: l('up', 'Stick↑'), crouch: 'Stick↓', light: l('light'), heavy: l('heavy'), special: l('special'), block: l('block'), moves: l('moves'), dash: one('dash'), dodge: one('dodge') };
}

// ------------------------------------------------------------------ keys that hide each other

/** The usual key matrix of a cheap keyboard (roughly the columns under the fingers). Keys not listed have lines of their own on most. */
const ROWS = ['Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8 Digit9 Digit0 Minus', 'KeyQ KeyW KeyE KeyR KeyT KeyY KeyU KeyI KeyO KeyP BracketLeft', 'KeyA KeyS KeyD KeyF KeyG KeyH KeyJ KeyK KeyL Semicolon Quote', 'KeyZ KeyX KeyC KeyV KeyB KeyN KeyM Comma Period Slash'];
const SPOT = new Map(ROWS.flatMap((row, r) => row.split(' ').map((c, col): [string, [number, number]] => [c, [r, col]])));

/** Three keys on the corners of a rectangle in the matrix: the third may not register. Returns the first such three, or null. */
export function ghosts(held: readonly string[]): [string, string, string] | null {
  const on = held.filter((c) => SPOT.has(c));
  for (const a of on) for (const b of on) for (const c of on) {
    const [p, q, r] = [a, b, c].map((k) => SPOT.get(k)!);
    if (p[0] === q[0] && p[1] !== q[1] && p[1] === r[1] && p[0] !== r[0]) return [a, b, c];
  }
  return null;
}

/** What one player holds at the same time in the hardest moves. */
const HOLDS: FightAction[][] = [['left', 'light', 'heavy'], ['right', 'light', 'heavy'], ['left', 'block', 'special'], ['right', 'block', 'special'], ['down', 'light', 'heavy'], ['down', 'block', 'special'], ['right', 'up', 'heavy'], ['left', 'up', 'heavy'], ['right', 'up', 'light'], ['left', 'up', 'light']];
/** Keys of this set (with the other player's, for two) that many keyboards cannot read together. */
export function ghostsOf(f: Pick<FightSettings, 'binds'>, set: FightSet): [string, string, string] | null {
  if (set === 'pad') return null;
  const holds = (s: FightSet) => HOLDS.map((h) => h.flatMap((id) => (fightBound(f, s, id) as string[]).slice(0, 1)));
  const own = holds(set);
  for (const h of own) { const g = ghosts(h); if (g) return g; }
  if (set !== 'solo') for (const a of holds('p1')) for (const b of holds('p2')) { const g = ghosts([...a, ...b]); if (g) return g; }
  return null;
}
