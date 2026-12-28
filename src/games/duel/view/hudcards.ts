/**
 * The full-size graphics of the Crownbreakers broadcast: title cards that wipe
 * in ("Round 1", "K.O."), the tale of the tape before the first round, and the
 * result card with the numbers of the match.
 */
import { h } from '../../../platform/ui/dom';
import { ROSTER as FIGHTERS, STYLES } from '../config/fighters';
import { MAX_HEALTH, type DuelEvent, type DuelState, type MoveDef, type MoveSlot } from '../sim/types';
import { face, figure } from './hudface';
import { calm, play, sweep, wipeIn } from './hudfx';
import { championMark, MARK_CSS } from './hudmark';

export type MoveTable = Partial<Record<MoveSlot, MoveDef>> | null;

// ------------------------------------------------------------------ title cards

/** How a card looks: silver plate, lit amber, red, the small quick one for a clash, a plate low in the picture for whoever has won a round (their face is not to be covered), or the big one there for the match. */
type Kind = 'plate' | 'lit' | 'red' | 'quick' | 'low' | 'champ';
const KIND: Record<string, Kind> = { 'Fight!': 'lit', 'Begin!': 'lit', 'K.O.': 'red', 'Time up': 'red', 'Clash!': 'quick' };

export class TitleCard {
  readonly el: HTMLElement;
  private band = h('i', { class: 'band' });
  private text = h('b');
  private light = h('i', { class: 'light' });
  private slab = h('div', { class: 'slab' }, this.text, this.light);
  private subText = h('span');
  private sub = h('div', { class: 'sub' }, this.subText);
  private lead = h('i', { class: 'lead' });
  private box = h('div', { class: 'box' }, this.slab, this.lead);
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.el = h('div', { class: 'dl-title', role: 'status' }, this.band, this.box, h('div', { class: 'subclip' }, this.sub));
  }

  show(big: string, sub: string, colour: string, ms: number, as?: Kind) {
    this.stop();
    const kind = as ?? KIND[big] ?? 'plate';
    this.el.className = `dl-title on ${kind}${sub ? ' has-sub' : ''}`;
    this.el.style.setProperty('--tc', colour);
    this.el.style.setProperty('--len', String(Math.max(5, big.length)));
    this.text.textContent = big;
    this.subText.textContent = sub;
    // A coloured edge crosses first and the plate follows it, as on air.
    play(this.band, [{ transform: 'scaleX(0)' }, { transform: 'none' }], 260);
    wipeIn(this.slab, 1, 300, 50);
    play(this.lead, [{ transform: 'translateX(-102%)' }, { transform: 'none', offset: 0.45 }, { transform: 'translateX(102%)' }], 520);
    if (kind !== 'quick') sweep(this.light, 1, 620, 420);
    if (sub) play(this.sub, [{ transform: 'translateY(-105%)' }, { transform: 'none' }], 240, 300);
    this.timer = setTimeout(() => this.leave(), ms);
  }

  private leave() {
    this.timer = null;
    if (calm()) { this.el.classList.remove('on'); return; }
    const gone = this.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
    this.slab.animate([{ transform: 'none' }, { transform: 'translateX(102%)' }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
    this.timer = setTimeout(() => { this.stop(); }, 210);
    void gone;
  }

  /** Off the screen at once. */
  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.el.classList.remove('on');
    for (const a of [...this.el.getAnimations(), ...this.slab.getAnimations()]) a.cancel();
  }
}

// ------------------------------------------------------------------ tale of the tape

const STRIKES: MoveSlot[] = ['light', 'light2', 'light3', 'heavy', 'heavy2', 'forwardLight', 'forwardHeavy', 'crouchLight', 'crouchHeavy'];
const reachOf = (m: MoveTable) => Math.max(0, ...STRIKES.map((s) => m?.[s]?.reach ?? 0));

/** What a side has besides its hero: a crown broken before (a mark, nothing more), a factor on its health (the final of the Circuit). */
export interface TaleExtra { champion?: boolean; health?: number }

/** Both fighters side by side with what sets them apart. Every number comes from the roster and the move tables. */
export function taleCard(fighters: [number, number], moves: [MoveTable, MoveTable], extra: [TaleExtra, TaleExtra] = [{}, {}]): HTMLElement {
  const f = fighters.map((n) => FIGHTERS[n]);
  const rows: [string, number, number, (v: number) => string][] = [
    ['Health', (f[0]?.health ?? 1) * (extra[0].health ?? 1) * MAX_HEALTH, (f[1]?.health ?? 1) * (extra[1].health ?? 1) * MAX_HEALTH, (v) => String(Math.round(v))],
    ['Walking speed', f[0]?.walk ?? 0, f[1]?.walk ?? 0, (v) => `${v.toFixed(1)} m/s`],
    ['Longest strike', reachOf(moves[0]), reachOf(moves[1]), (v) => (v ? `${v.toFixed(1)} m` : '–')],
    ['Jump height', f[0]?.jump ?? 0, f[1]?.jump ?? 0, (v) => `${v.toFixed(1)} m`],
  ];
  const who = (s: 0 | 1) => h('div', { class: `who p${s + 1}` },
    h('div', { class: 'pic' }, figure(fighters[s])),
    h('div', { class: 'id', style: `--len:${Math.max(7, f[s]?.name.length ?? 7)}` }, h('b', {}, f[s]?.name ?? '?', extra[s].champion ? championMark() : null), h('span', {}, f[s]?.title ?? ''), h('small', {}, f[s] ? STYLES[f[s].id]?.name ?? '' : '')));
  return h('div', { class: 'dl-tale' }, h('div', { class: 'tab' }, 'Tale of the tape'),
    h('div', { class: 'body' }, who(0),
      h('div', { class: 'rows' }, ...rows.map(([label, a, b, say]) => h('div', {},
        h('b', { class: a > b ? 'up' : '' }, say(a)), h('span', {}, label), h('b', { class: b > a ? 'up' : '' }, say(b))))),
      who(1)));
}

export function taleIn(el: HTMLElement) {
  play(el, [{ transform: 'translate(-50%, 60px)', opacity: 0 }, { transform: 'translate(-50%, 0)', opacity: 1 }], 260);
  const [a, , b] = el.lastElementChild!.children;
  wipeIn(a.firstElementChild!.firstElementChild!, 1, 380, 60);
  wipeIn(b.firstElementChild!.firstElementChild!, 1, 380, 60);
}

// ------------------------------------------------------------------ numbers of the match

type RoundNote = { winner: 0 | 1 | 2; how: string };

/** Counts what the HUD is told anyway, so the result card has something to say. */
export class FightStats {
  hits = [0, 0]; damage = [0, 0]; best = [0, 0]; parries = [0, 0]; rounds: RoundNote[] = [];
  private tick = 0; private timedOut = false;

  /** A new match has started when the clock of the simulation jumps back (a correction from the network moves it a little only). */
  watch(state: DuelState) {
    if (state.tick < this.tick - 90) this.reset();
    this.tick = state.tick;
    for (let i = 0; i < 2; i++) if (state.fighters[i].combo > this.best[i]) this.best[i] = state.fighters[i].combo;
  }
  reset() { this.hits = [0, 0]; this.damage = [0, 0]; this.best = [0, 0]; this.parries = [0, 0]; this.rounds = []; this.timedOut = false; }

  event(e: DuelEvent) {
    switch (e.type) {
      case 'round': if (e.n === 1) this.reset(); this.timedOut = false; break;
      case 'hit': if (!e.blocked) { this.hits[e.by]++; this.damage[e.by] += e.damage; } break;
      case 'parry': this.parries[e.by]++; break;
      case 'timeUp': this.timedOut = true; break;
      case 'roundEnd': this.rounds.push({ winner: e.winner, how: e.winner === 2 ? 'Draw' : e.perfect ? 'Perfect' : this.timedOut ? 'On time' : 'K.O.' }); break;
      default: break;
    }
  }
}

export interface ResultInfo { winner: string; color: string; fighter: number; score: string; isHost: boolean; onRematch: () => void; onLobby: () => void; /** Back to the fighter select; left out when that cannot be done. */ onChange?: () => void }

export function resultCard(o: ResultInfo, stats: FightStats, names: [string, string], fighters: [number, number]): HTMLElement {
  const f = FIGHTERS[o.fighter];
  const rows: [string, number[]][] = [['Hits landed', stats.hits], ['Biggest combo', stats.best], ['Damage dealt', stats.damage.map(Math.round)], ['Parries', stats.parries]];
  const el = h('div', { class: 'dl-result', 'data-pad-menu': '1', style: `--wc:${o.color}` },
    h('div', { class: 'pic' }, figure(o.fighter)),
    h('div', { class: 'info' },
      h('div', { class: 'tabs' }, h('b', {}, 'Result'), f ? h('span', {}, `${f.name}, ${f.title}`) : null),
      h('div', { class: 'won' }, h('div', { style: `--len:${Math.max(9, o.winner.length + 5)}` }, `${o.winner} wins`)),
      h('div', { class: 'by-round' },
        h('b', { class: 'score' }, o.score),
        ...stats.rounds.map((r, i) => h('span', { class: r.winner === 2 ? '' : `p${r.winner + 1}` }, h('i', {}, `R${i + 1}`), r.how))),
      h('div', { class: 'table' },
        h('div', { class: 'head' }, h('div', {}, h('span', { class: 'mini p1' }, face(fighters[0])), h('b', {}, names[0])), h('div', {}, h('b', {}, names[1]), h('span', { class: 'mini p2' }, face(fighters[1])))),
        ...rows.map(([label, [a, b]]) => h('div', {}, h('b', { class: a > b ? 'up' : '' }, String(a)), h('span', {}, label), h('b', { class: b > a ? 'up' : '' }, String(b))))),
      o.isHost
        ? h('div', { class: 'keys' },
          h('button', { class: 'primary big grow', type: 'button', onclick: o.onRematch }, 'Rematch'),
          o.onChange ? h('button', { class: 'big', type: 'button', onclick: o.onChange }, 'Change fighters') : null,
          h('button', { class: 'big', type: 'button', onclick: o.onLobby }, 'Lobby'))
        : h('div', { class: 'hold' }, 'Waiting for the host to start a rematch')));
  return el;
}

export function resultIn(el: HTMLElement) {
  play(el, [{ transform: 'translate(-50%, -42%)', opacity: 0 }, { transform: 'translate(-50%, -50%)', opacity: 1 }], 300);
  wipeIn(el.querySelector('.won > div')!, 1, 420, 140);
  wipeIn(el.firstElementChild!.firstElementChild!, 1, 460, 80);
}

export const CARDS_CSS = `${MARK_CSS}
.dl-title { position:absolute; left:0; right:0; top:max(17%, 118px); display:flex; flex-direction:column; align-items:center; visibility:hidden; pointer-events:none; --tc:#fff; --fs:min(80px, 11.5vh, calc(150vw / var(--len, 7))); z-index:2; }
.dl-title.on { visibility:visible; }
.dl-title .band { position:absolute; left:0; right:0; top:14%; bottom:14%; background:linear-gradient(90deg, transparent, rgba(5,7,10,.86) 22% 78%, transparent); border-top:1px solid rgba(255,255,255,.22); border-bottom:1px solid rgba(255,255,255,.22); }
.dl-title.has-sub .band { bottom:calc(14% + 26px); }
.dl-title .box { position:relative; overflow:hidden; box-shadow:0 12px 22px -8px rgba(0,0,0,.8); }
.dl-title .slab { position:relative; overflow:hidden; padding:.02em .34em .1em; border-left:.13em solid var(--tc); font-family:var(--display); font-weight:700; font-size:var(--fs); line-height:.98; letter-spacing:-.008em; text-transform:uppercase; white-space:nowrap; color:#0c0f14; text-shadow:none; background:var(--brushed) 0 0 / 300px 180px, linear-gradient(180deg, #fff, #dfe3e8 45%, #b9c1ca); box-shadow:inset 0 2px 0 #fff, inset 0 -3px 0 rgba(0,0,0,.28); }
.dl-title .slab b { font-weight:700; }
.dl-title .light, .dl-result .light { position:absolute; inset:0 auto 0 0; width:30%; opacity:0; background:linear-gradient(100deg, transparent, rgba(255,255,255,.95) 50%, transparent); }
.dl-title .lead { position:absolute; inset:0; background:var(--tc); transform:translateX(102%); }
.dl-title .subclip { overflow:hidden; } .dl-title .sub { display:none; padding:3px 26px 5px; background:#0a0c10; color:#fff; font-family:var(--display); font-weight:700; font-size:24px; line-height:1.15; letter-spacing:.12em; text-transform:uppercase; border-bottom:3px solid var(--tc); } .dl-title.has-sub .sub { display:block; }
.dl-title.lit .slab { border-left-color:#fff; background:radial-gradient(ellipse 80% 120% at 50% 125%, #fff6d8, transparent 70%), linear-gradient(180deg, #ffd978, #ffb000 35%, #e08a00); box-shadow:inset 0 2px 0 rgba(255,255,255,.8), inset 0 -3px 0 rgba(90,40,0,.4); } .dl-title.lit .lead { background:#fff; }
.dl-title.red .slab { border-left-color:#fff; color:#fff; background:radial-gradient(ellipse 80% 120% at 50% 130%, #ff8d80, transparent 70%), linear-gradient(180deg, #f3404f, #cf1428 45%, #94081a); box-shadow:inset 0 2px 0 rgba(255,255,255,.55), inset 0 -3px 0 rgba(0,0,0,.35); } .dl-title.red .lead { background:#fff; }
.dl-title.low, .dl-title.champ { top:auto; bottom:max(7%, 34px); } .dl-title.champ { --fs:min(132px, 18vh, calc(158vw / var(--len, 7))); } .dl-title.champ .slab { border-left-width:.16em; }
.dl-title.quick { --fs:min(40px, 7vh); } .dl-title.quick .band { display:none; } .dl-title.quick .slab { padding:0 .5em .06em; }

.dl-tale { position:absolute; left:50%; bottom:max(18px, 3.4vh); z-index:1; transform:translate(-50%, 0); width:min(980px, calc(100vw - 24px)); pointer-events:none; font-family:var(--display); text-transform:uppercase; text-shadow:none; filter:none; }
.dl-tale .tab { display:table; margin:0 auto; padding:3px 22px 4px; font-weight:800; font-size:19px; line-height:1.2; letter-spacing:.1em; color:#1a1000; background:linear-gradient(180deg, #ffd978, #ffb000 45%, #db8700); box-shadow:inset 0 1px 0 rgba(255,255,255,.7); }
.dl-tale .body { display:grid; grid-template-columns:minmax(0, 1fr) 284px minmax(0, 1fr); height:clamp(150px, 27vh, 212px); background:var(--brushed) 0 0 / 256px, linear-gradient(180deg, #3b424d, #22262d 12%, #15181d); box-shadow:inset 0 1px 0 rgba(255,255,255,.35), 0 0 0 1px #050608, 0 18px 30px -12px #000; }
.dl-tale .who { position:relative; display:flex; min-width:0; --c:var(--p1); border-left:8px solid var(--c); } .dl-tale .who.p2 { --c:var(--p2); flex-direction:row-reverse; border-left:0; border-right:8px solid var(--c); text-align:right; }
.dl-tale .pic { position:relative; flex:none; width:43%; overflow:hidden; background:var(--dots), radial-gradient(ellipse 90% 80% at 50% 100%, color-mix(in srgb, var(--c) 70%, #000), #090b0f 85%); } .dl-tale .p2 .pic { transform:scaleX(-1); }
.dl-figure { --h:152%; position:absolute; left:50%; top:calc((.06 - var(--head)) * var(--h)); height:var(--h); max-width:none; width:auto; }
.dl-tale .dl-figure { translate:-51% 0; }
.dl-tale .id { min-width:0; flex:1; align-self:center; padding:0 14px; display:flex; flex-direction:column; gap:2px; } .dl-tale .id b { font-size:min(32px, calc(300px / var(--len))); white-space:nowrap; line-height:.95; font-weight:800; } .dl-tale .id span { font-size:17px; font-weight:600; letter-spacing:.06em; color:#d5dbe3; } .dl-tale .id small { margin-top:7px; align-self:flex-start; font-size:15px; line-height:1.25; font-weight:700; letter-spacing:.03em; white-space:nowrap; color:#0c0f14; background:linear-gradient(180deg, #fbfcfd, #c6cdd5); padding:1px 8px 2px; } .dl-tale .p2 .id small { align-self:flex-end; }
.dl-tale .rows { display:flex; flex-direction:column; justify-content:center; background:var(--dots), #07090c; box-shadow:var(--sunk); } .dl-tale .rows > div, .dl-result .table > div { display:grid; grid-template-columns:1fr auto 1fr; align-items:center; gap:10px; padding:0 14px; } .dl-tale .rows > div { height:23%; } .dl-tale .rows > div + div { border-top:1px solid rgba(255,255,255,.1); }
.dl-tale .rows b, .dl-result .table b { font-size:22px; font-weight:700; font-variant-numeric:tabular-nums; color:#c9d0d9; white-space:nowrap; } .dl-tale .rows b:last-child, .dl-result .table b:last-child { text-align:right; } .dl-tale .rows b.up, .dl-result .table b.up { color:#ffc233; } .dl-tale .rows span, .dl-result .table span { font-size:15px; font-weight:600; letter-spacing:.07em; color:#aeb7c4; white-space:nowrap; text-align:center; }
.dl-initial { position:absolute; inset:0; display:grid; place-items:center; font-family:var(--display); font-weight:800; font-size:44px; color:#fff; background:var(--metal-key); } .dl-side.p2 .dl-initial, .dl-tale .p2 .pic .dl-initial, .dl-result .mini.p2 .dl-initial { transform:scaleX(-1); }

.dl-result { position:absolute; left:50%; top:54%; transform:translate(-50%, -50%); width:min(880px, calc(100vw - 20px)); display:grid; grid-template-columns:36% minmax(0, 1fr); pointer-events:auto; text-shadow:none; background:var(--brushed) 0 0 / 256px, var(--metal); border-radius:6px; overflow:hidden; box-shadow:inset 0 1px 0 rgba(255,255,255,.4), 0 0 0 1px #050608, 0 30px 60px -20px #000; z-index:3; }
.dl-result > .pic { position:relative; overflow:hidden; border-right:8px solid var(--wc); background:var(--dots), radial-gradient(ellipse 100% 70% at 50% 100%, color-mix(in srgb, var(--wc) 75%, #000), #07090c 90%); } .dl-result > .pic .dl-figure { --h:132%; translate:-51% 0; }
.dl-result .info { min-width:0; padding:16px 18px 18px 0; display:flex; flex-direction:column; gap:12px; }
.dl-result .tabs { display:flex; font-family:var(--display); font-size:19px; line-height:30px; letter-spacing:.06em; text-transform:uppercase; } .dl-result .tabs b { padding:0 16px; font-weight:800; color:#1a1000; background:linear-gradient(180deg, #ffd978, #ffb000 45%, #db8700); } .dl-result .tabs span { padding:0 14px; font-weight:600; background:#0a0c10; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.dl-result .won { margin-top:-12px; overflow:hidden; } .dl-result .won div { padding:4px 18px 8px; font-family:var(--display); font-weight:800; font-size:min(72px, 13vh, calc(1080px / var(--len)), calc(118vw / var(--len))); line-height:.95; letter-spacing:-.01em; text-transform:uppercase; white-space:nowrap; color:#0c0f14; background:var(--brushed) 0 0 / 300px 180px, var(--metal-lit); box-shadow:inset 0 1px 0 #fff, inset 0 -2px 0 rgba(0,0,0,.25); }
.dl-result .by-round { display:flex; flex-wrap:wrap; align-items:center; gap:6px 8px; padding-left:18px; font-family:var(--display); font-size:17px; font-weight:700; letter-spacing:.04em; text-transform:uppercase; } .dl-result .by-round span { --c:#7a8492; display:flex; background:#0a0c10; line-height:28px; padding-right:10px; gap:8px; } .dl-result .by-round .p1 { --c:var(--p1); } .dl-result .by-round .p2 { --c:var(--p2); } .dl-result .by-round i { font-style:normal; padding:0 8px; color:#fff; background:color-mix(in srgb, var(--c) 78%, #000); } .dl-result .score { margin-right:6px; padding:0 14px; font-size:30px; line-height:40px; color:#ffc233; background:var(--dots), #07090c; box-shadow:var(--sunk); font-variant-numeric:tabular-nums; white-space:nowrap; }
.dl-result .table { margin-left:18px; padding:4px 0; font-family:var(--display); text-transform:uppercase; background:var(--dots), #07090c; border-radius:3px; box-shadow:var(--sunk); } .dl-result .table > div { grid-template-columns:1fr 130px 1fr; padding:3px 14px; } .dl-result .table > div + div { border-top:1px solid rgba(255,255,255,.09); } .dl-result .table .head { grid-template-columns:1fr 1fr; } .dl-result .table .head > div { display:flex; align-items:center; gap:9px; min-width:0; } .dl-result .table .head > div:last-child { justify-content:flex-end; } .dl-result .table .head b { font-size:18px; color:#fff; overflow:hidden; text-overflow:ellipsis; } .dl-result .mini { position:relative; flex:none; width:30px; height:30px; overflow:hidden; border-bottom:3px solid var(--p1); background:#20262f; } .dl-result .mini.p2 { border-color:var(--p2); transform:scaleX(-1); } .dl-result .mini .dl-initial { font-size:20px; }
.dl-result .keys { display:flex; flex-wrap:wrap; gap:10px; padding-left:18px; } .dl-result .keys .grow { flex:1.5; } .dl-result .keys button { white-space:nowrap; flex:1; } .dl-result .hold { padding:8px 18px; color:#d5dbe3; font-size:15px; }

@media (max-width: 760px) {
  .dl-tale .tab { font-size:16px; } .dl-tale .body { grid-template-columns:1fr 1fr; height:auto; } .dl-tale .who { height:104px; } .dl-tale .rows { grid-column:1 / -1; grid-row:2; } .dl-tale { bottom:max(10px, env(safe-area-inset-bottom)); } .dl-tale .rows > div { height:30px; } .dl-tale .rows b { font-size:18px; } .dl-tale .rows span { font-size:14px; } .dl-tale .id { padding:0 8px; } .dl-tale .id b { font-size:min(19px, calc(155px / var(--len))); } .dl-tale .id span { font-size:14px; } .dl-tale .id small { font-size:12px; padding:0 4px 1px; letter-spacing:0; } .dl-tale .id { padding:0 6px; } .dl-tale .pic { width:40%; }
  .dl-result { grid-template-columns:1fr; top:52%; } .dl-result > .pic { height:min(210px, 24vh); border-right:0; border-bottom:6px solid var(--wc); } .dl-result > .pic .dl-figure { --h:247%; } .dl-result .info { padding:0 12px 14px; gap:10px; } .dl-result .tabs { margin:0 -12px; } .dl-result .won { margin:-10px -12px 0; } .dl-result .by-round, .dl-result .keys { padding-left:0; } .dl-result .table { margin-left:0; } .dl-result .keys button { min-height:50px; font-size:21px; padding:8px 14px; }
}
@media (max-height: 520px) and (min-width: 560px) {
    .dl-title { top:88px; } .touch-ui .dl-title { top:109px; } .dl-title { --fs:min(56px, calc(150vw / var(--len, 7))); } .dl-title .sub { font-size:17px; padding:1px 18px 3px; } .dl-title.has-sub .band { bottom:calc(14% + 18px); } .dl-title.quick { --fs:34px; } .dl-title.low, .dl-title.champ { top:auto; bottom:12px; } .dl-title.champ { --fs:min(72px, calc(150vw / var(--len, 7))); }
  .dl-tale { bottom:8px; width:min(780px, calc(100vw - 24px)); } .dl-tale .tab { font-size:14px; padding:1px 16px 2px; } .dl-tale .body { height:128px; } .dl-tale .rows b { font-size:17px; } .dl-tale .rows span { font-size:13px; } .dl-tale .id b { font-size:min(23px, calc(210px / var(--len))); } .dl-tale .body { grid-template-columns:minmax(0, 1fr) 236px minmax(0, 1fr); } .dl-tale .id span { font-size:14px; } .dl-tale .id small { font-size:13px; margin-top:4px; }
  .dl-result { top:50%; width:min(720px, calc(100vw - 20px)); grid-template-columns:27% minmax(0, 1fr); } .dl-result .info { gap:6px; padding:8px 12px 10px 0; } .dl-result .won div { font-size:min(44px, calc(700px / var(--len))); padding:1px 14px 4px; } .dl-result .won { margin-top:-6px; } .dl-result .tabs { font-size:15px; line-height:22px; } .dl-result .score { font-size:21px; line-height:28px; } .dl-result .by-round { font-size:14px; padding-left:12px; } .dl-result .by-round span { line-height:22px; } .dl-result .table { margin-left:12px; } .dl-result .table > div { padding:0 12px; } .dl-result .table b { font-size:17px; } .dl-result .table .head b { font-size:15px; } .dl-result .table span { font-size:13px; } .dl-result .mini { width:22px; height:22px; } .dl-result .keys { padding-left:12px; } .dl-result .keys button { min-height:42px; font-size:19px; padding:6px 14px; }
}
`;
