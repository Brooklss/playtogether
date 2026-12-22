/**
 * Racing HUD (plain DOM over the canvas): position, lap, timer, item slot
 * with roulette, speedometer, minimap, banners, map vote and results.
 */
import { SPEEDO } from '../config/cars';
import { h } from '../../../platform/ui/dom';
import { POWERUPS } from '../config/powerups';
import { powerupIcon } from './icons';
import type { Track } from '../sim/track';
import type { MapEntry } from '../maps';
import type { VoteState } from '../net/protocol';

const CSS = `
.rc-hud { position:absolute; inset:0; pointer-events:none; font-family:var(--font); color:#fff; text-shadow:0 1px 3px rgba(0,0,0,.6); --edge:max(22px, env(safe-area-inset-left)); --edger:max(22px, env(safe-area-inset-right)); --glass:rgba(7,9,13,.62); --hot:var(--accent); }
.rc-hud .plate { isolation:isolate; }
.rc-chip { position:relative; }
.rc-hud .plate::before { content:''; position:absolute; inset:0; z-index:-1; transform:skewX(-12deg); border-radius:5px; background:linear-gradient(100deg, rgba(7,9,13,.82), rgba(7,9,13,.5)); border-left:4px solid var(--hot); box-shadow:0 8px 24px -12px rgba(0,0,0,.8); }
.rc-pos { position:absolute; left:calc(var(--edge) + 8px); top:16px; padding:4px 26px 6px 20px; font-family:var(--display); font-style:italic; font-weight:800; line-height:1; display:flex; align-items:baseline; font-variant-numeric:tabular-nums; }
.rc-pos .n { font-size:76px; letter-spacing:-.03em; }
.rc-pos .ord { font-size:26px; margin-left:2px; text-transform:uppercase; color:var(--hot); }
.rc-pos .of { font-size:24px; font-weight:600; opacity:.7; margin-left:10px; }
.rc-pos .free { font-size:30px; text-transform:uppercase; letter-spacing:.02em; padding:12px 0; }
.rc-pos.gain .n { animation:rcgain .45s ease-out; }
@keyframes rcgain { 0% { transform:translateY(10px) scale(1.25); color:var(--good); } 100% { transform:none; } }
.rc-chips { position:absolute; left:calc(var(--edge) + 2px); top:112px; display:flex; flex-direction:column; gap:6px; align-items:flex-start; }
.rc-chip { padding:3px 18px 4px 14px; display:flex; align-items:baseline; gap:9px; font-family:var(--display); font-style:italic; font-weight:700; font-size:23px; line-height:1.1; font-variant-numeric:tabular-nums; }
.rc-chip::before { border-left-width:3px !important; border-left-color:rgba(255,255,255,.35) !important; }
.rc-chip i { font-style:italic; font-size:13px; font-weight:700; letter-spacing:.14em; text-transform:uppercase; opacity:.7; min-width:34px; }
.rc-chip.best b { color:var(--warn); }
.rc-item { position:absolute; right:calc(var(--edger) + 6px); top:18px; width:88px; height:88px; display:grid; place-items:center; text-shadow:none; color:var(--c, #fff); }
.rc-item::before { content:''; position:absolute; inset:0; transform:skewX(-8deg); border-radius:10px; background:var(--glass); border:2px solid var(--c, rgba(255,255,255,.2)); box-shadow:0 0 22px -6px var(--c, transparent), inset 0 0 18px -8px var(--c, transparent); transition:border-color .2s, box-shadow .2s; }
.rc-item .rc-ic { position:relative; width:54px; height:54px; display:grid; place-items:center; color:var(--ic); line-height:1; }
.rc-item .uses { position:absolute; right:10px; bottom:4px; font-family:var(--display); font-style:italic; font-size:20px; font-weight:800; color:#fff; }
.rc-item.rolling { animation:rcpulse .12s infinite alternate; }
.rc-item-hint { position:absolute; right:calc(var(--edger) + 6px); top:112px; width:88px; text-align:center; font-size:11px; font-weight:700; letter-spacing:.16em; text-transform:uppercase; opacity:.8; }
@keyframes rcpulse { from { transform:scale(1); } to { transform:scale(1.06); } }
.rc-speed { position:absolute; right:calc(var(--edger) - 4px); bottom:14px; width:236px; height:200px; text-align:center; }
.rc-speed svg { position:absolute; inset:0; overflow:visible; filter:drop-shadow(0 2px 8px rgba(0,0,0,.55)); }
.rc-speed .num { position:absolute; left:0; right:0; top:66px; font-family:var(--display); font-style:italic; font-weight:800; font-size:78px; line-height:1; letter-spacing:-.02em; font-variant-numeric:tabular-nums; }
.rc-speed .unit { position:absolute; left:0; right:0; top:140px; font-size:12px; font-weight:700; letter-spacing:.24em; opacity:.75; }
.rc-speed .gear { position:absolute; left:50%; top:160px; transform:translateX(-50%); min-width:40px; padding:1px 12px 2px; font-family:var(--display); font-style:italic; font-weight:800; font-size:24px; line-height:1.1; }
.rc-speed .gear::before { border-left:none !important; background:rgba(7,9,13,.7) !important; outline:1px solid rgba(255,255,255,.22); }
.rc-speed.hot .num { color:#fff3d6; text-shadow:0 0 24px rgba(255,150,40,.9), 0 1px 3px rgba(0,0,0,.6); }
.rc-drift { position:absolute; right:calc(var(--edger) + 22px); bottom:222px; width:180px; transition:opacity .2s; opacity:0; }
.rc-drift.on { opacity:1; }
.rc-drift .lbl { display:flex; justify-content:space-between; font-family:var(--display); font-style:italic; font-weight:700; font-size:15px; letter-spacing:.12em; text-transform:uppercase; margin-bottom:3px; }
.rc-drift .lbl b { color:var(--dc, #fff); }
.rc-drift .bar { height:8px; transform:skewX(-20deg); background:rgba(0,0,0,.5); border-radius:2px; overflow:hidden; position:relative; }
.rc-drift .bar div { height:100%; width:100%; transform-origin:left; transform:scaleX(0); background:var(--dc, #fff); box-shadow:0 0 12px var(--dc, #fff); }
.rc-drift .bar::after { content:''; position:absolute; inset:0; background:linear-gradient(90deg, transparent 28.3%, rgba(0,0,0,.7) 28.3% 29.5%, transparent 29.5% 61%, rgba(0,0,0,.7) 61% 62.2%, transparent 62.2%); }
.rc-map { position:absolute; left:var(--edge); bottom:20px; width:188px; height:188px; border-radius:16px; background:radial-gradient(circle at 50% 50%, rgba(7,9,13,.7), rgba(7,9,13,.45)); border:1px solid rgba(255,255,255,.12); }
.rc-boost { position:absolute; inset:0; opacity:0; transition:opacity .25s; background:radial-gradient(ellipse at 50% 55%, transparent 52%, rgba(64,160,255,.16) 78%, rgba(255,150,60,.3) 100%); mix-blend-mode:screen; }
.rc-boost.on { opacity:1; }
.rc-center { position:absolute; left:0; right:0; top:9%; display:flex; flex-direction:column; align-items:center; gap:10px; }
.rc-lights { display:flex; gap:14px; padding:12px 18px; border-radius:14px; background:rgba(7,9,13,.8); border:1px solid rgba(255,255,255,.14); box-shadow:0 14px 40px -14px rgba(0,0,0,.9); opacity:0; transform:translateY(-14px); transition:opacity .25s, transform .25s; }
.rc-lights.show { opacity:1; transform:none; }
.rc-lights span { width:38px; height:38px; border-radius:50%; background:#1b1e26; box-shadow:inset 0 0 0 3px #0c0e13, inset 0 -6px 10px rgba(0,0,0,.6); transition:background .08s, box-shadow .08s; }
.rc-lights span.red { background:radial-gradient(circle at 40% 35%, #ff9d9d, #ff1f33 55%, #a00012); box-shadow:0 0 26px 4px rgba(255,31,51,.75), inset 0 0 0 3px #0c0e13; }
.rc-lights span.green { background:radial-gradient(circle at 40% 35%, #c9ffd9, #2fe07a 55%, #0a8a3e); box-shadow:0 0 30px 6px rgba(47,224,122,.8), inset 0 0 0 3px #0c0e13; }
.rc-count { font-family:var(--display); font-style:italic; font-weight:800; font-size:118px; line-height:.9; letter-spacing:-.03em; text-transform:uppercase; text-shadow:0 6px 30px rgba(0,0,0,.6); }
.rc-count.pop { animation:rcpop .5s cubic-bezier(.2,.9,.3,1.2); }
@keyframes rcpop { from { transform:scale(1.7); opacity:0; } }
.rc-banner { position:absolute; left:50%; top:17%; transform:translate(-50%, 10px) skewX(-12deg); padding:8px 34px 10px; background:linear-gradient(90deg, transparent, rgba(7,9,13,.86) 14% 86%, transparent); border-top:2px solid var(--bc, #fff); border-bottom:2px solid var(--bc, #fff); font-family:var(--display); font-style:italic; font-size:46px; font-weight:800; line-height:1; letter-spacing:.02em; text-transform:uppercase; white-space:nowrap; opacity:0; transition:opacity .22s, transform .22s; color:var(--bc, #fff); }
.rc-banner.show { opacity:1; transform:translate(-50%, 0) skewX(-12deg); }
.rc-status { position:absolute; left:0; right:0; bottom:18%; text-align:center; font-size:18px; font-weight:600; }
.rc-wrong { position:absolute; left:50%; top:40%; transform:translateX(-50%) skewX(-12deg); padding:8px 30px 10px; background:rgba(190,10,30,.88); border:2px solid #fff; font-family:var(--display); font-style:italic; font-size:44px; font-weight:800; line-height:1; text-transform:uppercase; letter-spacing:.04em; display:none; animation:rcblink .5s steps(2, jump-none) infinite; }
@keyframes rcblink { 50% { opacity:.35; } }
.rc-panel { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:min(940px, 94vw); max-height:92vh; max-height:92dvh; overflow:auto; scrollbar-width:thin; pointer-events:auto; text-shadow:none; padding:clamp(14px, 3vh, 28px); display:flex; flex-direction:column; gap:16px; background:rgba(9,11,16,.95); }
.rc-panel h2 { margin:0; font-size:clamp(28px, 4.4vh, 40px); }
.rc-timer { font-family:var(--display); font-style:italic; font-weight:800; font-size:34px; font-variant-numeric:tabular-nums; color:var(--accent-hi); min-width:54px; text-align:right; }
.rc-view { position:absolute; left:50%; bottom:max(26px, env(safe-area-inset-bottom)); transform:translateX(-50%); padding:8px 16px; border-radius:12px; background:var(--glass); font-size:16px; font-weight:650; text-shadow:none; white-space:nowrap; opacity:0; transition:opacity .2s; }
.rc-view.show { opacity:1; }
.touch-ui .rc-view { bottom:auto; top:calc(17% + 70px); font-size:14px; }
.rc-car { position:absolute; right:calc(var(--edger) + 236px); bottom:26px; width:46px; height:92px; color:#fff; }
.rc-car svg { width:100%; height:100%; overflow:visible; filter:drop-shadow(0 1px 3px rgba(0,0,0,.6)); }
.rc-car path { stroke:rgba(8,11,17,.75); stroke-width:1.5; fill:#e9eef6; transition:fill .2s; }
.rc-car.fire { animation:rcpulse .3s infinite alternate; }
.rc-fix { position:absolute; left:0; right:0; bottom:26%; text-align:center; font-family:var(--display); font-style:italic; font-size:26px; font-weight:800; text-transform:uppercase; letter-spacing:.02em; display:none; }
.rc-fix.bad { color:#ff5c4d; font-size:32px; }
.rc-fix i { display:block; width:180px; height:6px; margin:8px auto 0; border-radius:3px; background:rgba(0,0,0,.5); overflow:hidden; }
.rc-fix i b { display:block; height:100%; background:#3ddc84; }
.touch-ui .rc-car { bottom:auto; top:108px; right:calc(var(--edger) + 118px); width:32px; height:64px; }
@media (max-width: 700px) { .rc-car { bottom:auto; top:96px; right:126px; width:30px; height:60px; } .rc-fix { font-size:16px; } .rc-fix.bad { font-size:18px; } }
@media (max-height: 520px) and (min-width: 560px) { .rc-car, .touch-ui .rc-car { bottom:auto; top:84px; right:calc(var(--edger) + 112px); width:30px; height:60px; } }
.rc-maps { display:grid; grid-template-columns:repeat(6, minmax(0,1fr)); gap:12px; }
.rc-mapcard { grid-column:span 2; position:relative; aspect-ratio:16/10; border-radius:8px; overflow:hidden; cursor:pointer; border:2px solid rgba(255,255,255,.14); background:#11151d center/cover; text-align:left; padding:0; display:block; min-height:0; }
.rc-mapcard:nth-child(n+4) { grid-column:span 3; aspect-ratio:16/6.4; }
.rc-mapcard .th { position:absolute; inset:0; background-size:cover; background-position:center; transition:transform .3s; }
.rc-mapcard:hover .th { transform:scale(1.05); }
.rc-mapcard.mine { border-color:var(--accent); box-shadow:0 0 0 1px var(--accent), 0 10px 30px -12px var(--accent); }
.rc-mapcard .tx { position:absolute; inset:auto 0 0 0; padding:34px 14px 11px; font-family:var(--font); font-size:13px; line-height:1.3; color:#d5dbe6; font-weight:500; text-transform:none; letter-spacing:0; font-style:normal; background:linear-gradient(transparent, rgba(7,9,13,.92) 62%); }
.rc-mapcard .tx b { font-family:var(--display); font-style:italic; font-size:24px; line-height:1.05; font-weight:800; text-transform:uppercase; letter-spacing:.01em; display:block; color:#fff; }
.rc-votes { position:absolute; right:10px; top:10px; display:flex; gap:5px; }
.rc-votes span { width:16px; height:16px; border-radius:50%; border:2px solid #fff; box-shadow:0 1px 5px rgba(0,0,0,.5); }
.rc-rows { display:flex; flex-direction:column; gap:6px; }
.rc-row { display:grid; grid-template-columns:64px 6px minmax(0,1fr) auto auto; align-items:center; gap:14px; padding:7px 18px 7px 8px; background:linear-gradient(90deg, rgba(255,255,255,.075), rgba(255,255,255,.025)); border-radius:5px; transform:skewX(-6deg); animation:rcrow .4s both cubic-bezier(.2,.8,.3,1); animation-delay:calc(var(--i) * 60ms); }
.rc-row > * { transform:skewX(6deg); }
@keyframes rcrow { from { opacity:0; transform:translateX(-30px) skewX(-6deg); } }
.rc-row .p { font-family:var(--display); font-style:italic; font-weight:800; font-size:34px; line-height:1; text-align:center; }
.rc-row .p small { font-size:15px; text-transform:uppercase; opacity:.7; }
.rc-row .bar { width:6px; height:34px; border-radius:2px; }
.rc-row .nm { font-weight:600; font-size:17px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.rc-row .tm { font-family:var(--display); font-style:italic; font-weight:700; font-size:24px; font-variant-numeric:tabular-nums; text-align:right; }
.rc-row .tm small { display:block; font-family:var(--font); font-style:normal; font-size:12px; font-weight:500; color:var(--muted); }
.rc-row .gap { min-width:74px; text-align:right; font-family:var(--display); font-style:italic; font-weight:700; font-size:19px; color:var(--muted); font-variant-numeric:tabular-nums; }
.rc-row.first { background:linear-gradient(90deg, rgba(255,210,63,.3), rgba(255,210,63,.06)); }
.rc-row.first .p { color:var(--warn); }
.rc-row.me { outline:2px solid var(--accent); outline-offset:-2px; }
@media (max-width: 700px) {
  .rc-pos { top:10px; padding:2px 18px 4px 14px; } .rc-pos .n { font-size:52px; } .rc-pos .ord { font-size:19px; } .rc-pos .of { font-size:17px; margin-left:6px; }
  .rc-chips { top:72px; gap:4px; } .rc-chip { font-size:17px; padding:2px 12px 3px 10px; gap:6px; } .rc-chip i { font-size:11px; min-width:28px; }
  .rc-item { width:66px; height:66px; right:calc(var(--edger) + 2px); } .rc-item .rc-ic { width:42px; height:42px; } .rc-item-hint { display:none; }
  .rc-map { width:112px; height:112px; top:158px; left:14px; bottom:auto; }
  .rc-speed { bottom:auto; top:88px; right:6px; transform:scale(.5); transform-origin:top right; } .rc-drift { display:none; }
  .rc-count { font-size:96px; } .rc-lights span { width:28px; height:28px; } .rc-banner { font-size:30px; padding:6px 22px 8px; } .rc-wrong { font-size:30px; }
  .rc-mapcard, .rc-mapcard:nth-child(n+4) { grid-column:span 3; aspect-ratio:16/11; } .rc-mapcard:first-child { grid-column:span 6; aspect-ratio:16/7; }
  .rc-mapcard .tx { font-size:0; padding:26px 12px 9px; } .rc-mapcard .tx b { font-size:19px; }
  .rc-row { grid-template-columns:44px 5px minmax(0,1fr) auto; gap:10px; padding:6px 12px 6px 6px; } .rc-row .gap { display:none; } .rc-row .p { font-size:26px; } .rc-row .tm { font-size:20px; } .rc-row .nm { font-size:15px; }
}
@media (max-height: 520px) and (min-width: 560px) {
  .rc-pos { top:8px; padding:2px 18px 4px 14px; } .rc-pos .n { font-size:50px; } .rc-pos .ord { font-size:19px; } .rc-pos .of { font-size:17px; }
  .rc-chips { top:68px; gap:4px; } .rc-chip { font-size:17px; padding:2px 12px 3px 10px; } .rc-chip i { font-size:11px; min-width:28px; } .rc-chip.best { display:none; }
  .rc-map { width:108px; height:108px; top:128px; bottom:auto; }
  .rc-item { width:64px; height:64px; top:12px; } .rc-item .rc-ic { width:40px; height:40px; } .rc-item-hint { display:none; }
  .rc-speed { bottom:auto; top:82px; right:calc(var(--edger) - 8px); transform:scale(.5); transform-origin:top right; } .rc-drift { display:none; }
  .rc-center { top:8%; gap:6px; } .rc-count { font-size:92px; } .rc-lights span { width:26px; height:26px; }
  .rc-panel { gap:10px; } .rc-panel .note { display:none; }
  .rc-mapcard, .rc-mapcard:nth-child(n+4) { grid-column:span 2; aspect-ratio:auto; height:calc((92dvh - 110px) / 2); }
  .rc-mapcard:nth-child(n+4) { grid-column:span 3; }
  .rc-mapcard .tx { font-size:0; } .rc-mapcard .tx b { font-size:19px; }
  .rc-row { padding:4px 14px 4px 6px; } .rc-row .p { font-size:26px; } .rc-row .bar { height:24px; } .rc-row .tm small { display:none; }
}
.touch-ui .rc-item-hint { display:none; }
.touch-ui .rc-chip.best { display:none; }
.touch-ui .rc-map { top:182px; bottom:auto; width:126px; height:126px; }
.touch-ui .rc-speed { bottom:auto; top:108px; right:calc(var(--edger) - 8px); transform:scale(.54); transform-origin:top right; }
.touch-ui .rc-drift { display:none; }
@media (max-width: 700px) {
  .touch-ui .rc-map { top:132px; left:14px; width:104px; height:104px; }
  .touch-ui .rc-speed { top:88px; right:6px; transform:scale(.5); }
}
@media (max-height: 520px) and (min-width: 560px) {
  .touch-ui .rc-map { top:118px; width:100px; height:100px; }
  .touch-ui .rc-speed { top:80px; right:calc(var(--edger) - 8px); transform:scale(.48); }
}
@media (prefers-reduced-motion: reduce) { .rc-count.pop, .rc-row, .rc-pos.gain .n, .rc-wrong, .rc-item.rolling { animation:none; } }
`;

export interface HudFrame {
  position: number;
  total: number;
  lap: number;
  laps: number;
  raceTime: number;
  /** Best lap so far in seconds (0 = none yet). */
  bestLap: number;
  item: number;
  itemUses: number;
  itemRoll: number;
  /** Forward speed, m/s. */
  speed: number;
  driftLevel: number;
  drifting: boolean;
  driftCharge: number;
  boosting: boolean;
  wrongWay: boolean;
  freeroam: boolean;
  health: number;
  /** Front, rear, left, right: 0..1. */
  hurt: [number, number, number, number];
  /** 0..1 while repairing, else -1. */
  repair: number;
  /** How to repair on the device in use, e.g. "Press T to repair". */
  repairHint: string;
  /** Key or button that uses an item. */
  itemKey: string;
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

/** Speed (m/s) at which each gear runs out; the same steps as the engine sound. */
const GEARS = [13, 21, 29, 37, 45, 62];
/** The dial reads 0…DIAL_MAX km/h over a 240° sweep; red from DIAL_RED. */
const DIAL_MAX = 420, DIAL_RED = 330, DIAL_R = 96, DIAL_C = [118, 112];
const DRIFT_COLORS = ['#ffffff', '#4fc3ff', '#ff9f1c', '#c86bff'];

function dialPoint(kmh: number, r: number): [number, number] {
  const a = ((150 + (Math.min(DIAL_MAX, kmh) / DIAL_MAX) * 240) * Math.PI) / 180;
  return [DIAL_C[0] + Math.cos(a) * r, DIAL_C[1] + Math.sin(a) * r];
}
function dialArc(from: number, to: number, r: number) {
  const [x0, y0] = dialPoint(from, r), [x1, y1] = dialPoint(to, r);
  return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 ${((to - from) / DIAL_MAX) * 240 > 180 ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
}
function dialSvg() {
  let ticks = '';
  for (let v = 0; v <= DIAL_MAX; v += 15) {
    const big = v % 60 === 0;
    const [x0, y0] = dialPoint(v, DIAL_R - 9), [x1, y1] = dialPoint(v, DIAL_R - (big ? 21 : 15));
    ticks += `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="${v >= DIAL_RED ? '#ff4a5c' : '#fff'}" stroke-opacity="${big ? 0.95 : 0.45}" stroke-width="${big ? 2.4 : 1.4}"/>`;
    if (big) {
      const [tx, ty] = dialPoint(v, DIAL_R - 33);
      ticks += `<text x="${tx.toFixed(1)}" y="${(ty + 4).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="700" fill="${v >= DIAL_RED ? '#ff7785' : '#fff'}" fill-opacity=".78" font-family="Barlow Condensed, sans-serif" font-style="italic">${v}</text>`;
    }
  }
  return `<svg viewBox="0 0 236 200" aria-hidden="true">
    <defs><linearGradient id="rc-arc" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff"/><stop offset=".65" stop-color="#ffd27a"/><stop offset="1" stop-color="#ff3d5a"/></linearGradient></defs>
    <path d="${dialArc(0, DIAL_MAX, DIAL_R)}" fill="none" stroke="rgba(7,9,13,.62)" stroke-width="13" stroke-linecap="round"/>
    <path d="${dialArc(DIAL_RED, DIAL_MAX, DIAL_R)}" fill="none" stroke="rgba(255,61,90,.5)" stroke-width="5"/>
    <path class="arc" d="${dialArc(0, DIAL_MAX, DIAL_R)}" fill="none" stroke="url(#rc-arc)" stroke-width="6" stroke-linecap="round" pathLength="100" stroke-dasharray="0 100"/>
    ${ticks}</svg>`;
}

export class RaceHud {
  readonly root: HTMLDivElement;
  private pos = h('div', { class: 'rc-pos plate' });
  private posN = h('span', { class: 'n' });
  private posOrd = h('span', { class: 'ord' });
  private posOf = h('span', { class: 'of' });
  private lapV = h('b');
  private timeV = h('b');
  private bestV = h('b');
  private bestChip = h('div', { class: 'rc-chip plate best' }, h('i', {}, 'Best'), this.bestV);
  private chips = h('div', { class: 'rc-chips' },
    h('div', { class: 'rc-chip plate' }, h('i', {}, 'Lap'), this.lapV),
    h('div', { class: 'rc-chip plate' }, h('i', {}, 'Time'), this.timeV),
    this.bestChip);
  private item = h('div', { class: 'rc-item' });
  private itemHint = h('div', { class: 'rc-item-hint' });
  private speed = h('div', { class: 'rc-speed' });
  private speedNum = h('div', { class: 'num' });
  private gear = h('div', { class: 'gear plate' });
  private speedArc: SVGPathElement;
  private driftBox = h('div', { class: 'rc-drift' });
  private driftFill = h('div');
  private driftLevel = h('b');
  private boost = h('div', { class: 'rc-boost' });
  private lights = h('div', { class: 'rc-lights' }, h('span'), h('span'), h('span'));
  private count = h('div', { class: 'rc-count' });
  private center = h('div', { class: 'rc-center' }, this.lights, this.count);
  private banner = h('div', { class: 'rc-banner' });
  private status = h('div', { class: 'rc-status' });
  private view = h('div', { class: 'rc-view', role: 'status' });
  private viewTimer: ReturnType<typeof setTimeout> | null = null;
  private car = h('div', { class: 'rc-car' });
  private carParts: SVGPathElement[] = [];
  private fix = h('div', { class: 'rc-fix' });
  private lastFix = '';
  private wrong = h('div', { class: 'rc-wrong' }, 'Wrong way');
  private map: HTMLCanvasElement;
  private mapCtx: CanvasRenderingContext2D;
  private mapBase: HTMLCanvasElement | null = null;
  private mapAt = 0;
  private panel: HTMLElement | null = null;
  private voteUi: { key: string; timer: HTMLElement; cards: Map<string, { btn: HTMLButtonElement; dots: HTMLElement }> } | null = null;
  private bannerTimer: ReturnType<typeof setTimeout> | null = null;
  private lastItemKey = '';
  private rollTick = 0;
  private mapXf = { ox: 0, oz: 0, s: 1 };
  private gearNow = 1;
  /** What is on screen now, so nothing is written to the page twice. */
  private shown: Record<string, string | number | boolean> = {};

  constructor(parent: HTMLElement) {
    const style = h('style', {}, CSS);
    this.map = h('canvas', { class: 'rc-map', width: 380, height: 380 });
    this.mapCtx = this.map.getContext('2d')!;
    this.pos.append(this.posN, this.posOrd, this.posOf);
    this.speed.innerHTML = dialSvg();
    this.speedArc = this.speed.querySelector('.arc')!;
    this.speed.append(this.speedNum, h('div', { class: 'unit' }, 'KM/H'), this.gear);
    this.driftBox.append(h('div', { class: 'lbl' }, h('span', {}, 'Drift boost'), this.driftLevel), h('div', { class: 'bar' }, this.driftFill));
    // Your car from above: each side turns red as it crumples, the middle is the engine.
    this.car.innerHTML = `<svg viewBox="0 0 46 92"><path d="M8 22 Q9 3 23 3 Q37 3 38 22 Q23 15 8 22Z"/><path d="M8 72 Q9 89 23 89 Q37 89 38 72 Q23 78 8 72Z"/><path d="M7 25 L12 27 L12 68 L7 70Z"/><path d="M39 25 L34 27 L34 68 L39 70Z"/><path d="M14 25 Q23 20 32 25 L32 69 Q23 73 14 69Z"/></svg>`;
    this.carParts = [...this.car.querySelectorAll('path')];
    this.root = h('div', { class: 'rc-hud' },
      style, this.boost, this.pos, this.chips, this.item, this.itemHint, this.speed,
      this.driftBox, this.map, this.center, this.banner, this.status, this.view, this.car, this.fix, this.wrong);
    parent.appendChild(this.root);
    this.setRaceVisible(false);
  }

  /** Write `value` to the page only when it differs from what is shown. */
  private put(key: string, value: string | number | boolean, apply: (v: any) => void) {
    if (this.shown[key] === value) return false;
    this.shown[key] = value;
    apply(value);
    return true;
  }

  setRaceVisible(v: boolean) {
    for (const el of [this.pos, this.chips, this.item, this.itemHint, this.speed, this.driftBox, this.map, this.boost, this.car]) el.style.display = v ? '' : 'none';
  }

  setStatus(text: string) {
    this.put('status', text, (t) => (this.status.textContent = t));
  }

  /** Countdown: '3', '2', '1' light the start lamps one by one; anything else is "go". */
  setCenter(text: string, color = '#fff') {
    if (!this.put('center', `${text}|${color}`, () => {})) return;
    const n = text === '3' ? 1 : text === '2' ? 2 : text === '1' ? 3 : 0;
    const go = !!text && !n;
    this.lights.classList.toggle('show', !!text);
    [...this.lights.children].forEach((l, i) => { l.className = go ? 'green' : i < n ? 'red' : ''; });
    this.count.textContent = go ? `${text}!` : text;
    this.count.style.color = color;
    this.count.classList.remove('pop');
    if (text) { void this.count.offsetWidth; this.count.classList.add('pop'); }
  }

  showBanner(text: string, color = '#fff', ms = 1800) {
    this.banner.textContent = text;
    this.banner.style.setProperty('--bc', color);
    this.banner.classList.add('show');
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => this.banner.classList.remove('show'), ms);
  }

  /** Small note at the bottom: the camera view, or which keys to press. */
  showNote(text: string, ms = 1400) {
    this.view.textContent = text;
    this.view.classList.add('show');
    if (this.viewTimer) clearTimeout(this.viewTimer);
    this.viewTimer = setTimeout(() => this.view.classList.remove('show'), ms);
  }

  frame(f: HudFrame, dt: number) {
    if (this.put('free', f.freeroam, (v) => {
      this.pos.replaceChildren(...(v ? [h('span', { class: 'free' }, 'Free roam')] : [this.posN, this.posOrd, this.posOf]));
    })) this.shown.pos = this.shown.total = -1;
    if (!f.freeroam) {
      const before = this.shown.pos as number;
      if (this.put('pos', f.position, (v) => { this.posN.textContent = String(v); this.posOrd.textContent = ordinal(v); })) {
        this.pos.classList.remove('gain');
        // Moving up the order gets a small flourish.
        if (before > 0 && f.position < before) { void this.pos.offsetWidth; this.pos.classList.add('gain'); }
      }
      this.put('total', f.total, (v) => (this.posOf.textContent = `/${v}`));
    }
    this.put('lap', f.freeroam ? '–' : f.lap > f.laps ? 'Done' : `${Math.max(1, f.lap)}/${f.laps}`, (v) => (this.lapV.textContent = v));
    this.put('time', formatTime(f.raceTime), (v) => (this.timeV.textContent = v));
    this.put('best', f.bestLap > 0 ? formatTime(f.bestLap) : '', (v) => { this.bestV.textContent = v; this.bestChip.style.display = v ? '' : 'none'; });

    const kmh = Math.round(Math.abs(f.speed) * SPEEDO);
    this.put('kmh', kmh, (v) => (this.speedNum.textContent = String(v)));
    this.put('arc', Math.round(Math.min(100, (kmh / DIAL_MAX) * 100) * 2) / 2, (v) => this.speedArc.setAttribute('stroke-dasharray', `${v} 100`));
    // Change up a little late and down a little early, like the engine note.
    const v = Math.abs(f.speed);
    if (this.gearNow < 6 && v > GEARS[this.gearNow - 1] * 1.02) this.gearNow++;
    else if (this.gearNow > 1 && v < GEARS[this.gearNow - 2] * 0.82) this.gearNow--;
    this.put('gear', f.speed < -0.3 ? 'R' : kmh < 1 ? 'N' : String(this.gearNow), (g) => (this.gear.textContent = g));
    this.put('hot', f.boosting, (b) => { this.speed.classList.toggle('hot', b); this.boost.classList.toggle('on', b); });

    this.put('drifting', f.drifting, (d) => this.driftBox.classList.toggle('on', d));
    if (f.drifting) {
      this.put('charge', Math.round(Math.min(1, f.driftCharge) * 100), (c) => (this.driftFill.style.transform = `scaleX(${c / 100})`));
      this.put('dlevel', f.driftLevel, (l) => { this.driftBox.style.setProperty('--dc', DRIFT_COLORS[l] ?? '#fff'); this.driftLevel.textContent = l ? `×${l}` : ''; });
    }
    this.put('wrong', f.wrongWay, (w) => (this.wrong.style.display = w ? 'block' : 'none'));
    const shade = (d: number) => (d < 0.04 ? '#e9eef6' : `hsl(${Math.round(50 - 50 * Math.min(1, d * 1.6))} 95% 56%)`);
    [...f.hurt, (1 - f.health) * 0.75].forEach((d, i) => this.put(`part${i}`, shade(d), (c) => (this.carParts[i].style.fill = c)));
    this.car.classList.toggle('fire', f.health < 0.3);
    const use = f.itemKey ? `${f.itemKey} · Use` : '';
    if (this.itemHint.textContent !== use) this.itemHint.textContent = use;
    // Say what to do, louder as it gets worse.
    const text = f.repair >= 0 ? 'Repairing…' : f.health < 0.3 ? `Engine on fire! ${f.repairHint}` : f.health < 0.65 ? f.repairHint : '';
    if (text !== this.lastFix) {
      this.lastFix = text;
      this.fix.innerHTML = '';
      this.fix.append(text, ...(f.repair >= 0 ? [h('i', {}, h('b'))] : []));
      this.fix.style.display = text ? 'block' : 'none';
      this.fix.classList.toggle('bad', f.repair < 0 && f.health < 0.3);
    }
    if (f.repair >= 0) this.fix.querySelector('b')!.style.width = `${f.repair * 100}%`;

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
      const key = `${f.item}:${f.itemUses}`;
      if (key !== this.lastItemKey) {
        this.item.classList.remove('rolling');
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

  /** The map is redrawn 30 times a second at most; ask before collecting the cars. */
  minimapDue(now = performance.now()) {
    if (now - this.mapAt < 33) return false;
    this.mapAt = now;
    return true;
  }

  drawMinimap(cars: { x: number; z: number; color: string; me: boolean; yaw?: number }[], entities: { x: number; z: number; kind: string }[]) {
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
    let mine: (typeof cars)[number] | null = null;
    for (const c of cars) {
      if (c.me) { mine = c; continue; }
      const [x, y] = this.toMap(c.x, c.z);
      g.beginPath();
      g.arc(x, y, 9, 0, Math.PI * 2);
      g.fillStyle = c.color;
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(0,0,0,.6)';
      g.stroke();
    }
    if (mine) {
      // You are an arrow pointing where the car points, drawn over everyone else.
      const [x, y] = this.toMap(mine.x, mine.z);
      g.save();
      g.translate(x, y);
      g.rotate(Math.atan2(Math.cos(mine.yaw ?? 0), Math.sin(mine.yaw ?? 0)));
      g.beginPath();
      g.moveTo(19, 0); g.lineTo(-12, 12); g.lineTo(-6, 0); g.lineTo(-12, -12);
      g.closePath();
      g.fillStyle = mine.color;
      g.fill();
      g.lineWidth = 4;
      g.lineJoin = 'round';
      g.strokeStyle = '#fff';
      g.stroke();
      g.restore();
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
      const timer = h('b', { class: 'rc-timer' });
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
    const lead = rows.find((r) => !r.dnf)?.time ?? -1;
    this.panel = h('div', { class: 'panel rc-panel' },
      h('h2', {}, 'Race results'),
      h('div', { class: 'rc-rows' },
        ...rows.map((r, i) => h('div', { class: `rc-row${i === 0 && !r.dnf ? ' first' : ''}${r.me ? ' me' : ''}`, style: `--i:${i}` },
          h('div', { class: 'p' }, `${i + 1}`, h('small', {}, ordinal(i + 1))),
          h('div', { class: 'bar', style: `background:${r.color}` }),
          h('div', { class: 'nm' }, r.name, r.me ? h('span', { class: 'muted' }, ' (you)') : null),
          h('div', { class: 'gap' }, r.dnf || i === 0 || lead < 0 ? '' : `+${(r.time - lead).toFixed(2)}`),
          h('div', { class: 'tm' }, r.dnf ? 'DNF' : r.estimate ? `~${formatTime(r.time)}` : formatTime(r.time), r.best > 0 ? h('small', {}, `best lap ${formatTime(r.best)}`) : null),
        ))),
      isHost
        ? h('div', { class: 'row' }, h('button', { class: 'primary big grow', onclick: onRematch }, 'Race again'), h('button', { class: 'big', onclick: onLobby }, 'Back to lobby'))
        : h('div', { class: 'muted' }, 'Waiting for the host to start the next race…'),
    );
    this.root.appendChild(this.panel);
  }

  dispose() {
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
    if (this.viewTimer) clearTimeout(this.viewTimer);
    this.root.remove();
  }
}
