/**
 * Kindred Skies HUD: one panel per screen half (name, crystals, prompts),
 * story lines at the bottom, hints at the top, and menus.
 */
import type { HeroId } from '../sim/types';
import { HERO_COLORS } from './heroes';

const CSS = `
.sk-hud { position:absolute; inset:0; pointer-events:none; font-family:'Segoe UI',system-ui,sans-serif; color:#fff; }
.sk-view { position:absolute; overflow:hidden; }
.sk-chip { position:absolute; left:14px; top:12px; display:flex; align-items:center; gap:10px; padding:6px 14px 6px 6px; border-radius:999px; background:rgba(20,16,48,.55); backdrop-filter:blur(8px); border:1px solid rgba(255,255,255,.18); font-weight:800; }
.sk-face { width:34px; height:34px; border-radius:50%; display:grid; place-items:center; font-size:17px; font-weight:900; color:#1a1030; box-shadow:0 0 14px var(--c); background:var(--c); }
.sk-chip .nm { font-size:16px; letter-spacing:.3px; }
.sk-chip .sh { font-size:14px; color:#ffe27a; margin-left:4px; }
.sk-power { position:absolute; left:14px; top:60px; font-size:12px; font-weight:700; padding:4px 10px; border-radius:8px; background:rgba(20,16,48,.45); color:#d9e6ff; }
.sk-prompt { position:absolute; left:50%; bottom:22%; transform:translateX(-50%); padding:8px 16px; border-radius:12px; background:rgba(20,16,48,.7); border:1px solid rgba(255,255,255,.25); font-weight:800; font-size:16px; white-space:nowrap; opacity:0; transition:opacity .15s; }
.sk-prompt.on { opacity:1; }
.sk-prompt kbd { background:#fff; color:#1a1030; border-radius:6px; padding:1px 7px; margin-right:6px; font-family:inherit; }
.sk-keys { position:absolute; left:14px; bottom:12px; font-size:11.5px; line-height:1.55; color:rgba(255,255,255,.82); text-shadow:0 1px 3px rgba(0,0,0,.7); }
.sk-dead { position:absolute; inset:0; display:grid; place-items:center; font-size:26px; font-weight:900; font-style:italic; text-shadow:0 3px 10px rgba(0,0,0,.6); background:radial-gradient(circle, transparent 30%, rgba(30,10,60,.45)); opacity:0; transition:opacity .2s; }
.sk-dead.on { opacity:1; }
.sk-divider { position:absolute; background:linear-gradient(#ffd166,#ff5fa2,#2ee6c8); box-shadow:0 0 12px rgba(255,255,255,.5); }
.sk-say { position:absolute; left:50%; bottom:28px; transform:translateX(-50%) translateY(20px); max-width:min(680px, 92vw); padding:12px 20px; border-radius:16px; background:rgba(20,16,48,.78); backdrop-filter:blur(10px); border:1px solid rgba(255,255,255,.2); font-size:17px; font-weight:600; opacity:0; transition:opacity .25s, transform .25s; text-align:center; }
.sk-say.on { opacity:1; transform:translateX(-50%) translateY(0); }
.sk-say b { display:block; font-size:13px; letter-spacing:1.5px; text-transform:uppercase; margin-bottom:2px; }
.sk-hint { position:absolute; left:50%; top:14px; transform:translateX(-50%); max-width:min(640px, 80vw); padding:8px 16px; border-radius:12px; background:rgba(255,209,102,.92); color:#2a1a40; font-weight:800; font-size:14px; text-align:center; opacity:0; transition:opacity .3s; }
.sk-hint.on { opacity:1; }
.sk-panel { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:min(560px, 92vw); padding:26px; border-radius:24px; background:linear-gradient(160deg, rgba(48,32,110,.95), rgba(24,18,60,.95)); border:1px solid rgba(255,255,255,.22); box-shadow:0 30px 80px rgba(0,0,0,.5); pointer-events:auto; text-align:center; }
.sk-panel h2 { margin:0 0 6px; font-size:30px; font-weight:900; font-style:italic; }
.sk-panel p { margin:0 0 16px; color:#d9d2ff; }
.sk-choices { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
.sk-choice { display:block; width:100%; padding:16px 12px; border-radius:16px; border:2px solid rgba(255,255,255,.18); background:rgba(255,255,255,.06); color:#fff; cursor:pointer; font:inherit; text-align:center; }
.sk-choice:hover, .sk-choice:focus { border-color:#ffd166; background:rgba(255,209,102,.12); outline:none; }
.sk-choice b { display:block; font-size:18px; margin:6px 0 4px; }
.sk-choice small { color:#cfc8f0; font-size:12.5px; line-height:1.4; display:block; }
.sk-choice .ic { font-size:30px; }
.sk-stats { display:flex; justify-content:center; gap:24px; margin:10px 0 18px; font-size:15px; }
.sk-stats div b { display:block; font-size:26px; color:#ffd166; }
.sk-row { display:flex; gap:10px; justify-content:center; flex-wrap:wrap; }
.sk-btn { padding:12px 20px; border-radius:12px; border:0; font:inherit; font-weight:800; cursor:pointer; background:rgba(255,255,255,.12); color:#fff; }
.sk-btn.pri { background:linear-gradient(135deg,#ffd166,#ff5fa2); color:#2a1040; }
.sk-touch { position:absolute; inset:0; pointer-events:none; }
.sk-stick { position:absolute; left:28px; bottom:28px; width:130px; height:130px; border-radius:50%; background:rgba(255,255,255,.12); border:2px solid rgba(255,255,255,.3); pointer-events:auto; touch-action:none; }
.sk-knob { position:absolute; left:40px; top:40px; width:50px; height:50px; border-radius:50%; background:rgba(255,255,255,.7); }
.sk-camarea { position:absolute; right:0; top:0; width:50%; height:60%; pointer-events:auto; touch-action:none; }
.sk-tbtns { position:absolute; right:18px; bottom:22px; display:grid; grid-template-columns:repeat(2, 74px); gap:10px; pointer-events:auto; }
.sk-tbtn { height:64px; border-radius:20px; border:2px solid rgba(255,255,255,.35); background:rgba(20,16,48,.5); color:#fff; font-weight:800; font-size:14px; touch-action:none; }
.sk-tbtn.jump { grid-column: span 2; height:74px; background:rgba(255,209,102,.35); }
.sk-tbtn.on { background:rgba(255,255,255,.45); }
@media (max-width:700px) { .sk-keys { display:none; } .sk-say { font-size:14px; bottom:170px; } .sk-chip .nm { font-size:14px; } }
`;

export interface Rect { x: number; y: number; w: number; h: number }

function el(tag: string, cls: string, html = '') {
  const e = document.createElement(tag);
  e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

export class ViewHud {
  readonly root = el('div', 'sk-view');
  private chip = el('div', 'sk-chip');
  private power = el('div', 'sk-power');
  private prompt = el('div', 'sk-prompt');
  private keys = el('div', 'sk-keys');
  private dead = el('div', 'sk-dead', 'Oops! Back in a moment…');
  private lastPrompt = '';
  private hero: HeroId = 0;

  constructor(parent: HTMLElement) {
    this.root.append(this.chip, this.power, this.keys, this.prompt, this.dead);
    parent.appendChild(this.root);
  }

  setRect(r: Rect) {
    // r is in screen fractions with y from the bottom.
    Object.assign(this.root.style, { left: `${r.x * 100}%`, width: `${r.w * 100}%`, top: `${(1 - r.y - r.h) * 100}%`, height: `${r.h * 100}%` });
  }

  setHero(id: HeroId, shards: number, total: number, keys: string) {
    this.hero = id;
    const name = id === 0 ? 'Rook' : 'Wren';
    this.chip.style.setProperty('--c', HERO_COLORS[id]);
    this.chip.innerHTML = `<span class="sk-face" style="--c:${HERO_COLORS[id]}">${name[0]}</span><span class="nm">${name}</span><span class="sh">◆ ${shards}/${total}</span>`;
    this.power.textContent = id === 0 ? 'Power: Ground Pound (in the air)' : 'Power: Freeze · hold Jump to glide';
    this.keys.innerHTML = keys;
  }

  setPrompt(text: string) {
    if (text === this.lastPrompt) return;
    this.lastPrompt = text;
    this.prompt.classList.toggle('on', !!text);
    if (text) this.prompt.innerHTML = text;
  }

  setDead(dead: boolean) {
    this.dead.classList.toggle('on', dead);
  }

  get heroId() {
    return this.hero;
  }

  dispose() {
    this.root.remove();
  }
}

export class SkiesHud {
  readonly root = el('div', 'sk-hud');
  private say = el('div', 'sk-say');
  private hint = el('div', 'sk-hint');
  private divider = el('div', 'sk-divider');
  private panel: HTMLElement | null = null;
  private queue: [HeroId | -1, string][] = [];
  private sayT = 0;
  private hintT = 0;
  views: ViewHud[] = [];

  constructor(parent: HTMLElement) {
    const style = document.createElement('style');
    style.textContent = CSS;
    this.root.append(style, this.divider, this.hint, this.say);
    parent.appendChild(this.root);
  }

  setViews(n: number) {
    while (this.views.length < n) this.views.push(new ViewHud(this.root));
    while (this.views.length > n) this.views.pop()!.dispose();
    this.root.insertBefore(this.divider, this.hint);
  }

  layout(rects: Rect[], wide: boolean) {
    this.views.forEach((v, i) => v.setRect(rects[i]));
    this.divider.style.display = rects.length > 1 ? '' : 'none';
    Object.assign(this.divider.style, wide
      ? { left: 'calc(50% - 2px)', top: '0', width: '4px', height: '100%' }
      : { left: '0', top: 'calc(50% - 2px)', width: '100%', height: '4px' });
  }

  /** Queue story lines. */
  speak(lines: [HeroId | -1, string][]) {
    this.queue.push(...lines);
    if (this.sayT <= 0) this.next();
  }

  private next() {
    const line = this.queue.shift();
    if (!line) {
      this.say.classList.remove('on');
      this.sayT = 0;
      return;
    }
    const [who, text] = line;
    const name = who === 0 ? 'Rook' : who === 1 ? 'Wren' : '';
    const color = who === -1 ? '#ffd166' : HERO_COLORS[who];
    this.say.innerHTML = `${name ? `<b style="color:${color}">${name}</b>` : ''}${text}`;
    this.say.classList.add('on');
    this.sayT = 1.6 + text.length * 0.045;
  }

  showHint(text: string, seconds = 7) {
    this.hint.textContent = text;
    this.hint.classList.add('on');
    this.hintT = seconds;
  }

  update(dt: number) {
    if (this.sayT > 0) {
      this.sayT -= dt;
      if (this.sayT <= 0) this.next();
    }
    if (this.hintT > 0) {
      this.hintT -= dt;
      if (this.hintT <= 0) this.hint.classList.remove('on');
    }
  }

  closePanel() {
    this.panel?.remove();
    this.panel = null;
  }

  /** Ask who is playing on this device. */
  showChooser(pads: number, pick: (two: boolean) => void) {
    this.closePanel();
    const p = el('div', 'sk-panel');
    p.innerHTML = `<h2>Kindred Skies</h2><p>Who's playing on this screen?</p>`;
    const row = el('div', 'sk-choices');
    const one = el('button', 'sk-choice', `<div class="ic">🧭</div><b>1 player</b><small>Play both heroes. Swap between Rook and Wren with Tab / Q / LB.<br>Tip: invite a friend from a room for online co-op!</small>`);
    const two = el('button', 'sk-choice', `<div class="ic">🤝</div><b>2 players</b><small>Split-screen on this device.<br>P1: WASD · Space · Left Shift · E<br>P2: Arrows · Enter · Right Shift · /${pads ? `<br>${pads} gamepad${pads > 1 ? 's' : ''} found` : ''}</small>`);
    one.onclick = () => { this.closePanel(); pick(false); };
    two.onclick = () => { this.closePanel(); pick(true); };
    row.append(one, two);
    p.appendChild(row);
    this.root.appendChild(p);
    this.panel = p;
    setTimeout(() => one.focus(), 50);
  }

  showEnd(stats: { time: string; shards: number; total: number; falls: number }, isHost: boolean, again: () => void, lobby: () => void) {
    this.closePanel();
    const p = el('div', 'sk-panel');
    p.innerHTML = `<h2>The Clock ticks again!</h2><p>Rook and Wren set the Great Clock running. The islands drift home.</p>
      <div class="sk-stats"><div><b>${stats.time}</b>time</div><div><b>${stats.shards}/${stats.total}</b>crystals</div><div><b>${stats.falls}</b>oopsies</div></div>`;
    const row = el('div', 'sk-row');
    if (isHost) {
      const a = el('button', 'sk-btn pri', 'Play again');
      a.onclick = again;
      const b = el('button', 'sk-btn', 'Back to lobby');
      b.onclick = lobby;
      row.append(a, b);
    } else {
      row.innerHTML = '<span style="color:#cfc8f0">Waiting for the host…</span>';
    }
    p.appendChild(row);
    this.root.appendChild(p);
    this.panel = p;
  }

  dispose() {
    this.root.remove();
  }
}
