/** Which keys and gamepad buttons do what, and how players change them. */
export type Button = 'primary' | 'secondary' | 'tertiary' | 'camera' | 'repair' | 'reset' | 'pause';
export type Dir = 'up' | 'down' | 'left' | 'right';
export type BindAction = Dir | Exclude<Button, 'pause'>;
export type Device = 'keys' | 'pads';
/** Only what the player changed is stored; anything missing uses the default. */
export interface Binds { keys?: Partial<Record<BindAction, string[]>>; pads?: Partial<Record<BindAction, number[]>> }
type Code = string | number;

export const ACTIONS: { id: BindAction; label: string; keys: string[]; /** null = fixed to the stick or triggers. */ pads: number[] | null }[] = [
  { id: 'up', label: 'Accelerate', keys: ['KeyW', 'ArrowUp'], pads: null },
  { id: 'down', label: 'Brake / reverse', keys: ['KeyS', 'ArrowDown'], pads: null },
  { id: 'left', label: 'Steer left', keys: ['KeyA', 'ArrowLeft'], pads: null },
  { id: 'right', label: 'Steer right', keys: ['KeyD', 'ArrowRight'], pads: null },
  { id: 'primary', label: 'Drift', keys: ['ShiftLeft', 'ShiftRight'], pads: [0, 5] },
  { id: 'secondary', label: 'Use item', keys: ['KeyE', 'KeyF', 'ControlLeft', 'ControlRight'], pads: [1, 2] },
  { id: 'camera', label: 'Change camera', keys: ['Space', 'KeyV'], pads: [11] },
  { id: 'repair', label: 'Repair', keys: ['KeyT'], pads: [10] },
  { id: 'tertiary', label: 'Look back', keys: ['KeyQ', 'KeyC'], pads: [3, 4] },
  { id: 'reset', label: 'Respawn', keys: ['KeyR'], pads: [8] },
];
export const MAX_BINDS = 4;

/** Keys the browser or the app needs. */
const RESERVED = /^(Escape|Backquote|F\d+|Meta.*|OS.*|ContextMenu|PrintScreen|Unidentified|)$/;
// Triggers, Start and the d-pad already drive, pause and steer.
const RESERVED_PADS = [6, 7, 9, 12, 13, 14, 15];
export const canBind = (code: Code) => (typeof code === 'string' ? !RESERVED.test(code) : !RESERVED_PADS.includes(code));

export function boundTo(b: Binds, device: Device, id: BindAction): Code[] {
  const fallback = ACTIONS.find((a) => a.id === id)![device] ?? [];
  const own: unknown = b[device]?.[id];
  if (!Array.isArray(own)) return fallback;
  return own.filter((c): c is Code => typeof c === (device === 'keys' ? 'string' : 'number') && canBind(c)).slice(0, MAX_BINDS);
}

/**
 * Put `code` on an action, in place of `old` (null = as an extra one). If
 * another action had it, that action gets `old` in exchange. Returns that action.
 */
export function bind(b: Binds, device: Device, id: BindAction, old: Code | null, code: Code): BindAction | null {
  const all = new Map(ACTIONS.filter((a) => a[device]).map((a) => [a.id, [...boundTo(b, device, a.id)]]));
  const mine = all.get(id);
  if (!mine || !canBind(code) || code === old) return null;
  let from: BindAction | null = null;
  if (mine.includes(code)) {
    if (old !== null) all.set(id, mine.filter((c) => c !== old));
  } else {
    for (const [other, codes] of all) {
      const i = codes.indexOf(code);
      if (i < 0) continue;
      from = other;
      if (old !== null) codes[i] = old;
      else codes.splice(i, 1);
    }
    const i = old === null ? -1 : mine.indexOf(old);
    if (i >= 0) mine[i] = code;
    else if (mine.length < MAX_BINDS) mine.push(code);
  }
  store(b, device, all);
  return from;
}

export function unbind(b: Binds, device: Device, id: BindAction, code: Code) {
  store(b, device, new Map([[id, boundTo(b, device, id).filter((c) => c !== code)]]));
}

function store(b: Binds, device: Device, codes: Map<BindAction, Code[]>) {
  (b as Record<Device, object | undefined>)[device] = { ...b[device], ...Object.fromEntries(codes) };
}

const NAMES: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'Space', Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace', CapsLock: 'Caps Lock',
  ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Left Alt', AltRight: 'Right Alt',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Backslash: '\\', Comma: ',', Period: '.', Slash: '/',
};
const PAD_NAMES: Record<number, string> = { 0: 'A', 1: 'B', 2: 'X', 3: 'Y', 4: 'LB', 5: 'RB', 8: 'Back', 10: 'Left stick press', 11: 'Right stick press', 16: 'Home' };

// Keys are bound by position; on other layouts (AZERTY…) show what is printed on them.
let layout: { get(code: string): string | undefined } | null = null;
if (typeof navigator !== 'undefined') {
  const kb = (navigator as { keyboard?: { getLayoutMap?(): Promise<NonNullable<typeof layout>> } }).keyboard;
  void kb?.getLayoutMap?.().then((m) => { layout = m; }).catch(() => {});
}

export function codeName(code: Code): string {
  if (typeof code === 'number') return PAD_NAMES[code] ?? `Button ${code + 1}`;
  if (NAMES[code] && /^[A-Z↑↓←→]/.test(NAMES[code])) return NAMES[code];
  const printed = layout?.get(code);
  if (printed) return printed.toUpperCase();
  return NAMES[code] ?? code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ');
}

/** Short name for on-screen hints: the first key set, or '' if there is none. */
export function hintFor(b: Binds, device: Device, id: BindAction): string {
  const c = boundTo(b, device, id);
  if (c.includes('ShiftLeft') && c.includes('ShiftRight') && c[0] === 'ShiftLeft') return 'Shift';
  return c.length ? codeName(c[0]) : '';
}
