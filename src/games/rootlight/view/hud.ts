/** Everything written on the screen while playing: speech, prompts, hints, room title, touch buttons. */
import type { Line } from '../sim/defs';

export const HERO_NAME = ['Burr', 'Filo'] as const;
export const HERO_COLOR = ['#a5e86a', '#ffc35a'] as const;
export const ICONS = [
  '<svg viewBox="0 0 36 36"><g stroke="#2b1a33" stroke-width="1.800" stroke-linejoin="round" stroke-linecap="round"><path d="M17.500 9C12 8.500 8.500 5.500 8 1.500c5.500 0 9.500 2.500 9.800 6C18.500 4 22 .8 27.500 1c-.3 4.500-3.800 7.800-9 8z" fill="#8fc24f"/><path d="M18 7.500C9 7 4 13 4.500 20l-2.500 4 4 .5-1.500 4.500 5-1 1 4 3.500-2.500h9l3 2.500 1.500-4 5 1-2-4.500 4-.5-2.500-4C33 13 27 7.500 18 7.500z" fill="#a84c2c"/><path d="M9 20c0-4.500 3.500-7 9.300-7S27 15.500 27 20c0 6-4 9.500-9 9.500S9 26 9 20z" fill="#ecb98f"/><path d="M8.500 19.500C9 13.500 13 11 18.500 11.500c5 .2 8.500 3 9 8-2-.8-3.200-2.300-4-4-1 2-2.700 3-5 3.300l.8-2.800c-2.300 2.600-6 3.800-10.800 3.500z" fill="#c25a33"/></g><g fill="#2b1a33"><ellipse cx="14.300" cy="22.200" rx="1.500" ry="2.100"/><ellipse cx="22.300" cy="22.200" rx="1.500" ry="2.100"/></g><path d="M16.300 26.300q2 1.200 4 0" stroke="#2b1a33" stroke-width="1.300" fill="none" stroke-linecap="round"/><g fill="#c9784a"><circle cx="11.700" cy="24.700" r=".7"/><circle cx="13.500" cy="25.700" r=".7"/><circle cx="24.700" cy="24.700" r=".7"/><circle cx="23" cy="25.700" r=".7"/></g></svg>',
  '<svg viewBox="0 0 36 36"><g stroke="#2b1a33" stroke-width="1.800" stroke-linejoin="round" stroke-linecap="round"><path d="M6 31c4-3 20-3.500 25-.5l1 4.500H5z" fill="#d8502f"/><path d="M8 24 3.500 24.500 6 20 1.500 17.500 6 15 3.500 9.500 9.500 10 9.500 4l5 3.500L18 1.500l3.500 5.500L27 3.500 27.500 9.500 33 9l-2.500 5.500 4 3-4 2.500 2 4.500H28z" fill="#f4ead0"/><path d="M9 19.500c0-4.500 3.500-7.500 9-7.500s9 3 9 7.500c0 6.500-4 10.500-9 10.500s-9-4-9-10.500z" fill="#f3c9a2"/><path d="M8.300 17.500c5-3 14.500-3 19.400 0l.3-4c-5-3-15-3-20 0z" fill="#6b4a3a"/><circle cx="18" cy="13" r="4" fill="#d19a45"/></g><circle cx="18" cy="13" r="2.300" fill="#ffd45a"/><circle cx="17.300" cy="12.300" r=".9" fill="#fffbe4"/><g fill="#2b1a33"><ellipse cx="14.300" cy="22" rx="1.500" ry="2.100"/><ellipse cx="22" cy="22" rx="1.500" ry="2.100"/></g><path d="M15.800 26.300q2.500 1.500 4.700-.5" stroke="#2b1a33" stroke-width="1.300" fill="none" stroke-linecap="round"/></svg>',
];
/** A heart made of two leaves; a heart that is a flame. */
const LEAF_HEART = '<path d="M12 20.500C5 16 1.500 11.500 2.500 6.500 7.500 1.500 11 4.500 12 8c1-3.500 4.500-6.500 9.500-1.500C22.500 11.500 19 16 12 20.500z"/><path class="v" d="M12 18V9M12 14.500 7 9.500M12 14.500l5-5"/>';
const FLAME_HEART = '<path d="M12 20.500C5 16.500 2 12 3 7.500 4.500 4 7.500 5 8.500 6.500 9 4 10.500 2 12.500 1.200 12.300 4 14 5 15 7c1.500-2.500 5-2.500 6 .8C22 12.500 18.500 17 12 20.500z"/><path class="v" d="M12 17.500c-3-2-3.500-4.500-1-7.500 1 1.500 2.500 2 2.500 4 0 1.500-.7 2.700-1.500 3.500z"/>';
export const SEED_ICON = '<svg viewBox="0 0 24 24"><path d="M12 9C9 8 6 5 6 2c3 0 6 2 6 6 0-4 3-6 6-6 0 3-3 6-6 7z" fill="#fff2c0"/><ellipse cx="12" cy="15.500" rx="5" ry="6.500" fill="#ffd45a"/></svg>';

const CSS = `
.rl { position:absolute; inset:0; pointer-events:none; color:#f4ecd8; font-family:var(--font,system-ui); --serif:'Palatino Linotype','Book Antiqua',Palatino,Georgia,serif; overflow:hidden; }
.rl kbd { display:inline-block; min-width:1.5em; padding:.06em .42em .1em; border-radius:.36em; background:#f4ecd8; color:#1b2226; font:700 .86em/1.4 var(--font,system-ui); text-align:center; box-shadow:0 2px 0 #a99c7c; }
.rl svg { display:block; }
.rl-top { position:absolute; left:max(18px,env(safe-area-inset-left)); top:max(14px,env(safe-area-inset-top)); display:flex; align-items:center; gap:14px; text-shadow:0 1px 6px #000a; }
.rl-lv { font:600 19px/1.1 var(--serif); } .rl-lv small { display:block; font:600 11.500px/1.500 var(--font,system-ui); opacity:.72; letter-spacing:.02em; }
.rl-pips { display:flex; gap:6px; } .rl-pips i { width:22px; height:5px; border-radius:3px; background:#fff3; transition:background .4s; } .rl-pips i.on { background:#ffd98a; box-shadow:0 0 8px #ffb84a; } .rl-pips i.past { background:#a5e86a; }
.rl-seeds { display:flex; gap:2px; } .rl-seeds span { width:22px; height:22px; opacity:.22; filter:grayscale(1); transition:all .4s; } .rl-seeds span.on { opacity:1; filter:drop-shadow(0 0 5px #ffc24a); }
.rl-btns { position:absolute; right:max(16px,env(safe-area-inset-right)); top:max(12px,env(safe-area-inset-top)); display:flex; gap:8px; pointer-events:auto; }
.rl-btns button { all:unset; cursor:pointer; padding:8px 13px; border-radius:9px; background:#0c1518a6; color:#f4ecd8; font-size:13.500px; font-weight:600; box-shadow:inset 0 0 0 1px #f4ecd826; } .rl-btns button:hover { background:#1d2c2fd9; } .rl-btns button:focus-visible { box-shadow:0 0 0 2px #ffd98a; }
.rl-life { position:absolute; left:max(18px,env(safe-area-inset-left)); top:max(66px,calc(env(safe-area-inset-top) + 52px)); display:grid; gap:5px; opacity:0; transition:opacity .35s; } .rl-life.on { opacity:1; }
.rl-life > div { display:flex; align-items:center; gap:3px; } .rl-life > div > svg { width:22px; height:20px; fill:#2b172255; stroke:#2b1722; stroke-width:2; stroke-linejoin:round; paint-order:stroke; transition:fill .2s, transform .2s; } .rl-life > div > svg:first-child { width:30px; height:30px; margin-right:4px; stroke:none; }
.rl-life > div:nth-child(1) > svg.on { fill:#a9cf62; } .rl-life > div:nth-child(2) > svg.on { fill:#ffb545; } .rl-life svg .v { fill:none; stroke-width:1.300; opacity:.55; } .rl-life > div:nth-child(2) > svg.on .v { fill:#fff0b4; stroke:none; opacity:1; } .rl-life .low svg.on { animation:rl-beat .7s infinite; }
.rl-life .rl-bond { width:112px; height:11px; margin:2px 0 0 1px; border-radius:7px 9px 6px 10px; background:#2b172299; box-shadow:0 0 0 2.500px #2b1722; overflow:hidden; } .rl-bond i { height:100%; background:linear-gradient(90deg,#a9cf62,#ffb545); transition:width .25s; } .rl-bond.full { animation:rl-beat 1s infinite; box-shadow:0 0 0 2.500px #2b1722, 0 0 14px 4px #ffcf6a; } .rl-life p { margin:3px 0 0; font-size:14px; font-weight:700; text-shadow:0 1px 4px #2b1722, 0 0 2px #2b1722; } .rl-life p kbd { margin-right:7px; }
.rl-life.ouch { animation:rl-ouch .35s; } @keyframes rl-beat { 50% { transform:scale(1.09); } } @keyframes rl-ouch { 20% { transform:translateX(-9px) rotate(-3deg); } 50% { transform:translateX(7px) rotate(2deg); } 80% { transform:translateX(-3px); } }
.rl-hint { position:absolute; left:50%; top:max(62px,9%); transform:translate(-50%,-10px); max-width:min(620px,86vw); padding:11px 18px; border-radius:12px; background:#f4ecd8; color:#1f2a2a; font-size:16px; line-height:1.400; font-weight:550; text-align:center; text-wrap:balance; box-shadow:0 8px 30px #0008; opacity:0; transition:opacity .3s, transform .3s; }
.rl-hint.on { opacity:1; transform:translate(-50%,0); }
.rl-title { position:absolute; left:0; right:0; top:32%; text-align:center; opacity:0; transition:opacity .8s; text-shadow:0 2px 24px #000c, 0 0 2px #0008; } .rl-title.on { opacity:1; }
.rl-title b { display:block; font:400 clamp(38px,6.500vw,78px)/1.050 var(--serif); } .rl-title span { font:italic 400 clamp(16px,2vw,22px)/1.500 var(--serif); opacity:.85; }
.rl-say { position:absolute; left:0; top:0; width:max-content; max-width:min(330px,70vw); padding:10px 15px 11px; border-radius:16px; background:#fdf6e4; color:#1d2624; font-size:16.500px; line-height:1.350; font-weight:550; opacity:0; transition:opacity .14s; will-change:transform; box-shadow:0 6px 24px #0007; }
.rl-say.on { opacity:1; } .rl-say::after { content:''; position:absolute; left:var(--tail,50%); bottom:-9px; margin-left:-9px; border:9px solid transparent; border-top-color:#fdf6e4; border-bottom:0; }
.rl-say.filo { background:#fff0cc; } .rl-say.filo::after { border-top-color:#fff0cc; } .rl-say.burr { background:#eefbdc; } .rl-say.burr::after { border-top-color:#eefbdc; }
.rl-say.echo { background:#120a14d9; color:#f0c9d2; font:italic 400 19px/1.400 var(--serif); text-align:center; } .rl-say.echo::after { display:none; }
.rl-say i { font-style:normal; opacity:0; } .rl-say.echo i { font-style:italic; }
.rl-key { position:absolute; left:0; top:0; display:flex; align-items:center; gap:7px; padding:5px 11px 5px 6px; border-radius:10px; background:#0c1518c9; font-size:14.500px; font-weight:650; white-space:nowrap; opacity:0; transition:opacity .12s; box-shadow:inset 0 0 0 1.500px var(--c); } .rl-key.on { opacity:1; } .rl-key.no { opacity:.8; color:#d9cfe6; box-shadow:inset 0 0 0 1.500px #9b8fae; } .rl-key.no kbd { display:none; } .rl-key.no { padding-left:11px; }
.rl-mate { position:absolute; left:0; top:0; width:44px; height:44px; margin:-22px; border-radius:50%; background:#0c1518d0; box-shadow:0 0 0 2.500px var(--c); display:none; } .rl-mate svg { width:30px; margin:7px; } .rl-mate::after { content:''; position:absolute; inset:-13px; transform:rotate(var(--a)); background:linear-gradient(var(--c),var(--c)) 100% 50%/0 0; clip-path:polygon(100% 50%, calc(100% - 11px) calc(50% - 8px), calc(100% - 11px) calc(50% + 8px)); background:var(--c); }
.rl-dread { position:absolute; inset:0; opacity:0; background:radial-gradient(circle at 50% 50%, transparent 22%, #1a0008cc 62%, #000 100%); }
.rl-fade { position:absolute; inset:0; background:#050809; opacity:0; transition:opacity .35s; } .rl-fade.on { opacity:1; }
.rl-wait { position:absolute; left:50%; top:46%; transform:translate(-50%,-50%); padding:14px 24px; border-radius:14px; background:#0c1518e6; font-size:17px; font-weight:600; opacity:0; transition:opacity .25s; } .rl-wait.on { opacity:1; }
.rl-hold { position:absolute; left:50%; bottom:17%; width:220px; margin-left:-110px; text-align:center; font-size:14.500px; font-weight:600; opacity:0; transition:opacity .15s; text-shadow:0 1px 5px #000; } .rl-hold.on { opacity:1; } .rl-hold i { display:block; height:6px; margin-top:6px; border-radius:3px; background:linear-gradient(#ffd98a,#ffd98a) 0/var(--p,0%) 100% no-repeat #fff3; }
.rl-keys { position:absolute; left:max(18px,env(safe-area-inset-left)); bottom:max(16px,env(safe-area-inset-bottom)); display:grid; gap:7px; font-size:14.500px; font-weight:600; text-shadow:0 1px 5px #000; opacity:0; transition:opacity .6s; } .rl-keys.on { opacity:1; } .rl-keys div { display:flex; align-items:center; gap:14px; flex-wrap:wrap; } .rl-keys svg { width:26px; } .rl-keys span { display:flex; align-items:center; gap:6px; }
.rl-touch { position:absolute; inset:0; pointer-events:none; user-select:none; -webkit-user-select:none; }
.rl-zone { position:absolute; left:0; bottom:0; width:46%; height:72%; pointer-events:auto; touch-action:none; }
.rl-ring { position:absolute; left:92px; top:calc(100% - 92px); width:124px; height:124px; margin:-62px; border-radius:50%; background:#0c151855; box-shadow:inset 0 0 0 2px #f4ecd84d; } .rl-ring.on { background:#0c151888; } .rl-knob { position:absolute; left:36px; top:36px; width:52px; height:52px; border-radius:50%; background:#f4ecd8c0; }
.rl-pads { position:absolute; right:max(14px,env(safe-area-inset-right)); bottom:max(14px,env(safe-area-inset-bottom)); width:250px; height:216px; }
.rl-pad { all:unset; box-sizing:border-box; position:absolute; display:grid; place-items:center; border-radius:50%; pointer-events:auto; touch-action:none; background:#0c151890; color:#f4ecd8; font-size:14px; font-weight:700; box-shadow:inset 0 0 0 2px #f4ecd859; -webkit-tap-highlight-color:transparent; user-select:none; -webkit-user-select:none; } .rl-pad.on { background:#f4ecd8c0; color:#14201f; }
.rl-pad.jump { right:0; bottom:0; width:96px; height:96px; font-size:16px; } .rl-pad.attack { right:104px; bottom:4px; width:84px; height:84px; box-shadow:inset 0 0 0 2.500px #e2445c; } .rl-pad.skill { right:92px; bottom:98px; width:74px; height:74px; } .rl-pad.power { right:6px; bottom:106px; width:78px; height:78px; box-shadow:inset 0 0 0 2.500px #ffd98a; } .rl-pad.swap,.rl-pad.call { right:176px; bottom:92px; width:60px; height:60px; font-size:12.500px; } .rl-pad.reset { right:200px; bottom:24px; width:46px; height:46px; font-size:20px; opacity:.8; }
.rl-touch[data-hero='0'] .skill { box-shadow:inset 0 0 0 2.500px #a5e86a; } .rl-touch[data-hero='1'] .skill { box-shadow:inset 0 0 0 2.500px #ffc35a; }
@media (max-width:760px), (max-height:480px) { .rl-say { font-size:14px; max-width:230px; padding:7px 11px 8px; } .rl-hint { font-size:13.500px; padding:8px 13px; top:52px; } .rl-lv { font-size:16px; } .rl-lv small { display:none; } .rl-key { font-size:12.500px; } .rl-keys { display:none; } .rl-btns button { padding:7px 10px; font-size:12.500px; } }
`;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface Spot { x: number; y: number }
export interface Prompt { at: Spot; key: string; text: string; ok: boolean; hero: number }

export class Hud {
  readonly root = el('div', 'rl');
  private lv = el('div', 'rl-lv'); private pips = el('div', 'rl-pips'); private seeds = el('div', 'rl-seeds');
  private hintEl = el('div', 'rl-hint'); private titleEl = el('div', 'rl-title'); private sayEl = el('div', 'rl-say');
  private keyEls = [el('div', 'rl-key'), el('div', 'rl-key')]; private mate = el('div', 'rl-mate'); private dreadEl = el('div', 'rl-dread'); private fadeEl = el('div', 'rl-fade');
  private waitEl = el('div', 'rl-wait'); private holdEl = el('div', 'rl-hold', 'Starting this room again<i></i>'); private keysEl = el('div', 'rl-keys'); private lifeEl = el('div', 'rl-life');
  readonly buttons = el('div', 'rl-btns');
  private queue: Line[] = []; private line: Line | null = null; private shown = 0; private lineT = 0;
  private hintT = 0; private titleT = 0; private keysT = 0; private lastKey = ['', '']; private lastDread = -1; private size = { w: 200, h: 50 };
  /** Called for every few letters spoken. */
  onVoice: ((who: Line['who']) => void) | null = null;

  constructor(parent: HTMLElement) {
    const style = el('style'); style.textContent = CSS;
    const top = el('div', 'rl-top'), mid = el('div');
    mid.append(this.pips, this.seeds); mid.style.cssText = 'display:grid;gap:5px;justify-items:start';
    top.append(this.lv, mid);
    this.root.append(style, this.dreadEl, ...this.keyEls, this.mate, this.sayEl, this.titleEl, this.keysEl, top, this.lifeEl, this.hintEl, this.holdEl, this.waitEl, this.buttons, this.fadeEl);
    parent.appendChild(this.root);
  }

  level(id: string, name: string, rooms: number, seeds: number) {
    this.lv.innerHTML = `${esc(name)}<small>Level ${id.replace('-', '.')}</small>`;
    this.pips.innerHTML = '<i></i>'.repeat(rooms); this.seeds.innerHTML = `<span>${SEED_ICON}</span>`.repeat(seeds);
    this.queue.length = 0; this.line = null; this.sayEl.classList.remove('on');
  }
  progress(room: number, seeds: number) {
    [...this.pips.children].forEach((e, i) => { e.className = i < room ? 'past' : i === room ? 'on' : ''; });
    [...this.seeds.children].forEach((e, i) => e.classList.toggle('on', !!(seeds & (1 << i))));
  }
  title(big: string, small: string) { this.titleEl.innerHTML = `<b>${esc(big)}</b><span>${esc(small)}</span>`; this.titleEl.classList.add('on'); this.titleT = 3.2; }
  hint(text: string, sec = 9) { this.hintEl.textContent = text; this.hintEl.classList.add('on'); this.hintT = sec; }
  hideHint() { this.hintT = 0; this.hintEl.classList.remove('on'); }
  keys(rows: { hero: number; items: [string, string][] }[], sec: number) {
    this.keysEl.innerHTML = rows.map((r) => `<div>${ICONS[r.hero]}${r.items.map(([k, t]) => `<span><kbd>${esc(k)}</kbd>${esc(t)}</span>`).join('')}</div>`).join('');
    this.keysEl.classList.add('on'); this.keysT = sec;
  }

  say(lines: Line[]) { this.queue.push(...lines); if (this.queue.length > 8) this.queue.splice(0, this.queue.length - 8); }
  hush() { this.queue.length = 0; if (this.line) this.lineT = Math.min(this.lineT, 0.1); }
  /** Who is talking right now (0, 1) or -1. */
  get speaker() { return this.line && this.shown < this.line.text.length ? (this.line.who === 'burr' ? 0 : this.line.who === 'filo' ? 1 : -1) : -1; }
  get talking() { return !!this.line || this.queue.length > 0; }

  update(dt: number, heads: [Spot, Spot]) {
    if (this.hintT > 0 && (this.hintT -= dt) <= 0) this.hintEl.classList.remove('on');
    if (this.titleT > 0 && (this.titleT -= dt) <= 0) this.titleEl.classList.remove('on');
    if (this.keysT > 0 && (this.keysT -= dt) <= 0) this.keysEl.classList.remove('on');
    if (!this.line && this.queue.length && this.titleT < 1.4) {
      const l = (this.line = this.queue.shift()!);
      this.shown = 0; this.lineT = 1.5 + l.text.length * 0.045;
      this.sayEl.className = `rl-say ${l.who}`; this.sayEl.innerHTML = `<span></span><i>${esc(l.text)}</i>`;
      this.size = { w: this.sayEl.offsetWidth, h: this.sayEl.offsetHeight };
      void this.sayEl.offsetWidth; this.sayEl.classList.add('on');
    }
    const l = this.line;
    if (!l) return;
    if (this.shown < l.text.length) {
      const was = Math.floor(this.shown); this.shown = Math.min(l.text.length, this.shown + dt * 42);
      const now = Math.floor(this.shown);
      if (now !== was) {
        (this.sayEl.firstChild as HTMLElement).textContent = l.text.slice(0, now); (this.sayEl.lastChild as HTMLElement).textContent = l.text.slice(now);
        if (Math.floor(now / 3) !== Math.floor(was / 3) && /\w/.test(l.text[now - 1] ?? '')) this.onVoice?.(l.who);
      }
    } else if ((this.lineT -= dt) <= 0) { this.line = null; this.sayEl.classList.remove('on'); return; }
    const W = innerWidth, H = innerHeight;
    if (l.who === 'echo') { this.sayEl.style.transform = `translate(${(W - this.size.w) / 2}px, ${H * 0.76}px)`; return; }
    const p = heads[l.who === 'burr' ? 0 : 1], hx = p.x * W, x = Math.max(10, Math.min(W - this.size.w - 10, hx - this.size.w / 2)), y = Math.max(70, Math.min(H - this.size.h - 30, p.y * H - this.size.h - 26));
    this.sayEl.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    this.sayEl.style.setProperty('--tail', `${Math.max(18, Math.min(this.size.w - 18, hx - x)).toFixed(0)}px`);
  }

  prompt(slot: number, p: Prompt | null) {
    const e = this.keyEls[slot];
    e.classList.toggle('on', !!p);
    if (!p) return;
    const k = `${p.key}|${p.text}|${p.ok}|${p.hero}`;
    if (k !== this.lastKey[slot]) { this.lastKey[slot] = k; e.classList.toggle('no', !p.ok); e.style.setProperty('--c', HERO_COLOR[p.hero]); e.innerHTML = `<kbd>${esc(p.key)}</kbd>${esc(p.text)}`; }
    e.style.transform = `translate(${(p.at.x * innerWidth).toFixed(1)}px, ${(p.at.y * innerHeight).toFixed(1)}px) translate(-50%, -100%)`;
  }
  /** Arrow at the edge of the screen towards a friend who is out of the picture. */
  friend(hero: number, at: Spot | null) {
    const off = !!at && (at.x < 0.01 || at.x > 0.99 || at.y < 0.01 || at.y > 0.99);
    this.mate.style.display = off ? 'block' : 'none';
    if (!off || !at) return;
    if (this.mate.dataset.h !== String(hero)) { this.mate.dataset.h = String(hero); this.mate.innerHTML = ICONS[hero]; this.mate.style.setProperty('--c', HERO_COLOR[hero]); }
    const W = innerWidth, H = innerHeight, x = Math.max(46, Math.min(W - 46, at.x * W)), y = Math.max(70, Math.min(H - 46, at.y * H));
    this.mate.style.transform = `translate(${x}px, ${y}px)`;
    this.mate.style.setProperty('--a', `${Math.atan2(at.y * H - y, at.x * W - x)}rad`);
  }
  dread(v: number) { const k = Math.round(v * 40) / 40; if (k !== this.lastDread) { this.lastDread = k; this.dreadEl.style.opacity = String(k); } }
  fade(on: boolean) { this.fadeEl.classList.toggle('on', on); }
  wait(text: string | null) { this.waitEl.classList.toggle('on', !!text); if (text && this.waitEl.textContent !== text) this.waitEl.textContent = text; }
  hold(p: number) { this.holdEl.classList.toggle('on', p > 0.12); this.holdEl.style.setProperty('--p', `${Math.min(100, p * 100)}%`); }
  /** Hearts of both heroes and the bond between them. */
  private lifeKey = '';
  life(hp: [number, number], bond: number, near: boolean, key: string, foes: boolean) {
    const full = bond >= 100, k = `${hp}|${Math.round(bond / 4)}|${near}|${key}|${foes}`;
    if (k === this.lifeKey) return;
    this.lifeKey = k;
    const row = (h: number) => `<div class="${hp[h] === 1 ? 'low' : ''}">${ICONS[h]}${[0, 1, 2].map((i) => `<svg viewBox="0 0 24 22" class="${i < hp[h] ? 'on' : ''}">${h ? FLAME_HEART : LEAF_HEART}</svg>`).join('')}</div>`;
    this.lifeEl.innerHTML = `${row(0)}${row(1)}<div class="rl-bond${full ? ' full' : ''}"><i style="width:${Math.min(100, bond).toFixed(0)}%"></i></div>${full ? `<p>${near ? `<kbd>${esc(key)}</kbd>Set the light free` : 'Come together!'}</p>` : ''}`;
    this.lifeEl.classList.toggle('on', foes || bond > 0 || hp[0] < 3 || hp[1] < 3);
  }
  sting() { this.lifeEl.classList.remove('ouch'); void this.lifeEl.offsetWidth; this.lifeEl.classList.add('ouch'); }
  playing(on: boolean) { for (const e of [this.lv.parentElement!, this.buttons, this.keysEl, this.lifeEl]) e.style.visibility = on ? '' : 'hidden'; if (!on) { this.prompt(0, null); this.prompt(1, null); this.mate.style.display = 'none'; this.hideHint(); this.dread(0); this.hold(0); } }
  dispose() { this.root.remove(); }
}
