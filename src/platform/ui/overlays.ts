/** Loading screen, toasts and the in-game pause menu. */
import { h, clear } from './dom';
import type { LoadingApi } from '../types';

const TIPS = [
  'Hold drift while turning, then let go for a mini-turbo. Longer drifts = bigger boost.',
  'Press F3 to show the FPS and stats overlay.',
  'Quality is on Auto by default: it adapts to your computer while you play.',
  'Item boxes give better items to players further behind.',
  'Share the room link with friends: they join straight into your lobby.',
  'Look for shortcuts: they are narrower but faster.',
  'A shield blocks one hit from a missile, oil slick or shockwave.',
  'Fell off the track? Press R to respawn.',
];

export class LoadingScreen implements LoadingApi {
  private el: HTMLDivElement;
  private bar: HTMLDivElement;
  private title: HTMLHeadingElement;
  private detail: HTMLDivElement;
  private tip: HTMLDivElement;

  constructor(private root: HTMLElement) {
    this.title = h('h2', {}, 'Loading');
    this.bar = h('div');
    this.detail = h('div', { class: 'muted' }, '');
    this.tip = h('div', { class: 'tip' }, '');
    this.el = h('div', { class: 'loading hidden' }, this.title, h('div', { class: 'bar' }, this.bar), this.detail, this.tip);
    root.appendChild(this.el);
  }

  show(title: string) {
    this.title.textContent = title;
    this.bar.style.width = '0%';
    this.detail.textContent = '';
    this.tip.textContent = `Tip: ${TIPS[Math.floor(Math.random() * TIPS.length)]}`;
    this.el.classList.remove('hidden');
    if (!this.el.isConnected) this.root.appendChild(this.el);
  }

  progress(f: number, detail?: string) {
    this.bar.style.width = `${Math.round(Math.max(0, Math.min(1, f)) * 100)}%`;
    if (detail !== undefined) this.detail.textContent = detail;
  }

  hide() {
    this.el.classList.add('hidden');
  }
}

export class Toasts {
  private el: HTMLDivElement;
  constructor(root: HTMLElement) {
    this.el = h('div', { class: 'toasts' });
    root.appendChild(this.el);
  }
  show(message: string, kind: 'info' | 'warn' | 'error' = 'info', ms = 3500) {
    const t = h('div', { class: `toast ${kind}` }, message);
    this.el.appendChild(t);
    setTimeout(() => t.remove(), ms);
    while (this.el.children.length > 4) this.el.firstChild?.remove();
  }
}

export interface PauseActions {
  resume(): void;
  settings(): void;
  leave(): void;
  /** Host only. */
  endGame?: () => void;
}

export function pauseMenu(root: HTMLElement, a: PauseActions, isHost: boolean, roomCode: string): HTMLElement {
  const back = h('div', { class: 'modal-back' });
  const close = () => back.remove();
  const box = h('div', { class: 'panel pause' },
    h('h2', {}, 'Paused'),
    roomCode ? h('div', { class: 'muted' }, `Room ${roomCode} — the game keeps running for others`) : null,
    h('button', { class: 'primary', onclick: () => { close(); a.resume(); } }, 'Resume'),
    h('button', { onclick: () => a.settings() }, 'Settings'),
    isHost && a.endGame ? h('button', { onclick: () => { close(); a.endGame!(); } }, 'End game → lobby') : null,
    h('button', { class: 'ghost', onclick: () => { close(); a.leave(); } }, 'Leave room'),
  );
  back.appendChild(box);
  back.addEventListener('click', (e) => { if (e.target === back) { close(); a.resume(); } });
  root.appendChild(back);
  return back;
}

export function confirmDialog(root: HTMLElement, text: string, ok: string): Promise<boolean> {
  return new Promise((resolve) => {
    const back = h('div', { class: 'modal-back' });
    const done = (v: boolean) => { back.remove(); resolve(v); };
    back.appendChild(h('div', { class: 'panel modal' },
      h('div', {}, text),
      h('div', { class: 'row' }, h('button', { class: 'grow', onclick: () => done(false) }, 'Cancel'), h('button', { class: 'primary grow', onclick: () => done(true) }, ok)),
    ));
    root.appendChild(back);
  });
}

export { clear };
