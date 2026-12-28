/**
 * Training: a coach-led lesson at the side of the screen, in chapters. It
 * teaches one thing at a time with the keys the player really has in front of
 * them, says why it matters, watches the fight for it, ticks it off and moves
 * on; afterwards it sums up and leaves them to spar. It also decides what the
 * sparring partner does meanwhile: stand, guard, or swing slowly on a timer
 * (for blocks, parries and dodges).
 */
import { h } from '../../../platform/ui/dom';
import { ROSTER as FIGHTERS, moveKey } from '../config/fighters';
import { MOVES } from '../sim/moves';
import { NO_INPUT, type DuelEvent, type DuelState, type FighterInput, type PropSkin } from '../sim/types';
import { calm, play, sweep } from './hudfx';
import { dirKey, key, type SideKeys } from './hudkeys';
import { PROP_NAME } from './hudplus';

/** What the partner does while a step is on. */
type Partner = 'stand' | 'guard' | 'swing';
interface Step {
  id: string; chapter: number; title: string;
  /** The input in words; button and direction names become keys. */
  how: string;
  /** What to do, and why anyone would. */
  tip: string; why: string;
  partner: Partner;
  /** Things to do, in any order; a step is done when all are. */
  parts?: string[];
}
const CHAPTERS = ['Movement', 'Strikes and strings', 'Defence', 'Throws', 'Powers', 'Stage', 'Finishing'];

export const PRACTICE_CSS = `
.dl-coach { position:absolute; left:var(--el); top:112px; width:306px; pointer-events:auto; text-shadow:none; border-radius:4px; background:var(--console); box-shadow:var(--con-edge); overflow:hidden; }
.dl-coach .top { display:flex; font-family:var(--display); text-transform:uppercase; font-size:15px; line-height:27px; letter-spacing:.06em; white-space:nowrap; } .dl-coach .top b { padding:0 11px; font-weight:700; color:#1a1000; background:var(--lit); } .dl-coach .top span { flex:1; min-width:0; padding:0 10px; font-weight:600; background:#0a0c10; overflow:hidden; text-overflow:ellipsis; } .dl-coach .top i { font-style:normal; padding:0 11px 0 6px; font-weight:600; font-variant-numeric:tabular-nums; background:#0a0c10; color:#c5ccd6; }
.dl-coach .chaps { display:flex; gap:4px; padding:9px 12px 0; } .dl-coach .chaps button { flex:1; min-width:0; min-height:0; height:16px; padding:4px 0; border:0; border-radius:0; background:none; box-shadow:none; display:flex; gap:2px; } .dl-coach .chaps button:active { transform:none; box-shadow:none; } .dl-coach .chaps i { flex:1; height:8px; border-radius:1px; background:#0a0c10; box-shadow:0 1px 0 rgba(255,255,255,.16); } .dl-coach .chaps i.at { background:#f2f5f9; } .dl-coach .chaps i.ok { background:linear-gradient(180deg, #b4f3c5, #3cb866); }
.dl-coach .main { position:relative; padding:8px 12px 12px; }
.dl-coach h3 { margin:0; font-family:var(--display); font-weight:700; font-size:25px; line-height:1.05; letter-spacing:.01em; text-transform:uppercase; color:#fff; text-shadow:0 -1px 0 #000; }
.dl-ins { display:flex; flex-wrap:wrap; align-items:flex-start; gap:6px 7px; font-family:var(--display); font-weight:600; font-size:17px; line-height:29px; } .dl-ins .kc { display:flex; flex-direction:column; align-items:center; gap:2px; } .dl-ins small { font-size:12.5px; line-height:1; font-weight:500; letter-spacing:.05em; color:#c5ccd6; text-transform:uppercase; } .dl-ins .dl-key.tap + small { display:none; }
.dl-coach .dl-ins { margin:9px 0 0; padding:9px 10px 8px; border-radius:2px; background:var(--dots), var(--lcd); box-shadow:var(--sunkw); } .dl-coach .dl-ins:empty { display:none; }
.dl-coach p { margin:8px 0 0; font-size:14px; line-height:1.38; color:#eef1f5; } .dl-coach p.why { font-size:13.5px; color:#c3cbd6; } .dl-coach p:empty { display:none; }
.dl-coach .parts { display:flex; flex-wrap:wrap; gap:3px 14px; margin-top:8px; font-family:var(--display); font-size:16px; font-weight:600; letter-spacing:.02em; color:#d5dbe3; } .dl-coach .parts:empty { display:none; } .dl-coach .parts span { display:flex; align-items:center; gap:6px; } .dl-coach .parts span::before { content:''; width:9px; height:9px; border-radius:50%; background:#0a0c10; box-shadow:0 0 0 1.5px #7d8693; } .dl-coach .parts span.ok { color:#a9f0be; } .dl-coach .parts span.ok::before { background:#4bd07a; }
.dl-coach .cue { margin-top:9px; font-family:var(--display); font-size:13px; font-weight:600; letter-spacing:.06em; text-transform:uppercase; color:#d5dbe3; } .dl-coach .cue u { display:block; height:9px; margin-top:4px; overflow:hidden; background:var(--lcd); box-shadow:var(--sunkw); } .dl-coach .cue i { display:block; height:100%; transform-origin:left; transform:scaleX(0); background:#cfd8e3; } .dl-coach .cue.now i { background:#f04a40; }
.dl-coach .row { display:flex; gap:7px; margin-top:11px; } .dl-coach .row button { flex:1 1 auto; min-height:32px; padding:3px 9px; font-family:var(--display); font-size:15px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; white-space:nowrap; }
.dl-coach .stamp { position:absolute; left:0; right:0; top:4px; height:36px; display:flex; align-items:center; padding:0 12px; visibility:hidden; overflow:hidden; font-family:var(--display); font-weight:700; font-size:25px; letter-spacing:.03em; text-transform:uppercase; color:#06210f; background:radial-gradient(ellipse 90% 90% at 50% 110%, #eafff0, transparent 75%), linear-gradient(180deg, #a5ecb9, #4cc878); } .dl-coach.good .stamp { visibility:visible; } .dl-coach .stamp i { position:absolute; inset:0 auto 0 0; width:30%; opacity:0; background:linear-gradient(100deg, transparent, #fff 50%, transparent); }
.dl-demo { position:absolute; left:50%; bottom:62px; transform:translateX(-50%); padding:9px 20px 12px; text-align:center; max-width:min(94vw, 560px); width:max-content; } .dl-demo > b { display:block; margin-bottom:8px; font-family:var(--font); font-weight:500; font-size:15px; line-height:1.35; text-transform:none; text-wrap:balance; color:#eef1f5; } .dl-demo .dl-ins { justify-content:center; font-size:30px; line-height:51px; gap:8px 12px; } .dl-demo .dl-ins small { font-size:15px; } .dl-demo .dl-ins > span:not(.kc) { font-size:22px; }
@media (max-width: 900px), (max-height: 520px) { .dl-coach { width:252px; } .dl-coach h3 { font-size:21px; } .dl-coach p.why { display:none; } }
/* A phone held upright: a flat panel, because the fighters stand right below it. */
@media (max-width: 700px) { .dl-coach { left:var(--el); right:var(--er); width:auto; top:84px; } .touch-ui .dl-coach { top:113px; } .dl-coach .top { font-size:13px; line-height:20px; } .dl-coach .chaps { padding:4px 9px 0; } .dl-coach .chaps button { height:11px; padding:2px 0; } .dl-coach .chaps i { height:6px; } .dl-coach .main { display:flex; flex-wrap:wrap; align-items:center; gap:4px 10px; padding:3px 9px 7px; } .dl-coach h3 { font-size:19px; margin-right:auto; } .dl-coach .dl-ins { margin:0; padding:3px 7px; font-size:14px; line-height:24px; gap:4px 5px; } .dl-coach .dl-ins small { display:none; } .dl-coach p { flex:1 1 100%; margin:0; font-size:13px; line-height:1.28; } .dl-coach p.why { display:none; } .dl-coach .parts { flex:1; margin:0; font-size:14px; flex-wrap:nowrap; gap:10px; white-space:nowrap; } .dl-coach .cue { flex:1; margin:0; font-size:0; } .dl-coach .cue u { margin:0; } .dl-coach .row { flex:1 1 180px; margin:0; gap:5px; } .dl-coach .row button { min-height:26px; padding:1px 6px; font-size:13px; } .dl-coach .stamp { font-size:18px; height:26px; top:1px; padding:0 9px; } .touch-ui .dl-demo { bottom:226px; } .dl-demo { padding:7px 12px 9px; width:94vw; } .dl-demo .dl-ins { font-size:19px; line-height:33px; gap:6px 7px; } .dl-demo .dl-ins small { font-size:13px; } }
@media (max-height: 520px) and (min-width: 560px) { .dl-coach { top:84px; width:236px; } .touch-ui .dl-coach { top:64px; } .dl-coach .top { font-size:13px; line-height:20px; } .dl-coach .chaps { padding:4px 9px 0; } .dl-coach .chaps button { height:12px; padding:3px 0; } .dl-coach .chaps i { height:6px; } .dl-coach .main { padding:3px 9px 7px; } .dl-coach h3 { font-size:18px; } .dl-coach .dl-ins { margin-top:4px; padding:5px 7px 4px; font-size:14px; line-height:24px; gap:3px 5px; } .dl-coach .dl-ins small { font-size:11px; } .dl-coach p { font-size:12.5px; line-height:1.3; margin-top:4px; } .dl-coach:not(.over) p { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; } .dl-coach p.why, .dl-coach.multi:not(.over) p, .dl-coach:not(.over) p.why { display:none; } .dl-coach .parts { margin-top:4px; font-size:13px; } .dl-coach .cue { margin-top:5px; font-size:0; } .dl-coach .cue u { height:7px; margin-top:2px; } .dl-coach .row { margin-top:6px; gap:5px; } .dl-coach .row button { min-height:26px; padding:1px 6px; font-size:13px; } .dl-coach .stamp { font-size:18px; height:23px; top:1px; padding:0 9px; } .dl-demo { bottom:10px; padding:6px 14px 8px; max-width:min(94vw, 460px); } .dl-demo .dl-ins { font-size:20px; line-height:34px; } .dl-demo > b { font-size:14px; margin-bottom:4px; } }
`;

/** Ticks between the partner's swings, how close it must be by then, and how long before the blow lands the bar turns red. */
const SWING = 150, SOON = 34, NOW = 6;
/** Ticks without success after which "Show me" offers itself. */
const STUCK = 900;

export class Practice {
  readonly root: HTMLElement;
  private at = 0; private done = new Set<string>(); private parts = new Set<string>(); private wait = 0; private air = 0; private over = false;
  private steps: Step[]; private clock = 0; private hold = 0; /** Ticks since the partner's swing began (-1 = not swinging), and until it lands. */ private swung = -1; private startup = 14; private cueV = -2; private facing = 1; private spent = 0; private onStepFor = 0; private shows = 0;
  private count = h('i'); private chapter = h('span'); private title = h('h3'); private how = h('div', { class: 'dl-ins' }); private tip = h('p'); private why = h('p', { class: 'why' }); private partsEl = h('div', { class: 'parts' });
  private cueI = h('i'); private cue = h('div', { class: 'cue' }, 'Next hit lands when full', h('u', {}, this.cueI)); private lamps: HTMLElement[]; private chaps: HTMLButtonElement[];
  private shine = h('i'); private stamp = h('div', { class: 'stamp' }, 'Good', this.shine); private row = h('div', { class: 'row' }); private showMe: HTMLElement;
  private demo: HTMLElement | null = null; private demoTimer: ReturnType<typeof setTimeout> | null = null;
  private keys: SideKeys | null = null;
  /** A step was ticked off (for the sound). */
  onStep: (last: boolean) => void = () => {};

  constructor(private parent: HTMLElement, private me: 0 | 1, fighter: number, skins: readonly PropSkin[], private onExit: () => void) {
    const f = FIGHTERS[fighter], thing = skins.find((s) => s === 'dish' || s === 'cardoor' || s === 'speaker' || s === 'strapbox' || s === 'lifering'), bang = skins.find((s) => s === 'barrel' || s === 'canister' || s === 'fuelcan' || s === 'gasbottle');
    this.steps = [
      { id: 'walk', chapter: 0, title: 'Walk', how: 'Left Right', tip: 'Walk towards your partner, then back away.', why: 'Most fights are won by standing at the right distance.', partner: 'stand', parts: ['Towards', 'Away'] },
      { id: 'jump', chapter: 0, title: 'Jump', how: 'Jump', tip: 'Press it on its own, or while walking to jump forwards or back.', why: 'A jump clears low kicks and most shots along the floor.', partner: 'stand' },
      { id: 'crouch', chapter: 0, title: 'Crouch', how: 'Down', tip: 'Hold it to stay low.', why: 'High punches pass over you, and low attacks start from here.', partner: 'stand' },
      { id: 'dash', chapter: 0, title: 'Dash', how: 'Toward , Toward', tip: 'Tap the same direction twice, quickly.', why: 'The fastest way in. Away twice is the fastest way out.', partner: 'stand' },
      { id: 'light', chapter: 1, title: 'The quick string', how: 'Light , Light , Light', tip: 'Stand close and press it three times, one press for each hit.', why: 'Quick hits are safe to throw out, and one leads to the next.', partner: 'stand' },
      { id: 'heavy', chapter: 1, title: 'The heavy string', how: 'Heavy , Heavy', tip: 'Press again as the first blow lands.', why: 'Slower than Light, but it hurts far more.', partner: 'stand' },
      { id: 'air', chapter: 1, title: 'Launch and follow', how: 'Down + Heavy , Jump , Light , Light', tip: 'The low heavy throws them into the air. Hold jump as it lands, then keep hitting.', why: 'They cannot fight back while they are in the air.', partner: 'stand', parts: ['Launch', 'Two hits in the air'] },
      { id: 'guard', chapter: 1, title: 'Break a guard', how: 'Toward + Heavy', tip: 'Your partner is blocking. Do this from one step away.', why: 'It is slow, but it smashes through a block and leaves them open.', partner: 'guard' },
      { id: 'block', chapter: 2, title: 'Block', how: 'Block', tip: 'Hold it while your partner swings.', why: 'A blocked hit does almost no damage. Hold down as well against low kicks.', partner: 'swing' },
      { id: 'parry', chapter: 2, title: 'Parry', how: 'Block', tip: 'This time do not hold it. Tap it once, just before the bar below is full.', why: 'A last-moment block throws the attacker off balance: free hits for you.', partner: 'swing' },
      { id: 'dodge', chapter: 2, title: 'Dodge', how: 'Down , Down', tip: 'Tap down twice, quickly.', why: 'You slip through whatever is coming, even things you cannot block.', partner: 'swing' },
      { id: 'throw', chapter: 3, title: 'Throw', how: 'Toward + Heavy', tip: 'The same keys as the guard breaker, but from right up close.', why: 'A block does not stop a throw.', partner: 'guard' },
      { id: 'back', chapter: 3, title: 'Throw behind you', how: 'Away + Heavy', tip: 'Up close again, but hold away from them.', why: 'You swap sides. Good when your back is to the wall.', partner: 'guard' },
      { id: 'sp1', chapter: 4, title: f.special1.name, how: 'Special', tip: f.special1.blurb, why: 'Each power has to recharge. Its lamp by your name is green when it is ready.', partner: 'stand' },
      { id: 'sp2', chapter: 4, title: f.special2.name, how: 'Toward + Special', tip: f.special2.blurb, why: 'It recharges separately from the first, so you can use one after the other.', partner: 'stand' },
      { id: 'prop', chapter: 5, title: 'Use the stage', how: thing ? 'Light + Heavy , Light' : 'Light', tip: [thing ? `Stand by the ${PROP_NAME[thing].toLowerCase()}. Both keys together pick it up, then throw it.` : '', bang ? `${thing ? 'Or hit' : 'Hit'} the ${PROP_NAME[bang].toLowerCase()} and keep your distance.` : ''].filter(Boolean).join(' '), why: 'Objects hit hard from far away, and the rival can use them too.', partner: 'stand' },
      { id: 'taunt', chapter: 6, title: 'Show off', how: 'Light + Heavy', tip: 'Both together, away from any object, and let the pose finish.', why: 'It fills some of your Crown meter. So does every hit you land or take.', partner: 'stand' },
      { id: 'crown', chapter: 6, title: f.crownArt.name, how: 'Down + Special', tip: `Your Crown Art. ${f.crownArt.blurb}`, why: 'Your strongest move. It needs a full Crown meter; in training it is always full.', partner: 'stand' },
    ];
    this.lamps = this.steps.map(() => h('i'));
    this.chaps = CHAPTERS.map((name, c) => h('button', { type: 'button', title: `Go to ${name}`, 'aria-label': `Go to ${name}`, onclick: this.pressed(() => this.goTo(this.steps.findIndex((s) => s.chapter === c))) }, ...this.lamps.filter((_, k) => this.steps[k].chapter === c)));
    this.showMe = this.button('Show me', () => this.demonstrate());
    this.root = h('div', { class: 'dl-coach' }, h('div', { class: 'top' }, h('b', {}, 'Coach'), this.chapter, this.count), h('div', { class: 'chaps' }, ...this.chaps),
      h('div', { class: 'main' }, this.title, this.how, this.partsEl, this.tip, this.why, this.cue, this.row, this.stamp));
    parent.appendChild(this.root);
    this.show();
  }

  private pressed(go: () => void) { return (e: MouseEvent) => { (e.currentTarget as HTMLElement).blur(); go(); }; }
  private button(text: string, go: () => void, cls = '') { return h('button', { type: 'button', class: cls, onclick: this.pressed(go) }, text); }

  setKeys(k: SideKeys | null) { this.keys = k; this.show(); }
  get step(): string { return this.over ? 'free' : this.steps[this.at].id; }
  get finished() { return this.over; }

  // ---------------------------------------------------------------- watching

  /** Look at one tick of the fight. */
  tick(state: DuelState) {
    this.clock++;
    if (this.swung >= 0 && ++this.swung > this.startup + 14) this.swung = -1;
    if (this.wait > 0) { if (--this.wait === 0) this.next(); return; }
    if (state.phase !== 'fight' || this.over) return;
    this.spent++;
    if (++this.onStepFor === STUCK) this.showMe.classList.add('primary');
    const f = state.fighters[this.me], v = state.fighters[1 - this.me], id = this.step;
    if (f.facing !== this.facing) { this.facing = f.facing; if (/Toward|Away/.test(this.steps[this.at].how)) this.show(); }
    if (id === 'walk') { if (f.state === 'walk' && Math.abs(f.vx) > 0.1) this.part(f.vx * f.facing > 0 ? 'Towards' : 'Away'); }
    else if (id === 'jump') { if (f.state === 'jump') this.good(); }
    else if (id === 'crouch') { if (f.state === 'crouch' && f.stateTicks > 12) this.good(); }
    else if (id === 'air') { if (v.state === 'launched') this.part('Launch'); else if (v.state === 'idle') this.air = 0; }
    else if (id === 'throw' && f.move === 'throw' && v.state === 'thrown') this.good();
    else if (id === 'back' && f.move === 'backThrow' && v.state === 'thrown') this.good();
  }
  event(e: DuelEvent, state: DuelState) {
    if (this.wait > 0 || this.over) return;
    const me = this.me, f = state.fighters[me], id = this.step;
    switch (e.type) {
      case 'hit':
        if (id === 'block' && e.by !== me && e.blocked) { this.good(); break; }
        if (e.by !== me || e.blocked || e.projectile) break;
        if (id === 'light' && f.move === 'light3') this.good();
        else if (id === 'heavy' && f.move === 'heavy2') this.good();
        else if (id === 'air' && this.parts.has('Launch') && (f.y > 0.25 || f.move === 'airLight' || f.move === 'airHeavy') && ++this.air >= 2) this.part('Two hits in the air');
        break;
      case 'dash': if (id === 'dash' && e.who === me) this.good(); break;
      case 'guardBreak': if (id === 'guard' && e.who !== me) this.good(); break;
      // A perfect block counts as a block too.
      case 'parry': if ((id === 'parry' || id === 'block') && state.fighters[1 - me].state === 'stagger') this.good(); break;
      case 'dodge': if (id === 'dodge' && e.who === me) this.good(); break;
      case 'special': if (e.by === me && ((id === 'sp1' && e.slot === 'special1') || (id === 'sp2' && e.slot === 'special2'))) this.good(); break;
      case 'crownArt': if (id === 'crown' && e.by === me) this.good(); break;
      case 'taunt': if (id === 'taunt' && e.who === me && e.done) this.good(); break;
      case 'propThrow': case 'propKick': if (id === 'prop' && e.who === me) this.good(); break;
      default: break;
    }
  }

  private part(p: string) {
    if (this.parts.has(p)) return;
    this.parts.add(p); this.show();
    if (this.steps[this.at].parts!.every((q) => this.parts.has(q))) this.good();
  }
  private good() {
    if (this.wait > 0) return;
    this.done.add(this.step); this.wait = 50; this.endDemo();
    this.root.classList.add('good');
    play(this.stamp, [{ transform: 'translateX(-100%)' }, { transform: 'none' }], 200); sweep(this.shine, 1, 480, 180);
    this.onStep(this.done.size === this.steps.length); this.show();
  }
  /** On to the next step that is not done yet; after the last one, the summary. */
  private next() {
    let k = this.at + 1;
    while (k < this.steps.length && this.done.has(this.steps[k].id)) k++;
    if (k < this.steps.length) this.goTo(k); else this.goTo(this.at, true);
  }
  private goTo(k: number, over = false) {
    this.wait = 0; this.parts.clear(); this.air = 0; this.clock = 0; this.hold = 0; this.swung = -1; this.onStepFor = 0; this.at = k; this.over = over;
    this.endDemo(); this.root.classList.remove('good'); this.showMe.classList.remove('primary');
    this.show();
  }
  private restart() { this.done.clear(); this.spent = 0; this.shows = 0; this.goTo(0); }

  // ---------------------------------------------------------------- the partner

  /** What the sparring partner presses this tick. */
  partner(state: DuelState): FighterInput {
    const me = state.fighters[1 - this.me], you = state.fighters[this.me], mode = this.over ? 'stand' : this.steps[this.at].partner;
    if (state.phase !== 'fight' || this.wait > 0) return NO_INPUT;
    if (mode === 'guard') return { ...NO_INPUT, block: true };
    if (mode !== 'swing') return NO_INPUT;
    const gap = you.x - me.x, far = Math.abs(gap), dir = (Math.sign(gap) || 1) as 1 | -1;
    // Step up to the player, count down in plain sight, then one slow heavy.
    if (far > 1.25 && this.clock < SWING - SOON) { this.clock = Math.min(this.clock, SWING - SOON - 30); return { ...NO_INPUT, x: dir }; }
    if (this.clock >= SWING) { this.clock = 0; this.hold = 3; this.swung = 0; this.startup = MOVES[moveKey(FIGHTERS[me.fighter] ?? FIGHTERS[0])]?.heavy.startup ?? 14; }
    if (this.hold > 0) { this.hold--; return { ...NO_INPUT, heavy: true }; }
    return NO_INPUT;
  }

  // ---------------------------------------------------------------- the panel

  frame() {
    const on = !this.over && this.steps[this.at].partner === 'swing' && this.wait === 0, t = this.swung >= 0 ? SWING + this.swung : this.clock, all = SWING + this.startup, v = on ? Math.round(Math.min(1, t / all) * 82) / 82 : -1;
    if (v !== this.cueV) { this.cueV = v; this.cue.style.display = on ? '' : 'none'; this.cueI.style.transform = `scaleX(${Math.max(0, v)})`; this.cue.classList.toggle('now', on && t >= all - NOW); }
  }

  private show() {
    const n = this.steps.length, s = this.steps[this.at], over = this.over, left = this.steps.filter((q) => !this.done.has(q.id));
    this.root.classList.toggle('over', over); this.root.classList.toggle('multi', !over && !!s.parts);
    this.count.textContent = `${over ? this.done.size : this.at + 1} / ${n}`;
    this.chapter.textContent = over ? 'Free practice' : `${s.chapter + 1}. ${CHAPTERS[s.chapter]}`;
    this.lamps.forEach((l, k) => { l.className = this.done.has(this.steps[k].id) ? 'ok' : !over && k === this.at ? 'at' : ''; });
    this.title.textContent = over ? (left.length ? 'End of the lesson' : 'Lesson complete') : s.title;
    this.how.replaceChildren(...(over ? [] : this.inputs(s.how)));
    const time = Math.round(this.spent / 60), names = left.map((q) => q.title).join(', ');
    this.tip.textContent = !over ? s.tip : `You did ${this.done.size} of ${n} in ${Math.floor(time / 60)} min ${time % 60} s${this.shows ? `, with ${this.shows} ${this.shows === 1 ? 'hint' : 'hints'}` : ''}.${left.length ? ` Still to do: ${left.length > 5 ? `${left.length} steps` : names}.` : ' You know everything you need.'}`;
    this.why.textContent = over ? 'In a real match, the last hit is yours to choose: when "Finish it" appears, walk up and strike. Keep sparring here as long as you like.' : s.why;
    this.partsEl.replaceChildren(...(over || !s.parts ? [] : s.parts.map((p) => h('span', { class: this.parts.has(p) ? 'ok' : '' }, p))));
    const kind = over ? (left.length ? 'left' : 'all') : 'step';
    if (this.row.dataset.kind !== kind) {
      this.row.dataset.kind = kind;
      this.row.replaceChildren(...(over
        ? [...(left.length ? [this.button('Do the rest', () => this.goTo(this.steps.findIndex((q) => !this.done.has(q.id))), 'primary')] : []), this.button('Start again', () => this.restart())]
        : [this.showMe, this.button('Skip', () => this.next())]), this.button('Lobby', () => this.onExit()));
    }
  }

  /** The same instruction, large, with each key pressed in turn. */
  private demonstrate() {
    this.endDemo();
    if (this.over || this.wait > 0) return;
    this.shows++; this.onStepFor = 0; this.showMe.classList.remove('primary');
    const s = this.steps[this.at], ins = h('div', { class: 'dl-ins' }, ...this.inputs(s.how));
    const el = this.demo = h('div', { class: 'dl-demo dl-tray' }, h('b', {}, s.tip), ins);
    this.parent.appendChild(el);
    play(el, [{ transform: 'translate(-50%, 24px)', opacity: 0 }, { transform: 'translate(-50%, 0)', opacity: 1 }], 200);
    // Keys joined by "+" go down together, the others one after the other; three times over.
    let beat = 0;
    if (!calm()) for (const c of ins.children) {
      if (c.classList.contains('kc')) for (let r = 0; r < 3; r++) c.firstElementChild!.animate([{ transform: 'none' }, { transform: 'translateY(6px) scale(.94)', offset: 0.3 }, { transform: 'none' }], { duration: 300, delay: 400 + beat * 330 + r * 1700, easing: 'ease-out' });
      if (c.textContent !== '+' && !(c.nextElementSibling?.textContent === '+')) beat += c.classList.contains('kc') ? 1 : 0;
    }
    this.demoTimer = setTimeout(() => this.endDemo(), 5600);
  }
  private endDemo() { if (this.demoTimer) clearTimeout(this.demoTimer); this.demoTimer = null; this.demo?.remove(); this.demo = null; }

  /** An input in words, with the player's own keys in place of the names. */
  private inputs(how: string): HTMLElement[] {
    const k = this.keys, one = how === 'Toward , Toward' ? 'dash' : how === 'Down , Down' ? 'dodge' : null;
    // Devices with a button for it (or for two at once) show that too.
    if (k?.touch) how = how.replace('Light + Heavy', 'Use');
    if (one && k?.keys[one]) how += ' or One';
    const side = (d: 1 | -1) => dirKey(d * this.facing > 0 ? 'right' : 'left', k);
    const cap = (el: HTMLElement, name: string) => h('span', { class: 'kc' }, el, h('small', {}, name));
    return how.split(' ').map((t) => {
      switch (t) {
        case 'Light': case 'Heavy': case 'Special': case 'Block': { const id = t.toLowerCase() as 'light'; return cap(key(id, k ? k.keys[id] : t), t); }
        case 'Use': return cap(key('', 'Use'), 'both');
        case 'One': return cap(key('', k!.keys[one!]!), one!);
        case 'Left': return cap(dirKey('left', k), 'left');
        case 'Right': return cap(dirKey('right', k), 'right');
        case 'Toward': return cap(side(1), 'towards');
        case 'Away': return cap(side(-1), 'away');
        case 'Jump': return cap(dirKey('up', k), 'jump');
        case 'Down': return cap(dirKey('down', k), 'down');
        default: return h('span', {}, t === ',' ? '›' : t);
      }
    });
  }

  /** Put the panel away. */
  dispose() { this.endDemo(); this.root.remove(); }
}
