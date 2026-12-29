/** Loading screen, toasts and the in-game pause menu. */
import { h, clear } from './dom';
import type { LoadingApi } from '../types';
import { fullscreenButton } from './fullscreen';
import { Scene, onAir, tipsFor } from './broadcast';

export class LoadingScreen implements LoadingApi {
  /** Increments on each `show()`, so callers can tell if someone else took over. */
  shows = 0;
  private el: HTMLDivElement;
  private bar: HTMLDivElement;
  private title: HTMLHeadingElement;
  private detail: HTMLDivElement;
  private tip: HTMLDivElement;
  private cancel: HTMLButtonElement;
  private onCancel: (() => void) | null = null;

  private pct: HTMLElement;
  private scene = new Scene('pair');
  private tips: string[] = [];
  private tipTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private root: HTMLElement) {
    this.title = h('h2', {}, 'Loading');
    this.bar = h('div');
    this.pct = h('span', { class: 'pct' }, '0%');
    this.detail = h('div', { class: 'muted', role: 'status' }, '');
    this.tip = h('div', { class: 'tip' }, '');
    this.cancel = h('button', { class: 'loading-cancel hidden', onclick: () => this.onCancel?.() }, 'Cancel');
    this.el = h('div', { class: 'loading hidden' },
      this.scene.el,
      h('div', { class: 'load-card' },
        this.title,
        h('div', { class: 'load-row' }, h('div', { class: 'bar' }, this.bar), this.pct),
        h('div', { class: 'load-foot' }, this.detail, this.cancel),
        this.tip,
      ),
    );
    root.appendChild(this.el);
  }

  show(title: string, onCancel?: () => void) {
    this.shows++;
    const bout = onAir();
    this.title.textContent = title;
    this.title.classList.toggle('long', title.length > 13);
    // The two who are about to play; a dark figure for whoever is still a surprise.
    if (bout) this.scene.show(bout.game, [bout.a, bout.b]);
    this.onCancel = onCancel ?? null;
    this.cancel.classList.toggle('hidden', !onCancel);
    this.progress(0, '');
    this.tips = tipsFor(bout?.game.id);
    this.nextTip();
    if (this.tipTimer) clearInterval(this.tipTimer);
    this.tipTimer = setInterval(() => this.nextTip(), 7000);
    this.el.classList.remove('hidden');
    if (!this.el.isConnected) this.root.appendChild(this.el);
  }

  private nextTip() {
    const t = this.tips.shift()!;
    this.tips.push(t);
    this.tip.replaceChildren(h('span', {}, t));
  }

  progress(f: number, detail?: string) {
    const p = Math.round(Math.max(0, Math.min(1, f)) * 100);
    this.bar.style.transform = `scaleX(${p / 100})`;
    this.pct.textContent = `${p}%`;
    if (detail !== undefined) this.detail.textContent = detail;
  }

  hide() {
    this.el.classList.add('hidden');
    if (this.tipTimer) clearInterval(this.tipTimer);
    this.tipTimer = null;
  }
}

export class Toasts {
  private el: HTMLDivElement;
  constructor(root: HTMLElement) {
    this.el = h('div', { class: 'toasts' });
    root.appendChild(this.el);
  }
  show(message: string, kind: 'info' | 'warn' | 'error' = 'info', ms = 3500) {
    const t = h('div', { class: `toast ${kind}`, role: kind === 'error' ? 'alert' : 'status' }, h('span', {}, message));
    this.el.appendChild(t);
    setTimeout(() => t.remove(), ms);
    while (this.el.children.length > 4) this.el.firstChild?.remove();
  }
}

export interface PauseActions {
  resume(): void;
  settings(): void;
  leave(): void;
  /** Online rooms: share the link while playing. */
  invite?: () => void;
  /** Host only. */
  endGame?: () => void;
  /** The browser would not go full screen. */
  fullscreenRefused?: () => void;
}

export function pauseMenu(root: HTMLElement, a: PauseActions, isHost: boolean, roomCode: string): HTMLElement {
  const back = h('div', { class: 'modal-back' });
  const close = () => back.remove();
  const box = h('div', { class: 'panel pause' },
    h('h2', {}, roomCode ? 'Menu' : 'Paused'),
    roomCode ? h('div', { class: 'muted' }, `Room ${roomCode}. The game keeps running for the others.`) : null,
    h('button', { class: 'primary', onclick: () => { close(); a.resume(); } }, 'Resume'),
    roomCode && a.invite ? h('button', { class: 'blue', onclick: () => a.invite!() }, 'Invite a friend') : null,
    h('button', { onclick: () => a.settings() }, 'Settings'),
    fullscreenButton(() => a.fullscreenRefused?.(), true),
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
