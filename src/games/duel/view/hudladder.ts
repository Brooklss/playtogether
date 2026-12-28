/**
 * The cards of the Crown Circuit (see ../ladder.ts): the hero's rival before the
 * run, the ladder between two bouts, the title card of the final, what is said
 * when a run is over, and what it has unlocked. DOM over the canvas in the
 * broadcast's hardware look. A card shows what it is given and reports which
 * button was pressed; it decides nothing.
 */
import { h } from '../../../platform/ui/dom';
import { inkOn } from '../../../platform/ui/broadcast';
import { ROSTER as FIGHTERS } from '../config/fighters';
import { STAGE_LIST } from '../config/stages';
import { boutOf, boutsWon, clockText, crownholderOf, edgesOf, endingOf, lampsOf, progressOf, recordOf, seasonOpen, stillToWin, type Bout, type CircuitRecord, type CircuitRun, type Unlock } from '../ladder';
import { face, figure } from './hudface';
import { play, sweep, wipeIn } from './hudfx';
import { championMark, MARK_CSS } from './hudmark';
import { RANKS } from './hudplus';
import { stagePicture } from './select';

const CSS = `${MARK_CSS}
.hl { position:absolute; inset:0; z-index:5; display:flex; overflow:auto; pointer-events:auto; padding:max(14px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(14px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left)); font-family:var(--font); color:#fff; background:radial-gradient(ellipse 90% 80% at 50% 45%, rgba(4,6,9,.62), rgba(4,6,9,.9)); --amber:#ffc233; --lit:linear-gradient(180deg, #ffd978, #ffb000 45%, #db8700); --plate:var(--brushed) 0 0 / 300px 180px, var(--metal-lit); --con:var(--brushed) 0 0 / 256px, var(--metal); }
.hl-card { position:relative; margin:auto; width:min(1080px, 100%); border-radius:6px; overflow:hidden; background:var(--con); box-shadow:inset 0 1px 0 rgba(255,255,255,.4), 0 0 0 1px #050608, 0 30px 60px -20px #000; }
.hl-head { display:flex; align-items:stretch; height:38px; font-family:var(--display); text-transform:uppercase; white-space:nowrap; background:#0a0c10; }
.hl-head b { padding:0 18px; font-size:23px; line-height:37px; font-weight:800; letter-spacing:.05em; color:#1a1000; background:var(--lit); box-shadow:inset 0 1px 0 rgba(255,255,255,.7); }
.hl-head span { padding:0 16px; font-size:18px; line-height:38px; font-weight:600; letter-spacing:.05em; overflow:hidden; text-overflow:ellipsis; }
.hl-head i { font-style:normal; }
.hl-head em { margin-left:auto; padding:0 18px; font-style:normal; font-size:19px; line-height:38px; font-weight:700; letter-spacing:.04em; color:var(--ink); background:var(--plate); }
.hl-head em.lost { color:#fff; background:linear-gradient(180deg, #f3404f, #cf1428 45%, #94081a); }

/* the ladder: a flight of steps up to the crown */
.hl-steps { display:flex; align-items:flex-end; gap:4px; padding:12px 16px 0; background:var(--dots), linear-gradient(180deg, #07090c, #12161c); box-shadow:var(--sunk); }
.hl-step { position:relative; flex:1 1 0; min-width:0; text-align:center; font-family:var(--display); text-transform:uppercase; }
.hl-step .pic { position:relative; height:clamp(38px, 7.4vw, 82px); overflow:hidden; background:linear-gradient(180deg, #55606e, #252b33); box-shadow:0 0 0 1px #000; }
.hl-step.won .pic > *, .hl-step.out .pic > * { filter:grayscale(1) brightness(.5); }
.hl-step.won .pic::after { content:''; position:absolute; inset:0; background:linear-gradient(135deg, transparent 47.5%, var(--amber) 47.5% 52.5%, transparent 52.5%); }
.hl-step.out .pic::after { content:''; position:absolute; inset:0; box-shadow:inset 0 0 0 3px #cf1428; }
.hl-step.next .pic { box-shadow:0 0 0 3px var(--amber), 0 0 22px rgba(255,176,0,.55); z-index:1; }
.hl-step .ped { height:calc(50px + var(--i) * var(--rise, 9px)); padding-top:5px; background:var(--con); box-shadow:inset 0 1px 0 rgba(255,255,255,.35), 0 0 0 1px #050608; overflow:hidden; }
.hl-step.next .ped { background:var(--lit); color:#1a1000; }
.hl-step .ped b { display:block; font-size:min(17px, 1.6vw); line-height:20px; font-weight:700; letter-spacing:.01em; white-space:nowrap; }
.hl-step .ped small { display:block; font-size:17px; line-height:20px; font-weight:700; color:var(--amber); font-variant-numeric:tabular-nums; } .hl-step.next .ped small { color:#8a0716; }
.hl-step:is(.final, .first)::before { content:'Final'; position:absolute; z-index:2; left:0; top:0; padding:0 8px; font-size:14px; line-height:20px; font-weight:800; letter-spacing:.06em; color:#1a1000; background:var(--lit); }
.hl-step.first::before { content:'Rival'; color:#fff; background:#cf1428; }

.hl-next { display:grid; grid-template-columns:230px minmax(0, 1fr) 270px; gap:18px; padding:16px 18px 0 0; }
.hl-next > .pic { position:relative; min-height:218px; overflow:hidden; border-right:8px solid var(--fc); background:var(--dots), radial-gradient(ellipse 100% 70% at 50% 100%, color-mix(in srgb, var(--fc) 65%, #000), #07090c 90%); margin-top:-16px; }
.hl .dl-figure { translate:-54% 0; }
.hl-who { min-width:0; display:flex; flex-direction:column; align-items:flex-start; }
.hl-tab { padding:0 12px; font-family:var(--display); font-size:17px; line-height:26px; font-weight:700; letter-spacing:.06em; text-transform:uppercase; color:var(--fi); background:var(--fc); white-space:nowrap; }
.hl-name { max-width:100%; overflow:hidden; } .hl-name div { padding:2px 20px 6px 14px; font-family:var(--display); font-weight:800; font-size:min(58px, calc(560px / var(--len))); line-height:.95; letter-spacing:-.01em; text-transform:uppercase; white-space:nowrap; color:var(--ink); background:var(--plate); box-shadow:inset 0 1px 0 #fff, inset 0 -2px 0 rgba(0,0,0,.25); }
.hl-line { margin:0; padding:11px 0 0 2px; max-width:46ch; font-size:19px; line-height:1.4; font-weight:500; text-wrap:pretty; }
.hl-edge { display:flex; flex-wrap:wrap; gap:5px; margin-top:10px; font-family:var(--display); text-transform:uppercase; font-size:17px; line-height:28px; font-weight:700; } .hl-edge span { padding:0 11px; background:#0a0c10; box-shadow:inset 5px 0 0 #ffb000; padding-left:15px; letter-spacing:.02em; white-space:nowrap; }
.hl-where { min-width:0; font-family:var(--display); text-transform:uppercase; }
.hl-where .shot { position:relative; height:128px; overflow:hidden; background:radial-gradient(ellipse at 50% 90%, #3a4658, #0b0e14 70%); box-shadow:0 0 0 1px #000; } .hl-where img { width:100%; height:100%; object-fit:cover; display:block; }
.hl-where .shot b { position:absolute; left:0; bottom:0; padding:0 12px; font-size:21px; line-height:30px; font-weight:800; color:#fff; background:#0a0c10; white-space:nowrap; }
.hl-lamps { display:flex; align-items:center; gap:8px; padding:11px 2px 0; font-size:16px; font-weight:600; letter-spacing:.05em; } .hl-lamps span { margin-right:auto; }
.hl-lamps i { width:14px; height:14px; border-radius:50%; background:radial-gradient(circle at 50% 30%, #4a3a1e, #120d06 75%); box-shadow:0 0 0 1.5px #0a0c0f, 0 0 0 2.5px #7d8693; } .hl-lamps i.on { background:radial-gradient(circle at 40% 28%, #fff 0 12%, #ffe6a0 34%, #ffb42a 75%); }

.hl-keys { display:flex; flex-wrap:wrap; gap:10px; padding:16px 18px 18px; } .hl-keys button { flex:1 1 0; white-space:nowrap; } .hl-keys button.primary { flex-grow:1.8; } .hl-keys button.sel { outline:3px solid #fff; outline-offset:2px; }

/* the title card of the final */
.hl.final { background:radial-gradient(ellipse 70% 90% at 72% 60%, color-mix(in srgb, var(--fc) 38%, transparent), rgba(4,6,9,.94) 75%), rgba(4,6,9,.6); }
.hl-bill { position:relative; margin:auto; width:min(1180px, 100%); min-height:min(560px, 100%); display:grid; grid-template-columns:minmax(0, 1fr) 40%; align-items:center; }
.hl-bill .text { position:relative; z-index:1; display:flex; flex-direction:column; align-items:flex-start; min-width:0; }
.hl-bill .big { max-width:100%; overflow:hidden; } .hl-bill .big div { padding:4px 34px 14px 22px; font-family:var(--display); font-weight:800; font-size:clamp(50px, 8.6vw, 118px); line-height:.88; letter-spacing:-.015em; text-transform:uppercase; white-space:nowrap; color:#1a1000; background:radial-gradient(ellipse 80% 120% at 50% 125%, #fff6d8, transparent 70%), var(--lit); box-shadow:inset 0 2px 0 rgba(255,255,255,.8), inset 0 -3px 0 rgba(90,40,0,.4); }
.hl-bill .hl-tab { font-size:22px; line-height:34px; padding:0 22px; } .hl-bill .hl-name div { font-size:min(64px, calc(700px / var(--len))); padding-left:22px; }
.hl-bill .hl-line { font-size:22px; padding:16px 0 0 22px; } .hl-bill .hl-edge { margin:16px 0 0 22px; font-size:20px; line-height:34px; } .hl-goal { margin:0; padding:13px 0 0 22px; max-width:64ch; font-size:16px; line-height:1.4; font-weight:500; color:#d5dbe3; text-wrap:pretty; } .hl-goal b { color:var(--amber); } .hl-bill .hl-keys { padding:22px 0 0 22px; width:min(560px, 100%); }
.hl-bill > .pic { position:relative; align-self:stretch; min-height:420px; margin-left:-130px; -webkit-mask:linear-gradient(180deg, #000 78%, transparent); mask:linear-gradient(180deg, #000 78%, transparent); overflow:hidden; } .hl-bill > .pic .dl-figure { --h:150%; }

/* the end of a run */
.hl-end { display:grid; grid-template-columns:34% minmax(0, 1fr); width:min(960px, 100%); } .hl-end > .pic { position:relative; min-height:230px; overflow:hidden; border-right:8px solid var(--fc); background:var(--dots), radial-gradient(ellipse 100% 70% at 50% 100%, color-mix(in srgb, var(--fc) 70%, #000), #07090c 90%); } .hl-end > .pic .dl-figure { --h:158%; }
.hl-end .info { min-width:0; } .hl-end .hl-name div { font-size:min(62px, calc(820px / var(--len)), calc(150vw / var(--len))); padding:3px 20px 8px 18px; } .hl-end .hl-name .hl-mark svg { fill:#c47d00; }
.hl-say { margin:0; padding:14px 22px 0 18px; font-size:18px; line-height:1.42; font-weight:500; text-wrap:pretty; } .hl-say span { display:block; } .hl-say span + span { margin-top:4px; }
.hl-stats { display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); margin:14px 18px 0; font-family:var(--display); text-transform:uppercase; background:var(--dots), #07090c; border-radius:3px; box-shadow:var(--sunk); } .hl-stats div { padding:7px 6px 8px; text-align:center; } .hl-stats div + div { border-left:1px solid rgba(255,255,255,.12); }
.hl-stats b { display:block; font-size:28px; line-height:1.05; font-weight:700; color:var(--amber); font-variant-numeric:tabular-nums; white-space:nowrap; } .hl-stats b.word { font-size:min(28px, calc(230px / var(--len))); line-height:29px; } .hl-stats span { font-size:15px; font-weight:600; letter-spacing:.04em; color:#c3ccd8; }
.hl-won { display:grid; gap:7px; margin:0; padding:14px 18px 0; list-style:none; } .hl-won li { display:grid; grid-template-columns:86px minmax(0, 1fr); align-items:center; background:var(--dots), #07090c; border-radius:3px; box-shadow:var(--sunk); overflow:hidden; } .hl-won i { align-self:stretch; display:grid; place-items:center; font-style:normal; font-family:var(--display); font-size:18px; font-weight:800; letter-spacing:.04em; text-transform:uppercase; color:#1a1000; background:var(--lit); }
.hl-won div { min-width:0; padding:7px 14px 8px; } .hl-won b { display:block; font-family:var(--display); font-size:25px; line-height:1.05; font-weight:700; text-transform:uppercase; } .hl-won span { display:block; font-size:15px; line-height:1.3; font-weight:500; color:#d5dbe3; }
.hl-best { padding:10px 18px 0; font-size:15px; font-weight:500; color:#d5dbe3; } .hl-best b { color:var(--amber); font-weight:700; }

@media (max-width:860px) and (orientation:portrait) {
  .hl-head i { display:none; } .hl-head b { font-size:19px; padding:0 12px; } .hl-head span { font-size:16px; padding:0 10px; } .hl-head em { font-size:16px; padding:0 10px; }
  .hl-steps { padding:10px 8px 0; gap:3px; --rise:5px; } .hl-step .ped b { display:none; } .hl-step .ped { height:calc(24px + var(--i) * var(--rise)); padding-top:2px; } .hl-step .ped small { font-size:14px; } .hl-step:is(.final, .first)::before { content:''; left:0; right:0; padding:0; height:4px; }
  .hl-next { grid-template-columns:112px minmax(0, 1fr); gap:12px; padding:12px 12px 0 0; } .hl-next > .pic { margin-top:-12px; min-height:190px; border-right-width:6px; } .hl-next > .pic .dl-figure { --h:150%; } .hl-name div { font-size:min(40px, calc(66vw / var(--len) * 1.9)); padding:2px 12px 5px 10px; } .hl-tab { font-size:15px; line-height:23px; padding:0 10px; } .hl-line { font-size:16px; padding-top:9px; }
  .hl-edge, .hl-bill .hl-edge { font-size:15px; line-height:24px; } .hl-where { grid-column:1 / -1; padding-left:12px; display:grid; grid-template-columns:minmax(0, 1fr); } .hl-where .shot { height:96px; }
  .hl-keys { padding:12px; flex-direction:column; } .hl-keys button, .hl-bill .hl-keys button { flex:none; width:100%; min-height:50px; }
  .hl-bill { grid-template-columns:minmax(0, 1fr); align-items:end; } .hl-bill > .pic { order:-1; margin:0; min-height:0; height:36vh; } .hl-bill > .pic .dl-figure { --h:190%; } .hl-bill .big div { font-size:13.8vw; padding:4px 16px 9px 14px; } .hl-bill .hl-tab { font-size:18px; line-height:28px; padding:0 14px; } .hl-bill .hl-name div { padding-left:14px; font-size:min(46px, calc(150vw / var(--len))); } .hl-bill .hl-line { font-size:17px; padding:12px 0 0 2px; } .hl-bill .hl-edge { margin:12px 0 0; } .hl-goal { padding:10px 0 0 2px; font-size:14px; } .hl-bill .hl-keys { padding:16px 0 0; }
  .hl-end { grid-template-columns:minmax(0, 1fr); } .hl-end > .pic { min-height:0; height:22vh; border-right:0; border-bottom:6px solid var(--fc); } .hl-end > .pic .dl-figure { --h:300%; } .hl-say { padding:11px 12px 0; font-size:16px; } .hl-stats { margin:11px 12px 0; grid-template-columns:1fr 1fr; } .hl-stats div:nth-child(3) { border-left:0; } .hl-stats div:nth-child(n+3) { border-top:1px solid rgba(255,255,255,.12); } .hl-stats b { font-size:24px; } .hl-stats b.word { font-size:min(24px, calc(260px / var(--len))); line-height:25px; } .hl-best { padding:9px 12px 0; } .hl-won { padding:11px 12px 0; } .hl-won li { grid-template-columns:70px minmax(0, 1fr); } .hl-won i { font-size:16px; } .hl-won b { font-size:21px; } .hl-won span { font-size:14px; }
}
@media (max-height:560px) and (orientation:landscape) {
  .hl { padding-top:8px; padding-bottom:8px; } .hl-head { height:28px; } .hl-head b { font-size:17px; line-height:28px; padding:0 12px; } .hl-head span { font-size:15px; line-height:28px; padding:0 10px; } .hl-head em { font-size:16px; line-height:28px; padding:0 12px; }
  .hl-steps { padding:6px 10px 0; --rise:3px; } .hl-step .pic { height:min(46px, 12vh); } .hl-step .ped { height:calc(20px + var(--i) * var(--rise)); padding-top:1px; } .hl-step .ped b { font-size:min(13px, 1.55vw); line-height:17px; } .hl-step .ped small { display:none; } .hl-step:is(.final, .first)::before { font-size:12px; line-height:15px; padding:0 5px; }
  .hl-next { grid-template-columns:120px minmax(0, 1fr) 190px; gap:12px; padding:8px 12px 0 0; } .hl-next > .pic { margin-top:-8px; min-height:118px; } .hl-tab { font-size:14px; line-height:20px; } .hl-name div { font-size:min(34px, calc(330px / var(--len))); padding:0 12px 4px 10px; } .hl-line { font-size:14.5px; line-height:1.3; padding-top:5px; } .hl-edge { font-size:14px; line-height:21px; margin-top:5px; }
  .hl-where .shot { height:74px; } .hl-where .shot b { font-size:16px; line-height:22px; } .hl-lamps { font-size:14px; padding-top:7px; gap:6px; } .hl-lamps i { width:11px; height:11px; }
  .hl-keys { padding:9px 12px 10px; } .hl-keys button { min-height:42px; font-size:19px; padding:5px 14px; }
  .hl-bill { min-height:0; } .hl-bill > .pic { min-height:260px; } .hl-bill .big div { font-size:min(8.5vw, 19vh); padding:2px 20px 8px 16px; } .hl-bill .hl-tab { font-size:16px; line-height:24px; padding:0 16px; } .hl-bill .hl-name div { font-size:min(38px, calc(420px / var(--len))); padding-left:16px; } .hl-bill .hl-line { font-size:16px; padding:8px 0 0 16px; } .hl-bill .hl-edge { font-size:14px; line-height:22px; margin:7px 0 0 16px; } .hl-goal { padding:6px 0 0 16px; font-size:13px; line-height:1.3; } .hl-bill .hl-keys { padding:12px 0 0 16px; }
  .hl-end { grid-template-columns:26% minmax(0, 1fr); } .hl-end .hl-name div { font-size:min(38px, calc(560px / var(--len))); padding:1px 16px 5px; } .hl-say { font-size:14.5px; line-height:1.3; padding:7px 14px 0; } .hl-say span + span { margin-top:1px; } .hl-stats { margin:8px 14px 0; } .hl-stats div { padding:3px 4px 4px; } .hl-stats b { font-size:20px; } .hl-stats b.word { font-size:min(20px, calc(170px / var(--len))); line-height:21px; } .hl-stats span { font-size:13px; } .hl-best { padding:6px 14px 0; font-size:13.5px; } .hl-won { padding:7px 14px 0; gap:4px; } .hl-won li { grid-template-columns:66px minmax(0, 1fr); } .hl-won i { font-size:14px; } .hl-won div { padding:3px 10px 4px; } .hl-won b { font-size:18px; } .hl-won span { font-size:13px; line-height:1.2; }
}
`;

export interface CardButton { label: string; primary?: boolean; go: () => void }
/** What MenuInput reports (see selectflow.ts). */
type Act = 'left' | 'right' | 'up' | 'down' | 'ok' | 'back';

const score = (r: [number, number]) => `${r[0]} – ${r[1]}`;
const colours = (n: number) => { const c = FIGHTERS[n]?.palette.accent ?? '#ffb000'; return `--fc:${c};--fi:${inkOn(c)}`; };
const plate = (text: string, ...more: (Node | null)[]) => h('div', { class: 'hl-name', style: `--len:${Math.max(8, text.length)}` }, h('div', {}, text, ...more));

const chips = (list: string[]) => h('div', { class: 'hl-edge' }, ...list.map((t) => h('span', {}, t)));
/** What the ladder says about the next bout. The final has a card of its own for its story. */
const news = (b: Bout) => (b.final ? 'One step left, and your rival is standing on it.' : b.line);

/** One card at a time over the picture, with its buttons on keys, gamepad, mouse and touch. */
export class LadderCards {
  private el: HTMLElement | null = null;
  private buttons: { el: HTMLButtonElement; go: () => void }[] = [];
  private sel = 0;
  private since = 0;

  constructor(private parent: HTMLElement, private onMove: () => void) {}

  get open() { return !!this.el; }

  close() { this.el?.remove(); this.el = null; this.buttons = []; }

  /** From MenuInput. Whoever was still hammering a button when the bout ended does not press this one. */
  press(a: Act) {
    if (!this.el || performance.now() - this.since < 700) return;
    if (a === 'ok') this.buttons[this.sel]?.go();
    else if (a !== 'back' && this.buttons.length > 1) this.choose((this.sel + (a === 'left' || a === 'up' ? this.buttons.length - 1 : 1)) % this.buttons.length, true);
  }

  private choose(i: number, told: boolean) {
    this.sel = i;
    this.buttons.forEach((b, k) => b.el.classList.toggle('sel', told && k === i));
    if (told) this.onMove();
  }

  private put(card: HTMLElement, cls = '', style = '') {
    this.el?.remove(); // (its buttons are the new card's already)
    this.since = performance.now();
    this.el = h('div', { class: `hl${cls}`, style }, h('style', {}, CSS), card);
    this.parent.appendChild(this.el);
  }

  private keys(list: CardButton[]) {
    this.buttons = list.map((b) => ({ go: b.go, el: h('button', { type: 'button', tabIndex: -1, class: `big${b.primary ? ' primary' : ''}`, onclick: (e: MouseEvent) => { (e.currentTarget as HTMLElement).blur(); b.go(); } }, b.label) }));
    this.sel = 0;
    return h('div', { class: 'hl-keys' }, ...this.buttons.map((b) => b.el));
  }

  /** Between two bouts, and before the first: how far they are, and who is next. */
  ladder(run: CircuitRun, buttons: CardButton[]) {
    const b = boutOf(run), f = FIGHTERS[b.rival], again = run.state === 'lost', last = run.results[again ? run.at : run.at - 1];
    const steps = run.bouts.map((q, i) => {
      const r = run.results[i], cls = i === run.at ? (again ? 'out next' : 'next') : r?.won ? 'won' : 'ahead';
      return h('div', { class: `hl-step ${cls}${q.final ? ' final' : q.first ? ' first' : ''}`, style: `--i:${i}`, title: FIGHTERS[q.rival]?.name ?? '' }, h('div', { class: 'pic' }, face(q.rival)), h('div', { class: 'ped' }, h('b', {}, FIGHTERS[q.rival]?.name ?? '?'), r ? h('small', {}, score(r.score)) : null));
    });
    const img = h('img', { src: stagePicture(b.stage), alt: '', draggable: false, onerror: () => img.remove() }), lamps = lampsOf(b.skill);
    const pic = h('div', { class: 'pic' }, figure(b.rival)), card = h('div', { class: 'hl-card' },
      h('div', { class: 'hl-head' }, h('b', {}, run.season === 2 ? 'Second season' : 'The Crown Circuit'), h('span', {}, h('i', {}, `${FIGHTERS[run.hero]?.name ?? ''}: `), b.final ? 'The final' : `Bout ${run.at + 1} of ${run.bouts.length}`),
        last ? h('em', { class: last.won ? '' : 'lost' }, `${last.won ? 'Won' : 'Lost'} ${score(last.score)}`) : null),
      h('div', { class: 'hl-steps' }, ...steps),
      h('div', { class: 'hl-next' }, pic,
        h('div', { class: 'hl-who' }, h('span', { class: 'hl-tab' }, again ? 'One more try' : b.final ? 'Crownholder' : b.first ? 'Your rival' : 'Next up'), plate(f?.name ?? '?'),
          h('p', { class: 'hl-line' }, again ? `${f?.name ?? 'The rival'} takes it. The rules allow one more try at every bout, and this is yours.` : news(b)),
          b.boost && !again ? chips(edgesOf(b)) : null),
        h('div', { class: 'hl-where' }, h('div', { class: 'shot' }, img, h('b', {}, STAGE_LIST[b.stage]?.name ?? '')),
          h('div', { class: 'hl-lamps', role: 'img', 'aria-label': `Rival’s form: ${lamps} of 5` }, h('span', {}, 'Rival’s form'), ...[1, 2, 3, 4, 5].map((n) => h('i', { class: n <= lamps ? 'on' : '' }))))),
      this.keys(buttons));
    this.put(card, '', colours(b.rival));
    play(card, [{ transform: 'translateY(26px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 280);
    steps.forEach((s, i) => play(s, [{ transform: 'translateY(105%)' }, { transform: 'none' }], 300, 80 + i * 35));
    wipeIn(pic.firstElementChild!, 1, 420, 120); wipeIn(card.querySelector('.hl-name > div')!, 1, 360, 160);
  }

  /** Before the run: who holds the crown, why it is personal, and what there is to win. */
  rival(run: CircuitRun, record: CircuitRecord, buttons: CardButton[]) {
    const foe = crownholderOf(run.hero), f = FIGHTERS[foe.rival], me = FIGHTERS[run.hero]?.name ?? '', big = h('div', {}, f?.name ?? '?'), pic = h('div', { class: 'pic' }, figure(foe.rival));
    const goals = stillToWin(record, run.hero), { crowns, of, titles } = progressOf(record), first = run.bouts.findIndex((b) => b.first) + 1;
    this.put(h('div', { class: 'hl-bill' },
      h('div', { class: 'text' }, h('span', { class: 'hl-tab' }, `The rival of ${me}`), h('div', { class: 'big' }, big),
        h('p', { class: 'hl-line' }, foe.before),
        chips([`Meet in bout ${first}`, `Again for the crown in bout ${run.bouts.length}`]),
        goals.length ? h('p', { class: 'hl-goal' }, h('b', {}, 'Still to win: '), `${goals.join(', ')}.`) : h('p', { class: 'hl-goal' }, h('b', {}, titles.join(', ')), `. Crowns broken with ${crowns} of ${of} fighters.`),
        seasonOpen(record) ? h('p', { class: 'hl-goal' }, 'In the second season everybody is sharper, and the Crownholder most of all.') : null,
        this.keys(buttons)),
      pic), ' final', colours(foe.rival));
    wipeIn(big, 1, 420, 60);
    play(pic, [{ transform: 'translateX(90px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 460, 120);
  }

  /** The title card of the final. */
  final(run: CircuitRun, buttons: CardButton[]) {
    const b = boutOf(run), f = FIGHTERS[b.rival], big = h('div', {}, 'For the crown'), light = h('i', { style: 'position:absolute;inset:0 auto 0 0;width:26%;opacity:0;background:linear-gradient(100deg, transparent, rgba(255,255,255,.9) 50%, transparent)' }), name = plate(f?.name ?? '?'), pic = h('div', { class: 'pic' }, figure(b.rival));
    big.style.position = 'relative'; big.style.overflow = 'hidden'; big.append(light);
    this.put(h('div', { class: 'hl-bill' },
      h('div', { class: 'text' }, h('span', { class: 'hl-tab' }, `${run.season === 2 ? 'Second season, the' : 'The'} final, live from ${STAGE_LIST[b.stage]?.name ?? 'the Hall'}`), h('div', { class: 'big' }, big), name,
        h('p', { class: 'hl-line' }, b.line),
        chips(edgesOf(b)),
        this.keys(buttons)),
      pic), ' final', colours(b.rival));
    wipeIn(big, 1, 420, 60); sweep(light, 1, 700, 560); wipeIn(name.firstElementChild!, 1, 380, 200);
    play(pic, [{ transform: 'translateX(90px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 460, 120);
  }

  /** The run is over: with the crown, or without. `best` = it is this hero's best so far. */
  end(run: CircuitRun, record: CircuitRecord, best: boolean, buttons: CardButton[]) {
    const f = FIGHTERS[run.hero], name = f?.name ?? '?', won = run.state === 'crowned', done = boutsWon(run), of = run.bouts.length, s = run.stats, had = recordOf(record, run.hero, run.season), b = boutOf(run), by = FIGHTERS[b.rival]?.name ?? 'the rival';
    const rank = [...RANKS].reverse().find((r) => s.style >= r.at)?.name ?? RANKS[0].name;
    const say = won ? endingOf(run.hero) : [done ? `${by} ends the run ${b.final ? 'in the final itself' : `in bout ${run.at + 1}`}.` : `${by} ends it before it got going.`, b.final ? 'One bout short of the crown. The holder looked worried, and does not often.' : `${done ? `${of - done} more would have done it. ` : ''}The Circuit draws a new order every time, and it is always open.`];
    const cell = (v: string, label: string, word = false) => h('div', {}, h('b', word ? { class: 'word', style: `--len:${Math.max(6, v.length)}` } : {}, v), h('span', {}, label));
    const title = plate(won ? name : `${done} of ${of} bouts won`, won ? championMark() : null), pic = h('div', { class: 'pic' }, figure(run.hero));
    const runs = `${record.runs} ${record.runs === 1 ? 'run' : 'runs'} completed`;
    const card = h('div', { class: 'hl-card hl-end' }, pic, h('div', { class: 'info' },
      h('div', { class: 'hl-head' }, h('b', {}, won ? 'Crown broken' : 'Run over'), h('span', {}, won ? (run.season === 2 ? 'Champion of the second season' : 'Champion of the Circuit') : `${name}, ${f?.title ?? ''}`)), title,
      h('p', { class: 'hl-say' }, ...say.map((t) => h('span', {}, t))),
      h('div', { class: 'hl-stats' }, cell(clockText(s.ticks), 'Fighting time'), cell(String(s.roundsLost), 'Rounds lost'), cell(String(s.bestCombo), 'Best combo'), cell(rank, 'Highest style', true)),
      h('div', { class: 'hl-best' }, best ? h('b', {}, `${name}’s best ${run.season === 2 ? 'second season' : 'run'} so far. `) : had ? `${name}’s best: ${had.won} of ${had.of} bouts, ${had.roundsLost} ${had.roundsLost === 1 ? 'round' : 'rounds'} lost, ${clockText(had.ticks)}. ` : '', runs),
      this.keys(buttons)));
    this.put(card, '', colours(run.hero));
    play(card, [{ transform: 'translateY(26px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 300);
    wipeIn(title.firstElementChild!, 1, 420, 140); wipeIn(pic.firstElementChild!, 1, 460, 80);
  }

  /** After the end of a run that earned something: what is the player's from now on. */
  unlocks(run: CircuitRun, list: Unlock[], buttons: CardButton[]) {
    const pic = h('div', { class: 'pic' }, figure(run.hero)), rows = list.map((u) => h('li', {}, h('i', {}, u.kind), h('div', {}, h('b', {}, u.name), h('span', {}, u.text))));
    const card = h('div', { class: 'hl-card hl-end' }, pic, h('div', { class: 'info' },
      h('div', { class: 'hl-head' }, h('b', {}, list.length > 1 ? 'New unlocks' : 'New unlock'), h('span', {}, 'Yours to keep')),
      h('ul', { class: 'hl-won' }, ...rows),
      this.keys(buttons)));
    this.put(card, '', colours(run.hero));
    play(card, [{ transform: 'translateY(26px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 300);
    wipeIn(pic.firstElementChild!, 1, 460, 80);
    rows.forEach((r, i) => wipeIn(r, 1, 360, 180 + i * 120));
  }
}
