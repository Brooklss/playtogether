/**
 * The second half of the Crownbreakers HUD: the two powers and their recharge,
 * the style tag, the tug-of-war of a clash, the final strike prompt, and the
 * small labels over stage objects. Like hud.ts it only touches the page when a
 * value changes.
 */
import { h } from '../../../platform/ui/dom';
import { PROP_NEAR } from './props';
import { PROP_TIMES } from './proptimes';
import { key, type SideKeys } from './hudkeys';
import { play, screenSize, sweep } from './hudfx';
import type { DuelEvent, DuelState, FighterState, MoveDef, MoveSlot, PropSkin, StageProp } from '../sim/types';

export { key, type Labels, type SideKeys } from './hudkeys';

/** How a fight is judged, from plain to superlative, and the colour of its lamps. */
export const RANKS: { name: string; at: number; c: string }[] = [
  { name: 'Plain', at: 0, c: '#aeb8c6' }, { name: 'Sharp', at: 20, c: '#dfe6ee' }, { name: 'Flashy', at: 42, c: '#9fd8ff' }, { name: 'Dazzling', at: 64, c: '#ffd58a' }, { name: 'Crownworthy', at: 85, c: '#ffb62e' },
];
export const PROP_NAME: Record<PropSkin, string> = { dish: 'Satellite dish', cardoor: 'Car door', speaker: 'Speaker', barrel: 'Fuel barrel', canister: 'Coolant canister', steamvent: 'Steam vent', coil: 'Floor coil', sparkjet: 'Spark jet', strapbox: 'Cargo box', fuelcan: 'Fuel canister', livewire: 'Live wire', lifering: 'Life ring', gasbottle: 'Gas bottle', breaker: 'Breaking wave' };

export const PLUS_CSS = `
.dl-pows { display:flex; gap:4px; flex:none; } .p2 .dl-pows { flex-direction:row-reverse; }
.dl-pow { position:relative; display:flex; align-items:center; gap:6px; padding:0 8px 0 6px; overflow:hidden; border-radius:1px; background:#0a0c10; box-shadow:0 0 0 1px #000, 0 1px 0 1px rgba(255,255,255,.12); }
.dl-pow .cg { position:absolute; inset:0; background:#46505e; transform-origin:left; transform:scaleX(0); }
.dl-pow.ok .cg { opacity:0; }
.dl-pow .led1 { position:relative; flex:none; width:7px; height:7px; border-radius:50%; background:#3a2022; box-shadow:0 0 0 1px #000; } .dl-pow .led1::after { content:''; position:absolute; inset:0; border-radius:50%; opacity:0; background:radial-gradient(circle at 40% 30%, #fff 0 20%, #a9f5bd 45%, #37c267); box-shadow:0 0 5px 1px rgba(80,230,130,.6); } .dl-pow.ok .led1::after { opacity:1; }
.dl-pow span { position:relative; font-size:13px; line-height:14px; font-weight:600; letter-spacing:.05em; color:#98a2b0; white-space:nowrap; } .dl-pow.ok span { color:#f1f4f8; }
.dl-pow .no { position:absolute; inset:0; opacity:0; background:rgba(226,40,50,.75); }
.dl-style { position:absolute; top:calc(100% + 1px); left:14px; height:21px; display:flex; align-items:stretch; overflow:hidden; opacity:0; transition:opacity .25s; font-size:14px; line-height:20px; background:#0a0c10; box-shadow:0 0 0 1px #050608; --rc:#fff; }
.dl-side.p2 .dl-style { left:auto; right:14px; flex-direction:row-reverse; }
.dl-style.on { opacity:1; }
.dl-style small { padding:0 8px; font-size:13px; font-weight:500; letter-spacing:.09em; color:#c5ccd6; }
.dl-style b { min-width:58px; padding:0 9px; text-align:center; font-weight:700; letter-spacing:.06em; color:#0c0f14; background:var(--plate); } .dl-style.r4 b { background:var(--lit); }
.dl-style .g { display:flex; align-items:center; gap:3px; padding:0 8px; } .dl-side.p2 .dl-style .g { flex-direction:row-reverse; }
.dl-style .g i { position:relative; width:10px; height:6px; overflow:hidden; background:#272d36; } .dl-style .g i::after { content:''; position:absolute; inset:0; background:var(--rc); transform:scaleX(var(--v, 0)); transform-origin:left; } .dl-side.p2 .dl-style .g i::after { transform-origin:right; }
.dl-style .wipe { position:absolute; inset:0 auto 0 0; width:45%; opacity:0; background:linear-gradient(90deg, transparent, #fff 45% 60%, transparent); }

.dl-tray { font-family:var(--display); text-transform:uppercase; border-radius:4px; background:var(--console); box-shadow:var(--con-edge); }
.dl-clash { position:absolute; left:50%; bottom:11%; width:min(500px, 88vw); margin-left:calc(min(500px, 88vw) / -2); visibility:hidden; padding:9px 12px 10px; }
.dl-clash.is-up { visibility:visible; }
.dl-clash .tug { position:relative; height:18px; border-radius:2px; overflow:hidden; box-shadow:0 0 0 1px #000, 0 1px 0 1px rgba(255,255,255,.16); background:linear-gradient(180deg, rgba(255,255,255,.4), transparent 45%, rgba(0,0,0,.3)), var(--c2); }
.dl-clash .tug .a { position:absolute; inset:0; background:linear-gradient(180deg, rgba(255,255,255,.4), transparent 45%, rgba(0,0,0,.3)), var(--c1); transform-origin:left; transform:scaleX(.5); will-change:transform; }
.dl-clash .tug.flip { background-color:var(--c1); } .dl-clash .tug.flip .a { background-color:var(--c2); }
.dl-clash .tug .s { position:absolute; inset:0; background:repeating-linear-gradient(90deg, transparent 0 7px, rgba(4,5,7,.85) 7px 9px); }
.dl-clash .tug .k { position:absolute; inset:0; will-change:transform; } .dl-clash .tug .k::before { content:''; position:absolute; left:-3px; top:0; bottom:0; width:6px; background:#fff; box-shadow:0 0 0 2px #0a0c10; }
.dl-clash .tug .m { position:absolute; left:50%; top:0; bottom:0; width:2px; margin-left:-1px; background:#0a0c10; }
.dl-left { height:3px; margin-top:8px; background:#07090c; overflow:hidden; } .dl-left i { display:block; height:100%; background:var(--amber); transform-origin:left; will-change:transform; }
.dl-clash .row { display:flex; justify-content:center; align-items:center; gap:14px; margin-bottom:8px; } .dl-clash .row.two { justify-content:space-between; } .dl-clash .row:empty { display:none; }
.dl-mash { display:flex; align-items:center; gap:7px; font-size:20px; } .dl-mash em { font-style:normal; font-weight:700; font-size:20px; line-height:1; letter-spacing:.05em; margin-right:4px; }
.dl-clash.is-up .dl-key { animation:dlpress .2s ease-in-out infinite alternate; } .dl-clash.is-up .dl-key + .dl-key { animation-delay:-.2s; } @keyframes dlpress { to { transform:translateY(3px); } }
.dl-finish { position:absolute; left:50%; bottom:max(58px, 9%); transform:translateX(-50%); visibility:hidden; text-align:center; }
.dl-finish.is-up { visibility:visible; }
.dl-finish.dl-tray {
  border-radius:0; background:linear-gradient(90deg, transparent, #100610f5 14% 86%, transparent);
  box-shadow:none; min-width:min(86vw,460px); color:#fff3e6;
}
.dl-finish.dl-tray .in { overflow:visible; }
.dl-finish.dl-tray b {
  background:linear-gradient(178deg,#fff7ca 18%,#ffbf68 45%,#ff5531 68%,#cc122a);
  background-clip:text; color:transparent; box-shadow:none;
  filter:drop-shadow(0 3px #560518) drop-shadow(0 0 14px #d31928aa);
  font-size:min(9.4vw,10vh,96px); font-weight:900; letter-spacing:-.025em;
  padding:4px 14px 8px; font-style:italic;
}
.dl-finish.dl-tray .dl-left { height:5px; margin:10px 12%; background:#371222; }
.dl-finish.dl-tray .dl-left i { background:linear-gradient(90deg,#9d0f21,#ff4335 76%,#ffe07d); }
.dl-finish.dl-tray .how { font-size:clamp(14px,2.7vh,24px); }
.dl-finish.dl-tray.watch .how { display:none; }

.dl-finish .in { overflow:hidden; } .dl-finish b { display:block; padding:3px 30px 6px; font-weight:700; font-size:min(46px, 10vw); line-height:1; letter-spacing:.02em; white-space:nowrap; color:#1c1000; background:var(--lit); box-shadow:inset 0 1px 0 rgba(255,255,255,.8); border-radius:3px 3px 0 0; }
.dl-finish .how { display:flex; align-items:center; justify-content:center; gap:9px; padding:7px 16px 0; font-size:20px; font-weight:600; letter-spacing:.04em; }
.dl-finish .dl-left { margin:8px 14px 10px; }
.dl-finish.watch b { font-size:min(32px, 8vw); padding:4px 24px 5px; color:#0c0f14; background:var(--plate); } .dl-finish.watch .how { display:none; }
.dl-prop { position:absolute; left:0; top:0; visibility:hidden; font-family:var(--display); text-transform:uppercase; white-space:nowrap; }
.dl-prop.is-up { visibility:visible; }
.dl-prop .t { display:table; margin:0 auto; padding:0 10px; font-weight:700; font-size:15px; line-height:21px; letter-spacing:.06em; color:#0c0f14; background:var(--plate); }
.dl-prop .w { display:flex; align-items:center; justify-content:center; gap:6px; padding:4px 10px 5px; font-size:15px; font-weight:600; background:rgba(10,12,16,.94); }
@media (max-width: 700px) {
  .dl-pow { padding:0 4px; } .dl-pow span { display:none; }
  .dl-style { left:6px; height:17px; font-size:13px; line-height:16px; } .dl-side.p2 .dl-style { right:6px; } .dl-style small { display:none; } .dl-style b { min-width:0; padding:0 7px; } .dl-style .g { padding:0 6px; } .dl-style .g i { width:7px; height:5px; }
  .touch-ui .dl-clash { bottom:28%; } .dl-mash { font-size:18px; } .dl-clash .row.two .dl-mash em { display:none; } .touch-ui .dl-finish { bottom:27%; }
}
@media (max-height: 520px) { .dl-pow span { font-size:12px; line-height:12px; } .dl-style { height:18px; font-size:13px; line-height:17px; } .dl-clash { bottom:max(54px, 9%); width:min(400px, 44vw); margin-left:calc(min(400px, 44vw) / -2); padding:6px 10px 8px; } .dl-finish { bottom:max(54px, 12%); } .dl-finish b { font-size:32px; padding:2px 24px 4px; } .dl-finish .how { font-size:17px; padding-top:5px; } }
`;

interface Pow { el: HTMLElement; charge: HTMLElement; name: HTMLElement; no: HTMLElement }
interface Side { pows: Pow[]; was: number[]; full: number[]; style: HTMLElement; word: HTMLElement; segs: HTMLElement[]; wipe: HTMLElement; rank: number; prop: HTMLElement; propT: HTMLElement; propW: HTMLElement }
type Table = Partial<Record<MoveSlot, MoveDef>> | null;
type Project = ((x: number, y: number) => { x: number; y: number }) | null;

export class HudPlus {
  private sides: Side[] = [];
  private clash: HTMLElement; private tug: HTMLElement; private tugA = h('div', { class: 'a' }); private tugK = h('div', { class: 'k' }); private clashLeft = h('i'); private mash = h('div', { class: 'row' });
  private finish: HTMLElement; private finText = h('b'); private finHow = h('div', { class: 'how' }); private finLeft = h('i');
  private shown: Record<string, string | number | boolean> = {};
  private keys: [SideKeys | null, SideKeys | null] = [null, null];
  private moves: [Table, Table] = [null, null];
  /** Pixels covered from the left (the training panel): labels keep clear of it. */
  left = 0;
  /** A small sound for the HUD's own moments. */
  onSound: (name: 'ready' | 'rank', side: number, rank: number) => void = () => {};

  constructor(root: HTMLElement, private call: (side: number, text: string, dim?: boolean) => void) {
    for (let i = 0; i < 2; i++) {
      const pows = [0, 1].map((k): Pow => {
        const charge = h('i', { class: 'cg' }), name = h('span'), no = h('i', { class: 'no' });
        return { el: h('div', { class: 'dl-pow ok', title: k ? 'Direction + Special' : 'Special' }, charge, h('i', { class: 'led1' }), name, no), charge, name, no };
      });
      const word = h('b', {}, RANKS[0].name), segs = RANKS.map(() => h('i')), wipe = h('i', { class: 'wipe' });
      const style = h('div', { class: 'dl-style' }, h('small', {}, 'Style'), word, h('div', { class: 'g' }, ...segs), wipe);
      const propT = h('div', { class: 't' }), propW = h('div', { class: 'w' }), prop = h('div', { class: 'dl-prop' }, propT, propW);
      this.sides.push({ pows, was: [0, 0], full: [0, 0], style, word, segs, wipe, rank: 0, prop, propT, propW });
      root.appendChild(prop);
    }
    this.tug = h('div', { class: 'tug' }, this.tugA, h('div', { class: 's' }), h('div', { class: 'm' }), this.tugK);
    this.clash = h('div', { class: 'dl-clash dl-tray' }, this.mash, this.tug, h('div', { class: 'dl-left' }, this.clashLeft));
    this.finish = h('div', { class: 'dl-finish dl-tray' }, h('div', { class: 'in' }, this.finText), this.finHow, h('div', { class: 'dl-left' }, this.finLeft));
    root.append(this.clash, this.finish);
  }

  /** The two powers of a side, to sit next to its meter, and its style tag. */
  powersOf(i: number) { return h('div', { class: 'dl-pows' }, ...this.sides[i].pows.map((p) => p.el)); }
  styleOf(i: number) { return this.sides[i].style; }

  setup(moves: [Table, Table]) {
    this.moves = moves; this.shown = {};
    this.sides.forEach((s, i) => {
      s.was = [0, 0]; s.rank = 0; s.prop.classList.remove('is-up'); s.style.className = 'dl-style'; s.word.textContent = RANKS[0].name;
      s.pows.forEach((p, k) => { p.name.textContent = moves[i]?.[k ? 'special2' : 'special1']?.name ?? (k ? 'Power 2' : 'Power 1'); });
    });
    this.clash.classList.remove('is-up'); this.finish.classList.remove('is-up');
  }

  /** Which keys to show for each side; called again when the player picks up another device. */
  setKeys(keys: [SideKeys | null, SideKeys | null]) {
    this.keys = keys; this.shown.prop0 = this.shown.prop1 = this.shown.fin = '';
    const one = (k: SideKeys) => h('div', { class: 'dl-mash' }, h('em', {}, k.hold ? 'Hold' : 'Press fast'), key('light', k.keys.light), key('heavy', k.keys.heavy)), list = keys.filter((k): k is SideKeys => !!k);
    this.mash.className = `row${list.length > 1 ? ' two' : ''}`; this.mash.replaceChildren(...list.map(one));
  }

  private put(k: string, v: string | number | boolean, apply: (v: any) => void) { if (this.shown[k] === v) return false; this.shown[k] = v; apply(v); return true; }

  frame(state: DuelState, project: Project) {
    for (let i = 0; i < 2; i++) this.side(i, state, state.fighters[i], project);
    // The clash: the bar shows how much of the ground is yours.
    const on = (state.clashTicks ?? 0) > 0 && state.fighters[0].state === 'clash';
    this.put('clash', on, (v) => { this.clash.classList.toggle('is-up', v); if (v) play(this.clash, [{ transform: 'translateY(16px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 150); });
    if (on) {
      // Fighter 0's colour is always on the side it stands on.
      const flip = state.fighters[0].x > state.fighters[1].x, share = Math.round((0.5 + 0.5 * Math.max(-1, Math.min(1, state.clash))) * 100) / 100, w = flip ? 1 - share : share;
      this.put('flip', flip, (v) => this.tug.classList.toggle('flip', v));
      this.put('tug', w, (v) => { this.tugA.style.transform = `scaleX(${v})`; this.tugK.style.transform = `translateX(${v * 100}%)`; });
      this.put('clt', Math.round(Math.min(1, state.clashTicks / PROP_TIMES.clash) * 100) / 100, (v) => (this.clashLeft.style.transform = `scaleX(${v})`));
    }
    // The finale.
    const loser = state.phase !== 'finale' ? -1 : state.fighters[0].state === 'dazed' ? 0 : state.fighters[1].state === 'dazed' ? 1 : -1, win = loser < 0 ? -1 : 1 - loser, busy = win >= 0 && state.fighters[win].move === 'finisher', show = win >= 0 && !busy && state.phaseTicks > 18;
    if (show) {
      const mine = this.keys[win], near = Math.abs(state.fighters[0].x - state.fighters[1].x) <= (this.moves[win]?.finisher?.reach ?? 2);
      this.put('fin', `${win}${mine ? 1 : 0}${near ? 1 : 0}`, () => {
        this.finish.classList.toggle('watch', !mine); this.finText.textContent = mine ? 'Break the Crown' : 'Final Strike';
        this.finHow.replaceChildren(...(!mine ? [] : near ? [h('span', {}, mine.touch ? 'Tap' : 'Press'), key('light', mine.keys.light), h('span', {}, 'or'), key('heavy', mine.keys.heavy)] : [h('span', {}, 'Move closer to finish')]));
      });
      this.put('finT', Math.round(Math.max(0, 1 - state.phaseTicks / PROP_TIMES.finale) * 100) / 100, (v) => (this.finLeft.style.transform = `scaleX(${v})`));
    }
    this.put('finOn', show, (v) => { this.finish.classList.toggle('is-up', v); if (v) play(this.finText, [
      { transform: 'scale(1.32)', opacity: 0 },
      { transform: 'scale(0.96)', opacity: 1, offset: 0.45 },
      { transform: 'scale(1)' },
    ], 360); });
  }

  private side(i: number, state: DuelState, f: FighterState, project: Project) {
    const s = this.sides[i];
    for (let k = 0; k < 2; k++) {
      const left = f.recharge?.[k as 0 | 1] ?? 0, p = s.pows[k];
      if (left > s.was[k]) s.full[k] = Math.max(left, state.phase === 'fight' && s.was[k] > 0 ? s.full[k] : 0);
      if (left > 0) this.put(k ? (i ? 'f11' : 'f01') : i ? 'f10' : 'f00', Math.floor((1 - left / Math.max(s.full[k], left)) * 40) / 40, (v) => (p.charge.style.transform = `scaleX(${v})`));
      this.put(k ? (i ? 'o11' : 'o01') : i ? 'o10' : 'o00', left <= 0, (v) => p.el.classList.toggle('ok', v));
      if (left <= 0 && s.was[k] > 0) { play(p.name, [{ opacity: 0.2 }, { opacity: 1 }, { opacity: 0.4 }, { opacity: 1 }], 360); this.onSound('ready', i, k); }
      s.was[k] = left;
    }
    const st = f.style ?? 0; let r = 0; for (let k = 1; k < RANKS.length; k++) if (st >= RANKS[k].at) r = k;
    // A word stays a moment before it drops, so it does not flutter around a border.
    if (r < s.rank && st > RANKS[s.rank].at - 4) r = s.rank;
    if (r !== s.rank) {
      const up = r > s.rank; s.rank = r;
      s.style.className = `dl-style r${r}${r ? ' on' : ''}`; s.style.style.setProperty('--rc', RANKS[r].c); s.word.textContent = RANKS[r].name;
      if (up) { sweep(s.wipe, i ? -1 : 1, 420); if (r >= 2 && state.phase === 'fight') this.onSound('rank', i, r); }
    }
    if (s.rank > 0) for (let k = 0; k < RANKS.length; k++) { const a = RANKS[k].at, b = RANKS[k + 1]?.at ?? 100, v = Math.max(0, Math.min(1, Math.round((st - a) / (b - a) * 5) / 5)); this.put(`st${i}${k}`, v, (q) => s.segs[k].style.setProperty('--v', String(q))); }

    // The label over an object: only for somebody playing on this device.
    const me = this.keys[i]; let best: StageProp | null = null, kind = '';
    if (me && project && state.phase === 'fight') {
      const free = f.state === 'idle' || f.state === 'walk' || f.state === 'crouch' || f.state === 'dash' || f.state === 'backdash' || f.state === 'block';
      if (f.holding >= 0) { for (const p of state.props ?? []) if (p.id === f.holding && p.state === 'held') { best = p; kind = 'h'; } }
      else if (free) { let d = PROP_NEAR; for (const p of state.props ?? []) if (p.state === 'idle' && p.kind !== 'hazard' && Math.abs(p.x - f.x) < d) { d = Math.abs(p.x - f.x); best = p; kind = p.kind === 'explosive' ? 'e' : 't'; } }
    }
    if (best && me) {
      const p = best;
      this.put(`prop${i}`, `${kind}${p.skin}`, () => {
        s.propT.textContent = PROP_NAME[p.skin];
        s.propW.replaceChildren(...(kind === 'e' ? [h('span', {}, 'Hit it'), key('light', me.keys.light), h('span', {}, 'or'), key('heavy', me.keys.heavy)]
          : kind === 'h' ? [key('light', me.keys.light), h('span', {}, 'straight'), key('heavy', me.keys.heavy), h('span', {}, 'high')]
            : me.touch ? [key('', 'Use'), h('span', {}, 'pick up')] : [key('light', me.keys.light), h('span', {}, '+'), key('heavy', me.keys.heavy), h('span', {}, 'pick up')]));
      });
      const q = project!(kind === 'h' ? f.x - f.facing * 1.25 : p.x, kind === 'h' ? f.y + 1.45 : 1.25), x = Math.round(Math.max(this.left + 100, Math.min(screenSize.w - 100, q.x)) / 2) * 2, y = Math.round(Math.max(170, q.y) / 2) * 2;
      this.put(i ? 'pp1' : 'pp0', x * 65536 + y, () => (s.prop.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`));
    }
    this.put(i ? 'ps1' : 'ps0', !!best, (v) => s.prop.classList.toggle('is-up', v));
  }

  events(list: readonly DuelEvent[], state: DuelState) {
    for (const e of list) {
      if (e.type === 'notReady') { play(this.sides[e.who].pows[e.slot === 'special1' ? 0 : 1].no, [{ opacity: 1 }, { opacity: 0 }], 420); if (this.keys[e.who]) this.call(e.who, 'Not ready', true); }
      else if (e.type === 'burst') this.call(e.who, 'Burst');
      else if (e.type === 'throwEscape') this.call(e.who, 'Throw escape');
      else if (e.type === 'taunt' && e.done) this.call(e.who, 'Showing off');
      // Whoever plays here gets the throwing keys instead (see `side`).
      else if (e.type === 'propGrab' && !this.keys[e.who]) { const p = state.props?.find((q) => q.id === e.id); this.call(e.who, p ? PROP_NAME[p.skin] : 'Picked up'); }
      else if (e.type === 'clashEnd' && e.winner !== 2) this.call(e.winner, 'Pushed through');
    }
  }
}
