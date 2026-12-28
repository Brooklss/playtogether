/**
 * The versus introduction's graphics, and the steel doors that close over the
 * picture while something heavy happens behind them (a stage being built, the
 * first drawing of a new scene). Everything that moves here moves by CSS
 * transforms, which the browser's compositor keeps running even while the page
 * itself is busy.
 */
import { h } from '../../../platform/ui/dom';
import { inkOn } from '../../../platform/ui/broadcast';
import { ROSTER as FIGHTERS } from '../config/fighters';
import { STAGE_LIST } from '../config/stages';
import { stagePicture } from './select';

export interface VersusSide { fighter: number; who: string; light: string }

const CSS = `
.dv { position:absolute; inset:0; overflow:hidden; pointer-events:none; z-index:6; font-family:var(--font); color:#fff; }
.dv-door { position:absolute; top:0; bottom:0; width:50.2%; visibility:hidden; will-change:transform; transition:transform .24s cubic-bezier(.5,.05,.3,1), visibility 0s .24s;
  background:linear-gradient(180deg, transparent calc(50% - 74px), rgba(0,0,0,.55) calc(50% - 74px) calc(50% - 70px), transparent calc(50% - 70px) calc(50% + 70px), rgba(0,0,0,.55) calc(50% + 70px) calc(50% + 74px), transparent calc(50% + 74px)), repeating-linear-gradient(90deg, transparent 0 138px, rgba(0,0,0,.5) 138px 140px, rgba(255,255,255,.07) 140px 141px), var(--brushed) 0 0 / 256px, linear-gradient(180deg, #333a45 0%, #23282f 40%, #14171c 100%); }
.dv-door.a { left:0; transform:translateX(-101%); box-shadow:inset -3px 0 0 #05070a, inset -8px 0 0 var(--da, var(--game)), inset -10px 0 0 #05070a; }
.dv-door.b { right:0; transform:translateX(101%); box-shadow:inset 3px 0 0 #05070a, inset 8px 0 0 var(--db, var(--game)), inset 10px 0 0 #05070a; }
.dv.shut .dv-door { visibility:visible; transform:none; transition:transform .24s cubic-bezier(.5,.05,.3,1), visibility 0s; }
.dv-board { position:absolute; left:50%; top:50%; min-width:min(560px, 88vw); max-width:92vw; padding:9px; border-radius:6px; transform:translate(-50%, -50%) scale(.96); opacity:0; background:var(--brushed) 0 0 / 256px, linear-gradient(180deg, #5b6470, #2b3038 6%, #1b1f25 94%, #0d0f12); box-shadow:var(--edge), 0 30px 60px -10px #000; transition:opacity .12s, transform .2s; }
.dv.shut .dv-board { opacity:1; transform:translate(-50%, -50%); transition-delay:.16s; }
.dv-board > div { padding:12px 28px 14px; text-align:center; background:var(--dots), linear-gradient(180deg, #050608, #0d1015); box-shadow:var(--sunk); overflow:hidden; }
.dv-board img { display:block; width:100%; height:clamp(120px, 34vh, 330px); object-fit:cover; margin-bottom:10px; box-shadow:0 0 0 2px #000; }
.dv-board small { display:block; font-size:16px; font-weight:600; color:#c3ccd8; }
.dv-board b { display:block; font-family:var(--display); font-weight:800; font-size:clamp(34px, 6.4vw, 76px); line-height:.95; text-transform:uppercase; color:var(--game-hi); }
.dv-run { position:relative; height:6px; margin-top:12px; overflow:hidden; background:#06070a; }
.dv-run i { position:absolute; inset:0; width:34%; background:repeating-linear-gradient(90deg, var(--game) 0 7px, transparent 7px 10px); animation:dv-run 1.05s linear infinite; will-change:transform; }
@keyframes dv-run { from { transform:translateX(-105%); } to { transform:translateX(300%); } }

.dv-shade { position:absolute; inset:auto 0 0; height:52%; opacity:0; background:linear-gradient(0deg, rgba(3,5,8,.9), rgba(3,5,8,.45) 45%, transparent); transition:opacity .2s; }
.dv.names .dv-shade { opacity:1; }
.dv-side { position:absolute; bottom:clamp(74px, 15vh, 130px); max-width:min(64vw, 980px); visibility:hidden; opacity:0; display:flex; flex-direction:column; will-change:transform; }
.dv-side.a { left:0; align-items:flex-start; transform:translateX(-60px); } .dv-side.b { right:0; align-items:flex-end; transform:translateX(60px); }
.dv-side.on { visibility:visible; opacity:1; transform:none; transition:transform .34s cubic-bezier(.12,.85,.2,1), opacity .12s; }
.dv-top { display:flex; font-family:var(--display); text-transform:uppercase; white-space:nowrap; font-size:clamp(18px, 1.9vw, 27px); line-height:1.5; letter-spacing:.05em; }
.dv-top b { padding:0 16px; font-weight:800; color:var(--fi); background:linear-gradient(180deg, rgba(255,255,255,.35), transparent 45%, rgba(0,0,0,.18)), var(--fc); }
.dv-top span { padding:0 16px; font-weight:600; background:#0b0d11; }
.dv-side.a .dv-top b { padding-left:clamp(16px, 2.6vw, 44px); } .dv-side.b .dv-top { flex-direction:row-reverse; } .dv-side.b .dv-top b { padding-right:clamp(16px, 2.6vw, 44px); }
.dv-name { font-family:var(--display); font-weight:800; font-size:clamp(50px, min(10vw, 20vh), 170px); line-height:.86; letter-spacing:-.015em; text-transform:uppercase; white-space:nowrap; color:var(--ink); padding:7px 34px 12px; background:var(--brushed) 0 0 / 300px 180px, var(--metal-lit); box-shadow:inset 0 1px 0 #fff, inset 0 -3px 0 rgba(0,0,0,.25), 0 16px 34px rgba(0,0,0,.5); }
.dv-side.a .dv-name { padding-left:clamp(16px, 2.6vw, 44px); border-right:12px solid var(--fc); } .dv-side.b .dv-name { padding-right:clamp(16px, 2.6vw, 44px); border-left:12px solid var(--fc); }
.dv-line { margin:0; padding:9px 20px 10px; max-width:60ch; font-size:clamp(15px, 1.35vw, 20px); line-height:1.35; font-weight:500; background:#0b0d11; text-wrap:pretty; }
.dv-side.a .dv-line { padding-left:clamp(16px, 2.6vw, 44px); } .dv-side.b .dv-line { padding-right:clamp(16px, 2.6vw, 44px); text-align:right; }
.dv.both .dv-side { max-width:49.4vw; } .dv.both .dv-name { font-size:clamp(28px, min(5.6vw, 14vh), 104px); } .dv.both .dv-line { display:none; }
.dv-stage { position:absolute; left:50%; bottom:clamp(18px, 4.4vh, 40px); display:flex; height:42px; font-family:var(--display); text-transform:uppercase; white-space:nowrap; opacity:0; transform:translate(-50%, 26px); box-shadow:0 10px 22px rgba(0,0,0,.55); }
.dv-stage b { padding:0 20px; font-size:26px; line-height:42px; font-weight:800; color:var(--game-ink); background:linear-gradient(180deg, var(--game-hi), var(--game) 40%, var(--game-lo)); }
.dv-stage span { padding:0 16px; font-size:19px; line-height:42px; font-weight:600; letter-spacing:.04em; background:#0b0d11; }
.dv.both .dv-stage { opacity:1; transform:translate(-50%, 0); transition:transform .3s .1s cubic-bezier(.12,.85,.2,1), opacity .15s .1s; }
.dv-skip { position:absolute; right:clamp(16px, 2.6vw, 44px); top:max(18px, env(safe-area-inset-top)); font-size:15px; font-weight:600; text-shadow:0 1px 4px #000; opacity:0; }
.dv.names .dv-skip { opacity:.85; }
.dv.tap { pointer-events:auto; }
/* The short one, over the stage itself (rematch, or somebody joined). */
.dv.sting .dv-side { bottom:auto; top:32%; } .dv.sting .dv-side.b { top:calc(32% + clamp(86px, 19vh, 170px)); } .dv.sting .dv-side { max-width:80vw; } .dv.sting .dv-name { font-size:clamp(38px, min(8vw, 14vh), 120px); } .dv.sting .dv-shade { inset:0; height:auto; background:linear-gradient(180deg, transparent 12%, rgba(3,5,8,.62) 34% 72%, transparent 92%); }
@media (orientation:portrait) and (max-width:900px) {
  .dv-side { max-width:96vw; } .dv-name { font-size:clamp(46px, 16vw, 120px); padding-right:18px; }
  .dv.both .dv-side { max-width:88vw; } .dv.both .dv-name { font-size:clamp(34px, 11.4vw, 84px); } .dv.both .dv-side.a { bottom:clamp(170px, 27vh, 290px); } .dv.both .dv-side.b { bottom:84px; }
  .dv-skip { right:auto; left:16px; top:max(66px, calc(env(safe-area-inset-top) + 54px)); }
  .dv-stage b { font-size:22px; } .dv-stage span { font-size:16px; padding:0 12px; }
  .dv.sting .dv-side.a { bottom:auto; } .dv.sting .dv-side.b { bottom:auto; }
}
.motion-reduced .dv-door { transform:none !important; opacity:0; transition:opacity .15s, visibility 0s .15s; } .motion-reduced .dv.shut .dv-door { opacity:1; transition:opacity .15s, visibility 0s; }
.motion-reduced .dv-side, .motion-reduced .dv-stage { transition:opacity .15s !important; } .motion-reduced .dv-side { transform:none; } .motion-reduced .dv-run i { animation:none; width:100%; opacity:.6; }
`;

/** Seconds the doors take to close or open. */
export const DOOR = 0.26;

export class VersusGraphics {
  readonly root: HTMLElement;
  private pictures: HTMLImageElement[] = STAGE_LIST.map((_, i) => { const p = h('img', { alt: '', class: 'hidden', decoding: 'async', src: stagePicture(i), onerror: () => p.remove() }); return p; });
  private boardSmall = h('small'); private boardBig = h('b');
  private sides = [this.side('a'), this.side('b')];
  private stage = h('b'); private rules = h('span'); private skip = h('div', { class: 'dv-skip' }, 'Press any attack or tap to skip');
  shut = false;

  constructor(parent: HTMLElement, onTap: () => void) {
    this.root = h('div', { class: 'dv' }, h('style', {}, CSS), h('div', { class: 'dv-shade' }), this.sides[0].el, this.sides[1].el, h('div', { class: 'dv-stage' }, this.stage, this.rules), this.skip,
      h('div', { class: 'dv-door a' }), h('div', { class: 'dv-door b' }), h('div', { class: 'dv-board' }, h('div', {}, ...this.pictures, this.boardSmall, this.boardBig, h('div', { class: 'dv-run' }, h('i')))));
    this.root.addEventListener('pointerup', onTap);
    parent.appendChild(this.root);
  }

  private side(k: 'a' | 'b') {
    const title = h('b'), who = h('span'), name = h('div', { class: 'dv-name' }), line = h('p', { class: 'dv-line' });
    return { el: h('div', { class: `dv-side ${k}` }, h('div', { class: 'dv-top' }, title, who), name, line), title, who, name, line };
  }

  /** What the introduction will say. */
  prepare(sides: [VersusSide, VersusSide], stage: number, roundsToWin: number, skippable: boolean) {
    sides.forEach((s, i) => {
      const f = FIGHTERS[s.fighter], ui = this.sides[i];
      if (!f) return;
      ui.el.style.setProperty('--fc', f.palette.accent); ui.el.style.setProperty('--fi', inkOn(f.palette.accent));
      ui.title.textContent = f.title; ui.who.textContent = s.who; ui.name.textContent = f.name; ui.line.textContent = f.blurb;
      this.root.style.setProperty(i ? '--db' : '--da', f.palette.accent);
    });
    this.stage.textContent = STAGE_LIST[stage]?.name ?? '';
    this.rules.textContent = roundsToWin > 1 ? `First to ${roundsToWin} rounds` : 'One round';
    this.skip.classList.toggle('hidden', !skippable); this.root.classList.toggle('tap', skippable);
  }

  /** Close the doors; the board on them says why. */
  close(small: string, big: string, stage = -1) { this.pictures.forEach((p, i) => p.classList.toggle('hidden', i !== stage)); this.boardSmall.textContent = small; this.boardBig.textContent = big; this.shut = true; this.root.classList.add('shut'); }
  open() { this.shut = false; this.root.classList.remove('shut'); }

  /** Which names are up: 0, 1, both, or none (-1). `sting` = the short one over the stage. */
  names(which: 0 | 1 | 'both' | -1, sting = false) {
    const c = this.root.classList;
    c.toggle('names', which !== -1); c.toggle('both', which === 'both' && !sting); c.toggle('sting', sting);
    this.sides.forEach((s, i) => {
      const on = which === 'both' || which === i;
      // Slide in again on every cut.
      s.el.classList.remove('on');
      if (on) { void s.el.offsetWidth; s.el.classList.add('on'); }
    });
    if (which === -1) c.remove('tap');
  }

  dispose() { this.root.remove(); }
}
