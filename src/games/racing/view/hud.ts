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
.rc-hud { position:absolute; inset:0; pointer-events:none; font-family: 'Segoe UI',system-ui,-apple-system,sans-serif; color:#fff; text-shadow:0 2px 8px rgba(0,0,0,.6); }
.rc-pos { position:absolute; left:22px; top:12px; font-size:68px; font-weight:900; font-style:italic; line-height:1; letter-spacing:-3px; background:linear-gradient(180deg,#fff 30%,#ffb3d9); -webkit-background-clip:text; background-clip:text; color:transparent; filter:drop-shadow(0 0 14px rgba(255,61,154,.65)) drop-shadow(0 3px 4px rgba(0,0,0,.6)); text-shadow:none; }
.rc-pos small { font-size:26px; margin-left:2px; letter-spacing:0; }
.rc-pos .of { font-size:20px; opacity:.7; margin-left:6px; letter-spacing:0; }
.rc-chip { position:absolute; left:22px; display:flex; align-items:center; gap:8px; padding:5px 12px; border-radius:10px; background:rgba(10,6,30,.55); border:1px solid rgba(255,255,255,.14); backdrop-filter:blur(8px); font-weight:800; text-shadow:none; }
.rc-lap { top:88px; font-size:17px; letter-spacing:1px; }
.rc-lap::before { content:''; width:8px; height:8px; border-radius:2px; background:#22d3ee; box-shadow:0 0 10px #22d3ee; }
.rc-time { top:124px; font-size:15px; font-variant-numeric: tabular-nums; opacity:.92; }
.rc-item { position:absolute; right:22px; top:14px; width:96px; height:96px; border-radius:22px; background:linear-gradient(135deg,rgba(60,20,110,.55),rgba(10,40,80,.55)); backdrop-filter:blur(8px); border:2px solid var(--c, rgba(255,255,255,.35)); box-shadow:0 0 22px -4px var(--c, transparent), inset 0 0 18px -6px var(--c, transparent); display:grid; place-items:center; font-size:52px; text-shadow:none; transition: border-color .2s, box-shadow .2s; color: var(--c, #fff); }
.rc-item .rc-ic { width:58px; height:58px; display:grid; place-items:center; filter:drop-shadow(0 0 6px var(--ic)) drop-shadow(0 0 2px var(--ic)); color:var(--ic); line-height:1; }
.rc-item .uses { position:absolute; right:7px; bottom:3px; font-size:17px; font-weight:900; color:#fff; text-shadow:0 0 8px var(--c); }
.rc-item.rolling { animation: rcpulse .12s infinite alternate; }
.rc-item-hint { position:absolute; right:22px; top:116px; font-size:11px; font-weight:700; letter-spacing:.5px; opacity:.75; width:96px; text-align:center; text-transform:uppercase; }
@keyframes rcpulse { from { transform:scale(1); } to { transform:scale(1.07); } }
.rc-speed { position:absolute; right:26px; bottom:20px; width:170px; height:110px; text-align:center; font-weight:900; font-style:italic; text-shadow:none; }
.rc-speed svg { position:absolute; inset:0; overflow:visible; }
.rc-speed .num { position:absolute; left:0; right:0; bottom:16px; font-size:46px; line-height:1; font-variant-numeric: tabular-nums; filter:drop-shadow(0 0 10px rgba(34,211,238,.6)); }
.rc-speed .unit { position:absolute; left:0; right:0; bottom:0; font-size:12px; font-style:normal; letter-spacing:2px; opacity:.75; }
.rc-drift { position:absolute; right:36px; bottom:140px; width:150px; height:6px; border-radius:4px; background:rgba(0,0,0,.4); overflow:hidden; transition:opacity .2s; }
.rc-drift div { height:100%; width:0; background:#4fc3ff; box-shadow:0 0 10px currentColor; transition: background .2s; }
.rc-map { position:absolute; left:16px; bottom:16px; width:190px; height:190px; border-radius:20px; background:rgba(10,6,30,.5); border:1px solid rgba(255,255,255,.12); backdrop-filter:blur(6px); }
.rc-center { position:absolute; left:0; right:0; top:26%; text-align:center; font-size:120px; font-weight:900; font-style:italic; letter-spacing:-4px; text-shadow:0 0 30px currentColor, 0 6px 10px rgba(0,0,0,.5); }
.rc-banner { position:absolute; left:0; right:0; top:18%; text-align:center; font-size:46px; font-weight:900; font-style:italic; opacity:0; transition: opacity .25s, transform .25s; transform: scale(.9); text-shadow:0 0 24px currentColor, 0 4px 8px rgba(0,0,0,.6); }
.rc-banner.show { opacity:1; transform: scale(1); }
.rc-status { position:absolute; left:0; right:0; bottom:18%; text-align:center; font-size:20px; font-weight:700; }
.rc-wrong { position:absolute; left:0; right:0; top:40%; text-align:center; font-size:48px; font-weight:900; font-style:italic; color:#ff4d6d; display:none; text-shadow:0 0 24px #ff4d6d; }
.rc-panel { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:min(780px, 94vw); max-height:88vh; overflow:auto; pointer-events:auto; text-shadow:none; padding:22px; display:flex; flex-direction:column; gap:14px; background:rgba(20,14,48,.82); }
.rc-panel h2 { font-style:italic; font-weight:900; }
.rc-maps { display:grid; grid-template-columns: repeat(auto-fit, minmax(160px,1fr)); gap:10px; }
.rc-mapcard { border-radius:14px; overflow:hidden; cursor:pointer; border:2px solid rgba(255,255,255,.1); background:rgba(255,255,255,.05); text-align:left; padding:0; display:block; }
.rc-mapcard.mine { border-color:#ff3d9a; box-shadow:0 0 22px -4px #ff3d9a; }
.rc-mapcard .th { height:84px; }
.rc-mapcard .tx { padding:9px 11px; font-size:12px; color:#cfc8f0; font-weight:500; }
.rc-mapcard .tx b { font-size:15px; display:block; color:#fff; font-style:italic; }
.rc-votes { display:flex; gap:4px; margin-top:5px; min-height:12px; }
.rc-votes span { width:12px; height:12px; border-radius:50%; display:inline-block; box-shadow:0 0 8px currentColor; }
.rc-table { width:100%; border-collapse:collapse; font-size:16px; }
.rc-table td { padding:8px 9px; border-bottom:1px solid rgba(255,255,255,.07); }
.rc-table tr:first-child td:first-child { color:#ffd23f; text-shadow:0 0 12px rgba(255,210,63,.6); }
.rc-table tr.me td { background:rgba(255,61,154,.14); }
.rc-table .dot { width:12px; height:12px; border-radius:50%; display:inline-block; margin-right:8px; vertical-align:middle; box-shadow:0 0 8px currentColor; }
@media (max-width: 700px) {
  .rc-pos { font-size:46px; } .rc-lap { top:62px; font-size:14px; } .rc-time { top:94px; font-size:13px; }
  .rc-item { width:68px; height:68px; } .rc-item .rc-ic { width:42px; height:42px; } .rc-item-hint { display:none; }
  .rc-map { width:120px; height:120px; top:132px; left:12px; bottom:auto; }
  .rc-speed { bottom:auto; top:92px; right:14px; transform:scale(.62); transform-origin:top right; } .rc-drift { display:none; }
  .rc-center { font-size:84px; }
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
  private wrong = h('div', { class: 'rc-wrong' }, '⟲ WRONG WAY');
  private map: HTMLCanvasElement;
  private mapCtx: CanvasRenderingContext2D;
  private mapBase: HTMLCanvasElement | null = null;
  private panel: HTMLElement | null = null;
  private bannerTimer: ReturnType<typeof setTimeout> | null = null;
  private lastItemKey = '';
  private rollTick = 0;
  private mapXf = { ox: 0, oz: 0, s: 1 };

  constructor(parent: HTMLElement) {
    const style = h('style', {}, CSS);
    this.map = h('canvas', { class: 'rc-map', width: 380, height: 380 });
    this.mapCtx = this.map.getContext('2d')!;
    // Speedometer: a neon arc that fills with speed.
    this.speed.innerHTML = `<svg viewBox="0 0 170 110"><defs><linearGradient id="rcsg" x1="0" x2="1"><stop offset="0" stop-color="#22d3ee"/><stop offset=".6" stop-color="#8b5cf6"/><stop offset="1" stop-color="#ff3d9a"/></linearGradient></defs>
      <path d="M15 100 A70 70 0 0 1 155 100" fill="none" stroke="rgba(255,255,255,.14)" stroke-width="9" stroke-linecap="round"/>
      <path class="arc" d="M15 100 A70 70 0 0 1 155 100" fill="none" stroke="url(#rcsg)" stroke-width="9" stroke-linecap="round" pathLength="100" stroke-dasharray="0 100" style="filter:drop-shadow(0 0 6px #8b5cf6)"/></svg>`;
    this.speedArc = this.speed.querySelector('.arc')!;
    this.speed.append(this.speedNum, h('div', { class: 'unit' }, 'KM/H'));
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
      this.lap.textContent = f.lap > f.laps ? 'FINISHED' : `LAP ${Math.max(1, f.lap)} / ${f.laps}`;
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
    g.shadowColor = '#22d3ee';
    g.shadowBlur = 16;
    draw(p, 14, 'rgba(34,211,238,0.35)');
    g.shadowBlur = 0;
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
  }

  showVote(maps: MapEntry[], state: VoteState, myId: string, colorOf: (id: string) => string, onVote: (id: string) => void) {
    this.hidePanel();
    const cards = maps.filter((m) => state.maps.includes(m.id)).map((m) => {
      const voters = Object.entries(state.votes).filter(([, v]) => v === m.id).map(([pid]) => pid);
      return h('button', { class: `rc-mapcard${state.votes[myId] === m.id ? ' mine' : ''}`, onclick: () => onVote(m.id) },
        h('div', { class: 'th', style: `background:${m.thumb}` }),
        h('div', { class: 'tx' }, h('b', {}, m.name), m.description,
          h('div', { class: 'rc-votes' }, ...voters.map((pid) => h('span', { style: `background:${colorOf(pid)}` })))),
      );
    });
    this.panel = h('div', { class: 'panel rc-panel' },
      h('div', { class: 'row' }, h('h2', { class: 'grow', style: 'margin:0' }, 'Vote for the next track'), h('b', { style: 'font-size:22px' }, `${Math.ceil(state.remaining)}s`)),
      h('div', { class: 'rc-maps' }, ...cards),
      h('div', { class: 'note' }, 'Click a track to vote. The most votes wins (ties are random).'),
    );
    this.root.appendChild(this.panel);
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
