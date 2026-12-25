/**
 * Controls for one or two players on one device, as the key bits of sim/defs.ts.
 *
 *  One player (alone / online):  WASD or arrows, Space jump, J, F or left mouse button weapon,
 *                                Shift or K skill, E or L power, Q / Tab swap hero, C call, hold R = room again.
 *                                With the mouse, bow and sword go where the mouse points and the keys keep walking.
 *  Two players, one keyboard:    P1 WASD, Space, F or left mouse button weapon, Left Shift or G skill, E power, C call
 *                                P2 arrows, Enter, "." weapon, Right Shift skill, "/" power, "," call
 *  Gamepads: stick or cross, (A) jump, (X) weapon, RB/RT skill, (B)/(Y) power, LB swap, right stick pressed = call, hold View = room again.
 *            The bow follows the right stick, or the left one while the right one rests; LT also pulls it.
 *            With one pad and two players it belongs to player 2.
 *  Touch: a stick, buttons; pull the bow's button in the direction to shoot.
 *  "Up" also jumps, except where up means something else (vines, ropes, aiming).
 *  Of two opposite directions the one pressed last counts.
 */
import { AIM, AIM_AT, ATTACK, CALL, D, JUMP, L, POWER, R, RESET, SKILL, U } from './sim/defs';

export type Slot = 'solo' | 'p1' | 'p2';
interface Keys { up: string[]; down: string[]; left: string[]; right: string[]; jump: string[]; attack: string[]; skill: string[]; power: string[]; swap: string[]; call: string[]; reset: string[] }

const BIND: Record<Slot, Keys> = {
  solo: { up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], jump: ['Space'], attack: ['KeyJ', 'KeyF', 'KeyZ', 'Mouse0'], skill: ['ShiftLeft', 'ShiftRight', 'KeyK', 'KeyX'], power: ['KeyE', 'KeyL', 'Enter'], swap: ['Tab', 'KeyQ'], call: ['KeyC'], reset: ['KeyR'] },
  p1: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], jump: ['Space'], attack: ['KeyF', 'KeyH', 'Mouse0'], skill: ['ShiftLeft', 'KeyG', 'KeyQ'], power: ['KeyE'], swap: [], call: ['KeyC'], reset: ['KeyR'] },
  p2: { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], jump: ['Enter', 'NumpadEnter', 'Numpad0'], attack: ['Period', 'NumpadDecimal'], skill: ['ShiftRight', 'Numpad3'], power: ['Slash', 'Numpad1', 'ControlRight'], swap: [], call: ['Comma', 'Numpad2'], reset: [] },
};
/** What the hints call the keys. */
export const KEY_NAMES: Record<Slot, { move: string; jump: string; attack: string; skill: string; power: string; call: string }> = {
  solo: { move: 'A D', jump: 'Space', attack: 'J', skill: 'Shift', power: 'E', call: 'C' },
  p1: { move: 'A D', jump: 'Space', attack: 'F', skill: 'Shift', power: 'E', call: 'C' },
  p2: { move: '◄ ►', jump: 'Enter', attack: '.', skill: 'Right Shift', power: '/', call: ',' },
};
export const PAD_NAMES = { move: 'stick', jump: 'A', attack: 'X', skill: 'RB', power: 'B', call: 'right stick' };
export const TOUCH_NAMES = { move: 'stick', jump: 'Jump', attack: 'Weapon', skill: 'Skill', power: 'Power', call: 'Hey!' };

const GAME_KEYS = new Set(Object.values(BIND).flatMap((b) => Object.values(b).flat()));

/** A direction (y up) as key bits. */
const aimBits = (x: number, y: number) => AIM | ((Math.round((Math.atan2(y, x) / Math.PI) * 128) & 255) << AIM_AT);

export class RootInput {
  private keys = new Set<string>();
  /** When each key went down, to tell which came last. */
  private since = new Map<string, number>(); private count = 0;
  private wasJump: Record<Slot, boolean> = { solo: false, p1: false, p2: false };
  private owed: Record<Slot, boolean> = { solo: false, p1: false, p2: false };
  /** Pull on the weapon button (touch). */
  private pull = { x: 0, y: 0 };
  /** Pressed since the last frame, so that a very quick tap is never lost. */
  private taps = new Set<string>();
  private touch = { x: 0, y: 0, id: -1 };
  private btn = new Set<string>();
  private btnTap = new Set<string>();
  private wasSwap = false;
  touchRoot: HTMLElement | null = null;
  /** What was used last, for the names in the hints. */
  device: 'keys' | 'pad' | 'touch' = 'keys';
  /** Where the mouse points, seen from the hero of this player; null = nobody aims with it. */
  aim: ((x: number, y: number, slot: Slot) => { x: number; y: number } | null) | null = null;
  private mouse = { x: 0, y: 0 };
  /** Something was pressed (skips stories). */
  onAny: ((code: string) => void) | null = null;

  private down = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    if (!e.repeat) this.onAny?.(e.code);
    if (!GAME_KEYS.has(e.code)) return;
    if (t?.tagName === 'BUTTON' && (e.code === 'Enter' || e.code === 'Space' || e.code === 'Tab')) return;
    if (['Tab', 'Slash', 'Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
    this.device = 'keys';
    if (!e.repeat) { this.taps.add(e.code); this.since.set(e.code, ++this.count); }
    this.keys.add(e.code);
  };
  private up = (e: KeyboardEvent) => { this.keys.delete(e.code); };
  private click = (e: PointerEvent) => {
    this.mouse = { x: e.clientX, y: e.clientY };
    if (e.type === 'pointermove') return;
    if (e.type === 'pointerup') { if (e.button === 0) this.keys.delete('Mouse0'); return; }
    if (e.pointerType !== 'mouse' || e.button !== 0 || (e.target as HTMLElement | null)?.closest?.('button,a,input,select,textarea,[role=dialog],.rlm')) return;
    this.device = 'keys'; this.keys.add('Mouse0'); this.taps.add('Mouse0');
  };
  private blur = () => { this.keys.clear(); this.btn.clear(); this.touch.x = this.touch.y = 0; this.pull = { x: 0, y: 0 }; };

  constructor() {
    addEventListener('keydown', this.down); addEventListener('keyup', this.up); addEventListener('blur', this.blur);
    for (const t of ['pointerdown', 'pointerup', 'pointermove'] as const) addEventListener(t, this.click);
  }

  private pads(): Gamepad[] { return [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p && p.connected); }
  padCount() { return this.pads().length; }

  /** Keys of one player as bits. `upJumps`: "up" is a jump here. `bow`: the weapon is one that aims. */
  read(slot: Slot, upJumps: boolean, bow = false): number {
    const b = BIND[slot], on = (l: string[]) => l.some((c) => this.keys.has(c) || this.taps.has(c));
    let k = (on(b.left) ? L : 0) | (on(b.right) ? R : 0) | (on(b.up) ? U : 0) | (on(b.down) ? D : 0) | (on(b.jump) ? JUMP : 0) | (on(b.attack) ? ATTACK : 0) | (on(b.skill) ? SKILL : 0) | (on(b.power) ? POWER : 0) | (on(b.call) ? CALL : 0) | (on(b.reset) ? RESET : 0);
    const last = (l: string[]) => Math.max(0, ...l.map((c) => (this.keys.has(c) || this.taps.has(c) ? this.since.get(c) ?? 0 : 0)));
    if ((k & (L | R)) === (L | R)) k &= last(b.left) > last(b.right) ? ~R : ~L;
    if ((k & (U | D)) === (U | D)) k &= last(b.up) > last(b.down) ? ~D : ~U;
    const at = slot !== 'p2' && (this.keys.has('Mouse0') || this.taps.has('Mouse0')) ? this.aim?.(this.mouse.x, this.mouse.y, slot) : null;
    if (at) k |= aimBits(at.x, at.y);
    if (k & U && upJumps && !(bow && k & ATTACK && !at)) k |= JUMP;
    // Space while "up" is still held is a new jump.
    if (this.owed[slot]) { this.owed[slot] = false; k |= JUMP; }
    else if (this.wasJump[slot] && k & JUMP && b.jump.some((c) => this.taps.has(c))) { k &= ~JUMP; this.owed[slot] = true; }
    this.wasJump[slot] = (k & JUMP) !== 0;
    const pads = this.pads(), mine = slot === 'solo' ? pads : pads.length === 1 ? (slot === 'p2' ? pads : []) : [pads[slot === 'p1' ? 0 : 1]].filter(Boolean);
    for (const p of mine) {
      const x = p.axes[0] ?? 0, y = p.axes[1] ?? 0, far = Math.hypot(x, y) > 0.35, h = (i: number) => !!p.buttons[i]?.pressed;
      let kk = ((far && x < -0.33) || h(14) ? L : 0) | ((far && x > 0.33) || h(15) ? R : 0) | ((far && y < -0.42) || h(12) ? U : 0) | ((far && y > 0.42) || h(13) ? D : 0) | (h(0) ? JUMP : 0) | (h(2) || h(6) ? ATTACK : 0) | (h(5) || h(7) ? SKILL : 0) | (h(1) || h(3) ? POWER : 0) | (h(11) ? CALL : 0) | (h(8) ? RESET : 0);
      if (kk) this.device = 'pad';
      if (bow && kk & ATTACK) {
        const rx = p.axes[2] ?? 0, ry = p.axes[3] ?? 0;
        if (Math.hypot(rx, ry) > 0.4) kk |= aimBits(rx, -ry);
        else if (Math.hypot(x, y) > 0.5) kk = (kk & ~(L | R | U | D)) | aimBits(x, -y);
      }
      k |= kk;
    }
    if (slot === 'solo' && this.touchRoot) {
      const t = this.touch, h = (n: string) => this.btn.has(n) || this.btnTap.has(n);
      k |= (t.x < -0.32 ? L : 0) | (t.x > 0.32 ? R : 0) | (t.y > 0.45 ? U : 0) | (t.y < -0.45 ? D : 0) | (h('jump') ? JUMP : 0) | (h('attack') ? ATTACK : 0) | (h('skill') ? SKILL : 0) | (h('power') ? POWER : 0) | (h('call') ? CALL : 0) | (h('reset') ? RESET : 0);
      if (bow && h('attack') && Math.hypot(this.pull.x, this.pull.y) > 16) k |= aimBits(this.pull.x, this.pull.y);
    }
    if ((k & (L | R)) === (L | R)) k &= ~(L | R);
    return k;
  }
  /** Swap key pressed since last time (one player only). */
  swap(): boolean {
    const now = BIND.solo.swap.some((c) => this.keys.has(c) || this.taps.has(c)) || this.btn.has('swap') || this.btnTap.has('swap') || this.pads().some((p) => p.buttons[4]?.pressed);
    const hit = now && !this.wasSwap;
    this.wasSwap = now;
    return hit;
  }
  /** Call after each frame that has read the keys. */
  next() { this.taps.clear(); this.btnTap.clear(); }

  buildTouch(parent: HTMLElement, swap: boolean, names: { attack: string; skill: string; power: string }) {
    this.touchRoot?.remove();
    const root = document.createElement('div');
    root.className = 'rl-touch';
    const zone = document.createElement('div'), ring = document.createElement('div'), knob = document.createElement('div');
    zone.className = 'rl-zone'; ring.className = 'rl-ring'; knob.className = 'rl-knob';
    ring.appendChild(knob); zone.appendChild(ring); root.appendChild(zone);
    let ox = 0, oy = 0;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== this.touch.id) return;
      const dx = (e.clientX - ox) / 46, dy = (e.clientY - oy) / 46, l = Math.max(1, Math.hypot(dx, dy));
      this.touch.x = dx / l; this.touch.y = -dy / l;
      knob.style.transform = `translate(${(dx / l) * 38}px, ${(dy / l) * 38}px)`;
    };
    zone.addEventListener('pointerdown', (e) => {
      e.preventDefault(); zone.setPointerCapture(e.pointerId); this.device = 'touch'; this.touch.id = e.pointerId;
      // The stick appears where the thumb lands.
      const r = zone.getBoundingClientRect(); ox = Math.max(r.left + 66, e.clientX); oy = Math.min(r.bottom - 66, e.clientY);
      ring.style.left = `${ox - r.left}px`; ring.style.top = `${oy - r.top}px`; ring.classList.add('on');
      move(e);
    });
    zone.addEventListener('pointermove', move);
    const end = (e: PointerEvent) => { if (e.pointerId !== this.touch.id) return; this.touch = { x: 0, y: 0, id: -1 }; knob.style.transform = ''; ring.classList.remove('on'); };
    zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
    const pads = document.createElement('div');
    pads.className = 'rl-pads';
    const mk = (id: string, label: string) => {
      const b = document.createElement('button');
      let from = { x: 0, y: 0 };
      b.className = `rl-pad ${id}`; b.textContent = label; b.type = 'button';
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); b.setPointerCapture(e.pointerId); this.device = 'touch'; this.btn.add(id); this.btnTap.add(id); b.classList.add('on'); if (id === 'attack') { from = { x: e.clientX, y: e.clientY }; this.pull = { x: 0, y: 0 }; } });
      if (id === 'attack') b.addEventListener('pointermove', (e) => { if (this.btn.has(id)) this.pull = { x: e.clientX - from.x, y: from.y - e.clientY }; });
      const up = () => { this.btn.delete(id); b.classList.remove('on'); };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      pads.appendChild(b);
      return b;
    };
    mk('jump', 'Jump'); mk('attack', names.attack); mk('skill', names.skill); mk('power', names.power); mk('reset', '↺'); if (swap) mk('swap', 'Swap'); else mk('call', 'Hey!');
    root.appendChild(pads);
    parent.appendChild(root);
    this.touchRoot = root;
  }
  setTouchNames(attack: string, skill: string, power: string, hero: number) {
    const r = this.touchRoot; if (!r) return;
    r.querySelector('.attack')!.textContent = attack; r.querySelector('.skill')!.textContent = skill; r.querySelector('.power')!.textContent = power; r.dataset.hero = String(hero);
  }

  dispose() {
    removeEventListener('keydown', this.down); removeEventListener('keyup', this.up); removeEventListener('blur', this.blur);
    for (const t of ['pointerdown', 'pointerup', 'pointermove'] as const) removeEventListener(t, this.click);
    this.touchRoot?.remove(); this.touchRoot = null; this.onAny = null;
  }
}

export function wantsTouch(setting: 'auto' | 'on' | 'off' = 'auto') {
  if (setting !== 'auto') return setting === 'on';
  return matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches);
}
