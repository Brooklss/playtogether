/**
 * Menus by gamepad: the stick or d-pad moves between buttons, Ⓐ presses, Ⓑ goes
 * back. Works in any dialog, on the home and lobby screens, and on whatever a
 * running game marks with `data-pad-menu`; while a game is being played it does
 * nothing at all.
 */
import { PAD, padDirs, padDown, type PadDirs, type PadLike } from './pads';

export interface Box { left: number; top: number; right: number; bottom: number }
type Way = 'left' | 'right' | 'up' | 'down';

/** The nearest box in a direction (index), or -1. Straight ahead beats close but off to the side. */
export function nextBox(from: Box, boxes: readonly Box[], way: Way): number {
  const flat = way === 'left' || way === 'right', sign = way === 'right' || way === 'down' ? 1 : -1;
  const mid = (b: Box) => [(b.left + b.right) / 2, (b.top + b.bottom) / 2];
  const [fx, fy] = mid(from);
  let best = -1, cost = Infinity;
  boxes.forEach((b, i) => {
    const [x, y] = mid(b), along = (flat ? x - fx : y - fy) * sign;
    if (along < 4) return;
    // Sideways distance only counts where the two do not overlap.
    const gap = flat ? Math.max(0, b.top - from.bottom, from.top - b.bottom) : Math.max(0, b.left - from.right, from.left - b.right);
    if (flat && gap > 0 && gap > along) return;
    const c = along + gap * 2.5 + Math.abs(flat ? y - fy : x - fx) * 0.15;
    if (c < cost) { cost = c; best = i; }
  });
  return best;
}

const CAN = 'button:not([disabled]), select:not([disabled]), input:not([disabled]), a[href], [tabindex="0"]';
const FIRST = 380, AGAIN = 120;

export class PadNav {
  private dirs = new Map<number, PadDirs>();
  private held = new Set<string>();
  private next = 0;
  private at: HTMLElement | null = null;
  constructor(private root: HTMLElement) {}

  /** Once per frame. `deaf` = watch what is held, but do nothing. */
  update(pads: readonly PadLike[], deaf: boolean) {
    if (!pads.length) { this.held.clear(); return; }
    const now = new Set<string>();
    for (const p of pads) {
      const d = padDirs(p, this.dirs.get(p.index));
      this.dirs.set(p.index, d);
      if (d.x) now.add(d.x < 0 ? 'left' : 'right');
      if (d.up) now.add('up'); if (d.down) now.add('down');
      if (padDown(p, PAD.a)) now.add('ok'); if (padDown(p, PAD.b)) now.add('back');
    }
    const fresh = [...now].filter((k) => !this.held.has(k)), t = performance.now();
    this.held = now;
    if (!now.size || deaf) return;
    let go = fresh[0];
    if (go) this.next = t + FIRST;
    else if (t >= this.next) { go = [...now].find((k) => k !== 'ok' && k !== 'back') ?? ''; this.next = t + AGAIN; }
    if (!go) return;
    const scope = this.scope();
    if (!scope) return;
    if (go === 'back') { if (scope.classList.contains('modal-back')) { this.at = null; scope.click(); } return; }
    const all = [...scope.querySelectorAll<HTMLElement>(CAN)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; });
    if (!all.length) return;
    const on = document.activeElement as HTMLElement | null, cur = on && all.includes(on) ? on : this.at && all.includes(this.at) ? this.at : null;
    if (!cur) { this.focus(all.find((e) => e.classList.contains('primary')) ?? all[0]); return; }
    if (go === 'ok') { this.focus(cur); this.press(cur); return; }
    if (cur instanceof HTMLInputElement && cur.type === 'range' && (go === 'left' || go === 'right')) { this.turn(cur, go === 'right'); return; }
    const i = nextBox(cur.getBoundingClientRect(), all.map((e) => e.getBoundingClientRect()), go as Way);
    this.focus(i >= 0 ? all[i] : cur);
  }

  /** Is there a menu in front? */
  get inMenu() { return !!this.scope(); }

  /** The menu in front, or null while somebody is playing. */
  private scope(): HTMLElement | null {
    const modals = this.root.querySelectorAll<HTMLElement>('.modal-back');
    if (modals.length) return modals[modals.length - 1];
    const marked = this.root.querySelector<HTMLElement>('[data-pad-menu]');
    if (marked) return marked;
    const hud = this.root.querySelector('#hud');
    return hud?.childElementCount ? null : this.root.querySelector<HTMLElement>('#ui');
  }

  private focus(e: HTMLElement) {
    this.at?.classList.remove('pad-focus');
    this.at = e;
    e.classList.add('pad-focus');
    e.addEventListener('blur', () => e.classList.remove('pad-focus'), { once: true });
    e.focus({ preventScroll: true });
    e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  private press(e: HTMLElement) {
    if (e instanceof HTMLSelectElement) { e.selectedIndex = (e.selectedIndex + 1) % Math.max(1, e.options.length); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return; }
    if (e instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit'].includes(e.type)) return; // text needs a keyboard
    e.click();
  }
  private turn(e: HTMLInputElement, up: boolean) { if (up) e.stepUp(); else e.stepDown(); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }
}
