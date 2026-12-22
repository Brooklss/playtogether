/**
 * Unified input: keyboard, gamepad and touch all map onto the same small set
 * of generic actions so every game gets all three for free.
 *
 *   axes:    moveX (-1 left .. 1 right), moveY (-1 down .. 1 up),
 *            throttle (0..1), brake (0..1)
 *   buttons: primary, secondary, tertiary, reset, pause
 *
 * Default keyboard: WASD/arrows, Space/Shift = primary, E/F/Ctrl = secondary,
 * Q/C = tertiary, R = reset, Esc = pause.
 */
export type Button = 'primary' | 'secondary' | 'tertiary' | 'reset' | 'pause';
export type Axis = 'moveX' | 'moveY' | 'throttle' | 'brake';

const KEY_BUTTONS: Record<string, Button> = {
  Space: 'primary', ShiftLeft: 'primary', ShiftRight: 'primary',
  KeyE: 'secondary', KeyF: 'secondary', ControlLeft: 'secondary', ControlRight: 'secondary',
  KeyQ: 'tertiary', KeyC: 'tertiary',
  KeyR: 'reset',
  Escape: 'pause',
};
const KEY_DIRS: Record<string, 'up' | 'down' | 'left' | 'right'> = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  KeyZ: 'up', // AZERTY-friendly
};
// Standard gamepad mapping (https://w3c.github.io/gamepad/#remapping)
const PAD_BUTTONS: [number, Button][] = [
  [0, 'primary'], [5, 'primary'], [1, 'secondary'], [2, 'secondary'], [3, 'tertiary'], [4, 'tertiary'],
  [8, 'reset'], [9, 'pause'],
];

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
  private globalKeys = new Map<string, () => void>();
  private touchRoot: HTMLDivElement | null = null;
  private touchMode: 'auto' | 'on' | 'off' = 'auto';
  private layout: TouchLayout | null = null;

  constructor(private uiRoot: HTMLElement) {
    addEventListener('keydown', (e) => this.onKey(e, true));
    addEventListener('keyup', (e) => this.onKey(e, false));
    addEventListener('blur', () => this.releaseAll());
    addEventListener('touchstart', () => (this.lastDevice = 'touch'), { passive: true });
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
    const dir = KEY_DIRS[e.code];
    const btn = KEY_BUTTONS[e.code];
    if (dir || btn) {
      this.lastDevice = 'keyboard';
      if (this.enabled && e.code !== 'Escape') e.preventDefault();
    }
    if (dir) this.dirs[dir] = down;
    if (btn) {
      if (down) this.keyButtons.add(btn);
      else this.keyButtons.delete(btn);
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
    const pads = navigator.getGamepads?.() ?? [];
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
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
      for (const [i, b] of PAD_BUTTONS) {
        if (pad.buttons[i]?.pressed) {
          this.padButtons.add(b);
          this.lastDevice = 'gamepad';
        }
      }
    }
    // Edge detection → latch presses until a game consumes them.
    const held = new Set<Button>([...this.keyButtons, ...this.padButtons, ...this.touchButtons]);
    for (const b of held) if (!this.prevHeld.has(b)) this.latched.add(b);
    this.prevHeld = held;
  }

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
    return matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches;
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
