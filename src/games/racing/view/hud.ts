/**
 * Racing HUD (plain DOM over the canvas): position, lap, timer, item slot
 * with roulette, speedometer, minimap, banners, map vote and results.
 */
import { h } from '../../../platform/ui/dom';
import { POWERUPS } from '../config/powerups';
import type { Track } from '../sim/track';
import type { MapEntry } from '../maps';
import type { VoteState } from '../net/protocol';

const CSS = `
.rc-hud { position:absolute; inset:0; pointer-events:none; font-family: 'Trebuchet MS','Segoe UI',system-ui,sans-serif; color:#fff; text-shadow:0 2px 6px rgba(0,0,0,.55); }
.rc-pos { position:absolute; left:20px; top:14px; font-size:64px; font-weight:900; line-height:1; letter-spacing:-2px; }
.rc-pos small { font-size:26px; margin-left:2px; }
.rc-pos .of { font-size:20px; opacity:.75; margin-left:6px; letter-spacing:0; }
.rc-lap { position:absolute; left:22px; top:86px; font-size:22px; font-weight:800; }
.rc-time { position:absolute; left:22px; top:114px; font-size:18px; opacity:.9; font-variant-numeric: tabular-nums; }
.rc-item { position:absolute; right:20px; top:14px; width:92px; height:92px; border-radius:22px; background:rgba(15,12,35,.55); border:3px solid rgba(255,255,255,.5); display:grid; place-items:center; font-size:52px; text-shadow:none; }
.rc-item .uses { position:absolute; right:6px; bottom:2px; font-size:18px; font-weight:900; text-shadow:0 2px 4px #000; }
.rc-item.rolling { animation: rcpulse .15s infinite alternate; }
.rc-item-hint { position:absolute; right:20px; top:112px; font-size:12px; opacity:.85; width:92px; text-align:center; }
@keyframes rcpulse { from { transform:scale(1); } to { transform:scale(1.07); } }
.rc-speed { position:absolute; right:24px; bottom:22px; text-align:right; font-weight:900; font-size:46px; line-height:1; font-variant-numeric: tabular-nums; }
.rc-speed small { font-size:16px; opacity:.8; display:block; }
.rc-drift { position:absolute; right:24px; bottom:84px; width:150px; height:8px; border-radius:4px; background:rgba(0,0,0,.35); overflow:hidden; }
.rc-drift div { height:100%; width:0; background:#4fc3ff; transition: background .2s; }
.rc-map { position:absolute; left:16px; bottom:16px; width:190px; height:190px; border-radius:16px; background:rgba(10,8,25,.45); }
.rc-center { position:absolute; left:0; right:0; top:28%; text-align:center; font-size:110px; font-weight:900; letter-spacing:-3px; }
.rc-banner { position:absolute; left:0; right:0; top:18%; text-align:center; font-size:46px; font-weight:900; opacity:0; transition: opacity .25s, transform .25s; transform: scale(.9); }
.rc-banner.show { opacity:1; transform: scale(1); }
.rc-status { position:absolute; left:0; right:0; bottom:18%; text-align:center; font-size:20px; font-weight:700; }
.rc-wrong { position:absolute; left:0; right:0; top:40%; text-align:center; font-size:48px; font-weight:900; color:#ff4d4d; display:none; }
.rc-panel { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:min(760px, 94vw); max-height:88vh; overflow:auto; pointer-events:auto; text-shadow:none; padding:20px; display:flex; flex-direction:column; gap:14px; }
.rc-maps { display:grid; grid-template-columns: repeat(auto-fit, minmax(160px,1fr)); gap:10px; }
.rc-mapcard { border-radius:12px; overflow:hidden; cursor:pointer; border:3px solid transparent; background:rgba(255,255,255,.06); text-align:left; padding:0; }
.rc-mapcard.mine { border-color:#ffd23f; }
.rc-mapcard .th { height:80px; }
.rc-mapcard .tx { padding:8px 10px; font-size:13px; }
.rc-mapcard .tx b { font-size:15px; display:block; }
.rc-votes { display:flex; gap:4px; margin-top:4px; min-height:12px; }
.rc-votes span { width:12px; height:12px; border-radius:50%; display:inline-block; }
.rc-table { width:100%; border-collapse:collapse; font-size:16px; }
.rc-table td { padding:7px 8px; border-bottom:1px solid rgba(255,255,255,.08); }
.rc-table tr.me td { background:rgba(255,210,63,.12); }
.rc-table .dot { width:12px; height:12px; border-radius:50%; display:inline-block; margin-right:8px; vertical-align:middle; }
@media (max-width: 700px) {
  .rc-pos { font-size:44px; } .rc-lap { top:62px; font-size:17px; } .rc-time { top:84px; font-size:14px; }
  .rc-item { width:66px; height:66px; font-size:36px; } .rc-item-hint { display:none; }
  .rc-map { width:120px; height:120px; top:110px; left:12px; bottom:auto; }
  .rc-speed { bottom:auto; top:90px; right:20px; font-size:30px; } .rc-drift { display:none; }
  .rc-center { font-size:80px; }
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
  private lap = h('div', { class: 'rc-lap' });
  private time = h('div', { class: 'rc-time' });
  private item = h('div', { class: 'rc-item' });
  private itemHint = h('div', { class: 'rc-item-hint' }, 'E / B to use');
  private speed = h('div', { class: 'rc-speed' });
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
    this.speed.innerHTML = `${Math.round(f.speedKmh)}<small>km/h</small>`;
    this.drift.style.width = `${Math.min(1, f.driftCharge) * 100}%`;
    this.drift.style.background = ['#ffffff', '#4fc3ff', '#ff9f1c', '#c86bff'][f.driftLevel];
    this.drift.parentElement!.style.opacity = f.drifting ? '1' : '0';
    this.wrong.style.display = f.wrongWay ? 'block' : 'none';

    // Item slot (with a roulette while rolling).
    if (f.itemRoll > 0) {
      this.rollTick += dt;
      if (this.rollTick > 0.07) {
        this.rollTick = 0;
        this.item.textContent = POWERUPS[Math.floor(Math.random() * POWERUPS.length)].icon;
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
          this.item.replaceChildren(def.icon, f.itemUses > 1 ? h('span', { class: 'uses' }, `×${f.itemUses}`) : '');
          this.item.title = def.name;
          this.item.style.borderColor = def.color;
        } else {
          this.item.replaceChildren();
          this.item.style.borderColor = 'rgba(255,255,255,.5)';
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
    draw(p, 16, 'rgba(0,0,0,0.5)');
    draw(p, 10, 'rgba(255,255,255,0.92)');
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
      h('h2', { style: 'font-size:30px;margin:0' }, '🏁 Results'),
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
