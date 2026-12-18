/**
 * Controls for up to two players on one device.
 *
 *  One player (solo / online):  WASD or arrows, Space jump, Shift dash,
 *                               E / F power, Tab / Q swap hero, mouse camera.
 *  Two players (split-screen):  P1 WASD, Space, Left Shift, E, camera Q / R
 *                               P2 arrows, Enter, Right Shift, /, camera , .
 *  Gamepads: left stick move, right stick camera, Ⓐ jump, Ⓧ/RB dash,
 *            Ⓑ/Ⓨ power, LB swap. With one pad in split-screen it is P2's.
 *  Touch: left thumb moves, right thumb turns the camera, buttons on the right.
 */
export interface PlayerControls {
  /** Movement relative to the camera: x right, y forward. */
  mx: number;
  my: number;
  /** Camera turn this frame (radians). */
  camX: number;
  camY: number;
  jump: boolean;
  jumpPressed: boolean;
  dashPressed: boolean;
  abilityPressed: boolean;
  swapPressed: boolean;
}

type Slot = 'solo' | 'p1' | 'p2';

const BIND: Record<Slot, { up: string[]; down: string[]; left: string[]; right: string[]; jump: string[]; dash: string[]; ability: string[]; swap: string[]; camL: string[]; camR: string[] }> = {
  solo: {
    up: ['KeyW', 'ArrowUp', 'KeyZ'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
    jump: ['Space'], dash: ['ShiftLeft', 'ShiftRight'], ability: ['KeyE', 'KeyF', 'Enter'], swap: ['Tab', 'KeyQ'], camL: ['KeyJ'], camR: ['KeyL'],
  },
  p1: {
    up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'],
    jump: ['Space'], dash: ['ShiftLeft'], ability: ['KeyE', 'KeyF'], swap: [], camL: ['KeyQ'], camR: ['KeyR'],
  },
  p2: {
    up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'],
    jump: ['Enter', 'Numpad0', 'NumpadEnter'], dash: ['ShiftRight', 'NumpadDecimal'], ability: ['Slash', 'Numpad1', 'ControlRight'], swap: [], camL: ['Comma'], camR: ['Period'],
  },
};

const GAME_KEYS = new Set(Object.values(BIND).flatMap((b) => Object.values(b).flat()));

export class SkiesInput {
  private keys = new Set<string>();
  private prev = new Map<string, boolean>();
  private mouseX = 0;
  private mouseY = 0;
  private dragging = false;
  // Touch state
  private touchMove = { x: 0, y: 0, id: -1, ox: 0, oy: 0 };
  private touchCam = { id: -1, lx: 0, ly: 0, dx: 0, dy: 0 };
  private touchBtn = new Set<string>();
  touchRoot: HTMLElement | null = null;
  enabled = () => true;

  private onKeyDown = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    if (GAME_KEYS.has(e.code)) {
      if (e.code === 'Tab' || e.code === 'Slash' || e.code === 'Space') e.preventDefault();
      this.keys.add(e.code);
    }
  };
  private onKeyUp = (e: KeyboardEvent) => this.keys.delete(e.code);
  private onBlur = () => this.keys.clear();
  private onMouseDown = (e: MouseEvent) => {
    const t = e.target as HTMLElement;
    if (t.id !== 'game-canvas' && !t.closest?.('.sk-view')) return;
    this.dragging = true;
    if (!document.pointerLockElement && e.button === 0) document.getElementById('game-canvas')?.requestPointerLock?.()?.catch?.(() => {});
  };
  private onMouseUp = () => (this.dragging = false);
  private onMouseMove = (e: MouseEvent) => {
    if (document.pointerLockElement || this.dragging) {
      this.mouseX += e.movementX;
      this.mouseY += e.movementY;
    }
  };

  constructor() {
    addEventListener('keydown', this.onKeyDown);
    addEventListener('keyup', this.onKeyUp);
    addEventListener('blur', this.onBlur);
    addEventListener('mousedown', this.onMouseDown);
    addEventListener('mouseup', this.onMouseUp);
    addEventListener('mousemove', this.onMouseMove);
  }

  private any(codes: string[]) {
    return codes.some((c) => this.keys.has(c));
  }

  private edge(key: string, held: boolean) {
    const was = this.prev.get(key) ?? false;
    this.prev.set(key, held);
    return held && !was;
  }

  private pads(): Gamepad[] {
    return [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p && p.connected);
  }

  /** Read one player's controls. `mouse` = this player owns the mouse. */
  read(slot: Slot, dt: number, mouse: boolean): PlayerControls {
    const on = this.enabled();
    const b = BIND[slot];
    let mx = (this.any(b.right) ? 1 : 0) - (this.any(b.left) ? 1 : 0);
    let my = (this.any(b.up) ? 1 : 0) - (this.any(b.down) ? 1 : 0);
    let camX = ((this.any(b.camR) ? 1 : 0) - (this.any(b.camL) ? 1 : 0)) * 2.2 * dt;
    let camY = 0;
    let jump = this.any(b.jump), dash = this.any(b.dash), ability = this.any(b.ability), swap = this.any(b.swap);
    // Gamepads.
    const pads = this.pads();
    let pad: Gamepad | undefined;
    if (slot === 'solo') pad = pads[0];
    else if (pads.length === 1) pad = slot === 'p2' ? pads[0] : undefined;
    else pad = pads[slot === 'p1' ? 0 : 1];
    const padList = slot === 'solo' ? pads : pad ? [pad] : [];
    for (const p of padList) {
      const dz = (v: number) => (Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82);
      const btn = (i: number) => !!p.buttons[i]?.pressed;
      mx += dz(p.axes[0] ?? 0) + (btn(15) ? 1 : 0) - (btn(14) ? 1 : 0);
      my += -dz(p.axes[1] ?? 0) + (btn(12) ? 1 : 0) - (btn(13) ? 1 : 0);
      camX += dz(p.axes[2] ?? 0) * 2.6 * dt;
      camY += dz(p.axes[3] ?? 0) * 1.6 * dt;
      jump ||= btn(0);
      dash ||= btn(2) || btn(5) || btn(7);
      ability ||= btn(1) || btn(3);
      swap ||= btn(4);
    }
    // Mouse and touch.
    if (mouse) {
      camX += this.mouseX * 0.0042;
      camY += this.mouseY * 0.003;
      this.mouseX = this.mouseY = 0;
      mx += this.touchMove.x;
      my += this.touchMove.y;
      camX += this.touchCam.dx * 0.008;
      camY += this.touchCam.dy * 0.006;
      this.touchCam.dx = this.touchCam.dy = 0;
      jump ||= this.touchBtn.has('jump');
      dash ||= this.touchBtn.has('dash');
      ability ||= this.touchBtn.has('ability');
      swap ||= this.touchBtn.has('swap');
    }
    const l = Math.hypot(mx, my);
    if (l > 1) { mx /= l; my /= l; }
    const jp = this.edge(slot + 'j', jump), dp = this.edge(slot + 'd', dash), ap = this.edge(slot + 'a', ability), sp = this.edge(slot + 's', swap);
    if (!on) return { mx: 0, my: 0, camX: 0, camY: 0, jump: false, jumpPressed: false, dashPressed: false, abilityPressed: false, swapPressed: false };
    return { mx, my, camX, camY, jump, jumpPressed: jp, dashPressed: dp, abilityPressed: ap, swapPressed: sp };
  }

  padCount() {
    return this.pads().length;
  }

  /** On-screen thumbsticks and buttons for phones and tablets. */
  buildTouch(parent: HTMLElement, swap: boolean) {
    this.touchRoot?.remove();
    const root = document.createElement('div');
    root.className = 'sk-touch';
    const stick = document.createElement('div');
    stick.className = 'sk-stick';
    const knob = document.createElement('div');
    knob.className = 'sk-knob';
    stick.appendChild(knob);
    root.appendChild(stick);
    const area = document.createElement('div');
    area.className = 'sk-camarea';
    root.appendChild(area);
    const btns = document.createElement('div');
    btns.className = 'sk-tbtns';
    const mk = (id: string, label: string) => {
      const b = document.createElement('button');
      b.className = `sk-tbtn ${id}`;
      b.textContent = label;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.touchBtn.add(id); b.classList.add('on'); });
      const up = () => { this.touchBtn.delete(id); b.classList.remove('on'); };
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('pointerleave', up);
      btns.appendChild(b);
    };
    mk('jump', 'Jump');
    mk('dash', 'Dash');
    mk('ability', 'Power');
    if (swap) mk('swap', 'Swap');
    root.appendChild(btns);
    stick.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      stick.setPointerCapture(e.pointerId);
      const r = stick.getBoundingClientRect();
      this.touchMove.id = e.pointerId;
      this.touchMove.ox = r.left + r.width / 2;
      this.touchMove.oy = r.top + r.height / 2;
      moveStick(e);
    });
    const moveStick = (e: PointerEvent) => {
      if (e.pointerId !== this.touchMove.id) return;
      const dx = (e.clientX - this.touchMove.ox) / 50, dy = (e.clientY - this.touchMove.oy) / 50;
      const l = Math.max(1, Math.hypot(dx, dy));
      this.touchMove.x = dx / l;
      this.touchMove.y = -dy / l;
      knob.style.transform = `translate(${(dx / l) * 40}px, ${(dy / l) * 40}px)`;
    };
    stick.addEventListener('pointermove', moveStick);
    const endStick = (e: PointerEvent) => {
      if (e.pointerId !== this.touchMove.id) return;
      this.touchMove = { x: 0, y: 0, id: -1, ox: 0, oy: 0 };
      knob.style.transform = '';
    };
    stick.addEventListener('pointerup', endStick);
    stick.addEventListener('pointercancel', endStick);
    area.addEventListener('pointerdown', (e) => {
      area.setPointerCapture(e.pointerId);
      this.touchCam.id = e.pointerId;
      this.touchCam.lx = e.clientX;
      this.touchCam.ly = e.clientY;
    });
    area.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.touchCam.id) return;
      this.touchCam.dx += e.clientX - this.touchCam.lx;
      this.touchCam.dy += e.clientY - this.touchCam.ly;
      this.touchCam.lx = e.clientX;
      this.touchCam.ly = e.clientY;
    });
    const endCam = () => (this.touchCam.id = -1);
    area.addEventListener('pointerup', endCam);
    area.addEventListener('pointercancel', endCam);
    parent.appendChild(root);
    this.touchRoot = root;
  }

  dispose() {
    removeEventListener('keydown', this.onKeyDown);
    removeEventListener('keyup', this.onKeyUp);
    removeEventListener('blur', this.onBlur);
    removeEventListener('mousedown', this.onMouseDown);
    removeEventListener('mouseup', this.onMouseUp);
    removeEventListener('mousemove', this.onMouseMove);
    this.touchRoot?.remove();
    if (document.pointerLockElement) document.exitPointerLock();
  }
}

export function wantsTouch() {
  return matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches);
}
