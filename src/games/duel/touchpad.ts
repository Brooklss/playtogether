/**
 * Crownbreakers on glass. The left thumb has a stick: put down on it, it works
 * at once like a d-pad; put down anywhere else on that side, it comes to the
 * thumb. The right thumb has four buttons; between Light and Heavy, and between
 * Block and Special, is a strip that presses both. Dash and Dodge have buttons
 * of their own, because double taps on glass are easily missed. Any number of
 * fingers at once.
 */
import type { PadDirs } from '../../platform/input/pads';

export type TouchAction = 'light' | 'heavy' | 'special' | 'block' | 'dash' | 'dodge';

/** Pixels: the still middle, how much further up and down ask for, how far the thumb goes before the stick follows it. */
export const STICK_PX = { dead: 13, up: 22, down: 17, reach: 54 };

/** Eight directions from the thumb's distance to the middle. Sideways is widest and up narrowest: running never turns into a hop. */
export function stickDirs(dx: number, dy: number): PadDirs {
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (Math.hypot(dx, dy) < STICK_PX.dead) return { x: 0, up: false, down: false };
  return {
    x: ax > 8 && ax > ay * 0.45 ? (dx < 0 ? -1 : 1) : 0,
    up: dy < 0 && ay > STICK_PX.up && ay > ax * 0.7,
    down: dy > 0 && ay > STICK_PX.down && ay > ax * 0.55,
  };
}

export interface Spot { id: TouchAction; x: number; y: number; r: number }
/** Half the width of the strip between two buttons that presses both. */
export const SEAM = 15;
const PAIRS: [TouchAction, TouchAction][] = [['light', 'heavy'], ['block', 'special']];

/** What a finger landing at (x, y) presses: one button, the pair it landed between, or nothing. */
export function touched(x: number, y: number, spots: readonly Spot[]): TouchAction[] {
  for (const [a, b] of PAIRS) {
    const p = spots.find((s) => s.id === a), q = spots.find((s) => s.id === b);
    if (p && q && Math.abs(x - (p.x + q.x) / 2) <= SEAM && Math.abs(y - (p.y + q.y) / 2) <= Math.min(p.r, q.r)) return [a, b];
  }
  let best: Spot | null = null, near = Infinity;
  for (const s of spots) { const d = Math.hypot(x - s.x, y - s.y) - s.r; if (d < near) { near = d; best = s; } }
  return best && near <= 9 ? [best.id] : [];
}
/** A finger sliding on: the button it is well inside of now, else what it had. */
export function slid(x: number, y: number, spots: readonly Spot[], had: TouchAction[]): TouchAction[] {
  if (had.length > 1) return had;
  const s = spots.find((q) => Math.hypot(x - q.x, y - q.y) <= q.r - 7);
  return s ? [s.id] : had;
}

const el = (cls: string, text = '') => { const e = document.createElement('div'); e.className = cls; e.textContent = text; return e; };

export class TouchPad {
  readonly root = el('dl-touch');
  dirs: PadDirs = { x: 0, up: false, down: false };
  /** Held now, and pressed since the last look (a tap can be over before the next tick). */
  private fingers = new Map<number, TouchAction[]>();
  private tapped = new Set<TouchAction>();
  private tapDirs: PadDirs | null = null;
  private stick = el('dl-stick'); private knob = el('dl-knob'); private zone = el('dl-zone'); private pad = el('dl-tbtns');
  private btn = new Map<TouchAction, HTMLElement>(); private seams: HTMLElement[] = [];
  private pointer = -1; private cx = 0; private cy = 0; private liftedAt = -1e9; private home: ReturnType<typeof setTimeout> | null = null;

  constructor(parent: HTMLElement) {
    this.stick.append(el('dl-arrows'), this.knob);
    for (const [id, name] of [['dash', 'Dash'], ['dodge', 'Dodge'], ['block', 'Block'], ['special', 'Special'], ['light', 'Light'], ['heavy', 'Heavy']] as const) {
      const b = el(`dl-tbtn ${id}`, name);
      b.setAttribute('role', 'button'); b.setAttribute('aria-label', name);
      this.btn.set(id, b); this.pad.append(b);
    }
    this.seams = [el('dl-seam bs', 'Burst'), el('dl-seam lh', 'Use')];
    this.pad.append(...this.seams);
    this.root.append(this.zone, this.stick, this.pad);
    parent.append(this.root);

    this.zone.addEventListener('pointerdown', this.stickDown);
    this.zone.addEventListener('pointermove', this.stickMove);
    this.pad.addEventListener('pointerdown', this.padDown);
    this.pad.addEventListener('pointermove', this.padMove);
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) { this.zone.addEventListener(t, this.stickUp); this.pad.addEventListener(t, this.padUp); }
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  held(a: TouchAction): boolean {
    if (this.tapped.has(a)) return true;
    for (const f of this.fingers.values()) if (f.includes(a)) return true;
    return false;
  }
  get active() { return this.pointer >= 0 || this.fingers.size > 0 || this.tapped.size > 0 || !!this.tapDirs; }
  /** The stick now, or where it was flicked to since the last look. */
  takeDirs(): PadDirs { const d = this.tapDirs ?? this.dirs; this.tapDirs = null; return d; }
  /** One tick has seen the taps. */
  seen() { this.tapped.clear(); }

  release() { this.fingers.clear(); this.tapped.clear(); this.tapDirs = null; this.dropStick(); this.light(); }

  // ---------------------------------------------------------------- stick

  private capture(on: HTMLElement, id: number) { try { on.setPointerCapture(id); } catch { /* a scripted pointer */ } }

  private stickDown = (e: PointerEvent) => {
    e.preventDefault();
    if (this.pointer >= 0) return;
    this.pointer = e.pointerId;
    this.capture(this.zone, e.pointerId);
    if (this.home) { clearTimeout(this.home); this.home = null; }
    const r = this.stick.getBoundingClientRect(), z = this.zone.getBoundingClientRect(), half = r.width / 2;
    this.cx = r.left + half; this.cy = r.top + half;
    // On the stick, or tapping again where it just was: it stays put, so a tap at its edge is a direction.
    const near = Math.hypot(e.clientX - this.cx, e.clientY - this.cy);
    if (near > half * (performance.now() - this.liftedAt < 450 ? 1.35 : 1.05)) {
      const pad = 6;
      this.shift(Math.min(z.right - 20, Math.max(z.left + half + pad, e.clientX)) - this.cx, Math.min(z.bottom - half - pad, e.clientY) - this.cy);
    }
    this.zoneMoved(e);
  };
  private stickMove = (e: PointerEvent) => { if (e.pointerId === this.pointer) this.zoneMoved(e); };
  private zoneMoved(e: PointerEvent) {
    let dx = e.clientX - this.cx, dy = e.clientY - this.cy;
    const l = Math.hypot(dx, dy), over = l - STICK_PX.reach;
    // Past its edge the stick comes along, so that turning round is always a short way. (Not when it was only tapped there.)
    if (over > 0) {
      if (e.type === 'pointermove') this.shift((dx / l) * over, (dy / l) * over);
      dx *= STICK_PX.reach / l; dy *= STICK_PX.reach / l;
    }
    const d = stickDirs(dx, dy);
    if (e.type === 'pointerdown' && (d.x || d.up || d.down)) this.tapDirs = d;
    this.dirs = d;
    this.knob.style.transform = `translate(${Math.round(dx * 0.7)}px, ${Math.round(dy * 0.7)}px)`;
    this.point();
  }
  private shift(dx: number, dy: number) {
    this.cx += dx; this.cy += dy;
    const r = this.root.getBoundingClientRect(), half = this.stick.offsetWidth / 2;
    this.stick.style.left = `${this.cx - r.left - half}px`; this.stick.style.top = `${this.cy - r.top - half}px`; this.stick.style.bottom = 'auto';
  }
  private stickUp = (e: PointerEvent) => {
    if (e.pointerId !== this.pointer) return;
    this.liftedAt = performance.now();
    this.dropStick();
    this.home = setTimeout(() => { this.home = null; this.stick.style.left = this.stick.style.top = this.stick.style.bottom = ''; }, 500);
  };
  private dropStick() { this.pointer = -1; this.dirs = { x: 0, up: false, down: false }; this.knob.style.transform = ''; this.point(); }
  private point() { const d = this.dirs; const thin = this.stick.classList.contains('thin'); this.stick.className = `dl-stick${thin ? ' thin' : ''}${d.x < 0 ? ' l' : d.x > 0 ? ' r' : ''}${d.up ? ' u' : ''}${d.down ? ' d' : ''}`; }

  // ---------------------------------------------------------------- buttons

  private spots(): Spot[] {
    return [...this.btn].map(([id, b]) => { const r = b.getBoundingClientRect(); return { id, x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 }; });
  }
  private set(id: number, a: TouchAction[]) {
    const had = this.fingers.get(id) ?? [];
    for (const x of a) if (!had.includes(x)) this.tapped.add(x);
    this.fingers.set(id, a);
    this.light();
  }
  private padDown = (e: PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    this.capture(this.pad, e.pointerId);
    const a = touched(e.clientX, e.clientY, this.spots());
    if (a.length) this.set(e.pointerId, a);
  };
  private padMove = (e: PointerEvent) => {
    const had = this.fingers.get(e.pointerId);
    if (!had) return;
    const a = slid(e.clientX, e.clientY, this.spots(), had);
    if (a !== had && a[0] !== had[0]) this.set(e.pointerId, a);
  };
  private padUp = (e: PointerEvent) => { if (this.fingers.delete(e.pointerId)) this.light(); };
  private light() {
    const on = new Set([...this.fingers.values()].flat());
    for (const [id, b] of this.btn) b.classList.toggle('on', on.has(id));
    this.seams[0].classList.toggle('on', on.has('block') && on.has('special')); this.seams[1].classList.toggle('on', on.has('light') && on.has('heavy'));
  }

  /** Whoever fights behind the controls is seen through them. `boxes` = the fighters on the screen. */
  seeThrough(boxes: readonly { left: number; top: number; right: number; bottom: number }[]) {
    for (const e of [this.stick, this.pad]) {
      const r = e.getBoundingClientRect();
      e.classList.toggle('thin', boxes.some((b) => b.right > r.left && b.left < r.right && b.bottom > r.top + 6 && b.top < r.bottom));
    }
  }

  dispose() { if (this.home) clearTimeout(this.home); this.root.remove(); }
}
