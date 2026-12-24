/** The screens between levels: who plays, the map of the garden, the story, the results. */
import { LEVELS, MISSIONS } from '../levels';
import type { MissionDef } from '../sim/defs';
import { BIOMES } from './biomes';
import { HERO_COLOR, HERO_NAME, ICONS, SEED_ICON, el, esc } from './hud';

const CSS = `
.rlm { position:absolute; inset:0; z-index:5; pointer-events:auto; display:grid; place-items:center; overflow:auto; color:#f4ecd8; font-family:var(--font,system-ui); --serif:'Palatino Linotype','Book Antiqua',Palatino,Georgia,serif; background:linear-gradient(#070d10b8,#070d10e6); animation:rlin .35s both; padding:max(20px,env(safe-area-inset-top)) max(20px,env(safe-area-inset-right)) max(20px,env(safe-area-inset-bottom)) max(20px,env(safe-area-inset-left)); }
@keyframes rlin { from { opacity:0 } } @keyframes rlup { from { opacity:0; transform:translateY(14px) } }
.rlm svg { display:block; }
.rlm h1 { margin:0; font:400 clamp(34px,5.500vw,64px)/1.050 var(--serif); text-transform:none; letter-spacing:0; text-wrap:balance; } .rlm h2 { margin:0; font:400 24px/1.200 var(--serif); text-transform:none; letter-spacing:0; }
.rlm p { margin:0; font-size:16.500px; line-height:1.500; opacity:.86; }
.rlm button { all:unset; box-sizing:border-box; cursor:pointer; } .rlm button:focus-visible { outline:3px solid #ffd98a; outline-offset:3px; }
.rlm .go { padding:14px 26px; border-radius:12px; background:#ffd98a; color:#2a1a06; font-size:17px; font-weight:700; text-align:center; } .rlm .go:hover { background:#ffe6ae; } .rlm .sec { padding:14px 22px; border-radius:12px; box-shadow:inset 0 0 0 1.500px #f4ecd84d; font-size:16px; font-weight:600; text-align:center; } .rlm .sec:hover { background:#f4ecd81f; }
.rlm .row { display:flex; flex-wrap:wrap; gap:12px; align-items:center; }
.rl-who { width:min(860px,100%); display:grid; gap:26px; }
.rl-duo { display:grid; grid-template-columns:1fr 1fr; gap:18px; } .rl-duo > div { display:grid; grid-template-columns:62px 1fr; gap:4px 16px; align-items:start; padding:18px 18px 18px 16px; border-radius:16px; background:#f4ecd80f; } .rl-duo svg { width:62px; grid-row:span 2; } .rl-duo p { font-size:15px; }
.rl-map { width:min(1120px,100%); display:grid; gap:22px; }
.rl-map header { display:flex; flex-wrap:wrap; gap:14px 24px; align-items:end; justify-content:space-between; }
.rl-crew { display:flex; gap:10px; align-items:center; font-size:15px; font-weight:600; } .rl-crew span { display:flex; align-items:center; gap:7px; } .rl-crew svg { width:28px; } .rl-crew .sec { padding:8px 13px; font-size:14px; border-radius:9px; }
.rl-missions { display:grid; grid-template-columns:repeat(4,1fr); gap:14px; }
.rl-m { position:relative; display:grid; grid-template-rows:auto 1fr; gap:14px; min-height:380px; padding:18px 16px 16px; border-radius:18px; background:linear-gradient(170deg,var(--a),var(--b) 55%,var(--c)); overflow:hidden; isolation:isolate; animation:rlup .5s calc(var(--i)*70ms) both; } .rl-m::before { content:''; position:absolute; inset:0; z-index:-1; background:radial-gradient(circle at 75% 12%, var(--g) 0 3%, transparent 34%); opacity:.4; } .rl-m.off { filter:saturate(.25) brightness(.62); }
.rl-m small { font-size:13px; font-weight:600; opacity:.8; } .rl-ls { display:grid; gap:9px; align-content:end; }
.rl-l { display:grid !important; grid-template-columns:1fr auto; gap:2px 8px; padding:11px 13px 10px; border-radius:12px; background:#070d1099; box-shadow:inset 0 0 0 1.500px #f4ecd821; } button.rl-l:hover, button.rl-l:focus-visible { background:#070d10d9; box-shadow:inset 0 0 0 2px #ffd98a; } .rl-l.next { box-shadow:inset 0 0 0 2px #ffd98a; } .rl-l b { font-size:15.500px; font-weight:650; line-height:1.250; } .rl-l em { font-style:normal; font-size:12.500px; opacity:.75; font-variant-numeric:tabular-nums; } .rl-l i { display:flex; } .rl-l i svg { width:17px; opacity:.22; filter:grayscale(1); } .rl-l i svg.on { opacity:1; filter:none; } .rl-l.lock { opacity:.55; cursor:default; }
.rl-story { width:min(760px,100%); display:grid; gap:26px; } .rl-story p { font:400 clamp(20px,2.700vw,29px)/1.500 var(--serif); opacity:1; animation:rlup 1s both; text-wrap:pretty; } .rl-story h1 { font-size:clamp(28px,4vw,46px); color:#ffd98a; } .rl-lines { min-height:min(330px,46vh); display:grid; align-content:center; gap:18px; } .rl-lines p.old { opacity:.45; transition:opacity .8s; animation:none; }
.rl-res { width:min(640px,100%); display:grid; gap:24px; text-align:left; } .rl-nums { display:flex; gap:34px; flex-wrap:wrap; } .rl-nums div { font-size:14.500px; opacity:.92; } .rl-nums b { display:flex; align-items:center; min-height:46px; font:400 38px/1.200 var(--serif); font-variant-numeric:tabular-nums lining-nums; } .rl-nums b svg { width:32px; opacity:.2; filter:grayscale(1); } .rl-nums b svg.on { opacity:1; filter:drop-shadow(0 0 7px #ffc24a); } .rl-nums small { color:#a5e86a; font-weight:650; }
@media (max-width:900px) { .rl-missions { grid-template-columns:repeat(2,1fr); } .rl-m { min-height:0; } .rl-duo { grid-template-columns:1fr; } }
@media (max-width:520px) { .rl-missions { grid-template-columns:1fr; } .rlm { place-items:start center; } }
@media (max-height:480px) { .rlm { place-items:start center; } .rl-missions { grid-template-columns:repeat(2,1fr); } .rl-duo { grid-template-columns:1fr 1fr; } }
`;

export interface Best { t: number; seeds: number; falls: number }
export interface Save { open: number; best: Record<string, Best>; seen: number[]; at: { level: number; chamber: number; seeds: number; time: number; falls: number } | null }

const KEY = 'playtogether.rootlight';
export function loadSave(): Save {
  const s: Save = { open: 0, best: {}, seen: [], at: null };
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Save>;
    s.open = Math.max(0, Math.min(LEVELS.length - 1, Math.floor(Number(o.open) || 0)));
    if (o.best && typeof o.best === 'object') for (const l of LEVELS) { const b = o.best[l.id]; if (b) s.best[l.id] = { t: Number(b.t) || 0, seeds: Number(b.seeds) | 0, falls: Number(b.falls) | 0 }; }
    if (Array.isArray(o.seen)) s.seen = o.seen.filter((n) => typeof n === 'number');
    const a = o.at;
    if (a && LEVELS[a.level]?.chambers[a.chamber]) s.at = { level: a.level, chamber: a.chamber, seeds: a.seeds | 0, time: Number(a.time) || 0, falls: a.falls | 0 };
  } catch { /* a broken save starts over */ }
  return s;
}
export function writeSave(s: Save) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private window */ } }

export const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
export const bits = (n: number) => { let c = 0; for (; n; n &= n - 1) c++; return c; };

export class Menus {
  private back: HTMLElement | null = null;
  private style = el('style');
  private onKey: ((e: KeyboardEvent) => void) | null = null;
  constructor(private parent: HTMLElement) { this.style.textContent = CSS; parent.appendChild(this.style); }
  get open() { return !!this.back; }

  private show(body: HTMLElement, key?: (e: KeyboardEvent) => void) {
    this.close();
    this.back = el('div', 'rlm'); this.back.appendChild(body); this.parent.appendChild(this.back);
    if (key) { this.onKey = key; addEventListener('keydown', key); }
    this.back.querySelector<HTMLElement>('.go, .next')?.focus({ preventScroll: true });
  }
  close() { this.back?.remove(); this.back = null; if (this.onKey) removeEventListener('keydown', this.onKey); this.onKey = null; }

  /** First screen when one person opened the game. */
  who(pick: (two: boolean) => void) {
    const b = el('div', 'rl-who', `<div><h1>Rootlight</h1><p style="margin-top:10px;max-width:56ch">One great lamp lit a garden as big as a city. It broke, and the ink of the Hush came crawling in. Two people are left who can light it again, and neither of them can do it alone.</p></div>
<div class="rl-duo"><div>${ICONS[0]}<h2 style="color:${HERO_COLOR[0]}">Burr, the last Grower</h2><p>Bow, vine and two green leaves. Climbs rock, swims, glides and swings. Shoots ropes, targets and ink, and grows bridges and ladders out of sleeping buds, two at a time.</p></div>
<div>${ICONS[1]}<h2 style="color:${HERO_COLOR[1]}">Filo, the last Lamplighter</h2><p>Sword, scarf and one small spark. Dashes, rides power lines, walks through lightning. Cuts brambles, sends ink balls back, and leaves his spark in machines to wake them.</p></div></div><div class="row"></div>`);
    const row = b.lastElementChild!, two = el('button', 'go', 'Two players, one keyboard'), one = el('button', 'sec', 'Alone: switch between them');
    two.onclick = () => pick(true); one.onclick = () => pick(false);
    row.append(two, one, el('p', '', 'Friend on another device? Start the game from a room, and both of you get your own screen.'));
    (row.lastElementChild as HTMLElement).style.cssText = 'font-size:14.500px;max-width:36ch';
    this.show(b);
  }

  /** The map. `play` null = somebody else decides. */
  map(o: { save: Save; play: ((level: number, chamber: number) => void) | null; crew: string[]; swap: (() => void) | null; waitFor?: string }) {
    const s = o.save, b = el('div', 'rl-map'), head = el('header'), crew = el('div', 'rl-crew');
    const left = el('div', '', `<h1>The garden</h1><p>${o.play ? 'Every level has three rooms. The next room is a checkpoint.' : `${esc(o.waitFor ?? 'Your friend')} picks the level.`}</p>`);
    crew.innerHTML = o.crew.map((n, i) => `<span style="color:${HERO_COLOR[i]}">${ICONS[i]}${esc(n)}</span>`).join('');
    if (o.swap) { const w = el('button', 'sec', 'Swap heroes'); w.onclick = o.swap; crew.appendChild(w); }
    head.append(left, crew);
    const grid = el('div', 'rl-missions');
    let n = 0;
    MISSIONS.forEach((m: MissionDef, i) => {
      const bi = BIOMES[m.biome], first = n, card = el('section', `rl-m${first > s.open ? ' off' : ''}`, `<div><small>Mission ${i + 1}</small><h2>${esc(m.name)}</h2></div>`), ls = el('div', 'rl-ls');
      card.style.cssText = `--a:${bi.sky[1]};--b:${bi.sky[0]};--c:${bi.deep};--g:${bi.glow};--i:${i}`;
      m.levels.forEach((l) => {
        const at = n++, open = at <= s.open, best = s.best[l.id], total = l.chambers.reduce((k, c) => k + (c.map.match(/\*/g)?.length ?? 0), 0);
        const x = open && o.play ? el('button', 'rl-l') : el('div', 'rl-l');
        x.classList.toggle('lock', !open); x.classList.toggle('next', at === s.open && !best);
        x.innerHTML = `<b>${esc(l.name)}</b><i>${Array.from({ length: total }, (_, k) => SEED_ICON.replace('<svg', `<svg class="${best && best.seeds & (1 << k) ? 'on' : ''}"`)).join('')}</i><em>${!open ? 'Locked' : best ? `Best time ${clock(best.t)}` : 'Not finished yet'}</em>`;
        if (open && o.play) x.onclick = () => o.play!(at, 0);
        ls.appendChild(x);
      });
      card.appendChild(ls); grid.appendChild(card);
    });
    b.append(head);
    if (s.at && o.play && (s.at.chamber > 0 || s.at.time > 5)) { const a = s.at, c = el('button', 'go', `Continue: ${esc(LEVELS[a.level].name)}, room ${a.chamber + 1}`); c.onclick = () => o.play!(a.level, a.chamber); const r = el('div', 'row'); r.append(c); b.append(r); }
    b.append(grid);
    this.show(b);
  }

  /** Lines that appear one by one. `done` null = somebody else goes on. */
  story(title: string, small: string, lines: string[], done: (() => void) | null, last = 'Begin') {
    const b = el('div', 'rl-story', `<div><p style="font-size:17px;opacity:.75;animation:none">${esc(small)}</p><h1>${esc(title)}</h1></div>`), box = el('div', 'rl-lines'), row = el('div', 'row'), next = el('button', 'go', 'Next'), skip = el('button', 'sec', 'Skip');
    let i = 0, over = false;
    const step = () => {
      if (i >= lines.length) { if (done && !over) { over = true; done(); } return; }
      [...box.children].forEach((c) => c.classList.add('old'));
      while (box.children.length > 1) box.firstChild!.remove();
      const p = el('p'); p.textContent = lines[i++]; box.appendChild(p);
      if (i >= lines.length) { if (done) next.textContent = last; else next.replaceWith(el('p', '', 'Waiting for your friend…')); skip.remove(); }
    };
    next.onclick = step; skip.onclick = () => { i = lines.length; step(); };
    row.append(next); if (done) row.append(skip);
    b.append(box, row);
    this.show(b, (e) => { if ((e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyE') && !e.repeat) { e.preventDefault(); step(); } });
    step();
  }

  results(o: { name: string; time: number; best: number | null; seeds: number; total: number; falls: number; next: (() => void) | null; again: (() => void) | null; map: (() => void) | null; last: boolean }) {
    const b = el('div', 'rl-res', `<div><p>${o.best !== null && o.time < o.best ? 'Finished, and faster than ever' : 'Finished'}</p><h1>${esc(o.name)}</h1></div>
<div class="rl-nums"><div><b>${clock(o.time)}</b>${o.best === null ? 'Time' : o.time < o.best ? `<small>${clock(o.best - o.time)} faster</small>` : `Best ${clock(o.best)}`}</div>
<div><b>${Array.from({ length: o.total }, (_, k) => SEED_ICON.replace('<svg', `<svg class="${o.seeds & (1 << k) ? 'on' : ''}"`)).join('')}</b>Glowseeds</div><div><b>${o.falls}</b>${o.falls === 1 ? 'Fall' : 'Falls'}</div></div>`), row = el('div', 'row');
    if (o.next) { const n = el('button', 'go', o.last ? 'See how it ends' : 'Next level'); n.onclick = o.next; row.append(n); }
    if (o.again) { const a = el('button', 'sec', 'Play again'); a.onclick = o.again; row.append(a); }
    if (o.map) { const m = el('button', 'sec', 'Map'); m.onclick = o.map; row.append(m); }
    if (!o.next) row.append(el('p', '', 'Your friend picks what comes next.'));
    b.append(row); this.show(b);
  }

  dispose() { this.close(); this.style.remove(); }
}
export { HERO_NAME };
