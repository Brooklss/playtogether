/**
 * The broadcast's side of a knockout replay: the wipe that hides the cut there
 * and back, and the small "Replay" bug. The replay's own clock moves the wipe
 * (see replay.ts), so it is always exactly over the picture when the picture
 * changes. While the replay runs the rest of the HUD is out of sight, except
 * the touch buttons: one of them skips it.
 */
import { h } from '../../../platform/ui/dom';
import { WIPE } from './replay';

const CSS = `
.dl-hud.replaying > :not(.dl-touch) { visibility:hidden !important; }
.dl-replay { position:absolute; inset:0; overflow:hidden; pointer-events:none; z-index:5; text-transform:uppercase; font-family:var(--display); text-shadow:none; visibility:hidden; }
.dl-replay.on { visibility:visible; }
.dl-replay .bug { position:absolute; left:max(28px, env(safe-area-inset-left)); top:max(26px, env(safe-area-inset-top)); display:none; box-shadow:0 12px 22px -8px rgba(0,0,0,.8); }
.dl-replay.film .bug { display:flex; }
.dl-replay .bug i { width:42px; display:grid; place-items:center; background:linear-gradient(180deg, #f3404f, #cf1428 45%, #94081a); box-shadow:inset 0 1px 0 rgba(255,255,255,.55); }
.dl-replay .bug i::before { content:''; width:19px; height:15px; background:#fff; clip-path:polygon(0 50%, 50% 0, 50% 50%, 100% 0, 100% 100%, 50% 50%, 50% 100%); }
.dl-replay .bug b { padding:1px 15px 3px; font-size:29px; line-height:34px; font-weight:800; letter-spacing:.02em; color:#0c0f14; background:var(--brushed) 0 0 / 300px 180px, linear-gradient(180deg, #fff, #dfe3e8 45%, #b9c1ca); box-shadow:inset 0 2px 0 #fff, inset 0 -3px 0 rgba(0,0,0,.28); }
.dl-replay .bug span { padding:0 14px; font-size:18px; line-height:38px; font-weight:600; letter-spacing:.06em; color:#dde2e9; background:#0a0c10; }
.dl-replay .skip { position:absolute; right:max(28px, env(safe-area-inset-right)); bottom:max(52px, env(safe-area-inset-bottom)); display:none; padding:2px 12px 3px; font-size:17px; font-weight:600; letter-spacing:.05em; color:#dde2e9; background:rgba(10,12,16,.86); }
.dl-replay.film.can .skip { display:block; } .touch-ui .dl-replay .skip { right:auto; left:max(28px, env(safe-area-inset-left)); bottom:auto; top:76px; }
.dl-replay .bars { position:absolute; top:-2%; bottom:-2%; left:calc(-30vw - 13vh); width:calc(160vw + 26vh); visibility:hidden; background:linear-gradient(90deg, #ffb000 0 1.6vw, #05070a 1.6vw 2vw, var(--wc, #c3202f) 2vw 7vw, #05070a 7vw 7.4vw, transparent 7.4vw calc(100% - 7.4vw), #05070a calc(100% - 7.4vw) calc(100% - 7vw), var(--wc, #c3202f) calc(100% - 7vw) calc(100% - 2vw), #05070a calc(100% - 2vw) calc(100% - 1.6vw), #ffb000 calc(100% - 1.6vw)), repeating-linear-gradient(90deg, transparent 0 138px, rgba(0,0,0,.5) 138px 140px, rgba(255,255,255,.07) 140px 141px), linear-gradient(180deg, #4a535f 0%, #2a3038 38%, #14171c 100%); }
.dl-replay.wiping .bars { visibility:visible; will-change:transform; }
.dl-replay .bars b { position:absolute; left:50%; top:50%; transform:translate(-50%, -54%); font-size:min(26vh, 17vw); line-height:.9; font-weight:800; letter-spacing:-.02em; white-space:nowrap; color:rgba(255,255,255,.1); }
.motion-reduced .dl-replay .bars { transform:none; opacity:0; }
@media (max-width: 760px), (max-height: 520px) { .dl-replay .bug { left:max(12px, env(safe-area-inset-left)); top:max(12px, env(safe-area-inset-top)); } .dl-replay .bug i { width:32px; } .dl-replay .bug b { font-size:21px; line-height:25px; padding:1px 10px 2px; } .dl-replay .bug span { font-size:14px; line-height:28px; padding:0 10px; } .touch-ui .dl-replay .skip { left:max(12px, env(safe-area-inset-left)); top:50px; font-size:14px; } }
`;

const calm = () => document.documentElement.classList.contains('motion-reduced');

export class HudReplay {
  private el: HTMLElement | null = null;
  private bars!: HTMLElement; private note!: HTMLElement;
  private shown = '';

  constructor(private hud: HTMLElement) {
    if (typeof document === 'undefined') return; // (the tests have no page)
    this.bars = h('div', { class: 'bars' }, h('b', {}, 'Crown Circuit'));
    this.note = h('span');
    this.el = h('div', { class: 'dl-replay', 'aria-hidden': 'true' }, h('style', {}, CSS), h('div', { class: 'bug' }, h('i'), h('b', {}, 'Replay'), this.note), h('div', { class: 'skip' }, 'Any attack to skip'), this.bars);
    // Beside the HUD, not in it: the HUD goes out of sight meanwhile.
    hud.after(this.el);
  }

  /**
   * Once a frame. `film`: the replay is on the picture. `wipe`: ticks into the
   * wipe, -1 = none. `note`: what the bug says besides "Replay".
   */
  frame(film: boolean, wipe: number, note = '', skippable = false, colour = '') {
    if (!this.el) return;
    const key = `${film}|${wipe >= 0}|${note}|${skippable}`;
    if (key !== this.shown) {
      this.shown = key;
      this.el.className = `dl-replay${film || wipe >= 0 ? ' on' : ''}${film ? ' film' : ''}${wipe >= 0 ? ' wiping' : ''}${skippable ? ' can' : ''}`;
      this.hud.classList.toggle('replaying', film);
      if (note) this.note.textContent = note;
      if (colour) this.el.style.setProperty('--wc', colour);
    }
    if (wipe < 0) return;
    // In from the left, out to the right; it is over everything from 0.36 to 0.64.
    const q = Math.min(1, wipe / WIPE);
    if (calm()) { this.bars.style.opacity = String(Math.min(1, 3 * Math.min(q, 1 - q))); return; }
    const u = q * 2 - 1, x = Math.sign(u) * (0.12 * Math.abs(u) + 0.88 * Math.abs(u) ** 1.7);
    this.bars.style.transform = `translateX(calc(${(x * 150).toFixed(2)}vw + ${(x * 30).toFixed(2)}vh)) skewX(-14deg)`;
  }

  dispose() { this.el?.remove(); this.el = null; }
}
