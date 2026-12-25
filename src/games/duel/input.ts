/**
 * Crownbreakers controls: keyboard, gamepads and on-screen touch buttons.
 * Each tick the game asks for what one player holds (`read`), as a
 * FighterInput. Double taps (dashes) and "direction + button" moves are
 * worked out by the simulation from these held states.
 *
 *  One player:      A/D or ←/→ move, W/↑ jump, S/↓ crouch,
 *                   J or Z light, K or X heavy, L or C special, Space or Shift block.
 *  Two on one keyboard:
 *    Player 1:      WASD, F light, G heavy, H special, Left Shift block.
 *    Player 2:      arrows, Numpad 1/2/3 or , . / light/heavy/special, Right Shift or Enter block.
 *  Gamepads:        d-pad or left stick, Ⓐ jump, Ⓧ light, Ⓨ heavy, Ⓑ special, RB/RT block.
 *                   With two players, pad 1 is player 1 and pad 2 is player 2.
 *  Touch:           a stick on the left, buttons on the right ("Use" presses light and heavy together).
 *  Hold Tab:        the move list.
 */
import { NO_INPUT, type FighterInput } from './sim/types';

export type Slot = 'solo' | 'p1' | 'p2';
type Action = 'left' | 'right' | 'up' | 'down' | 'light' | 'heavy' | 'special' | 'block';

const BIND: Record<Slot, Record<Action, string[]>> = {
  solo: {
    left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'],
    light: ['KeyJ', 'KeyZ'], heavy: ['KeyK', 'KeyX'], special: ['KeyL', 'KeyC'], block: ['Space', 'ShiftLeft', 'ShiftRight'],
  },
  p1: {
    left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'],
    light: ['KeyF'], heavy: ['KeyG'], special: ['KeyH'], block: ['ShiftLeft'],
  },
  p2: {
    left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'],
    light: ['Numpad1', 'Comma'], heavy: ['Numpad2', 'Period'], special: ['Numpad3', 'Slash'], block: ['ShiftRight', 'Enter', 'NumpadEnter'],
  },
};

const MOVES_KEY = 'Tab';
/** Every key this game reacts to; only these get preventDefault. */
const GAME_KEYS = new Set([...Object.values(BIND).flatMap((b) => Object.values(b).flat()), MOVES_KEY]);

/** Labels for the move list and the controls hint. */
export const KEY_LABELS: Record<Slot, Record<'move' | 'jump' | 'crouch' | 'light' | 'heavy' | 'special' | 'block', string>> = {
  solo: { move: 'A D / ← →', jump: 'W / ↑', crouch: 'S / ↓', light: 'J / Z', heavy: 'K / X', special: 'L / C', block: 'Space / Shift' },
  p1: { move: 'A D', jump: 'W', crouch: 'S', light: 'F', heavy: 'G', special: 'H', block: 'L-Shift' },
  p2: { move: '← →', jump: '↑', crouch: '↓', light: '1 / ,', heavy: '2 / .', special: '3 / /', block: 'R-Shift / Enter' },
};
export const PAD_LABELS = { move: 'D-pad / stick', jump: 'Ⓐ / up', crouch: 'down', light: 'Ⓧ', heavy: 'Ⓨ', special: 'Ⓑ', block: 'RB / RT' };

export class DuelInput {
  /** Keys held right now. */
  private keys = new Set<string>();
  /** Keys pressed since the last read, so a very quick tap is never missed. */
  private tapped = new Set<string>();
  private touch = { x: 0 as -1 | 0 | 1, up: false, down: false, pointer: -1 };
  private touchBtn = new Set<Action>();
  private touchTapped = new Set<Action>();
  private touchRoot: HTMLElement | null = null;
  /** What each key set was last played with, so the prompts can show the right buttons. */
  readonly device: Record<Slot, 'keys' | 'pad' | 'touch'> = { solo: 'keys', p1: 'keys', p2: 'keys' };
  /** True while Tab is held (the HUD shows the move list). */
  movesHeld = false;
  /** False while the pause menu is open (set by the game). */
  enabled = () => true;

  private onKeyDown = (e: KeyboardEvent) => {
    if (typingInField(e) || !GAME_KEYS.has(e.code)) return;
    if (!this.enabled()) return;
    e.preventDefault();
    if (e.code === MOVES_KEY) { this.movesHeld = true; return; }
    if (!this.keys.has(e.code)) this.tapped.add(e.code);
    this.keys.add(e.code);
  };
  private onKeyUp = (e: KeyboardEvent) => {
    if (e.code === MOVES_KEY) this.movesHeld = false;
    this.keys.delete(e.code);
    // Stops Space/Enter from "clicking" a focused HUD button.
    if (GAME_KEYS.has(e.code) && !typingInField(e) && this.enabled()) e.preventDefault();
  };
  private onBlur = () => {
    this.keys.clear();
    this.tapped.clear();
    this.touchBtn.clear();
    this.movesHeld = false;
  };

  constructor() {
    addEventListener('keydown', this.onKeyDown);
    addEventListener('keyup', this.onKeyUp);
    addEventListener('blur', this.onBlur);
  }

  private pads(): Gamepad[] {
    return [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p && p.connected);
  }

  padCount() {
    return this.pads().length;
  }

  /**
   * What one player holds this tick. `slot` picks the key set; gamepads: in
   * 'solo' every pad counts, in 'p1'/'p2' the first/second pad. Touch only
   * counts for 'solo'.
   */
  read(slot: Slot): FighterInput {
    const held = (a: Action) => BIND[slot][a].some((c) => this.keys.has(c) || this.tapped.has(c));
    let left = held('left'), right = held('right'), up = held('up'), down = held('down');
    let light = held('light'), heavy = held('heavy'), special = held('special'), block = held('block');

    const pads = this.pads();
    const mine = slot === 'solo' ? pads : slot === 'p1' ? pads.slice(0, 1) : pads.slice(1, 2);
    if (left || right || up || down || light || heavy || special || block) this.device[slot] = 'keys';
    for (const p of mine) {
      if (p.buttons.some((b) => b.pressed)) this.device[slot] = 'pad';
      const btn = (i: number) => !!p.buttons[i]?.pressed;
      const ax = p.axes[0] ?? 0, ay = p.axes[1] ?? 0;
      left ||= btn(14) || ax < -0.5;
      right ||= btn(15) || ax > 0.5;
      up ||= btn(12) || ay < -0.6 || btn(0);
      down ||= btn(13) || ay > 0.6;
      light ||= btn(2);
      heavy ||= btn(3);
      special ||= btn(1);
      block ||= btn(5) || btn(7);
    }

    if (slot === 'solo') {
      if (this.touch.x < 0) left = true;
      if (this.touch.x > 0) right = true;
      up ||= this.touch.up;
      down ||= this.touch.down;
      if (this.touch.pointer >= 0 || this.touchBtn.size || this.touchTapped.size) this.device.solo = 'touch';
      const t = (a: Action) => this.touchBtn.has(a) || this.touchTapped.has(a);
      light ||= t('light');
      heavy ||= t('heavy');
      special ||= t('special');
      block ||= t('block');
      this.touchTapped.clear();
    }
    // A tap counts for one tick only; clear the taps of this slot's keys.
    for (const codes of Object.values(BIND[slot])) for (const c of codes) this.tapped.delete(c);

    if (!this.enabled()) return NO_INPUT;
    return { x: left === right ? 0 : left ? -1 : 1, up, down, light, heavy, special, block };
  }

  // ------------------------------------------------------------------ touch

  /** On-screen stick (left) and buttons (right). Call with null to remove them. */
  buildTouch(parent: HTMLElement | null) {
    this.touchRoot?.remove();
    this.touchRoot = null;
    this.touch = { x: 0, up: false, down: false, pointer: -1 };
    this.touchBtn.clear();
    if (!parent) return;
    const root = document.createElement('div');
    root.className = 'dl-touch';
    const stick = document.createElement('div');
    stick.className = 'dl-stick';
    const knob = document.createElement('div');
    knob.className = 'dl-knob';
    stick.appendChild(knob);
    root.appendChild(stick);

    // The stick is digital: 8 directions, like a d-pad.
    const moveStick = (e: PointerEvent) => {
      if (e.pointerId !== this.touch.pointer) return;
      const r = stick.getBoundingClientRect();
      const dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
      const dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
      this.touch.x = dx < -0.35 ? -1 : dx > 0.35 ? 1 : 0;
      this.touch.up = dy < -0.45;
      this.touch.down = dy > 0.45;
      const l = Math.max(1, Math.hypot(dx, dy));
      knob.style.transform = `translate(${((dx / l) * r.width * 0.3).toFixed(0)}px, ${((dy / l) * r.height * 0.3).toFixed(0)}px)`;
    };
    const endStick = (e: PointerEvent) => {
      if (e.pointerId !== this.touch.pointer) return;
      this.touch = { x: 0, up: false, down: false, pointer: -1 };
      knob.style.transform = '';
    };
    stick.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      stick.setPointerCapture(e.pointerId);
      this.touch.pointer = e.pointerId;
      moveStick(e);
    });
    stick.addEventListener('pointermove', moveStick);
    stick.addEventListener('pointerup', endStick);
    stick.addEventListener('pointercancel', endStick);

    const btns = document.createElement('div');
    btns.className = 'dl-tbtns';
    // `also`: a button that presses two at once.
    const mk = (a: Action, label: string, also?: Action) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `dl-tbtn ${also ? 'use' : a}`;
      b.textContent = label;
      const active = new Set<number>();
      const sync = () => {
        for (const x of also ? [a, also] : [a]) if (active.size) this.touchBtn.add(x); else this.touchBtn.delete(x);
        b.classList.toggle('on', active.size > 0);
      };
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        b.setPointerCapture(e.pointerId);
        active.add(e.pointerId);
        this.touchTapped.add(a); if (also) this.touchTapped.add(also);
        sync();
      });
      const up = (e: PointerEvent) => { active.delete(e.pointerId); sync(); };
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      btns.appendChild(b);
    };
    mk('heavy', 'Heavy');
    mk('special', 'Special');
    mk('light', 'Light');
    mk('block', 'Block');
    mk('light', 'Use', 'heavy');
    root.appendChild(btns);
    parent.appendChild(root);
    this.touchRoot = root;
  }

  dispose() {
    removeEventListener('keydown', this.onKeyDown);
    removeEventListener('keyup', this.onKeyUp);
    removeEventListener('blur', this.onBlur);
    this.buildTouch(null);
  }
}

function typingInField(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}

/** Should on-screen buttons show? Follows the "Touch buttons" setting. */
export function wantsTouch(mode: 'auto' | 'on' | 'off') {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches);
}
