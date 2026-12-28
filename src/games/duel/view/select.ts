/**
 * The fighter select's graphics: DOM over the canvas, in the platform's
 * broadcast look. A lower third per player, tags over the heroes' heads, the
 * controls, the countdown and the stage cards. It draws what `selectflow.ts`
 * tells it and reports what is tapped; it decides nothing.
 */
import './select.css';
import { h } from '../../../platform/ui/dom';
import { inkOn, portrait } from '../../../platform/ui/broadcast';
import { ROSTER as FIGHTERS, OUTFITS, STYLES } from '../config/fighters';
import { STAGE_LIST } from '../config/stages';
import { outfitColours } from './fighters';
import { championMark, MARK_CSS } from './hudmark';

const base = import.meta.env.BASE_URL;
/** Pictures of the stages (made with scripts/duel-pictures.mjs); a stage without one shows a plain card. */
export const stagePicture = (i: number) => `${base}hero/duel-stage-${i}.webp`;

export interface SeatView {
  /** Name on the strap, and the player's colour. */
  who: string;
  light: string;
  /** -1 = nobody chosen yet. */
  fighter: number;
  outfit: number;
  colour: string;
  locked: boolean;
  /** Small text beside the name: what we are waiting for. */
  status: string;
  /** This player has broken the crown with this hero (see ladder.ts). */
  champion?: boolean;
  /** Outfits that cannot be chosen yet, and how to earn them. */
  lock?: string;
  /** Keys for this seat, shown under its card (two on one keyboard). */
  keys?: string;
}

export interface SelectButtons { pick(i: number): void; move(d: number): void; outfit(d: number): void; confirm(): void; back(): void; tap(x: number, y: number): void; stage(i: number): void }

const CSS = `
.ds { position:absolute; inset:0; overflow:hidden; pointer-events:none; font-family:var(--font); color:#fff; --pad:clamp(12px, 2.4vw, 40px); }
.ds.off { visibility:hidden; }
.ds button { pointer-events:auto; }
.ds-hit { position:absolute; inset:0; pointer-events:auto; touch-action:none; cursor:pointer; }
.ds::before { content:''; position:absolute; inset:auto 0 0; height:46%; background:linear-gradient(0deg, rgba(3,5,8,.88), rgba(3,5,8,.5) 45%, transparent); }
.ds-head { position:absolute; left:var(--pad); top:max(16px, env(safe-area-inset-top)); display:flex; align-items:stretch; height:40px; font-family:var(--display); text-transform:uppercase; white-space:nowrap; box-shadow:0 8px 18px rgba(0,0,0,.55); }
.ds-head b { padding:0 16px 0 14px; font-size:25px; line-height:40px; font-weight:800; letter-spacing:.015em; color:var(--ink); background:linear-gradient(90deg, var(--game) 0 8px, transparent 8px), var(--brushed) 0 0 / 300px 180px, var(--metal-lit); padding-left:22px; box-shadow:inset 0 1px 0 #fff, inset 0 -2px 0 rgba(0,0,0,.25); }
.ds-head span { padding:0 14px; font-size:18px; line-height:40px; font-weight:600; letter-spacing:.05em; background:#0b0d11; }
.ds-clock { position:absolute; right:var(--pad); top:max(16px, env(safe-area-inset-top)); display:flex; align-items:stretch; height:52px; padding:5px; border-radius:5px; background:var(--brushed) 0 0 / 256px, var(--metal); box-shadow:var(--edge), 0 8px 18px rgba(0,0,0,.55); font-family:var(--display); }
.ds-clock b { min-width:66px; text-align:center; font-size:38px; line-height:42px; font-weight:700; font-variant-numeric:tabular-nums; color:var(--game-hi); border-radius:3px; background:linear-gradient(180deg, transparent 49%, #000 49% 51%, transparent 51%), linear-gradient(180deg, #1a1e24, #0c0e12); box-shadow:var(--sunk); }
.ds-clock.late b { color:#ff5a62; }
.ds-tag { position:absolute; left:0; top:0; will-change:transform; }
.ds-tag i { position:absolute; bottom:0; left:0; transform:translate(-50%, 0); display:block; font-style:normal; font-family:var(--display); font-size:17px; line-height:24px; font-weight:700; letter-spacing:.05em; text-transform:uppercase; white-space:nowrap; padding:0 10px; color:var(--li); background:var(--l); border-radius:2px; box-shadow:0 4px 10px rgba(0,0,0,.6), inset 0 1px 0 rgba(255,255,255,.45); }
.ds-tag i::after { content:''; position:absolute; left:50%; top:100%; width:2px; height:13px; margin-left:-1px; background:var(--l); }
.ds-tag.low i { bottom:27px; } .ds-tag.low i::after { height:40px; opacity:.6; }
.ds-tag.locked i::before { content:''; display:inline-block; width:9px; height:9px; margin-right:7px; border-radius:50%; background:#fff; box-shadow:0 0 7px 1px #fff; }

.ds-foot { position:absolute; left:var(--pad); right:var(--pad); bottom:max(clamp(12px, 3vh, 30px), env(safe-area-inset-bottom)); display:flex; align-items:flex-end; justify-content:space-between; gap:24px; }
.ds-seat { position:relative; flex:0 1 640px; min-width:0; display:flex; flex-direction:column; align-items:flex-start; }
.ds-seat.right { align-items:flex-end; }
.ds.duo .ds-seat { flex:1 1 0; max-width:560px; }
.ds-who { display:flex; align-items:stretch; max-width:100%; font-family:var(--display); text-transform:uppercase; font-size:18px; line-height:29px; letter-spacing:.055em; white-space:nowrap; }
.ds-who b { padding:0 13px; font-weight:800; color:var(--li); background:linear-gradient(180deg, rgba(255,255,255,.28), transparent 45%, rgba(0,0,0,.2)), var(--l); overflow:hidden; text-overflow:ellipsis; }
.ds-who span { display:flex; align-items:center; gap:8px; padding:0 13px; font-weight:600; background:#0b0d11; }
.ds-who span::before { content:''; width:9px; height:9px; border-radius:50%; background:#4a3414; box-shadow:inset 0 1px 1px #000; }
.ds-seat.locked .ds-who span::before { background:#54f29a; box-shadow:0 0 8px 1px #2fdc7c; }
.ds-name { position:relative; max-width:100%; overflow:hidden; display:flex; align-items:baseline; gap:16px; padding:3px 26px 6px 22px; color:var(--ink); background:linear-gradient(90deg, var(--fc) 0 10px, transparent 10px), var(--brushed) 0 0 / 300px 180px, var(--metal-lit); box-shadow:inset 0 1px 0 #fff, inset 0 -2px 0 rgba(0,0,0,.25), 0 10px 22px rgba(0,0,0,.5); }
.ds-seat.right .ds-name { flex-direction:row-reverse; padding:3px 22px 6px 26px; background:linear-gradient(270deg, var(--fc) 0 10px, transparent 10px), var(--brushed) 0 0 / 300px 180px, var(--metal-lit); }
.ds-name b { font-family:var(--display); font-weight:800; font-size:clamp(40px, min(6vw, 10.5vh), 88px); line-height:.9; letter-spacing:-.01em; text-transform:uppercase; white-space:nowrap; }
.ds-name span { font-family:var(--display); font-weight:700; font-size:clamp(18px, min(2vw, 3.4vh), 28px); letter-spacing:.03em; text-transform:uppercase; white-space:nowrap; color:#39424f; }
.ds.duo .ds-name b { font-size:clamp(34px, min(4.4vw, 9vh), 68px); } .ds.duo .ds-name span { font-size:clamp(16px, 1.5vw, 23px); }
.ds-facts { width:100%; margin:0; padding:8px 18px 9px 22px; display:grid; grid-template-columns:auto minmax(0, 1fr); gap:3px 14px; background:#0b0d11; box-shadow:0 14px 26px rgba(0,0,0,.45); }
.ds-facts dt { font-family:var(--display); font-size:16px; line-height:22px; font-weight:700; letter-spacing:.06em; text-transform:uppercase; color:var(--ft); white-space:nowrap; }
.ds-facts dd { margin:0; font-size:15.5px; line-height:22px; font-weight:500; color:#eef1f5; overflow:hidden; display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; }
.ds-facts dd b { font-weight:700; }
.ds.duo .ds-facts dd { font-size:14.5px; }
.ds-keys { margin-top:7px; font-size:14px; font-weight:600; color:#d3dae3; text-shadow:0 1px 3px #000; }
.ds-seat.unknown .ds-name { background:var(--dots), linear-gradient(180deg, #14181f, #0a0c10); color:#8c97a6; box-shadow:var(--sunk); padding-left:22px; }
.ds-seat.unknown .ds-facts { display:none; }
.ds-seat.flip .ds-name { animation:ds-slide .26s cubic-bezier(.2,.8,.2,1); }
.ds-seat.flip .ds-facts { animation:ds-in .3s .05s both; }
@keyframes ds-slide { from { transform:translateX(-34px); opacity:.1; } }
@keyframes ds-in { from { opacity:0; } }

.ds-ctl { flex:none; display:flex; flex-direction:column; align-items:stretch; gap:10px; width:292px; padding:12px; border-radius:6px; pointer-events:auto; background:var(--brushed) 0 0 / 256px, var(--metal); box-shadow:var(--edge), var(--cast); }
.ds.duo .ds-ctl { width:264px; padding:11px; } .ds.duo .ds-read { padding:0 8px; gap:8px; } .ds.duo .ds-read b { font-size:18px; }
.ds-step { display:grid; grid-template-columns:44px minmax(0,1fr) 44px; gap:7px; align-items:stretch; }
.ds-step button { width:44px; height:44px; min-height:0; padding:0; font-size:20px; }
.ds-read { display:flex; align-items:center; gap:10px; min-width:0; padding:0 11px; border-radius:4px; background:var(--dots), linear-gradient(180deg, #050608, #0d1015); box-shadow:var(--sunk); }
.ds-read > div { min-width:0; line-height:1.1; }
.ds-read small { display:block; font-size:12px; font-weight:600; color:#aab4c1; }
.ds-read b { display:block; font-family:var(--display); font-size:20px; font-weight:700; letter-spacing:.02em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.ds-chip { flex:none; width:22px; height:26px; border-radius:3px; background:linear-gradient(180deg, var(--c1) 0 55%, var(--c2) 55% 80%, var(--c3) 80%); box-shadow:0 0 0 1px #000, inset 0 1px 0 rgba(255,255,255,.4); }
.ds-ctl .go { width:100%; }
.ds-ctl.locked .go { filter:saturate(.35) brightness(.8); }
.ds-hint { margin:0; text-align:center; font-size:13px; line-height:1.35; font-weight:600; color:#d3dae3; text-shadow:0 -1px 0 #000; }
.ds-lock { margin:0; padding:4px 8px 5px; font-size:13px; line-height:1.25; font-weight:600; text-align:center; color:#d3dae3; background:rgba(9,12,28,.82); }
.ds-arrows { display:none; }

.ds-stages { position:absolute; inset:0; display:flex; flex-direction:column; justify-content:center; gap:clamp(12px, 2.4vh, 22px); padding:74px var(--pad) max(18px, env(safe-area-inset-bottom)); pointer-events:auto; }
.ds-row { display:grid; grid-template-columns:repeat(var(--n), minmax(0, 1fr)); gap:clamp(10px, 1.3vw, 20px); align-items:stretch; max-width:1560px; width:100%; margin:0 auto; }
.ds-row button { display:flex; flex-direction:column; align-items:stretch; justify-content:flex-start; gap:0; padding:7px; border-radius:6px; text-align:left; color:#fff; background:var(--brushed) 0 0 / 256px, linear-gradient(180deg, #5b6470, #2b3038 6%, #1b1f25 94%, #0d0f12); box-shadow:var(--edge), 0 20px 40px -14px #000; transition:transform .16s cubic-bezier(.2,.8,.2,1); }
.ds-row .pic { position:relative; height:clamp(130px, 33vh, 330px); overflow:hidden; background:radial-gradient(ellipse at 50% 90%, #3a4658, #0b0e14 70%); box-shadow:0 0 0 2px #000; }
.ds-row img { width:100%; height:100%; object-fit:cover; display:block; filter:brightness(.68) saturate(.8); transition:filter .16s; }
.ds-row b { padding:9px 6px 0; font-family:var(--display); font-size:clamp(22px, 2.1vw, 32px); line-height:1; font-weight:800; text-transform:uppercase; }
.ds-row p { margin:6px 6px 6px; font-size:15px; line-height:1.35; font-weight:500; color:#d3dae3; white-space:normal; }
.ds-row button.on { transform:translateY(-8px); box-shadow:0 0 0 3px var(--game), 0 0 34px -2px var(--game), 0 24px 44px -12px #000; }
.ds-row button.on img { filter:none; }
.ds-row button.gone { opacity:.25; }
.ds-stages .ds-hint { font-size:15px; }
.ds-stages .go { align-self:center; }
.ds.stagepick .ds-foot, .ds.stagepick .ds-tag { visibility:hidden; }
/* Two rows of cards. */
.ds-row.two { gap:clamp(8px, 1.6vh, 18px) clamp(10px, 1.3vw, 20px); max-width:1320px; } .ds-row.two .pic { height:clamp(84px, 20vh, 250px); } .ds-row.two button.on { transform:translateY(-3px); }
@media (max-height:700px) { .ds-row.two p { display:none; } .ds-row.two b { padding-bottom:4px; } }

@media (max-width:1180px) { .ds-facts dd { font-size:14.5px; line-height:20px; } .ds.duo .ds-facts dt, .ds.duo .ds-facts dd:not(.style) { display:none; } .ds.duo .ds-facts { grid-template-columns:minmax(0,1fr); } }
@media (max-height:560px) { .ds-facts { padding:5px 14px 6px 18px; } .ds-facts dt { font-size:14px; line-height:18px; } .ds-facts dd { font-size:13px; line-height:18px; -webkit-line-clamp:1; } .ds-ctl { padding:8px; gap:7px; width:236px; } .ds-ctl .go { min-height:46px; font-size:21px; } .ds-hint { display:none; } .ds-lock { font-size:11.5px; line-height:1.2; padding:3px 6px; } .ds-row .pic { height:34vh; } .ds-row p { font-size:13px; } .ds-row.two { --n:6 !important; } .ds-row.two .pic { height:30vh; } .ds-row.two b { font-size:17px; } }
@media (orientation:portrait) and (max-width:900px) {
  .ds-foot { flex-direction:column; align-items:stretch; gap:10px; }
  .ds-seat, .ds.duo .ds-seat { flex:none; max-width:none; }
  .ds-name b, .ds.duo .ds-name b { font-size:clamp(38px, 12vw, 76px); } .ds-name span { font-size:19px; }
  .ds-ctl, .ds.duo .ds-ctl { width:auto; }
  .ds.duo .ds-seat.rival { position:static; } .ds.duo .ds-seat.rival .ds-name { padding-top:0; padding-bottom:2px; } .ds.duo .ds-seat.rival .ds-name b { font-size:27px; } .ds.duo .ds-seat.rival .ds-facts, .ds.duo .ds-seat.rival .ds-name span { display:none; }
  .ds.duo .ds-seat.rival { order:-1; align-items:flex-end; }
  .ds-head { height:36px; } .ds-head b { font-size:21px; line-height:36px; } .ds-head span { display:none; }
  .ds.touch .ds-head, .ds.touch .ds-clock { top:max(62px, calc(env(safe-area-inset-top) + 50px)); }
  .ds-arrows { position:absolute; left:8px; right:8px; bottom:var(--mid, 55%); display:flex; justify-content:space-between; }
  .ds-arrows button { width:52px; height:64px; padding:0; font-size:26px; opacity:.9; }
  .ds-hint { display:none; } .ds-lock { grid-column:1 / -1; order:3; padding:3px 8px; font-size:12.5px; }
  .ds-facts dd { -webkit-line-clamp:3; }
  .ds-stages { justify-content:flex-end; padding-top:120px; }
  .ds-row, .ds-row.two { grid-template-columns:minmax(0,1fr); gap:9px; } .ds-row.two { gap:7px; } .ds-row.two .pic { min-height:0; height:clamp(66px, 10vh, 120px); } .ds-row.two p { align-self:start; display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; padding:0; }
  .ds-row button { display:grid; grid-template-columns:40% minmax(0,1fr); padding:5px; }
  .ds-row .pic { height:100%; min-height:92px; grid-row:1 / 3; } .ds-row b { padding:6px 10px 0; } .ds-row p { margin:4px 10px 6px; font-size:14px; line-height:1.3; }
  .ds-row button.on { transform:none; }
}
.motion-reduced .ds *, .motion-reduced .ds { animation:none !important; transition:none !important; }
`;

interface SeatEls { el: HTMLElement; who: HTMLElement; status: HTMLElement; name: HTMLElement; title: HTMLElement; facts: HTMLElement; keys: HTMLElement; tag: HTMLElement; tagText: HTMLElement; key: string; fighter: number }

/** Dark letters or white, for any colour a player may have. */
const ink = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? inkOn(c) : '#0b0d11');

export class SelectScreen {
  readonly root: HTMLElement;
  private roster = h('div', { class: 'ds-roster', role: 'group', 'aria-label': 'Fighters' });
  private seats: SeatEls[] = [];
  private clock = h('div', { class: 'ds-clock hidden' }); private clockN = h('b');
  private head = h('b'); private sub = h('span');
  private chip = h('i', { class: 'ds-chip' }); private outfitName = h('b'); private hint = h('p', { class: 'ds-hint' }); private lock = h('p', { class: 'ds-lock hidden' });
  private go: HTMLButtonElement; private ctl: HTMLElement; private foot: HTMLElement; private arrows: HTMLElement;
  private stages: HTMLElement | null = null; private cards: HTMLElement[] = [];
  private shown: Record<string, string> = {};
  /** The graphics moved: the camera should ask again how much of the picture is free. */
  onLayout: () => void = () => {};

  constructor(parent: HTMLElement, private on: SelectButtons, touch: boolean) {
    const press = (f: () => void) => (e: MouseEvent) => { (e.currentTarget as HTMLElement).blur(); f(); };
    const btn = (label: string, aria: string, f: () => void, cls = '') => h('button', { type: 'button', class: cls, 'aria-label': aria, tabIndex: -1, onclick: press(f) }, label);
    const hit = h('div', { class: 'ds-hit' });
    let sx = 0, sy = 0, down = false;
    hit.addEventListener('pointerdown', (e) => { down = true; sx = e.clientX; sy = e.clientY; });
    hit.addEventListener('pointercancel', () => { down = false; });
    hit.addEventListener('pointerup', (e) => {
      if (!down) return;
      down = false;
      const dx = e.clientX - sx;
      if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(e.clientY - sy)) this.on.move(dx < 0 ? 1 : -1); // a swipe drags the line along
      else this.on.tap(e.clientX, e.clientY);
    });
    this.go = btn('Confirm', 'Confirm', () => this.on.confirm(), 'big primary go');
    this.ctl = h('div', { class: 'ds-ctl' },
      h('div', { class: 'ds-step' }, btn('‹', 'Previous outfit', () => this.on.outfit(-1)), h('div', { class: 'ds-read' }, this.chip, h('div', {}, h('small', {}, 'Outfit'), this.outfitName)), btn('›', 'Next outfit', () => this.on.outfit(1))),
      this.lock, this.go, this.hint);
    this.clock.append(this.clockN);
    this.arrows = h('div', { class: 'ds-arrows' }, btn('‹', 'Previous fighter', () => this.on.move(-1)), btn('›', 'Next fighter', () => this.on.move(1)));
    for (let i = 0; i < 2; i++) this.seats.push(this.seat(i));
    FIGHTERS.forEach((fighter, i) => {
      const button = btn('', fighter.name, () => this.on.pick(i));
      button.title = fighter.name;
      button.append(h('span', {}, portrait('duel', i)), h('b', {}, fighter.name));
      this.roster.append(button);
    });
    this.foot = h('div', { class: 'ds-foot' }, this.seats[0].el, this.ctl, this.seats[1].el);
    this.root = h('div', { class: `ds off${touch ? ' touch' : ''}` }, h('style', {}, CSS + MARK_CSS), hit, h('div', { class: 'ds-head' }, this.head, this.sub), this.clock, this.seats[0].tag, this.seats[1].tag, this.roster, this.foot, this.arrows);
    parent.appendChild(this.root);
    addEventListener('resize', this.resized);
  }

  private resized = () => this.onLayout();

  private seat(i: number): SeatEls {
    const who = h('b'), status = h('span'), name = h('b'), title = h('span'), facts = h('dl', { class: 'ds-facts' }), keys = h('div', { class: 'ds-keys' }), tagText = h('i');
    const el = h('div', { class: `ds-seat${i ? ' right' : ''}` }, h('div', { class: 'ds-who' }, who, status), h('div', { class: 'ds-name' }, name, title), facts, keys);
    return { el, who, status, name, title, facts, keys, tag: h('div', { class: 'ds-tag hidden' }, tagText), tagText, key: '?', fighter: -9 };
  }

  private put(key: string, v: string, f: (v: string) => void) { if (this.shown[key] !== v) { this.shown[key] = v; f(v); } }

  show(on: boolean) { this.root.classList.toggle('off', !on); if (on) this.onLayout(); }

  title(text: string, sub: string) { this.put('head', text, (v) => { this.head.textContent = v; }); this.put('sub', sub, (v) => { this.sub.textContent = v; this.sub.classList.toggle('hidden', !v); }); }

  /** Whole seconds left, or null for no countdown. */
  time(s: number | null) {
    this.put('time', s === null ? '' : String(s), (v) => { this.clockN.textContent = v; this.clock.classList.toggle('hidden', !v); this.clock.classList.toggle('late', s !== null && s <= 5); });
  }

  /** Show both seats; `null` = that side of the screen stays empty. `mine` is the seat the controls belong to. */
  draw(views: [SeatView | null, SeatView | null], mine: number, controls: boolean, hint: string) {
    const duo = !!views[0] && !!views[1];
    let moved = false;
    this.put('duo', String(duo), () => { this.root.classList.toggle('duo', duo); moved = true; });
    views.forEach((v, i) => {
      const s = this.seats[i], key = v ? JSON.stringify(v) + mine : '';
      if (key === s.key) return;
      s.key = key;
      s.el.classList.toggle('hidden', !v);
      moved = true;
      if (!v) { s.tag.classList.add('hidden'); s.fighter = -9; return; }
      const f = FIGHTERS[v.fighter];
      s.el.classList.toggle('locked', v.locked); s.el.classList.toggle('unknown', !f); s.el.classList.toggle('rival', i !== mine);
      s.tag.classList.toggle('locked', v.locked); s.tag.classList.toggle('hidden', !f);
      for (const e of [s.el, s.tag]) { e.style.setProperty('--l', v.light); e.style.setProperty('--li', ink(v.light)); }
      s.who.textContent = s.tagText.textContent = v.who; s.status.textContent = v.status; s.keys.textContent = v.keys ?? ''; s.keys.classList.toggle('hidden', !v.keys);
      if (s.fighter !== v.fighter) {
        s.fighter = v.fighter;
        s.name.textContent = f?.name ?? 'To be revealed'; s.title.textContent = f?.title ?? '';
        if (f && v.champion) s.name.append(championMark());
        if (f) {
          s.el.style.setProperty('--fc', f.palette.accent); s.el.style.setProperty('--ft', `color-mix(in srgb, ${f.palette.glow} 80%, #fff)`);
          s.facts.replaceChildren(h('dt', {}, 'Known for'), h('dd', {}, f.blurb), h('dt', {}, 'Style'), h('dd', { class: 'style' }, h('b', {}, `${STYLES[f.id].name}. `), STYLES[f.id].blurb), h('dt', {}, 'Crown Art'), h('dd', {}, h('b', {}, `${f.crownArt.name}. `), f.crownArt.blurb));
          // Start the slide again (two names of the same class would not).
          s.el.classList.remove('flip'); void s.el.offsetWidth; s.el.classList.add('flip');
        }
      }
    });
    const v = views[mine], f = v && FIGHTERS[v.fighter];
    this.put('ctl', String(controls), () => { this.ctl.classList.toggle('hidden', !controls); this.arrows.classList.toggle('hidden', !controls); moved = true; });
    if (moved) {
      this.roster.classList.toggle('hidden', !controls);
      Array.from(this.roster.children).forEach((card, i) => {
        card.setAttribute('aria-pressed', String(i === v?.fighter));
        card.classList.toggle('opponent', i === views[1 - mine]?.fighter);
        (card as HTMLButtonElement).disabled = !!v?.locked;
      });
    }
    if (controls && v && f) {
      this.put('outfit', `${v.fighter}|${v.outfit}|${v.colour}`, () => {
        const c = outfitColours(f, v.outfit, v.colour, false);
        this.outfitName.textContent = OUTFITS[v.outfit]?.name ?? '';
        this.chip.setAttribute('style', `--c1:#${c.cloth.getHexString()};--c2:#${c.cloth2.getHexString()};--c3:#${c.trim.getHexString()}`);
      });
      this.put('lock', v.locked ? '' : v.lock ?? '', (x) => { this.lock.textContent = x; this.lock.classList.toggle('hidden', !x); });
      this.put('go', String(v.locked), () => { this.ctl.classList.toggle('locked', v.locked); this.go.textContent = v.locked ? 'Change' : 'Confirm'; });
      this.put('hint', hint, (x) => { this.hint.textContent = x; });
    }
    if (moved) this.onLayout();
  }

  /** Follow the heroes' heads (screen pixels). */
  tags(at: ({ x: number; y: number } | null)[]) {
    const both = !!at[0] && !!at[1] && Math.abs(at[0].x - at[1].x) < 90;
    at.forEach((p, i) => {
      if (!p) return;
      const x = Math.round(Math.max(50, Math.min(innerWidth - 50, p.x))), y = Math.round(Math.max(90, p.y));
      // A hero outside the picture has no tag: at its edge it would point at somebody else.
      this.put(`out${i}`, p.x < -40 || p.x > innerWidth + 40 ? 'hidden' : '', (v) => { this.seats[i].tag.style.visibility = v; });
      this.put(`tag${i}`, `translate(${x}px, ${y}px)`, (v) => { this.seats[i].tag.style.transform = v; });
    });
    this.put('low', String(both), () => this.seats[1].tag.classList.toggle('low', both));
  }

  /** Share of the picture that the graphics cover, from the bottom. */
  covered() {
    const r = this.foot.getBoundingClientRect(), H = Math.max(1, innerHeight);
    const share = this.root.classList.contains('stagepick') ? 0.3 : Math.max(0.12, Math.min(0.62, (1 - r.top / H) * 0.84));
    this.root.style.setProperty('--mid', `${Math.round((share + (1 - share) * 0.36) * 100)}%`);
    return share;
  }

  /** The stage cards; null puts them away. `chooser` = this player decides. */
  pickStage(index: number | null, chooser: boolean, hint: string) {
    this.root.classList.toggle('stagepick', index !== null);
    if (index === null) { this.stages?.remove(); this.stages = null; this.cards = []; this.shown.stage = ''; return; }
    if (!this.stages) {
      this.cards = STAGE_LIST.map((s, i) => {
        const img = h('img', { src: stagePicture(i), alt: '', draggable: false, decoding: 'async', onerror: () => img.remove() });
        return h('button', { type: 'button', tabIndex: -1, onclick: (e: MouseEvent) => { (e.currentTarget as HTMLElement).blur(); this.on.stage(i); } }, h('div', { class: 'pic' }, img), h('b', {}, s.name), h('p', {}, s.blurb));
      });
      // More than five: two rows.
      const n = STAGE_LIST.length, cols = n > 5 ? Math.ceil(n / 2) : n;
      this.stages = h('div', { class: 'ds-stages' }, h('div', { class: `ds-row${cols < n ? ' two' : ''}`, style: `--n:${cols}` }, ...this.cards), h('p', { class: 'ds-hint' }, hint));
      if (chooser) this.stages.append(h('button', { type: 'button', class: 'big primary go', tabIndex: -1, onclick: () => this.on.confirm() }, 'Fight here'));
      this.root.append(this.stages);
      this.onLayout();
    }
    this.put('stage', String(index), () => this.cards.forEach((c, i) => c.classList.toggle('on', i === index)));
  }

  /** The chosen card stays, the others go dark. */
  stageChosen(index: number) { this.cards.forEach((c, i) => c.classList.toggle('gone', i !== index)); }

  dispose() { removeEventListener('resize', this.resized); this.root.remove(); }
}
