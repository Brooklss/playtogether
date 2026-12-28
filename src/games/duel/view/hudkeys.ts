/**
 * Keys and buttons drawn as the thing you press: a key cap for the keyboard,
 * a round button for a gamepad, the on-screen button for touch, and a stick
 * with an arrow for directions.
 */
import { h } from '../../../platform/ui/dom';

export type Labels = Record<'move' | 'jump' | 'crouch' | 'light' | 'heavy' | 'special' | 'block', string> & { /** One-press dash and dodge, if they have a button. */ dash?: string; dodge?: string };
/** What a side needs to know to be prompted: null = nobody on this device plays it. */
export interface SideKeys { keys: Labels; touch: boolean; /** The labels are a gamepad's. */ pad?: boolean; /** Holding a button is enough in a clash. */ hold?: boolean }
export type KeyKind = 'light' | 'heavy' | 'special' | 'block' | '';
export type Dir = 'left' | 'right' | 'up' | 'down';

const PAD_FACE: Record<string, string> = { 'Ⓐ': 'A', 'Ⓑ': 'B', 'Ⓧ': 'X', 'Ⓨ': 'Y', '✕': '✕', '○': '○', '□': '□', '△': '△' };
/** Shoulder buttons and triggers: a wide, dark key. */
const SHOULDER = /^(L[BT123]|R[BT123]|Z?[LR]|View|Create|D-pad.?|Stick.?|B\d+)$/;
const WORD: Record<string, 1> = { Light: 1, Heavy: 1, Special: 1, Block: 1, Use: 1, Burst: 1, Dash: 1, Dodge: 1 };
const ANGLE: Record<Dir, number> = { up: 0, right: 90, down: 180, left: 270 };

/** One key as a button; long labels show their first alternative. */
export function key(kind: KeyKind, label: string, pad?: boolean): HTMLElement {
  const t = label.split(' / ')[0], face = PAD_FACE[t], shoulder = pad ?? (t.length > 1 && SHOULDER.test(t));
  return h('span', { class: `dl-key ${kind}${face ? ' pad' : WORD[t] ? ' tap' : shoulder ? ' sh' : ''}` }, face ?? t);
}

export const onPad = (k: SideKeys) => k.pad ?? k.keys.light in PAD_FACE;

/** A direction: the letter on a keyboard, a pushed stick on a gamepad or a touch screen. */
export function dirKey(dir: Dir, k: SideKeys | null): HTMLElement {
  if (k && !k.touch && !onPad(k)) {
    const [l, r] = k.keys.move.split(' / ')[0].split(' ');
    return key('', dir === 'left' ? l : dir === 'right' ? r : dir === 'up' ? k.keys.jump : k.keys.crouch);
  }
  return h('span', { class: 'dl-key stick', title: dir }, h('i', { style: `transform:rotate(${ANGLE[dir]}deg)` }));
}

export const KEY_CSS = `
.dl-key { display:inline-grid; place-items:center; justify-content:center; min-width:1.75em; height:1.7em; padding:0 .42em .12em; border-radius:.24em; background:linear-gradient(180deg, #fdfeff 0%, #dde2e9 70%, #c3cad4 100%); border:1px solid #05070a; box-shadow:inset 0 1px 0 #fff, inset 0 -.17em 0 var(--k, #8d97a5); color:#10141b; text-shadow:none; font-family:var(--display); font-style:normal; font-weight:800; line-height:1; letter-spacing:.01em; white-space:nowrap; }
.dl-key.light { --k:#2f9be0; } .dl-key.heavy { --k:#e0452f; } .dl-key.special { --k:#8a5be0; } .dl-key.block { --k:#5f6d80; }
.dl-key.pad, .dl-key.stick { width:1.7em; min-width:0; padding:0; border-radius:50%; background:radial-gradient(circle at 40% 25%, #59626f, #1d2128 70%); color:#fff; box-shadow:inset 0 1px 0 rgba(255,255,255,.4), inset 0 0 0 .13em var(--k, #7e8998); }
.dl-key.sh { background:linear-gradient(180deg, #59626f, #1d2128 75%); color:#fff; border-radius:.5em .5em .24em .24em; box-shadow:inset 0 1px 0 rgba(255,255,255,.4), inset 0 0 0 .1em var(--k, #7e8998); }
.dl-key.tap { height:1.6em; border-radius:.8em; padding:0 .7em; background:var(--k, #8b6a17); color:#fff; text-transform:uppercase; font-size:.8em; letter-spacing:.05em; box-shadow:inset 0 1px 0 rgba(255,255,255,.5), inset 0 0 0 1px rgba(255,255,255,.25); }
.dl-key.stick i { width:100%; height:100%; display:grid; place-items:center; }
.dl-key.stick i::before { content:''; border:.3em solid transparent; border-top-width:0; border-bottom:.46em solid #fff; transform:translateY(-.2em); }
`;
