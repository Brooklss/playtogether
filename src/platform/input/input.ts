/**
 * Unified input: keyboard, gamepad and touch all map onto the same small set
 * of generic actions so every game gets all three for free.
 *
 *   axes:    moveX (-1 left .. 1 right), moveY (-1 down .. 1 up),
 *            throttle (0..1), brake (0..1)
 *   buttons: primary, secondary, tertiary, camera, repair, reset, pause
 *
 * Default keyboard: WASD/arrows, Shift = primary, E/F/Ctrl = secondary,
 * Q/C = tertiary, Space/V = camera, T = repair, R = reset, Esc = pause.
 * Players can change all but Esc in Settings (see bindings.ts).
 */
import { touchScreen } from './touch';
import { connectedPads } from './pads';
import { PadNav } from './padnav';
import { ACTIONS, boundTo, hintFor, type BindAction, type Binds, type Button, type Device, type Dir } from './bindings';
export type { Button } from './bindings';
export type Axis = 'moveX' | 'moveY' | 'throttle' | 'brake';

const isDir = (id: BindAction): id is Dir => id === 'up' || id === 'down' || id === 'left' || id === 'right';

export interface TouchButtonDef {
  label: string;
  /** Button to press, or an axis to hold at 1. */
  action: Button | 'throttle' | 'brake';
  /** Bigger button. */
  big?: boolean;
}

export interface TouchLayout {
  /** Left side horizontal steering pad. */
  steer: boolean;
  buttons: TouchButtonDef[];
}

export class Input {
  enabled = true;
  /** 'keyboard' | 'gamepad' | 'touch' — last device used (for UI hints). */
  lastDevice: 'keyboard' | 'gamepad' | 'touch' = 'keyboard';

  private dirs = { up: false, down: false, left: false, right: false };
  private keyButtons = new Set<Button>();
  private padButtons = new Set<Button>();
  private touchButtons = new Set<Button>();
  private touchAxes = { throttle: 0, brake: 0, moveX: 0 };
  private padAxes = { moveX: 0, moveY: 0, throttle: 0, brake: 0 };
  private latched = new Set<Button>();
  private prevHeld = new Set<Button>();
  private prevPads = new Set<number>();
  private globalKeys = new Map<string, () => void>();
  private touchRoot: HTMLDivElement | null = null;
  private touchMode: 'auto' | 'on' | 'off' = 'auto';
  private layout: TouchLayout | null = null;

  private binds: Binds = {};
  private keyDirs = new Map<string, Dir>();
  private keyMap = new Map<string, Button>();
  private padMap: [number, Button][] = [];
  private onPad: ((index: number) => void) | null = null;

  /** Menus by gamepad: see padnav.ts. */
  private nav: PadNav;

  constructor(private uiRoot: HTMLElement) {
    this.nav = new PadNav(uiRoot);
    this.setBinds({});
    addEventListener('keydown', (e) => this.onKey(e, true));
    addEventListener('keyup', (e) => this.onKey(e, false));
    addEventListener('blur', () => this.releaseAll());
    addEventListener('touchstart', () => (this.lastDevice = 'touch'), { passive: true });
  }

  /** Use the player's own keys and gamepad buttons. */
  setBinds(binds: Binds) {
    this.releaseAll();
    this.binds = binds;
    this.keyDirs.clear();
    this.keyMap = new Map([['Escape', 'pause']]);
    this.padMap = [[9, 'pause']];
    for (const { id } of ACTIONS) {
      for (const c of boundTo(binds, 'keys', id) as string[]) {
        if (isDir(id)) this.keyDirs.set(c, id);
        else this.keyMap.set(c, id);
      }
      if (!isDir(id)) for (const c of boundTo(binds, 'pads', id) as number[]) this.padMap.push([c, id]);
    }
  }

  /** Name of the key (or gamepad button) for an action, for on-screen hints. */
  hint(id: BindAction, device: Device = 'keys') {
    return hintFor(this.binds, device, id);
  }

  /**
   * Hand every key (or gamepad button) press to `fn` instead of the game until
   * the returned function is called. Esc gives null.
   */
  capture(device: Device, fn: (code: string | number | null) => void): () => void {
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.code === 'Escape') fn(null);
      else if (device === 'keys') fn(e.code);
    };
    addEventListener('keydown', onKey, true);
    this.onPad = device === 'pads' ? fn : () => {};
    return () => {
      removeEventListener('keydown', onKey, true);
      this.onPad = null;
    };
  }

  /** Register a key that works everywhere (e.g. F3 for stats). */
  onGlobalKey(code: string, fn: () => void) {
    this.globalKeys.set(code, fn);
  }

  private typingInField(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  }

  private onKey(e: KeyboardEvent, down: boolean) {
    if (down && this.globalKeys.has(e.code) && !this.typingInField(e)) {
      e.preventDefault();
      this.globalKeys.get(e.code)!();
      return;
    }
    if (this.typingInField(e)) return;
    const dir = this.keyDirs.get(e.code);
    const btn = this.keyMap.get(e.code);
    if (dir || btn) {
      this.lastDevice = 'keyboard';
      if (this.enabled && e.code !== 'Escape') e.preventDefault();
    }
    if (dir) this.dirs[dir] = down;
    if (btn) {
      if (down) {
        this.keyButtons.add(btn);
        // Latch here, not when polling: a quick tap can start and end within one frame.
        if (!e.repeat) this.latched.add(btn);
      } else this.keyButtons.delete(btn);
    }
  }

  private releaseAll() {
    this.dirs = { up: false, down: false, left: false, right: false };
    this.keyButtons.clear();
    this.touchButtons.clear();
    this.touchAxes = { throttle: 0, brake: 0, moveX: 0 };
  }

  /** Poll gamepads and compute button edges. Call once per frame. */
  update() {
    this.padButtons.clear();
    this.padAxes = { moveX: 0, moveY: 0, throttle: 0, brake: 0 };
    const pads = connectedPads();
    const down = new Set<number>();
    for (const pad of pads) {
      const dz = (v: number) => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85);
      const ax = dz(pad.axes[0] ?? 0);
      const ay = dz(pad.axes[1] ?? 0);
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      const dpad = (i: number) => (pad.buttons[i]?.pressed ? 1 : 0);
      const mx = ax || dpad(15) - dpad(14);
      const my = -ay || dpad(12) - dpad(13);
      if (mx || my || rt > 0.05 || lt > 0.05) this.lastDevice = 'gamepad';
      this.padAxes.moveX = clamp1(this.padAxes.moveX + mx);
      this.padAxes.moveY = clamp1(this.padAxes.moveY + my);
      this.padAxes.throttle = Math.max(this.padAxes.throttle, rt);
      this.padAxes.brake = Math.max(this.padAxes.brake, lt);
      pad.buttons.forEach((b, i) => { if (b.pressed) down.add(i); });
      for (const [i, b] of this.padMap) {
        if (pad.buttons[i]?.pressed) {
          this.padButtons.add(b);
          this.lastDevice = 'gamepad';
        }
      }
    }
    // Gamepads have no press events: compare with the last frame. (Keys and touch latch themselves.)
    const held = new Set<Button>(this.padButtons);
    const choosing = this.onPad;
    for (const b of held) if (!choosing && !this.prevHeld.has(b)) this.latched.add(b);
    this.prevHeld = held;
    const pressed = [...down].find((i) => !this.prevPads.has(i));
    this.prevPads = down;
    if (choosing && pressed !== undefined) {
      choosing(pressed);
      // The button just chosen is still down: it must not count as a press of its new action.
      for (const [i, b] of this.padMap) if (down.has(i)) this.prevHeld.add(b);
    }
    // (while a button is being chosen, the pad does nothing else)
    this.nav.update(pads, !!choosing || !!this.onPad);
  }

  /** A menu is in front, not a game being played. */
  get inMenu() { return this.nav.inMenu; }

  /** Press a button from code (a pulled gamepad opens the menu). */
  press(b: Button) { this.latched.add(b); }

  held(b: Button): boolean {
    if (!this.enabled) return false;
    return this.keyButtons.has(b) || this.padButtons.has(b) || this.touchButtons.has(b);
  }

  /** True once per physical press (latched until read). */
  consume(b: Button): boolean {
    const had = this.latched.has(b);
    this.latched.delete(b);
    return had && this.enabled;
  }

  axis(a: Axis): number {
    if (!this.enabled) return 0;
    const d = this.dirs;
    switch (a) {
      case 'moveX':
        return clamp1((d.right ? 1 : 0) - (d.left ? 1 : 0) + this.padAxes.moveX + this.touchAxes.moveX);
      case 'moveY':
        return clamp1((d.up ? 1 : 0) - (d.down ? 1 : 0) + this.padAxes.moveY);
      case 'throttle':
        return Math.min(1, (d.up ? 1 : 0) + this.padAxes.throttle + this.touchAxes.throttle);
      case 'brake':
        return Math.min(1, (d.down ? 1 : 0) + this.padAxes.brake + this.touchAxes.brake);
    }
  }

  // ------------------------------------------------------------------ touch

  setTouchMode(mode: 'auto' | 'on' | 'off') {
    this.touchMode = mode;
    this.renderTouch();
  }

  /** Games call this with their touch layout (null = hide controls). */
  setTouchLayout(layout: TouchLayout | null) {
    this.layout = layout;
    this.renderTouch();
  }

  private touchWanted() {
    if (this.touchMode === 'on') return true;
    if (this.touchMode === 'off') return false;
    return touchScreen();
  }

  private renderTouch() {
    this.touchRoot?.remove();
    this.touchRoot = null;
    this.touchButtons.clear();
    this.touchAxes = { throttle: 0, brake: 0, moveX: 0 };
    const show = !!(this.layout && this.touchWanted());
    document.documentElement.classList.toggle('touch-ui', show);
    if (!show || !this.layout) return;
    const root = document.createElement('div');
    root.className = 'touch-controls';
    const pauseBtn = document.createElement('button');
    pauseBtn.className = 'touch-pause';
    pauseBtn.type = 'button';
    pauseBtn.setAttribute('aria-label', 'Menu');
    pauseBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="3" y="2.5" width="3.5" height="11" rx="1"/><rect x="9.5" y="2.5" width="3.5" height="11" rx="1"/></svg>';
    pauseBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (e.pointerType === 'touch') this.lastDevice = 'touch';
      this.latched.add('pause');
    });
    root.appendChild(pauseBtn);
    if (this.layout.steer) {
      const pad = document.createElement('div');
      pad.className = 'touch-steer';
      pad.innerHTML = '<span>◀</span><div class="touch-knob"></div><span>▶</span>';
      const knob = pad.querySelector<HTMLDivElement>('.touch-knob')!;
      let pointer = -1;
      const move = (e: PointerEvent) => {
        const r = pad.getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width) * 2 - 1;
        this.touchAxes.moveX = clamp1(x * 1.3);
        knob.style.transform = `translateX(${this.touchAxes.moveX * (r.width / 2 - 28)}px)`;
      };
      pad.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (e.pointerType === 'touch') this.lastDevice = 'touch';
        pointer = e.pointerId;
        pad.setPointerCapture(e.pointerId);
        move(e);
      });
      pad.addEventListener('pointermove', (e) => { if (e.pointerId === pointer) move(e); });
      const end = (e: PointerEvent) => {
        if (e.pointerId !== pointer) return;
        pointer = -1;
        this.touchAxes.moveX = 0;
        knob.style.transform = '';
      };
      pad.addEventListener('pointerup', end);
      pad.addEventListener('pointercancel', end);
      root.appendChild(pad);
    }
    const btns = document.createElement('div');
    btns.className = 'touch-buttons';
    for (const def of this.layout.buttons) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `touch-btn${def.big ? ' big' : ''}`;
      b.textContent = def.label;
      const active = new Set<number>();
      const sync = () => {
        const down = active.size > 0;
        if (def.action === 'throttle' || def.action === 'brake') this.touchAxes[def.action] = down ? 1 : 0;
        else if (down) this.touchButtons.add(def.action);
        else this.touchButtons.delete(def.action);
        b.classList.toggle('active', down);
      };
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (e.pointerType === 'touch') this.lastDevice = 'touch';
        b.setPointerCapture(e.pointerId);
        // Latched at once, like keys: a quick tap can be over before the next frame.
        if (!active.size && def.action !== 'throttle' && def.action !== 'brake') this.latched.add(def.action);
        active.add(e.pointerId);
        sync();
      });
      const up = (e: PointerEvent) => { active.delete(e.pointerId); sync(); };
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      btns.appendChild(b);
    }
    root.appendChild(btns);
    this.uiRoot.appendChild(root);
    this.touchRoot = root;
  }
}

function clamp1(v: number) {
  return Math.max(-1, Math.min(1, v));
}
