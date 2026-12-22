/**
 * Racing HUD (plain DOM over the canvas): position, lap, timer, item slot
 * with roulette, speedometer, minimap, banners, map vote and results.
 */
import { h } from '../../../platform/ui/dom';
import { POWERUPS } from '../config/powerups';
import { powerupIcon } from './icons';
import type { Track } from '../sim/track';
import type { MapEntry } from '../maps';
import type { VoteState } from '../net/protocol';

const CSS = `
.rc-hud { position:absolute; inset:0; pointer-events:none; font-family:var(--font); color:#fff; text-shadow:0 1px 3px rgba(0,0,0,.65),0 0 14px rgba(0,0,0,.35); --edge:max(20px, env(safe-area-inset-left)); --edger:max(20px, env(safe-area-inset-right)); --glass:rgba(8,11,17,.58); }
.rc-pos { position:absolute; left:var(--edge); top:14px; font-family:var(--display); font-size:64px; font-weight:800; line-height:1; letter-spacing:-.04em; font-variant-numeric:tabular-nums; }
.rc-pos small { font-size:24px; margin-left:3px; letter-spacing:0; font-weight:700; }
.rc-pos .of { font-size:20px; opacity:.75; margin-left:7px; letter-spacing:0; font-weight:600; }
.rc-chip { position:absolute; left:var(--edge); font-weight:650; font-variant-numeric:tabular-nums; }
.rc-lap { top:86px; font-size:17px; }
.rc-time { top:110px; font-size:17px; opacity:.88; }
.rc-item { position:absolute; right:var(--edger); top:16px; width:84px; height:84px; border-radius:18px; background:var(--glass); border:2px solid var(--c, rgba(255,255,255,.22)); display:grid; place-items:center; font-size:46px; text-shadow:none; transition:border-color .2s; color:var(--c, #fff); }
.rc-item .rc-ic { width:52px; height:52px; display:grid; place-items:center; color:var(--ic); line-height:1; }
.rc-item .uses { position:absolute; right:8px; bottom:3px; font-size:16px; font-weight:800; color:#fff; }
.rc-item.rolling { animation:rcpulse .12s infinite alternate; }
.rc-item-hint { position:absolute; right:var(--edger); top:106px; font-size:12px; font-weight:600; opacity:.85; width:84px; text-align:center; }
@keyframes rcpulse { from { transform:scale(1); } to { transform:scale(1.05); } }
.rc-speed { position:absolute; right:calc(var(--edger) + 6px); bottom:22px; width:170px; height:110px; text-align:center; font-weight:800; }
.rc-speed svg { position:absolute; inset:0; overflow:visible; }
.rc-speed .num { position:absolute; left:0; right:0; bottom:18px; font-family:var(--display); font-size:52px; line-height:1; letter-spacing:-.03em; font-variant-numeric:tabular-nums; }
.rc-speed .unit { position:absolute; left:0; right:0; bottom:0; font-size:13px; font-weight:600; opacity:.85; }
.rc-drift { position:absolute; right:calc(var(--edger) + 16px); bottom:142px; width:150px; height:5px; border-radius:3px; background:rgba(0,0,0,.45); overflow:hidden; transition:opacity .2s; }
.rc-drift div { height:100%; width:0; background:#4fc3ff; transition:background .2s; }
.rc-map { position:absolute; left:var(--edge); bottom:20px; width:180px; height:180px; border-radius:18px; background:var(--glass); }
.rc-center { position:absolute; left:0; right:0; top:24%; text-align:center; font-family:var(--display); font-size:128px; font-weight:800; letter-spacing:-.04em; text-shadow:0 4px 24px rgba(0,0,0,.55); }
.rc-banner { position:absolute; left:0; right:0; top:17%; text-align:center; font-family:var(--display); font-size:42px; font-weight:800; letter-spacing:-.02em; opacity:0; transition:opacity .25s, transform .25s; transform:translateY(8px); text-shadow:0 2px 14px rgba(0,0,0,.7); }
.rc-banner.show { opacity:1; transform:none; }
.rc-status { position:absolute; left:0; right:0; bottom:18%; text-align:center; font-size:19px; font-weight:600; }
.rc-wrong { position:absolute; left:0; right:0; top:40%; text-align:center; font-family:var(--display); font-size:44px; font-weight:800; color:#ff5c6c; display:none; }
.rc-panel { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:min(920px, 94vw); max-height:92vh; max-height:92dvh; overflow:auto; scrollbar-width:thin; pointer-events:auto; text-shadow:none; padding:clamp(14px, 3vh, 26px); display:flex; flex-direction:column; gap:14px; background:rgba(10,13,20,.94); }
.rc-panel h2 { font-family:var(--display); font-weight:800; letter-spacing:-.02em; }
.rc-maps { display:grid; grid-template-columns:repeat(6, minmax(0,1fr)); gap:12px; }
.rc-mapcard { grid-column:span 2; position:relative; aspect-ratio:16/10; border-radius:14px; overflow:hidden; cursor:pointer; border:2px solid rgba(255,255,255,.14); background:#141926 center/cover; text-align:left; padding:0; display:block; }
.rc-mapcard:nth-child(n+4) { grid-column:span 3; aspect-ratio:16/6.4; }
.rc-mapcard .th { position:absolute; inset:0; background-size:cover; background-position:center; transition:transform .3s; }
.rc-mapcard:hover .th { transform:scale(1.04); }
.rc-mapcard.mine { border-color:#fff; }
.rc-mapcard .tx { position:absolute; inset:auto 0 0 0; padding:30px 14px 11px; font-size:13px; line-height:1.3; color:#dce2ec; font-weight:500; background:linear-gradient(transparent, rgba(8,11,17,.9) 62%); }
.rc-mapcard .tx b { font-size:17px; font-weight:750; display:block; color:#fff; }
.rc-votes { position:absolute; right:10px; top:10px; display:flex; gap:5px; }
.rc-votes span { width:16px; height:16px; border-radius:50%; border:2px solid #fff; box-shadow:0 1px 5px rgba(0,0,0,.5); }
.rc-table { width:100%; border-collapse:collapse; font-size:16px; }
.rc-table td { padding:8px 9px; border-bottom:1px solid rgba(255,255,255,.08); }
.rc-table tr:first-child td:first-child { color:#ffd23f; }
.rc-table tr.me td { background:rgba(255,255,255,.09); }
.rc-table .dot { width:12px; height:12px; border-radius:50%; display:inline-block; margin-right:8px; vertical-align:middle; }
@media (max-width: 700px) {
  .rc-pos { font-size:46px; } .rc-lap { top:64px; font-size:15px; } .rc-time { top:84px; font-size:15px; }
  .rc-item { width:66px; height:66px; } .rc-item .rc-ic { width:42px; height:42px; } .rc-item-hint { display:none; }
  .rc-map { width:112px; height:112px; top:112px; left:14px; bottom:auto; }
  .rc-speed { bottom:auto; top:92px; right:14px; transform:scale(.62); transform-origin:top right; } .rc-drift { display:none; }
  .rc-center { font-size:84px; } .rc-banner { font-size:30px; }
  .rc-mapcard, .rc-mapcard:nth-child(n+4) { grid-column:span 3; aspect-ratio:16/11; } .rc-mapcard:first-child { grid-column:span 6; aspect-ratio:16/7; }
  .rc-mapcard .tx { font-size:0; padding:26px 12px 9px; } .rc-mapcard .tx b { font-size:15px; }
}
@media (max-height: 520px) and (min-width: 560px) {
  .rc-pos { font-size:48px; top:10px; } .rc-lap { top:62px; font-size:15px; } .rc-time { top:82px; font-size:15px; }
  .rc-map { width:112px; height:112px; top:106px; bottom:auto; }
  .rc-item { width:64px; height:64px; top:12px; } .rc-item .rc-ic { width:40px; height:40px; } .rc-item-hint { display:none; }
  .rc-speed { bottom:auto; top:84px; right:var(--edger); transform:scale(.62); transform-origin:top right; } .rc-drift { display:none; } .rc-center { font-size:92px; }
  .rc-panel { gap:10px; } .rc-panel .note { display:none; }
  .rc-mapcard, .rc-mapcard:nth-child(n+4) { grid-column:span 2; aspect-ratio:auto; height:calc((92dvh - 96px) / 2); }
  .rc-mapcard:nth-child(n+4) { grid-column:span 3; }
  .rc-mapcard .tx { font-size:0; } .rc-mapcard .tx b { font-size:15px; }
}
.touch-ui .rc-item-hint { display:none; }
.touch-ui .rc-map { top:134px; bottom:auto; width:126px; height:126px; }
.touch-ui .rc-speed { bottom:auto; top:108px; right:var(--edger); transform:scale(.66); transform-origin:top right; }
.touch-ui .rc-drift { display:none; }
@media (max-width: 700px) {
  .touch-ui .rc-map { top:112px; left:14px; width:112px; height:112px; }
  .touch-ui .rc-speed { top:92px; right:14px; transform:scale(.62); }
}
@media (max-height: 520px) and (min-width: 560px) {
  .touch-ui .rc-map { top:106px; width:108px; height:108px; }
  .touch-ui .rc-speed { top:82px; right:var(--edger); transform:scale(.6); }
}
`;

export interface HudFrame {
  position: number;
  total: number;
  lap: number;
  laps: number;
  raceTime: number;
  item: number;
  itemUses: number;
  itemRoll: number;
  speedKmh: number;
  driftLevel: number;
  drifting: boolean;
  driftCharge: number;
  wrongWay: boolean;
  freeroam: boolean;
}

/** Dark power-up colours get a brighter neon tone for the HUD icon. */
function iconColor(id: string, color: string) {
  return id === 'oil' ? '#b18cff' : color;
}

export function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return s[(v - 20) % 10] || s[v] || s[0];
}

export function formatTime(t: number) {
  if (!(t >= 0)) return '--:--.--';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

export class RaceHud {
  readonly root: HTMLDivElement;
  private pos = h('div', { class: 'rc-pos' });
  private lap = h('div', { class: 'rc-chip rc-lap' });
  private time = h('div', { class: 'rc-chip rc-time' });
  private item = h('div', { class: 'rc-item' });
  private itemHint = h('div', { class: 'rc-item-hint' }, 'E / B to use');
  private speed = h('div', { class: 'rc-speed' });
  private speedNum = h('div', { class: 'num' });
  private speedArc: SVGPathElement;
  private drift = h('div');
  private center = h('div', { class: 'rc-center' });
  private banner = h('div', { class: 'rc-banner' });
  private status = h('div', { class: 'rc-status' });
  private wrong = h('div', { class: 'rc-wrong' }, 'Wrong way');
  private map: HTMLCanvasElement;
  private mapCtx: CanvasRenderingContext2D;
  private mapBase: HTMLCanvasElement | null = null;
  private panel: HTMLElement | null = null;
  private voteUi: { key: string; timer: HTMLElement; cards: Map<string, { btn: HTMLButtonElement; dots: HTMLElement }> } | null = null;
  private bannerTimer: ReturnType<typeof setTimeout> | null = null;
  private lastItemKey = '';
  private rollTick = 0;
  private mapXf = { ox: 0, oz: 0, s: 1 };

  constructor(parent: HTMLElement) {
    const style = h('style', {}, CSS);
    this.map = h('canvas', { class: 'rc-map', width: 380, height: 380 });
    this.mapCtx = this.map.getContext('2d')!;
    // Speedometer: an arc that fills with speed and ends in a red line.
    this.speed.innerHTML = `<svg viewBox="0 0 170 110">
      <path d="M15 100 A70 70 0 0 1 155 100" fill="none" stroke="rgba(8,11,17,.5)" stroke-width="9" stroke-linecap="round"/>
      <path d="M144 62 A70 70 0 0 1 155 100" fill="none" stroke="rgba(255,60,60,.55)" stroke-width="5" stroke-linecap="round"/>
      <path class="arc" d="M15 100 A70 70 0 0 1 155 100" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" pathLength="100" stroke-dasharray="0 100"/></svg>`;
    this.speedArc = this.speed.querySelector('.arc')!;
    this.speed.append(this.speedNum, h('div', { class: 'unit' }, 'km/h'));
    this.root = h('div', { class: 'rc-hud' },
      style, this.pos, this.lap, this.time, this.item, this.itemHint, this.speed,
      h('div', { class: 'rc-drift' }, this.drift), this.map, this.center, this.banner, this.status, this.wrong);
    parent.appendChild(this.root);
    this.setRaceVisible(false);
  }

  setRaceVisible(v: boolean) {
    for (const el of [this.pos, this.lap, this.time, this.item, this.itemHint, this.speed, this.drift.parentElement!, this.map]) el.style.display = v ? '' : 'none';
  }

  setStatus(text: string) {
    this.status.textContent = text;
  }

  setCenter(text: string, color = '#fff') {
    this.center.textContent = text;
    this.center.style.color = color;
  }

  showBanner(text: string, color = '#fff', ms = 1800) {
    this.banner.textContent = text;
    this.banner.style.color = color;
    this.banner.classList.add('show');
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => this.banner.classList.remove('show'), ms);
  }

  frame(f: HudFrame, dt: number) {
    if (f.freeroam) {
      this.pos.innerHTML = '<span style="font-size:30px">FREE ROAM</span>';
      this.lap.textContent = '';
    } else {
      this.pos.innerHTML = `${f.position}<small>${ordinal(f.position)}</small><span class="of">/ ${f.total}</span>`;
      this.lap.textContent = f.lap > f.laps ? 'Finished' : `Lap ${Math.max(1, f.lap)} of ${f.laps}`;
    }
    this.time.textContent = formatTime(f.raceTime);
    this.speedNum.textContent = String(Math.round(f.speedKmh));
    this.speedArc.setAttribute('stroke-dasharray', `${Math.min(100, (Math.abs(f.speedKmh) / 200) * 100).toFixed(1)} 100`);
    this.drift.style.width = `${Math.min(1, f.driftCharge) * 100}%`;
    this.drift.style.background = ['#ffffff', '#4fc3ff', '#ff9f1c', '#c86bff'][f.driftLevel];
    this.drift.parentElement!.style.opacity = f.drifting ? '1' : '0';
    this.wrong.style.display = f.wrongWay ? 'block' : 'none';

    // Item slot (with a roulette while rolling).
    if (f.itemRoll > 0) {
      this.rollTick += dt;
      if (this.rollTick > 0.07) {
        this.rollTick = 0;
        const d = POWERUPS[Math.floor(Math.random() * POWERUPS.length)];
        this.item.replaceChildren(powerupIcon(d.id, iconColor(d.id, d.color), d.icon));
        this.item.style.setProperty('--c', iconColor(d.id, d.color));
      }
      this.item.classList.add('rolling');
      this.lastItemKey = 'roll';
    } else {
      this.item.classList.remove('rolling');
      const key = `${f.item}:${f.itemUses}`;
      if (key !== this.lastItemKey) {
        this.lastItemKey = key;
        if (f.item >= 0) {
          const def = POWERUPS[f.item];
          const c = iconColor(def.id, def.color);
          this.item.replaceChildren(powerupIcon(def.id, c, def.icon), f.itemUses > 1 ? h('span', { class: 'uses' }, `×${f.itemUses}`) : '');
          this.item.title = def.name;
          this.item.style.setProperty('--c', c);
        } else {
          this.item.replaceChildren();
          this.item.style.removeProperty('--c');
        }
      }
    }
  }

  // ------------------------------------------------------------------ minimap

  buildMinimap(track: Track) {
    const size = 380;
    const pad = 24;
    const p = track.main;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const path of track.paths) for (let i = 0; i < path.n; i++) {
      minX = Math.min(minX, path.x[i]); maxX = Math.max(maxX, path.x[i]);
      minZ = Math.min(minZ, path.z[i]); maxZ = Math.max(maxZ, path.z[i]);
    }
    const s = (size - pad * 2) / Math.max(maxX - minX, maxZ - minZ);
    this.mapXf = { ox: pad - minX * s + ((size - pad * 2) - (maxX - minX) * s) / 2, oz: pad - minZ * s + ((size - pad * 2) - (maxZ - minZ) * s) / 2, s };
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d')!;
    const draw = (path: typeof p, width: number, color: string) => {
      g.beginPath();
      for (let i = 0; i < path.n; i += 2) {
        const [x, y] = this.toMap(path.x[i], path.z[i]);
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      if (path.closed) g.closePath();
      g.lineWidth = width;
      g.strokeStyle = color;
      g.lineJoin = 'round';
      g.lineCap = 'round';
      g.stroke();
    };
    for (const path of track.paths.slice(1)) {
      g.setLineDash([10, 8]);
      draw(path, 9, 'rgba(255,255,255,0.55)');
    }
    g.setLineDash([]);
    draw(p, 14, 'rgba(34,211,238,0.35)');
    draw(p, 7, 'rgba(240,252,255,0.95)');
    const [sx, sy] = this.toMap(p.x[0], p.z[0]);
    g.fillStyle = '#ffd23f';
    g.fillRect(sx - 7, sy - 7, 14, 14);
    this.mapBase = c;
  }

  private toMap(x: number, z: number): [number, number] {
    // Top-down view: screen right = +x, screen down = +z.
    return [this.mapXf.ox + x * this.mapXf.s, this.mapXf.oz + z * this.mapXf.s];
  }

  drawMinimap(cars: { x: number; z: number; color: string; me: boolean }[], entities: { x: number; z: number; kind: string }[]) {
    const g = this.mapCtx;
    g.clearRect(0, 0, 380, 380);
    if (this.mapBase) g.drawImage(this.mapBase, 0, 0);
    for (const e of entities) {
      const [x, y] = this.toMap(e.x, e.z);
      g.fillStyle = e.kind === 'missile' ? '#ff4d4d' : '#2a1d40';
      g.beginPath();
      g.arc(x, y, 5, 0, Math.PI * 2);
      g.fill();
    }
    for (const c of [...cars].sort((a, b) => Number(a.me) - Number(b.me))) {
      const [x, y] = this.toMap(c.x, c.z);
      g.beginPath();
      g.arc(x, y, c.me ? 13 : 9, 0, Math.PI * 2);
      g.fillStyle = c.color;
      g.fill();
      g.lineWidth = c.me ? 5 : 3;
      g.strokeStyle = c.me ? '#fff' : 'rgba(0,0,0,.6)';
      g.stroke();
    }
  }

  // ------------------------------------------------------------------ panels

  hidePanel() {
    this.panel?.remove();
    this.panel = null;
    this.voteUi = null;
  }

  showVote(maps: MapEntry[], state: VoteState, myId: string, colorOf: (id: string) => string, onVote: (id: string) => void) {
    const shown = maps.filter((m) => state.maps.includes(m.id));
    const key = shown.map((m) => m.id).join(',');
    if (!this.voteUi || this.voteUi.key !== key) {
      this.hidePanel();
      const timer = h('b', { style: 'font-size:22px;font-variant-numeric:tabular-nums' });
      const cardEls = new Map<string, { btn: HTMLButtonElement; dots: HTMLElement }>();
      const cards = shown.map((m) => {
        const dots = h('div', { class: 'rc-votes' });
        const btn = h('button', { class: 'rc-mapcard', onclick: () => onVote(m.id) },
          h('div', { class: 'th', style: `background-image:url(${import.meta.env.BASE_URL}racing/maps/${m.id}.webp),${m.thumb}` }),
          h('div', { class: 'tx' }, h('b', {}, m.name), m.description),
          dots,
        );
        cardEls.set(m.id, { btn, dots });
        return btn;
      });
      this.panel = h('div', { class: 'panel rc-panel' },
        h('div', { class: 'row' }, h('h2', { class: 'grow', style: 'margin:0' }, 'Vote for the next track'), timer),
        h('div', { class: 'rc-maps' }, ...cards),
        h('div', { class: 'note' }, 'Pick a track. The most votes wins; a tie is decided at random.'),
      );
      this.root.appendChild(this.panel);
      this.voteUi = { key, timer, cards: cardEls };
    }
    this.voteUi.timer.textContent = `${Math.max(0, Math.ceil(state.remaining))}s`;
    for (const [id, { btn, dots }] of this.voteUi.cards) {
      btn.classList.toggle('mine', state.votes[myId] === id);
      const voters = Object.entries(state.votes).filter(([, v]) => v === id).map(([pid]) => pid);
      dots.replaceChildren(...voters.map((pid) => h('span', { style: `background:${colorOf(pid)}` })));
    }
  }

  showResults(rows: { name: string; color: string; time: number; best: number; me: boolean; bot: boolean; dnf: boolean; estimate?: boolean }[], isHost: boolean, onRematch: () => void, onLobby: () => void) {
    this.hidePanel();
    this.panel = h('div', { class: 'panel rc-panel' },
      h('h2', { style: 'font-size:32px;margin:0' }, 'Results'),
      h('table', { class: 'rc-table' },
        ...rows.map((r, i) => h('tr', { class: r.me ? 'me' : '' },
          h('td', { style: 'width:52px;font-weight:900;font-size:20px' }, `${i + 1}${ordinal(i + 1)}`),
          h('td', {}, h('span', { class: 'dot', style: `background:${r.color}` }), r.name, r.bot ? h('span', { class: 'muted' }, ' (bot)') : null),
          h('td', { style: 'text-align:right;font-variant-numeric:tabular-nums' }, r.dnf ? 'DNF' : r.estimate ? `~${formatTime(r.time)}` : formatTime(r.time)),
          h('td', { class: 'muted', style: 'text-align:right;font-size:13px' }, r.best > 0 ? `best lap ${formatTime(r.best)}` : ''),
        ))),
      isHost
        ? h('div', { class: 'row' }, h('button', { class: 'primary big grow', onclick: onRematch }, 'Race again'), h('button', { class: 'big', onclick: onLobby }, 'Back to lobby'))
        : h('div', { class: 'muted' }, 'Waiting for the host to start the next race…'),
    );
    this.root.appendChild(this.panel);
  }

  dispose() {
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
    this.root.remove();
  }
}
