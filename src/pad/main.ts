/**
 * The phone as a controller (pad.html). It shows the buttons the screen asks for,
 * and sends what the thumbs do: see platform/pads/wire.ts. A page of its own, so
 * that a phone loads a few kilobytes and none of the game.
 *
 * Nobody looks at a controller while playing. So a touch counts for the nearest
 * button, also beside it; the left thumb's stick appears wherever the thumb lands;
 * and nothing on the page is measured or laid out again while a finger is down.
 */
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow/latin-700.css';
import '@fontsource/barlow-condensed/latin-700.css';
import './pad.css';
import { icon } from './icons';
import { LanTransport, lanInfo } from '../platform/net/lanTransport';
import { BroadcastTransport } from '../platform/net/broadcastTransport';
import type { Transport } from '../platform/net/transport';
import { STICK_PX, stickDirs } from '../platform/input/sticks';
import { PAD } from '../platform/input/pads';
import { loadProfile } from '../platform/storage';
import { MENU_LAYOUT, PAD_COLORS, cleanScreenCode, emptyState, packState, padRoom, type PhoneButton, type PhoneLayout } from '../platform/pads/wire';

const root = document.getElementById('pad')!, query = new URLSearchParams(location.search);
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** The same phone after a refresh gets its seat back. */
function phoneKey() {
  const make = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), (n) => n.toString(16).padStart(2, '0')).join('');
  try { const k = sessionStorage.getItem('pt.phone.v1') ?? make(); sessionStorage.setItem('pt.phone.v1', k); return k; } catch { return make(); }
}
/** What suits these hands. */
interface Hands { size: 0.88 | 1 | 1.14; left: boolean; buzz: boolean }
const hands: Hands = { size: 1, left: false, buzz: true };
try {
  const o = JSON.parse(localStorage.getItem('pt.pad.v1') ?? '{}') as Partial<Hands>;
  if (o.size === 0.88 || o.size === 1.14) hands.size = o.size;
  hands.left = o.left === true; hands.buzz = o.buzz !== false;
} catch { /* storage blocked */ }

const state = emptyState();
let layout: PhoneLayout = MENU_LAYOUT, net: Transport | null = null, screenId = '', changedAt = 0, sentAt = 0, trailing: ReturnType<typeof setTimeout> | null = null;

// ------------------------------------------------------------------ what is held

type Finger = { kind: 'move'; x: number; y: number } | { kind: 'ring' } | { kind: 'look'; x: number; y: number } | { kind: 'press'; on: number[]; kept: number[] };
const fingers = new Map<number, Finger>();
/** Directions the left thumb holds, as d-pad buttons. */
let dirs: number[] = [];

function send() {
  if (trailing) { clearTimeout(trailing); trailing = null; }
  if (!net || !screenId) return;
  sentAt = performance.now();
  net.send('bin', packState(state), screenId);
}
/** Again and again, in case one is lost: often while something is held, now and then otherwise. */
setInterval(() => { const now = performance.now(); if (now - sentAt >= (fingers.size || now - changedAt < 300 ? 30 : 400)) send(); }, 30);

const DIRS = (1 << PAD.up) | (1 << PAD.down) | (1 << PAD.left) | (1 << PAD.right);
function settle() {
  let held = 0;
  for (const i of dirs) held |= 1 << i;
  for (const f of fingers.values()) if (f.kind === 'press') { for (const i of f.on) held |= 1 << i; for (const i of f.kept) held |= 1 << i; }
  const was = state.held, fresh = held & ~was;
  state.held = held;
  changedAt = performance.now();
  if (held !== was) {
    for (let i = 0; i < state.presses.length; i++) if (fresh & (1 << i)) state.presses[i] = (state.presses[i] + 1) & 255;
    send(); // a button goes out at once, before anything is drawn
    // A short tick under the thumb, for phones that have one to give (iPhones do not let web pages).
    if (hands.buzz && fresh & (layout.move === 'menu' ? 0xffff : ~DIRS)) try { navigator.vibrate?.(10); } catch { /* not allowed yet */ }
    for (const [i, b] of drawn) if ((held ^ was) & (1 << i)) b.classList.toggle('on', !!(held & (1 << i)));
  } else if (changedAt - sentAt > 7) send();
  else trailing ??= setTimeout(send, 8); // the stick alone: no more than the Wi-Fi likes, but never the last position missing
}
function letGo() { fingers.clear(); dirs = []; state.axes = [0, 0, 0, 0]; restStick(); settle(); }

// ------------------------------------------------------------------ the picture

const board = el('div', 'board'), bar = el('div', 'bar'), badge = el('div', 'badge'), num = el('b', '', '–'), who = el('span', '', ''), tops = el('div', 'tops'), cog = el('button', 'cog');
const stick = el('div', 'stick'), knob = el('div', 'knob'), ring = el('div', 'ring'), title = el('div', 'title'), say2 = el('div', 'say'), turn = el('div', 'turn');
badge.append(num, who, el('i'));
cog.setAttribute('aria-label', 'Controller settings');
cog.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round"><path d="M4 7h9m5 0h2M4 17h2m5 0h9M15.500 4.500v5M8.500 14.500v5"/></svg>';
bar.append(badge, tops, cog);
stick.append(el('div', 'arrows'), knob);
for (const [i, cls] of [[PAD.up, 'up'], [PAD.right, 'right'], [PAD.down, 'down'], [PAD.left, 'left']] as const) { const a = el('div', `arrow ${cls}`); a.dataset.i = String(i); a.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"><path d="m6 15 6-6 6 6"/></svg>'; ring.append(a); }
turn.innerHTML = '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><rect x="20" y="8" width="24" height="42" rx="5"/><path d="M10 40c0 9 7 15 16 15m-5-5 5 5-5 5"/></svg><p>Turn your phone sideways to play</p>';
board.append(title, say2, stick, ring);
root.append(board, bar, turn);

/** Everything that lights up, by button number. */
const drawn: [number, HTMLElement][] = [];
let spots: (PhoneButton & { px: number; py: number; pr: number })[] = [];
let ringAt = { x: 0, y: 0, r: 96 }, home = { x: 0, y: 0 }, unit = 1;

function draw() {
  board.querySelectorAll('.btn').forEach((e) => e.remove());
  tops.replaceChildren();
  drawn.length = 0;
  const menu = layout.move === 'menu';
  root.dataset.mode = layout.move;
  root.style.setProperty('--game', /^#[0-9a-f]{6}$/i.test(layout.accent ?? '') ? layout.accent! : '#f6b73c');
  title.textContent = layout.title ?? '';
  for (const b of layout.buttons) {
    const e = el('div', `btn${b.main ? ' main' : ''}`);
    e.innerHTML = b.icon ? icon(b.icon) : '';
    e.append(el('span', '', b.label));
    e.setAttribute('role', 'button'); e.setAttribute('aria-label', b.label);
    drawn.push([b.i, e]);
    board.append(e);
  }
  if (menu) ring.querySelectorAll<HTMLElement>('.arrow').forEach((a) => drawn.push([Number(a.dataset.i), a]));
  for (const t of [...(layout.top ?? []), { i: PAD.start as number, label: menu ? 'Menu' : 'Pause' }]) {
    const e = el('button', 'pill', t.label), up = (ev: PointerEvent) => { if (fingers.delete(ev.pointerId)) settle(); };
    e.addEventListener('pointerdown', (ev) => { ev.preventDefault(); fingers.set(ev.pointerId, { kind: 'press', on: [t.i], kept: [] }); settle(); });
    for (const k of ['pointerup', 'pointercancel', 'pointerleave'] as const) e.addEventListener(k, up);
    drawn.push([t.i, e]);
    tops.append(e);
  }
  place();
}

/** Where everything lies on this phone. Only when the buttons, the phone's position or the settings change. */
function place() {
  const css = getComputedStyle(root), pad = (k: string) => parseFloat(css.getPropertyValue(k)) || 0;
  const w = innerWidth, h = innerHeight, tall = h > w, menu = layout.move === 'menu', l = pad('padding-left'), r = pad('padding-right'), low = pad('padding-bottom');
  // In thumb units, so the same size on every phone; smaller only where a small phone has no room.
  unit = Math.min(hands.size, tall ? w / 330 : Math.min((h - 62) / 236, (w - l - r) / 640));
  const flip = hands.left && !tall, side = flip ? l : r;
  // A large phone or a tablet is held further up: the thumbs rest higher.
  const lift = low + clamp((h - 390) * 0.35, 0, 160);
  const at = (b: PhoneButton) => tall && menu ? { x: b.i === 0 ? w * 0.7 : w * 0.3, y: h - Math.max(110, h * 0.17), r: Math.max(b.r, 46) * Math.min(1, unit) }
    : { x: flip ? side + b.x * unit : w - side - b.x * unit, y: h - lift - b.y * unit, r: b.r * unit };
  spots = layout.buttons.map((b) => { const p = at(b); return { ...b, px: p.x, py: p.y, pr: p.r }; });
  spots.forEach((s) => { const e = drawn.find(([i, x]) => i === s.i && x.classList.contains('btn'))![1]; e.style.cssText = `left:${s.px - s.pr}px;top:${s.py - s.pr}px;width:${s.pr * 2}px;height:${s.pr * 2}px;--u:${s.pr / 40}`; });
  const thumb = (flip ? w - r : l) + (flip ? -1 : 1) * 142 * unit;
  home = { x: thumb, y: h - lift - 124 * unit };
  ringAt = tall ? { x: w / 2, y: h * 0.46, r: Math.min(w * 0.36, h * 0.22, 150) } : { x: thumb, y: h - lift - 124 * unit, r: 104 * unit };
  ring.style.cssText = `left:${ringAt.x - ringAt.r}px;top:${ringAt.y - ringAt.r}px;width:${ringAt.r * 2}px;height:${ringAt.r * 2}px`;
  root.classList.toggle('left', flip);
  restStick();
}
function restStick() { stick.classList.remove('on'); stick.style.transform = `translate(${home.x}px, ${home.y}px)`; knob.style.transform = ''; }

/** What a thumb at (x, y) presses: the nearest button within `slack`, or two when it is on the seam of a pair. */
function under(x: number, y: number, slack: number): number[] {
  for (const [a, b] of layout.pairs ?? []) {
    const p = spots.find((s) => s.i === a), q = spots.find((s) => s.i === b);
    if (!p || !q) continue;
    const dx = q.px - p.px, dy = q.py - p.py, d = Math.hypot(dx, dy), mx = x - (p.px + q.px) / 2, my = y - (p.py + q.py) / 2;
    // Along the line between the two, and across it.
    if (Math.abs(mx * dx + my * dy) / d <= 11 * unit && Math.abs(mx * dy - my * dx) / d <= Math.min(p.pr, q.pr) * 0.8) return [a, b];
  }
  let best = -1, near = slack;
  for (const s of spots) { const d = Math.hypot(x - s.px, y - s.py) - s.pr; if (d < near) { near = d; best = s.i; } }
  return best < 0 ? [] : [best];
}

// ------------------------------------------------------------------ thumbs

function steer(f: Finger & { kind: 'move' }, x: number, y: number) {
  let dx = x - f.x, dy = y - f.y;
  const l = Math.hypot(dx, dy), over = l - STICK_PX.reach;
  // Past its edge the stick comes along, so that turning round is always a short way.
  if (over > 0) { f.x += (dx / l) * over; f.y += (dy / l) * over; dx *= STICK_PX.reach / l; dy *= STICK_PX.reach / l; }
  stick.style.transform = `translate(${f.x}px, ${f.y}px)`;
  knob.style.transform = `translate(${dx}px, ${dy}px)`;
  if (layout.move === 'stick') { state.axes[0] = dx / STICK_PX.reach; state.axes[1] = dy / STICK_PX.reach; return; }
  const d = stickDirs(dx, dy);
  dirs = [...(d.up ? [PAD.up] : []), ...(d.down ? [PAD.down] : []), ...(d.x < 0 ? [PAD.left] : d.x > 0 ? [PAD.right] : [])];
}
/** One of the four arrows, by the side of the ring the thumb is on. */
function arrow(x: number, y: number) {
  const dx = x - ringAt.x, dy = y - ringAt.y;
  dirs = Math.hypot(dx, dy) < ringAt.r * 0.2 ? [] : [Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? PAD.left : PAD.right) : dy < 0 ? PAD.up : PAD.down];
}
board.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  goFull();
  const x = e.clientX, y = e.clientY, menu = layout.move === 'menu', stickSide = hands.left ? x > innerWidth * 0.5 : x < innerWidth * 0.5;
  const on = menu || !stickSide ? under(x, y, (layout.look ? 16 : 44) * unit) : under(x, y, 0);
  if (on.length) fingers.set(e.pointerId, { kind: 'press', on, kept: on.filter((i) => layout.keep?.includes(i)) });
  else if (menu) {
    if (Math.hypot(x - ringAt.x, y - ringAt.y) > ringAt.r * 1.25) return;
    fingers.set(e.pointerId, { kind: 'ring' }); arrow(x, y);
  } else if (stickSide) {
    if ([...fingers.values()].some((f) => f.kind === 'move')) return;
    fingers.set(e.pointerId, { kind: 'move', x, y });
    stick.classList.add('on'); stick.style.transform = `translate(${x}px, ${y}px)`;
  } else if (layout.look) fingers.set(e.pointerId, { kind: 'look', x, y });
  else return;
  try { board.setPointerCapture(e.pointerId); } catch { /* a scripted pointer */ }
  settle();
});
board.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  if (f.kind === 'move') steer(f, e.clientX, e.clientY);
  else if (f.kind === 'ring') arrow(e.clientX, e.clientY);
  else if (f.kind === 'look') { const c = (v: number) => clamp(v / 60, -1, 1); state.axes[2] = c(e.clientX - f.x); state.axes[3] = c(e.clientY - f.y); }
  else {
    // Sliding from one button on to another presses that one; a little way inside it, so that a rolling thumb does not flicker between two.
    const on = under(e.clientX, e.clientY, -5 * unit);
    if (!on.length || (on.length === f.on.length && on.every((i) => f.on.includes(i)))) return;
    f.on = on;
  }
  settle();
});
const lift = (e: PointerEvent) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  fingers.delete(e.pointerId);
  if (f.kind === 'move') { dirs = []; state.axes[0] = state.axes[1] = 0; restStick(); }
  if (f.kind === 'ring') dirs = [];
  if (f.kind === 'look') state.axes[2] = state.axes[3] = 0;
  settle();
};
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) board.addEventListener(t, lift);

for (const t of ['touchstart', 'touchmove', 'gesturestart', 'contextmenu', 'dblclick']) document.addEventListener(t, (e) => { if (!(e.target as HTMLElement).closest?.('form, .sheet, .cog')) e.preventDefault(); }, { passive: false });
addEventListener('resize', () => { letGo(); place(); });
addEventListener('blur', letGo);
document.addEventListener('visibilitychange', () => { if (document.hidden) letGo(); else void awake(); });

/** Full screen and sideways, where a web page may ask for it (not on iPhones). */
let asked = false;
function goFull() {
  if (asked) return;
  asked = true;
  const lock = (screen.orientation as (ScreenOrientation & { lock?(o: string): Promise<void> }) | undefined)?.lock;
  void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(() => lock?.call(screen.orientation, 'landscape')).catch(() => {});
  void awake();
}
/** The phone must not go dark during somebody else's turn (only on pages with https). */
async function awake() { try { await navigator.wakeLock?.request('screen'); } catch { /* not allowed */ } }

// ------------------------------------------------------------------ settings

cog.addEventListener('click', () => {
  letGo();
  const back = el('div', 'sheet'), box = el('div', 'box');
  const row = <T,>(name: string, all: [T, string][], now: () => T, set: (v: T) => void) => {
    const line = el('div', 'row'), seg = el('div', 'seg');
    const paint = () => [...seg.children].forEach((c, i) => c.setAttribute('aria-pressed', String(all[i][0] === now())));
    for (const [v, text] of all) { const b = el('button', '', text); b.addEventListener('click', () => { set(v); paint(); try { localStorage.setItem('pt.pad.v1', JSON.stringify(hands)); } catch { /* storage blocked */ } place(); }); seg.append(b); }
    paint();
    line.append(el('span', '', name), seg);
    return line;
  };
  const done = el('button', 'done', 'Done');
  done.addEventListener('click', () => back.remove());
  back.addEventListener('click', (e) => { if (e.target === back) back.remove(); });
  box.append(
    row<Hands['size']>('Button size', [[0.88, 'Small'], [1, 'Normal'], [1.14, 'Large']], () => hands.size, (v) => { hands.size = v; }),
    row<boolean>('Buttons on the', [[true, 'Left'], [false, 'Right']], () => hands.left, (v) => { hands.left = v; }),
    ...('vibrate' in navigator ? [row<boolean>('Vibration', [[true, 'On'], [false, 'Off']], () => hands.buzz, (v) => { hands.buzz = v; })] : []), done);
  back.append(box);
  root.append(back);
});

// ------------------------------------------------------------------ the screen

function say(text: string) { say2.textContent = text; root.classList.toggle('ready', !text); }

async function connect(code: string) {
  say('Connecting…');
  const t: Transport = query.get('net') === 'local' ? new BroadcastTransport() : lanInfo() ? new LanTransport() : new (await import('../platform/net/onlineTransport')).OnlineTransport();
  net = t;
  const key = phoneKey(), name = loadProfile().name, hello = (to?: string) => t.send('sys', { t: 'hello', key, name }, to);
  who.textContent = name;
  t.onPeerJoin((id) => hello(id));
  t.onPeerLeave((id) => { if (id === screenId) { screenId = ''; letGo(); say('Lost the screen. Looking for it…'); } });
  t.onMessage('sys', (m: { t?: string; n?: number; layout?: PhoneLayout } | null, from) => {
    if (m?.t === 'full') return say('Four phones are playing already.');
    if (m?.t !== 'seat' || !Array.isArray(m.layout?.buttons)) return;
    screenId = from;
    const n = clamp(Math.round(Number(m.n)) || 1, 1, 4);
    num.textContent = `P${n}`;
    root.style.setProperty('--me', PAD_COLORS[n - 1]);
    say('');
    // Never swap buttons under a thumb that is pressing one: it lets go first.
    if (JSON.stringify(m.layout) !== JSON.stringify(layout)) { letGo(); layout = m.layout!; draw(); }
    send();
  });
  t.onMessage('bin', (m: { buzz?: [number, number] } | null) => { const b = m?.buzz; if (hands.buzz && Array.isArray(b)) try { navigator.vibrate?.(Math.min(400, Math.round(Number(b[1]) * (0.4 + Number(b[0]) * 0.6)) || 0)); } catch { /* not allowed */ } });
  try { await t.join(padRoom(code)); hello(); if (!screenId) say('Looking for the screen…'); } catch (e) { say(e instanceof Error ? e.message : 'Could not connect.'); }
  // Said again until somebody answers: either side may have started first.
  setInterval(() => { if (!screenId) hello(); }, 1500);
  setInterval(() => void (async () => {
    if (!screenId) { badge.dataset.net = 'off'; return; }
    const ms = await t.ping(screenId).catch(() => -1);
    badge.dataset.net = ms < 0 || ms > 160 ? 'slow' : ms > 70 ? 'fair' : 'good';
  })(), 3000);
  addEventListener('pagehide', () => void t.leave());
}

draw();
const code = cleanScreenCode(query.get('s') ?? '');
if (code.length === 6) void connect(code);
else {
  const form = el('form', 'code'), input = el('input'), go = el('button', 'done', 'Connect');
  input.placeholder = 'CODE'; input.maxLength = 6; input.autocapitalize = 'characters'; input.autocomplete = 'off'; input.setAttribute('aria-label', 'Code shown on the screen');
  form.append(el('h1', '', 'Join the screen'), el('p', '', 'Scan the code on it with your camera, or type its last six letters.'), input, go);
  form.addEventListener('submit', (e) => { e.preventDefault(); const c = cleanScreenCode(input.value); if (c.length === 6) { form.remove(); void connect(c); } });
  root.append(form);
}
