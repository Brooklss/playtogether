/**
 * Records a whole Crownbreakers fight as a video file, with the computer
 * playing both sides: the walk-ons, the rounds, the finish and the result card.
 *
 *   npm run dev                                   (in one terminal)
 *   node scripts/duel-record.mjs                  recordings/crownbreakers-fight.mp4
 *   FIGHTER=Kiln STAGE=0 node scripts/duel-record.mjs
 *
 * It opens the dev server in a hidden Chrome (or Edge), starts a match against
 * the computer, hands the player's side to the computer too, and records the
 * tab (picture, interface and sound) with the browser's own recorder.
 * Set CHROME to the browser's path if it is not found, URL if the dev server is
 * not at http://localhost:5173/, OUT for another file, QUALITY for the graphics
 * setting (high), SIZE for the picture (1920x1080), BITS for the video's bits per
 * second (14000000), and MOST for the longest it may run, in seconds (210).
 * Beside the whole fight it saves its last round by itself, recorded at the
 * same time and not cut out of the other: <name>-final-round.<ext>.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const url = process.env.URL ?? 'http://localhost:5173/', fighter = process.env.FIGHTER ?? 'Kiln', stage = Number(process.env.STAGE ?? 0), quality = process.env.QUALITY ?? 'high', most = Number(process.env.MOST ?? 210), bits = Number(process.env.BITS ?? 14000000);
const [W, H] = (process.env.SIZE ?? '1920x1080').split('x').map(Number);
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find((p) => p && existsSync(p));
if (!chrome) throw new Error('No Chrome found: set CHROME to its path.');

const profile = process.env.PROFILE ? resolve(process.env.PROFILE) : mkdtempSync(join(tmpdir(), 'duel-record-'));
const browser = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--ignore-gpu-blocklist', `--window-size=${W + 40},${H + 200}`, '--auto-accept-this-tab-capture', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
try {
  const port = await new Promise((ok, no) => {
    let text = '';
    browser.stderr.on('data', (d) => { text += d; const m = /ws:\/\/127\.0\.0\.1:(\d+)/.exec(text); if (m) ok(m[1]); });
    setTimeout(() => no(new Error('The browser did not start.')), 30000);
  });
  const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((ok) => { ws.onopen = ok; });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  const send = (method, params = {}) => new Promise((ok, no) => { waiting.set(++id, (m) => (m.error ? no(new Error(m.error.message)) : ok(m.result))); ws.send(JSON.stringify({ id, method, params })); });
  const run = async (expression, userGesture = false) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  /** A real press of the mouse on something the page finds: sound may only start after one. */
  const press = async (find) => {
    const at = await run(`(() => { const b = ${find}; if (!b) return null; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    if (!at) return false;
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 });
    return true;
  };
  await send('Page.enable');
  // The recorder takes the window as it really is: its inside must be exactly the picture's size, or the video comes out squashed.
  const { windowId } = await send('Browser.getWindowForTarget', { targetId: tab.id });
  let bw = W + 40, bh = H + 200;
  for (let go = 0; go < 5; go++) {
    await send('Browser.setWindowBounds', { windowId, bounds: { width: bw, height: bh } });
    await sleep(300);
    const [iw, ih] = await run('[innerWidth, innerHeight]');
    if (iw === W && ih === H) break;
    bw += W - iw; bh += H - ih;
  }
  console.log('window inside:', (await run('[innerWidth, innerHeight, devicePixelRatio]')).join(' x '));
  // No live updates while it records, and no spoken calls: those come out of the computer's own voice, past the recording.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `{ const S = WebSocket; window.WebSocket = class extends S { constructor(u, p) { super(String(p).includes('vite') ? 'ws://127.0.0.1:9/' : u, p); } }; try { Object.defineProperty(window, 'speechSynthesis', { value: undefined }); } catch {} }` });
  await send('Page.navigate', { url: `${url}?crownbreakers=menu` });
  for (let i = 0; !(await run('!!window.__app').catch(() => false)); i++) { if (i > 200) throw new Error(`Nothing at ${url}: is the dev server running?`); await sleep(250); }
  await sleep(2500);
  console.log('page:', await run(`(() => { const a = __app; a.settings.quality = ${JSON.stringify(quality)}; a.settings.dynamicResolution = false; a.core.applySettings(a.settings); return a.core.gpu + ' / ' + a.core.preset.name; })()`));
  if (!(await press(`[...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(fighter)})`))) console.log(`no "${fighter}" on the menu: whoever is chosen plays`);
  await sleep(400);

  // The recorder first, so that the walk-ons are in it.
  const kind = await run(`(async () => {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 60 }, width: { ideal: ${W} }, height: { ideal: ${H} } }, audio: { suppressLocalAudioPlayback: true }, preferCurrentTab: true });
    const type = [${JSON.stringify(process.env.CODEC ?? '')}, 'video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => t && MediaRecorder.isTypeSupported(t));
    const make = () => { const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: ${bits}, audioBitsPerSecond: 192000 }), parts = []; rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); }; return { rec, parts, done: new Promise((ok) => { rec.onstop = ok; }) }; };
    const whole = make();
    // A round by itself: begun again at every round, so that what is left at the end is the last one.
    window.__rec = { ...whole, stream, type, round: null, again() { const was = this.round; if (was && was.rec.state !== 'inactive') was.rec.stop(); this.round = make(); this.round.rec.start(1000); } };
    // How smoothly it ran while it was recorded.
    window.__fps = { n: 0, late: 0, last: 0 }; const tick = (t) => { const f = window.__fps; if (f.last && t - f.last > 25) f.late++; f.n++; f.last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
    const set = stream.getVideoTracks()[0].getSettings();
    return type + ' / ' + set.width + 'x' + set.height + ' / sound tracks: ' + stream.getAudioTracks().length;
  })()`, true);
  console.log('recorder:', kind);

  await run(`(() => { window.__stage = null; __app.enterRoom('solo', 'REC' + Math.floor(Math.random() * 9000 + 1000), 'duel', null, { alone: 'cpu', stage: ${stage} }); })()`);
  for (let i = 0; (await run('__app.game?.at')) !== 'select'; i++) { if (i > 240) throw new Error('The fighter select never came.'); await sleep(250); }
  await sleep(1500);
  await run('__rec.rec.start(1000)');
  await sleep(1800);
  if (!(await press(`[...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Confirm')`))) throw new Error('No Confirm button on the fighter select.');
  for (let i = 0; !(await run(`__app.game?.at === 'fight' && !!__app.game.sim`)); i++) { if (i > 240) throw new Error('The fight never started.'); await sleep(250); }
  // The player's side goes to the computer too, as good as the one it meets.
  console.log('fight:', await run(`(async () => {
    const { cpuInput, newCpuMemory } = await import('/src/games/duel/sim/ai.ts'), g = __app.game, was = g.inputFor.bind(g), mem = newCpuMemory(20261228);
    g.inputFor = (s) => (s === 0 && g.sim ? cpuInput(g.sim.state, 0, g.skill, mem) : was(s));
    return __stage ? __stage.view.models.map((m) => m.info.name).join(' v ') : 'started';
  })()`));
  await run('__fps.n = __fps.late = 0');
  const t0 = Date.now();
  let over = 0, round = -1;
  for (;;) {
    await sleep(250);
    const [s, r] = await run(`(() => { const s = __app.game?.sim?.state; return s ? [s.phase + ' r' + s.round + ' ' + s.fighters.map((f) => Math.round(f.health)).join('/'), s.round] : ['gone', -1]; })()`);
    if (r !== round && r >= 0) { round = r; await run('__rec.again()'); }
    if (s.startsWith('matchEnd') || s === 'gone') over++;
    if (over >= 40 || (Date.now() - t0) / 1000 > most) { console.log('end:', s, `after ${Math.round((Date.now() - t0) / 1000)} s`); break; }
  }
  const secs = (Date.now() - t0) / 1000;
  console.log('ran at:', await run(`(() => { const f = __fps; return Math.round(f.n / ${secs}) + ' pictures a second, ' + (100 * f.late / Math.max(1, f.n)).toFixed(1) + '% of them late'; })()`));
  const ext = kind.startsWith('video/mp4') ? 'mp4' : 'webm', out = resolve(process.env.OUT ?? `recordings/crownbreakers-fight.${ext}`);
  mkdirSync(dirname(out), { recursive: true });
  /** Stop one recorder and bring what it holds over here, a few megabytes at a time. */
  const fetchOut = async (which, file) => {
    const size = await run(`(async () => { const r = ${which}; if (!r) return 0; if (r.rec.state !== 'inactive') r.rec.stop(); await r.done; window.__blob = new Blob(r.parts, { type: __rec.type }); return window.__blob.size; })()`), bufs = [];
    if (!size) return;
    for (let at = 0; at < size; at += 3 << 20) bufs.push(Buffer.from(await run(`(async () => { const b = new Uint8Array(await __blob.slice(${at}, ${at + (3 << 20)}).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return btoa(s); })()`), 'base64'));
    writeFileSync(file, Buffer.concat(bufs));
    console.log(`${file}  ${(size / 1048576).toFixed(1)} MB`);
  };
  await fetchOut('__rec', out);
  await fetchOut('__rec.round', out.replace(/(\.[a-z0-9]+)$/i, '-final-round$1'));
  await run('__rec.stream.getTracks().forEach((t) => t.stop())');
  void send('Browser.close').catch(() => {});
  await Promise.race([new Promise((ok) => browser.once('exit', ok)), sleep(5000)]);
} finally {
  if (browser.exitCode === null) browser.kill();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the system cleans its temporary folder */ }
}
