/**
 * Crownbreakers HUD (plain DOM over the canvas): health bars with a delayed
 * "damage ghost", names, round pips, the round clock, Crown Art meters,
 * combo counters, the announcer, the match-end panel, the move list and a
 * first-time controls hint. It only writes to the page when a value changes.
 */
import { h } from '../../../platform/ui/dom';
import { FIGHTERS } from '../config/fighters';
import { MAX_METER, MOVE_SLOTS, TICK_RATE, type DuelState, type MoveDef, type MoveSlot } from '../sim/types';

const CSS = `
.dl-hud { position:absolute; inset:0; pointer-events:none; font-family:var(--font); color:#fff; text-shadow:0 1px 3px rgba(0,0,0,.6); --edge:max(18px, env(safe-area-inset-left)); --edger:max(18px, env(safe-area-inset-right)); --p1:#ff2d46; --p2:#4cc4ff; }
.dl-hud .plate { position:relative; isolation:isolate; }
.dl-hud .plate::before { content:''; position:absolute; inset:0; z-index:-1; transform:skewX(var(--lean)); border-radius:5px; background:linear-gradient(100deg, rgba(7,9,13,.92), rgba(7,9,13,.74)); border-left:4px solid var(--sc, var(--accent)); box-shadow:0 8px 24px -12px rgba(0,0,0,.8); }
.dl-top { position:absolute; left:var(--edge); right:var(--edger); top:14px; display:grid; grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); gap:12px; align-items:start; }
.dl-side { display:flex; flex-direction:column; gap:5px; min-width:0; }
.dl-side.p1 { --sc:var(--p1); align-items:flex-end; }
.dl-side.p2 { --sc:var(--p2); align-items:flex-start; }
.dl-name { display:flex; align-items:baseline; gap:10px; max-width:100%; padding:2px 16px 4px 14px; white-space:nowrap; }
.dl-side.p2 .dl-name { flex-direction:row-reverse; }
.dl-side.p2 .dl-name::before { transform:skewX(calc(var(--lean) * -1)); border-left:none; border-right:4px solid var(--sc); background:linear-gradient(260deg, rgba(7,9,13,.92), rgba(7,9,13,.74)); }
.dl-name b { font-family:var(--display); font-style:italic; font-weight:800; font-size:26px; line-height:1.05; text-transform:uppercase; letter-spacing:.01em; overflow:hidden; text-overflow:ellipsis; }
.dl-name small { font-size:12px; font-weight:700; letter-spacing:.14em; text-transform:uppercase; opacity:.72; overflow:hidden; text-overflow:ellipsis; }
.dl-name .tag { font-family:var(--display); font-style:italic; font-weight:800; font-size:13px; letter-spacing:.12em; text-transform:uppercase; padding:1px 7px; border-radius:3px; background:var(--sc); color:#fff; text-shadow:none; }
.dl-bar { position:relative; width:100%; height:24px; transform:skewX(var(--lean)); background:rgba(7,9,13,.88); border:2px solid rgba(255,255,255,.38); border-radius:3px; overflow:hidden; box-shadow:0 8px 22px -10px rgba(0,0,0,.9); }
.dl-side.p2 .dl-bar { transform:skewX(calc(var(--lean) * -1)); }
.dl-bar div { position:absolute; inset:0; transform:scaleX(1); will-change:transform; }
.dl-side.p1 .dl-bar div { transform-origin:right center; }
.dl-side.p2 .dl-bar div { transform-origin:left center; }
.dl-bar .ghost { background:linear-gradient(180deg, #ff6b7a, #c4102a); }
.dl-bar .fill { background:linear-gradient(180deg, #fff3b0 0%, #ffd23f 38%, #ff9f1c 100%); box-shadow:inset 0 -3px 0 rgba(0,0,0,.18); }
.dl-bar.low .fill { background:linear-gradient(180deg, #ffb3b3 0%, #ff4a5c 45%, #b0001b 100%); animation:dllow .6s ease-in-out infinite alternate; }
@keyframes dllow { to { filter:brightness(1.35); } }
.dl-bar::after { content:''; position:absolute; inset:0; background:repeating-linear-gradient(90deg, transparent 0 calc(10% - 2px), rgba(0,0,0,.28) calc(10% - 2px) 10%); pointer-events:none; }
.dl-sub { display:flex; align-items:center; gap:12px; width:100%; }
.dl-side.p2 .dl-sub { flex-direction:row-reverse; }
.dl-pips { display:flex; gap:6px; flex:none; }
.dl-pips i { width:14px; height:14px; transform:rotate(45deg); border:2px solid rgba(255,255,255,.6); background:rgba(7,9,13,.6); box-shadow:0 1px 4px rgba(0,0,0,.6); }
.dl-pips i.on { background:var(--warn); border-color:#fff; box-shadow:0 0 12px var(--warn); }
.dl-meter { flex:1; display:flex; align-items:center; gap:8px; min-width:0; }
.dl-side.p1 .dl-meter { flex-direction:row-reverse; }
.dl-meter .mb { position:relative; flex:1; height:11px; max-width:280px; transform:skewX(-24deg); background:rgba(7,9,13,.86); border:1px solid rgba(255,255,255,.42); border-radius:2px; overflow:hidden; }
.dl-meter .mb div { position:absolute; inset:0; transform:scaleX(0); background:linear-gradient(90deg, var(--accent2), #b7ecff); }
.dl-side.p1 .dl-meter .mb div { transform-origin:right center; }
.dl-side.p2 .dl-meter .mb div { transform-origin:left center; }
.dl-meter span { font-family:var(--display); font-style:italic; font-weight:800; font-size:14px; letter-spacing:.12em; text-transform:uppercase; opacity:.92; text-shadow:0 0 6px #000, 0 1px 3px #000; white-space:nowrap; }
.dl-meter.ready .mb { border-color:#fff; box-shadow:0 0 14px var(--warn); }
.dl-meter.ready .mb div { background:linear-gradient(90deg, #ff8a1f, var(--warn), #fff6c8, var(--warn)); background-size:200% 100%; animation:dlshine 1s linear infinite; }
.dl-meter.ready span { opacity:1; color:var(--warn); text-shadow:0 0 10px rgba(255,190,40,.9), 0 1px 3px rgba(0,0,0,.7); }
@keyframes dlshine { to { background-position:-200% 0; } }
.dl-clock { min-width:78px; padding:0 10px 2px; text-align:center; font-family:var(--display); font-style:italic; font-weight:800; font-size:56px; line-height:1; font-variant-numeric:tabular-nums; letter-spacing:-.02em; }
.dl-clock::before { border-left:none !important; outline:1px solid rgba(255,255,255,.18); }
.dl-clock small { display:block; font-size:12px; font-weight:700; letter-spacing:.2em; opacity:.7; margin-top:-2px; }
.dl-clock.warn { color:var(--warn); }
.dl-clock.out { color:var(--bad); }
.touch-ui .dl-clock { margin-top:46px; }
/* The platform's frame counter sits where our clock is: tuck it under the clock while a match is on. */
.fps-chip, .touch-ui .fps-chip { top:98px; left:50%; transform:translateX(-50%); }
.touch-ui .fps-chip { top:132px; }
.dl-combo { position:absolute; left:0; top:0; pointer-events:none; font-family:var(--display); font-style:italic; font-weight:800; text-transform:uppercase; line-height:.9; white-space:nowrap; opacity:0; transition:opacity .25s; text-align:center; }
.dl-combo.show { opacity:1; }
.dl-combo b { display:block; font-size:54px; color:var(--sc); text-shadow:0 0 18px var(--sc), 0 2px 4px rgba(0,0,0,.8); }
.dl-combo span { font-size:20px; letter-spacing:.14em; }
.dl-combo.bump b { animation:dlbump .25s ease-out; }
@keyframes dlbump { from { transform:scale(1.45); } }
.dl-ann { position:absolute; left:0; right:0; top:30%; display:flex; flex-direction:column; align-items:center; gap:6px; pointer-events:none; }
.dl-ann .big { font-family:var(--display); font-style:italic; font-weight:800; font-size:min(120px, 17vw); line-height:.9; letter-spacing:-.01em; text-transform:uppercase; color:var(--ac, #fff); text-shadow:0 0 34px var(--ag, rgba(255,140,40,.55)), 0 6px 26px rgba(0,0,0,.7); opacity:0; white-space:nowrap; }
.dl-ann .sub { padding:5px 30px 7px; transform:skewX(var(--lean)); background:linear-gradient(90deg, transparent, rgba(7,9,13,.86) 14% 86%, transparent); border-top:2px solid var(--ac, #fff); border-bottom:2px solid var(--ac, #fff); font-family:var(--display); font-style:italic; font-weight:800; font-size:30px; line-height:1; text-transform:uppercase; letter-spacing:.06em; opacity:0; }
.dl-ann.show .big, .dl-ann.show .sub.on { opacity:1; }
.dl-ann.show .big { animation:dlslam .42s cubic-bezier(.2,.9,.3,1.25); }
.dl-ann.show .sub.on { animation:dlsub .5s .12s both ease-out; }
@keyframes dlslam { from { transform:scale(2.1); opacity:0; filter:blur(6px); } 60% { opacity:1; } }
@keyframes dlsub { from { transform:translateX(-40px) skewX(var(--lean)); opacity:0; } }
.dl-ann.out .big, .dl-ann.out .sub { opacity:0; transition:opacity .3s; }
.dl-btns { position:absolute; left:50%; bottom:max(14px, env(safe-area-inset-bottom)); transform:translateX(-50%); display:flex; gap:8px; pointer-events:auto; }
.dl-btns button { min-height:34px; padding:4px 16px; font-family:var(--display); font-style:italic; font-weight:800; font-size:15px; letter-spacing:.1em; text-transform:uppercase; background:rgba(7,9,13,.6); }
.dl-btns kbd, .dl-hint kbd, .dl-moves kbd { font-family:var(--font); font-style:normal; font-size:11px; font-weight:700; padding:1px 6px; border-radius:4px; border:1px solid rgba(255,255,255,.35); background:rgba(255,255,255,.08); letter-spacing:0; }
.touch-ui .dl-btns kbd { display:none; }
.dl-hint { position:absolute; left:50%; bottom:68px; transform:translateX(-50%); width:min(720px, 92vw); padding:12px 18px; pointer-events:auto; text-shadow:none; display:flex; flex-direction:column; gap:8px; transition:opacity .4s; }
.dl-hint.gone { opacity:0; pointer-events:none; }
.dl-hint h3 { margin:0; font-family:var(--display); font-style:italic; font-weight:800; font-size:20px; text-transform:uppercase; letter-spacing:.06em; color:var(--accent-hi); }
.dl-hint .grid { display:flex; flex-wrap:wrap; gap:6px 16px; font-size:13px; }
.dl-hint .grid span { white-space:nowrap; }
.dl-hint .grid b { font-weight:700; opacity:.7; margin-right:6px; text-transform:uppercase; font-size:11px; letter-spacing:.1em; }
.dl-moves { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:min(980px, 95vw); max-height:88vh; max-height:88dvh; overflow:auto; scrollbar-width:thin; padding:18px 22px; pointer-events:auto; text-shadow:none; display:none; background:rgba(9,11,16,.95); }
.dl-moves.show { display:block; }
.dl-moves .cols { display:grid; grid-template-columns:repeat(auto-fit, minmax(300px, 1fr)); gap:18px 26px; }
.dl-moves h2 { margin:0 0 2px; font-family:var(--display); font-style:italic; font-weight:800; font-size:30px; text-transform:uppercase; line-height:1; }
.dl-moves h2 small { display:block; font-family:var(--font); font-style:normal; font-size:12px; font-weight:700; letter-spacing:.14em; color:var(--muted); margin-top:4px; }
.dl-moves table { width:100%; border-collapse:collapse; font-size:14px; margin-top:8px; }
.dl-moves td { padding:5px 6px; border-bottom:1px solid rgba(255,255,255,.07); vertical-align:top; }
.dl-moves td.k { white-space:nowrap; color:var(--accent-hi); font-weight:700; width:1%; }
.dl-moves td.d { text-align:right; color:var(--muted); font-variant-numeric:tabular-nums; width:1%; white-space:nowrap; }
.dl-moves tr.sp td:first-child b { color:var(--accent2); }
.dl-moves tr.ca td:first-child b { color:var(--warn); }
.dl-moves td small { display:block; color:var(--muted); font-size:12px; }
.dl-moves .ctl { margin-top:14px; display:flex; flex-wrap:wrap; gap:6px 18px; font-size:13px; color:var(--muted); }
.dl-moves .ctl b { color:#fff; }
.dl-moves .close { position:absolute; right:12px; top:12px; min-height:32px; padding:4px 12px; }
.dl-panel { position:absolute; left:50%; top:52%; transform:translate(-50%,-50%); width:min(560px, 92vw); padding:clamp(16px, 3vh, 28px); pointer-events:auto; text-shadow:none; display:flex; flex-direction:column; gap:14px; align-items:stretch; text-align:center; background:rgba(9,11,16,.94); animation:dlpanel .4s cubic-bezier(.2,.8,.3,1); }
@keyframes dlpanel { from { opacity:0; transform:translate(-50%,-44%); } }
.dl-panel .k { font-size:12px; font-weight:700; letter-spacing:.22em; text-transform:uppercase; color:var(--muted); }
.dl-panel .w { font-family:var(--display); font-style:italic; font-weight:800; font-size:clamp(38px, 7vh, 60px); line-height:.95; text-transform:uppercase; color:var(--wc, #fff); text-shadow:0 0 30px var(--wc, transparent); }
.dl-panel .t { color:var(--muted); font-size:14px; }
.dl-panel .score { font-family:var(--display); font-style:italic; font-weight:800; font-size:34px; font-variant-numeric:tabular-nums; }
.dl-panel .row { justify-content:center; flex-wrap:wrap; }
@media (max-width: 700px) {
  .dl-hud { --edge:max(8px, env(safe-area-inset-left)); --edger:max(8px, env(safe-area-inset-right)); }
  .dl-top { top:8px; gap:6px; }
  .dl-name { padding:1px 10px 2px 9px; gap:6px; } .dl-name b { font-size:17px; } .dl-name small { display:none; } .dl-name .tag { font-size:10px; padding:0 5px; }
  .dl-bar { height:15px; border-width:1.5px; }
  .dl-pips i { width:9px; height:9px; border-width:1.5px; } .dl-pips { gap:4px; }
  .dl-sub { gap:6px; } .dl-meter span { display:none; } .dl-meter.ready span { display:inline; font-size:10px; letter-spacing:.06em; } .dl-meter .mb { height:6px; }
  .dl-clock { min-width:46px; font-size:34px; padding:0 4px 1px; } .dl-clock small { font-size:9px; letter-spacing:.1em; }
  .dl-combo b { font-size:36px; } .dl-combo span { font-size:14px; }
  .dl-ann .sub { font-size:20px; padding:4px 18px 5px; }
  .dl-hint { bottom:auto; top:96px; padding:10px 12px; } .dl-hint .grid { font-size:12px; gap:4px 12px; }
  .dl-moves { padding:14px; } .dl-moves .cols { grid-template-columns:1fr; } .dl-moves h2 { font-size:24px; } .dl-moves table { font-size:13px; }
}
@media (max-height: 520px) and (min-width: 560px) {
  .dl-top { top:6px; }
  .dl-name b { font-size:19px; } .dl-name small { display:none; }
  .dl-bar { height:16px; }
  .dl-clock { font-size:38px; min-width:56px; }
  .dl-ann { top:24%; } .dl-ann .big { font-size:min(84px, 17vh); } .dl-ann .sub { font-size:22px; }
  .dl-hint { bottom:auto; top:84px; }
  .dl-panel { gap:8px; }
}
.dl-touch { position:absolute; inset:0; pointer-events:none; }
.dl-stick { position:absolute; left:max(22px, env(safe-area-inset-left)); bottom:max(22px, env(safe-area-inset-bottom)); width:136px; height:136px; border-radius:50%; background:rgba(10,13,20,.45); border:2px solid rgba(255,255,255,.28); backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px); pointer-events:auto; touch-action:none; }
.dl-knob { position:absolute; left:calc(50% - 28px); top:calc(50% - 28px); width:56px; height:56px; border-radius:50%; background:rgba(255,255,255,.85); box-shadow:0 2px 12px rgba(0,0,0,.45); }
.dl-tbtns { position:absolute; right:max(18px, env(safe-area-inset-right)); bottom:max(18px, env(safe-area-inset-bottom)); display:grid; grid-template-columns:repeat(2, 72px); gap:10px; pointer-events:auto; }
.dl-tbtn { width:72px; height:72px; min-height:0; padding:0; border-radius:50%; border:2px solid rgba(255,255,255,.3); background:rgba(10,13,20,.52); backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px); color:#fff; font-family:var(--display); font-style:italic; font-weight:800; font-size:15px; letter-spacing:.06em; text-transform:uppercase; touch-action:none; }
.dl-tbtn.special { background:linear-gradient(135deg, rgba(76,196,255,.6), rgba(30,90,200,.6)); }
.dl-tbtn.heavy { background:linear-gradient(135deg, rgba(255,45,70,.65), rgba(255,138,31,.65)); }
.dl-tbtn.on { background:rgba(255,255,255,.5); border-color:#fff; transform:scale(.94); }
@media (max-width: 700px), (max-height: 520px) {
  .dl-stick { width:116px; height:116px; } .dl-knob { width:48px; height:48px; left:calc(50% - 24px); top:calc(50% - 24px); }
  .dl-tbtns { grid-template-columns:repeat(2, 62px); gap:8px; } .dl-tbtn { width:62px; height:62px; font-size:13px; }
  .touch-ui .dl-btns { bottom:auto; top:calc(100% - 52px); }
}
@media (prefers-reduced-motion: reduce) {
  .dl-ann.show .big, .dl-ann.show .sub.on, .dl-combo.bump b, .dl-bar.low .fill, .dl-meter.ready .mb div, .dl-panel { animation:none; }
}
`;

/** Who plays one side, for the name plates. */
export interface SideInfo {
  fighter: number;
  /** Shown in the small coloured tag: 'You', 'P2', 'CPU' or a player's name. */
  tag: string;
  /** Used in "<name> wins": the player's name, or the fighter's for the computer. */
  winnerName: string;
}

/** One column of the move list. */
export interface MoveListColumn {
  fighter: number;
  heading: string;
  moves: Record<MoveSlot, MoveDef> | null;
  /** Control labels: light, heavy, special, block, move, jump, crouch. */
  keys: Record<'move' | 'jump' | 'crouch' | 'light' | 'heavy' | 'special' | 'block', string>;
}

/**
 * How each move is done. The simulation decides; keep this in step with it.
 * (`dir` = towards or away from the rival.)
 */
const HOW: Record<MoveSlot, string> = {
  light: 'Light',
  heavy: 'Heavy',
  crouchLight: '↓ + Light',
  crouchHeavy: '↓ + Heavy',
  airLight: 'In the air: Light',
  airHeavy: 'In the air: Heavy',
  throw: 'Up close: toward + Heavy',
  special1: 'Special',
  special2: '← or → + Special',
  crownArt: '↓ + Special, full meter',
};

const HINT_KEY = 'crownbreakers.hintSeen';

export class DuelHud {
  readonly root: HTMLDivElement;
  private sides: {
    el: HTMLElement; name: HTMLElement; title: HTMLElement; tag: HTMLElement;
    bar: HTMLElement; fill: HTMLElement; ghost: HTMLElement; pips: HTMLElement;
    meter: HTMLElement; meterFill: HTMLElement; meterLabel: HTMLElement;
    combo: HTMLElement; comboN: HTMLElement;
    ghostV: number; ghostHold: number; comboShown: number; comboTimer: number;
  }[] = [];
  private clock = h('div', { class: 'dl-clock plate' });
  private clockN = h('span');
  private annBig = h('div', { class: 'big' });
  private annSub = h('div', { class: 'sub' });
  private ann = h('div', { class: 'dl-ann' }, this.annBig, this.annSub);
  private annTimer: ReturnType<typeof setTimeout> | null = null;
  private moves = h('div', { class: 'dl-moves panel' });
  private movesPinned = false;
  private hint: HTMLElement | null = null;
  private hintTimer: ReturnType<typeof setTimeout> | null = null;
  private panel: HTMLElement | null = null;
  private btns: HTMLElement;
  /** What is on screen now, so nothing is written to the page twice. */
  private shown: Record<string, string | number | boolean> = {};

  constructor(parent: HTMLElement, onMovesButton: () => void) {
    const top = h('div', { class: 'dl-top' });
    const mkSide = (i: 0 | 1) => {
      const name = h('b'), title = h('small'), tag = h('span', { class: 'tag' });
      const fill = h('div', { class: 'fill' }), ghost = h('div', { class: 'ghost' });
      const bar = h('div', { class: 'dl-bar' }, ghost, fill);
      const pips = h('div', { class: 'dl-pips' });
      const meterFill = h('div'), meterLabel = h('span', {}, 'Crown');
      const meter = h('div', { class: 'dl-meter' }, h('div', { class: 'mb' }, meterFill), meterLabel);
      const el = h('div', { class: `dl-side p${i + 1}` }, h('div', { class: 'dl-name plate' }, name, title, tag), bar, h('div', { class: 'dl-sub' }, pips, meter));
      const comboN = h('b');
      const combo = h('div', { class: 'dl-combo', style: `--sc:var(--p${i + 1})` }, comboN, h('span', {}, 'hits'));
      this.sides.push({ el, name, title, tag, bar, fill, ghost, pips, meter, meterFill, meterLabel, combo, comboN, ghostV: 1, ghostHold: 0, comboShown: 0, comboTimer: 0 });
      return el;
    };
    const p1 = mkSide(0), p2 = mkSide(1);
    this.clock.append(this.clockN, h('small', {}, 'Time'));
    top.append(p1, this.clock, p2);
    this.btns = h('div', { class: 'dl-btns' },
      h('button', { type: 'button', onclick: (e: MouseEvent) => { (e.currentTarget as HTMLElement).blur(); onMovesButton(); } }, 'Moves ', h('kbd', {}, 'Tab')));
    this.root = h('div', { class: 'dl-hud' }, h('style', {}, CSS), top, this.sides[0].combo, this.sides[1].combo, this.ann, this.btns, this.moves);
    parent.appendChild(this.root);
  }

  private put(key: string, value: string | number | boolean, apply: (v: any) => void) {
    if (this.shown[key] === value) return false;
    this.shown[key] = value;
    apply(value);
    return true;
  }

  /** Names, titles and pips for a new match. */
  setup(sides: [SideInfo, SideInfo], roundsToWin: number) {
    sides.forEach((s, i) => {
      const ui = this.sides[i];
      const f = FIGHTERS[s.fighter];
      ui.name.textContent = f?.name ?? '?';
      ui.title.textContent = f?.title ?? '';
      ui.tag.textContent = s.tag;
      ui.tag.style.display = s.tag ? '' : 'none';
      ui.pips.replaceChildren(...Array.from({ length: roundsToWin }, () => h('i')));
      ui.ghostV = 1;
      ui.comboShown = 0;
    });
    this.shown = {};
  }

  /** Refresh from the simulation state. `project` maps a stage point to screen pixels. */
  frame(state: DuelState, dt: number, project: ((x: number, y: number) => { x: number; y: number }) | null) {
    const secs = Math.max(0, Math.ceil(state.timer / TICK_RATE));
    this.put('clock', secs, (v) => (this.clockN.textContent = String(v)));
    this.put('clockc', secs <= 0 ? 'out' : secs <= 10 && state.phase === 'fight' ? 'warn' : '', (c) => { this.clock.classList.toggle('warn', c === 'warn'); this.clock.classList.toggle('out', c === 'out'); });

    state.fighters.forEach((f, i) => {
      const ui = this.sides[i];
      const frac = f.maxHealth > 0 ? Math.max(0, Math.min(1, f.health / f.maxHealth)) : 0;
      const fr = Math.round(frac * 1000) / 1000;
      this.put(`hp${i}`, fr, (v) => (ui.fill.style.transform = `scaleX(${v})`));
      this.put(`low${i}`, frac > 0 && frac < 0.25, (v) => ui.bar.classList.toggle('low', v));
      // The damage ghost waits a moment, then slides down to the real value.
      if (fr >= ui.ghostV) { ui.ghostV = fr; ui.ghostHold = 0.5; }
      else if ((ui.ghostHold -= dt) <= 0) ui.ghostV = Math.max(fr, ui.ghostV - dt * 0.7);
      this.put(`gh${i}`, Math.round(ui.ghostV * 500) / 500, (v) => (ui.ghost.style.transform = `scaleX(${v})`));

      this.put(`wins${i}`, f.wins, (w) => [...ui.pips.children].forEach((p, k) => p.classList.toggle('on', k < w)));
      const m = Math.max(0, Math.min(1, f.meter / MAX_METER));
      this.put(`m${i}`, Math.round(m * 200) / 200, (v) => (ui.meterFill.style.transform = `scaleX(${v})`));
      this.put(`mr${i}`, m >= 1, (r) => { ui.meter.classList.toggle('ready', r); ui.meterLabel.textContent = r ? 'Crown Art ready' : 'Crown'; });

      // Combo counter next to whoever is landing the hits.
      if (f.combo >= 2) {
        ui.comboTimer = 1.1;
        if (f.combo !== ui.comboShown) {
          ui.comboShown = f.combo;
          ui.comboN.textContent = String(f.combo);
          ui.combo.classList.remove('bump');
          void ui.combo.offsetWidth;
          ui.combo.classList.add('bump');
        }
      } else if (ui.comboTimer > 0) ui.comboTimer -= dt;
      const visible = ui.comboTimer > 0;
      this.put(`cs${i}`, visible, (v) => ui.combo.classList.toggle('show', v));
      if (!visible) ui.comboShown = 0;
      if (visible && project) {
        const p = project(f.x, f.y + 2.4);
        const w = this.root.clientWidth || innerWidth;
        // Keep it on screen and a little to the outside of the fighter.
        const x = Math.max(60, Math.min(w - 60, p.x + (i === 0 ? -70 : 70)));
        const y = Math.max(110, p.y);
        this.put(`cp${i}`, `${Math.round(x / 4) * 4},${Math.round(y / 4) * 4}`, (s: string) => {
          const [cx, cy] = s.split(',').map(Number);
          ui.combo.style.transform = `translate(${cx}px, ${cy}px) translate(-50%, -100%)`;
        });
      }
    });
  }

  /** Big centre text. `sub` is an optional line under it. */
  announce(big: string, sub = '', color = '#fff', ms = 1400) {
    if (this.annTimer) clearTimeout(this.annTimer);
    this.annBig.textContent = big;
    this.annSub.textContent = sub;
    this.annSub.classList.toggle('on', !!sub);
    this.ann.style.setProperty('--ac', color);
    this.ann.classList.remove('show', 'out');
    void this.ann.offsetWidth;
    this.ann.classList.add('show');
    this.annTimer = setTimeout(() => {
      this.ann.classList.add('out');
      this.annTimer = setTimeout(() => this.ann.classList.remove('show', 'out'), 320);
    }, ms);
  }

  clearAnnounce() {
    if (this.annTimer) clearTimeout(this.annTimer);
    this.annTimer = null;
    this.ann.classList.remove('show', 'out');
  }

  // ------------------------------------------------------------------ move list

  buildMoves(cols: MoveListColumn[], extra: string) {
    const close = h('button', { class: 'close', type: 'button', onclick: () => this.toggleMoves(false) }, 'Close');
    const colEls = cols.map((c) => {
      const f = FIGHTERS[c.fighter];
      const rows = MOVE_SLOTS.map((slot) => {
        const m = c.moves?.[slot];
        const info = slot === 'special1' ? f.special1 : slot === 'special2' ? f.special2 : slot === 'crownArt' ? f.crownArt : null;
        const name = m?.name ?? info?.name ?? slot;
        return h('tr', { class: slot === 'crownArt' ? 'ca' : info ? 'sp' : '' },
          h('td', {}, h('b', {}, name), info ? h('small', {}, info.blurb) : null),
          h('td', { class: 'k' }, howWith(HOW[slot], c.keys)),
          h('td', { class: 'd' }, m ? `${m.damage}` : ''));
      });
      return h('div', {},
        h('h2', {}, f.name, h('small', {}, `${c.heading} · ${f.title}`)),
        h('table', {}, h('tbody', {},
          h('tr', {}, h('td', {}, h('b', {}, 'Dash')), h('td', { class: 'k' }, 'Tap ← ← or → →'), h('td', { class: 'd' }, '')),
          ...rows)),
        h('div', { class: 'ctl' },
          h('span', {}, 'Move ', h('b', {}, c.keys.move)), h('span', {}, 'Jump ', h('b', {}, c.keys.jump)), h('span', {}, 'Crouch ', h('b', {}, c.keys.crouch)),
          h('span', {}, 'Light ', h('b', {}, c.keys.light)), h('span', {}, 'Heavy ', h('b', {}, c.keys.heavy)), h('span', {}, 'Special ', h('b', {}, c.keys.special)),
          h('span', {}, 'Block ', h('b', {}, c.keys.block))));
    });
    this.moves.replaceChildren(close, h('div', { class: 'cols' }, ...colEls), extra ? h('div', { class: 'ctl' }, extra) : '');
  }

  /** The "Moves" button and Esc-free close button pin the list open. */
  toggleMoves(open = !this.movesPinned) {
    this.movesPinned = open;
  }

  /** Called every frame: open while Tab is held or while pinned. */
  setMovesOpen(held: boolean) {
    this.put('moves', held || this.movesPinned, (v) => this.moves.classList.toggle('show', v));
  }

  // ------------------------------------------------------------------ first-time hint

  /** Show the controls once per browser (or always when `force`). */
  showHint(lines: [string, string][], title: string, force = false) {
    let seen = false;
    try { seen = localStorage.getItem(HINT_KEY) === '1'; } catch { /* private mode */ }
    if (seen && !force) return;
    try { localStorage.setItem(HINT_KEY, '1'); } catch { /* ignore */ }
    this.hideHint();
    this.hint = h('div', { class: 'dl-hint plate', onclick: () => this.hideHint() },
      h('h3', {}, title),
      h('div', { class: 'grid' }, ...lines.map(([k, v]) => h('span', {}, h('b', {}, k), v))));
    this.root.appendChild(this.hint);
    this.hintTimer = setTimeout(() => this.hideHint(), 11000);
  }

  hideHint() {
    if (this.hintTimer) clearTimeout(this.hintTimer);
    this.hintTimer = null;
    const el = this.hint;
    this.hint = null;
    if (!el) return;
    el.classList.add('gone');
    setTimeout(() => el.remove(), 450);
  }

  // ------------------------------------------------------------------ match end

  showMatchEnd(o: { winner: string; color: string; fighter: number; score: string; isHost: boolean; onRematch: () => void; onLobby: () => void }) {
    this.hidePanel();
    const f = FIGHTERS[o.fighter];
    this.panel = h('div', { class: 'dl-panel panel', style: `--wc:${o.color}` },
      h('div', { class: 'k' }, 'Match over'),
      h('div', { class: 'w' }, `${o.winner} wins`),
      h('div', { class: 't' }, f ? `${f.name}, ${f.title}` : ''),
      h('div', { class: 'score' }, o.score),
      o.isHost
        ? h('div', { class: 'row' },
          h('button', { class: 'primary big grow', type: 'button', onclick: o.onRematch }, 'Rematch'),
          h('button', { class: 'big', type: 'button', onclick: o.onLobby }, 'Back to lobby'))
        : h('div', { class: 't' }, 'Waiting for the host…'));
    this.root.appendChild(this.panel);
    this.btns.style.display = 'none';
  }

  hidePanel() {
    this.panel?.remove();
    this.panel = null;
    this.btns.style.display = '';
  }

  get panelOpen() {
    return !!this.panel;
  }

  dispose() {
    if (this.annTimer) clearTimeout(this.annTimer);
    if (this.hintTimer) clearTimeout(this.hintTimer);
    this.root.remove();
  }
}

/** Put the player's key labels into a move's input text. */
function howWith(how: string, keys: MoveListColumn['keys']) {
  return how.replace(/Light|Heavy|Special/g, (m) => {
    const k = keys[m.toLowerCase() as 'light' | 'heavy' | 'special'];
    return k === m ? m : `${m} (${k})`;
  });
}
