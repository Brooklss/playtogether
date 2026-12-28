/**
 * Films a whole Crownbreakers fight, picture by picture, with the computer
 * playing both sides. Unlike duel-record.mjs it does not record while the game
 * runs at speed (a recorder that cannot keep up drops pictures, and the video
 * stutters): the page's clock is held, the game is moved on one sixtieth of a
 * second at a time, every picture is taken whole (the fight and the interface
 * over it) and put into the video at exactly its time. So the result is 60
 * even pictures a second however slow the computer is. It has no sound.
 *
 *   npm run dev                                 (in one terminal)
 *   node scripts/duel-film.mjs                  recordings/crownbreakers-fight.mp4, and -final-round beside it
 *   FIGHTER=Kiln STAGE=0 node scripts/duel-film.mjs
 *
 * Set CHROME to the browser's path if it is not found, URL if the dev server is
 * not at http://localhost:5173/, OUT for another file, QUALITY for the graphics
 * setting (high), SIZE for the picture (1920x1080), BITS for the video's bits
 * per second (16000000), and MOST for the longest video, in seconds (200).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const url = process.env.URL ?? 'http://localhost:5173/', fighter = process.env.FIGHTER ?? 'Kiln', stage = Number(process.env.STAGE ?? 0), quality = process.env.QUALITY ?? 'high', most = Number(process.env.MOST ?? 200), bits = Number(process.env.BITS ?? 16000000);
const [W, H] = (process.env.SIZE ?? '1920x1080').split('x').map(Number), FPS = 60, STEP = 1000 / FPS;
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find((p) => p && existsSync(p));
if (!chrome) throw new Error('No Chrome found: set CHROME to its path.');

/**
 * The page's clock, held: timers, animation frames and the clock itself are ours from the first line the page runs.
 * Until `freeze` they follow the real clock; after it, time passes only in `step`, and the interface's own
 * animations (CSS) are moved on by the same amount.
 */
const CLOCK = `(() => {
  const realNow = performance.now.bind(performance), realDate = Date.now.bind(Date), realRaf = window.requestAnimationFrame.bind(window), realEvery = window.setInterval.bind(window);
  let frozen = false, vnow = 0, seq = 1; const dateBase = realDate() - realNow(), now = () => (frozen ? vnow : realNow());
  performance.now = now; Date.now = () => Math.round(dateBase + now());
  const timers = new Map(), rafs = new Map();
  window.setTimeout = (fn, ms, ...args) => { const id = seq++; timers.set(id, { at: now() + Math.max(0, +ms || 0), fn, args, every: 0 }); return id; };
  window.setInterval = (fn, ms, ...args) => { const id = seq++, e = Math.max(1, +ms || 0); timers.set(id, { at: now() + e, fn, args, every: e }); return id; };
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  window.requestAnimationFrame = (fn) => { const id = seq++; rafs.set(id, fn); return id; };
  window.cancelAnimationFrame = (id) => { rafs.delete(id); };
  const due = () => { for (let guard = 0; guard < 4000; guard++) { let best = null, bid = 0; const t = now(); for (const [id, x] of timers) if (x.at <= t && (!best || x.at < best.at)) { best = x; bid = id; } if (!best) break; if (best.every) best.at += best.every; else timers.delete(bid); try { if (typeof best.fn === 'function') best.fn(...best.args); } catch (e) { console.error(e); } } };
  const frame = () => { const list = [...rafs.values()]; rafs.clear(); const t = now(); for (const fn of list) { try { fn(t); } catch (e) { console.error(e); } } };
  realEvery(() => { if (!frozen) due(); }, 4);
  const pump = () => { if (!frozen) frame(); realRaf(pump); }; realRaf(pump);
  const seen = new WeakSet();
  window.__clock = {
    freeze() { vnow = realNow(); frozen = true; for (const a of document.getAnimations()) { seen.add(a); try { a.pause(); } catch {} } },
    step(ms) {
      const end = vnow + ms;
      for (let guard = 0; guard < 400; guard++) { let next = Infinity; for (const x of timers.values()) if (x.at < next) next = x.at; if (next > end) break; vnow = Math.max(vnow, next); due(); }
      vnow = end;
      for (const a of document.getAnimations()) { if (!seen.has(a)) { seen.add(a); try { a.currentTime = 0; } catch {} } try { a.pause(); a.currentTime = (Number(a.currentTime) || 0) + ms; } catch {} }
      frame();
    },
  };
  try { Object.defineProperty(window, 'speechSynthesis', { value: undefined }); } catch {}
  const S = WebSocket; window.WebSocket = class extends S { constructor(u, p) { super(String(p).includes('vite') ? 'ws://127.0.0.1:9/' : u, p); } };
})();`;

/** The second page: it turns the pictures into H.264, as fast or as slowly as it can. */
const ENCODER = `window.__enc = (() => {
  let enc, out = [], desc = null, err = null;
  const take = () => { const list = out; out = []; let n = 0; for (const c of list) n += c.b.length; const all = new Uint8Array(n); let o = 0; for (const c of list) { all.set(c.b, o); o += c.b.length; } let s = ''; for (let i = 0; i < all.length; i += 32768) s += String.fromCharCode.apply(null, all.subarray(i, i + 32768)); const d = desc ? btoa(String.fromCharCode.apply(null, desc)) : null; return { sizes: list.map((c) => c.b.length), keys: list.map((c) => c.key), data: btoa(s), desc: d }; };
  return {
    async init(w, h, bits, fps) {
      let cfg = null;
      for (const codec of ['avc1.64002A', 'avc1.640033', 'avc1.4D402A', 'avc1.42E02A', 'avc1.42002A']) { const c = { codec, width: w, height: h, bitrate: bits, framerate: fps, latencyMode: 'quality', avc: { format: 'avc' } }; if ((await VideoEncoder.isConfigSupported(c)).supported) { cfg = c; break; } }
      if (!cfg) throw new Error('This browser has no H.264 encoder for ' + w + 'x' + h + '.');
      enc = new VideoEncoder({ output: (chunk, meta) => { const d = meta?.decoderConfig?.description; if (d) desc = new Uint8Array(d instanceof ArrayBuffer ? d : d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength)); const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b); out.push({ b, key: chunk.type === 'key' }); }, error: (e) => { err = String(e); } });
      enc.configure(cfg); return cfg.codec;
    },
    async add(b64, i, fps, key) {
      if (err) throw new Error(err);
      const bmp = await createImageBitmap(await (await fetch('data:image/jpeg;base64,' + b64)).blob()), f = new VideoFrame(bmp, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
      enc.encode(f, { keyFrame: key }); f.close(); bmp.close();
      while (enc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4));
      return take();
    },
    async end() { await enc.flush(); return take(); },
  };
})();`;

// ---- a plain MP4 with one H.264 track
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; }, u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const box = (type, ...parts) => { const body = Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p)))); return Buffer.concat([u32(body.length + 8), Buffer.from(type, 'latin1'), body]); };
const full = (type, version, flags, ...parts) => box(type, Buffer.from([version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255]), ...parts);
const MATRIX = Buffer.concat([0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].map(u32));
/** `samples`: every picture's bytes (length-prefixed H.264) and whether it is a key picture; `desc`: the decoder's settings (avcC). */
function mp4(samples, desc, w, h, fps) {
  const scale = fps * 1000, per = 1000, n = samples.length, dur = n * per, ftyp = box('ftyp', 'isom', u32(0x200), 'isomiso2avc1mp41');
  const keys = samples.map((s, i) => (s.key ? i + 1 : 0)).filter(Boolean);
  const moov = (at) => box('moov',
    full('mvhd', 0, 0, u32(0), u32(0), u32(scale), u32(dur), u32(0x10000), u16(0x100), Buffer.alloc(10), MATRIX, Buffer.alloc(24), u32(2)),
    box('trak',
      full('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(dur), Buffer.alloc(8), u16(0), u16(0), u16(0), u16(0), MATRIX, u32(w << 16), u32(h << 16)),
      box('mdia',
        full('mdhd', 0, 0, u32(0), u32(0), u32(scale), u32(dur), u16(0x55c4), u16(0)),
        full('hdlr', 0, 0, u32(0), 'vide', Buffer.alloc(12), 'VideoHandler\0'),
        box('minf',
          full('vmhd', 0, 1, Buffer.alloc(8)),
          box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
          box('stbl',
            full('stsd', 0, 0, u32(1), box('avc1', Buffer.alloc(6), u16(1), Buffer.alloc(16), u16(w), u16(h), u32(0x480000), u32(0x480000), u32(0), u16(1), Buffer.alloc(32), u16(0x18), u16(0xffff), box('avcC', desc))),
            full('stts', 0, 0, u32(1), u32(n), u32(per)),
            full('stss', 0, 0, u32(keys.length), ...keys.map(u32)),
            full('stsc', 0, 0, u32(1), u32(1), u32(n), u32(1)),
            full('stsz', 0, 0, u32(0), u32(n), ...samples.map((s) => u32(s.data.length))),
            full('stco', 0, 0, u32(1), u32(at)))))));
  const size = moov(0).length, data = Buffer.concat(samples.map((s) => s.data));
  return Buffer.concat([ftyp, moov(ftyp.length + size + 8), u32(data.length + 8), Buffer.from('mdat', 'latin1'), data]);
}

const profile = process.env.PROFILE ? resolve(process.env.PROFILE) : mkdtempSync(join(tmpdir(), 'duel-film-'));
const browser = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--mute-audio', '--ignore-gpu-blocklist', `--window-size=${W + 40},${H + 200}`, '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
try {
  const port = await new Promise((ok, no) => {
    let text = '';
    browser.stderr.on('data', (d) => { text += d; const m = /ws:\/\/127\.0\.0\.1:(\d+)/.exec(text); if (m) ok(m[1]); });
    setTimeout(() => no(new Error('The browser did not start.')), 30000);
  });
  /** A page of the browser to talk to. */
  const open = async () => {
    const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(), ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((ok) => { ws.onopen = ok; });
    let id = 0; const waiting = new Map();
    ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
    const send = (method, params = {}) => new Promise((ok, no) => { waiting.set(++id, (m) => (m.error ? no(new Error(m.error.message)) : ok(m.result))); ws.send(JSON.stringify({ id, method, params })); });
    const run = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
    return { tab, send, run };
  };
  const game = await open(), coder = await open();
  const { send, run } = game;
  const press = async (find) => {
    const at = await run(`(() => { const b = ${find}; if (!b) return null; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    if (!at) return false;
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 });
    return true;
  };
  await send('Page.enable');
  await send('Page.bringToFront');
  // The inside of the window is exactly the picture.
  const { windowId } = await send('Browser.getWindowForTarget', { targetId: game.tab.id });
  let bw = W + 40, bh = H + 200;
  for (let go = 0; go < 5; go++) {
    await send('Browser.setWindowBounds', { windowId, bounds: { width: bw, height: bh } });
    await sleep(300);
    const [iw, ih] = await run('[innerWidth, innerHeight]');
    if (iw === W && ih === H) break;
    bw += W - iw; bh += H - ih;
  }
  await send('Page.addScriptToEvaluateOnNewDocument', { source: CLOCK });
  await send('Page.navigate', { url: `${url}?crownbreakers=menu` });
  for (let i = 0; !(await run('!!window.__app').catch(() => false)); i++) { if (i > 200) throw new Error(`Nothing at ${url}: is the dev server running?`); await sleep(250); }
  await sleep(2500);
  console.log('page:', (await run('[innerWidth, innerHeight]')).join('x'), await run(`(() => { const a = __app; a.settings.quality = ${JSON.stringify(quality)}; a.settings.dynamicResolution = false; a.core.applySettings(a.settings); return a.core.gpu + ' / ' + a.core.preset.name; })()`));
  if (!(await press(`[...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(fighter)})`))) console.log(`no "${fighter}" on the menu: whoever is chosen plays`);
  await sleep(400);
  // (the encoder only exists on a page from a trusted address: any small file of the dev server will do)
  await coder.send('Page.enable'); await coder.send('Page.navigate', { url: `${url}package.json` }); await sleep(1200);
  await coder.run(ENCODER);
  console.log('encoder:', await coder.run(`__enc.init(${W}, ${H}, ${bits}, ${FPS})`));

  await run(`(() => { window.__stage = null; __app.enterRoom('solo', 'FILM' + Math.floor(Math.random() * 9000 + 1000), 'duel', null, { alone: 'cpu', stage: ${stage} }); })()`);
  for (let i = 0; (await run('__app.game?.at')) !== 'select'; i++) { if (i > 240) throw new Error('The fighter select never came.'); await sleep(250); }
  await sleep(2500);
  if (!(await press(`[...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Confirm')`))) throw new Error('No Confirm button on the fighter select.');
  for (let i = 0; !(await run(`__app.game?.at === 'fight' && !!__app.game.sim`)); i++) { if (i > 2400) throw new Error('The fight never started.'); await sleep(40); }
  // From here on time is ours. The player's side goes to the computer too, as good as the one it meets.
  console.log('fight:', await run(`(async () => {
    __clock.freeze();
    const { cpuInput, newCpuMemory } = await import('/src/games/duel/sim/ai.ts'), g = __app.game, was = g.inputFor.bind(g), mem = newCpuMemory(20261228);
    g.inputFor = (s) => (s === 0 && g.sim ? cpuInput(g.sim.state, 0, g.skill, mem) : was(s));
    return __stage ? __stage.view.models.map((m) => m.info.name).join(' v ') : 'started';
  })()`));

  const samples = [], t0 = Date.now();
  let desc = null, pending = null, round = -1, lastRound = 0, over = 0, i = 0;
  const got = (r) => { if (r.desc) desc = Buffer.from(r.desc, 'base64'); const all = Buffer.from(r.data, 'base64'); let o = 0; r.sizes.forEach((n, k) => { samples.push({ data: all.subarray(o, o + n), key: r.keys[k] }); o += n; }); };
  for (; i < most * FPS; i++) {
    const [phase, r] = await run(`(() => { __clock.step(${STEP}); const s = __app.game?.sim?.state; return s ? [s.phase, s.round] : ['gone', -1]; })()`);
    const shot = (await send('Page.captureScreenshot', { format: 'jpeg', quality: 93, optimizeForSpeed: true })).data;
    // A new round begins on a picture that stands by itself, so that the last one can be cut off cleanly.
    const fresh = r !== round && r >= 0; if (fresh) { round = r; lastRound = i; }
    if (pending) got(await pending);
    pending = coder.run(`__enc.add(${JSON.stringify(shot)}, ${i}, ${FPS}, ${fresh || i % 120 === 0})`);
    if (phase === 'matchEnd' || phase === 'gone') over++;
    if (over >= 7 * FPS) { i++; break; }
    if (i % 300 === 299) console.log(`  ${((i + 1) / FPS).toFixed(0)} s filmed in ${Math.round((Date.now() - t0) / 1000)} s (${phase}, round ${r})`);
  }
  if (pending) got(await pending);
  got(await coder.run('__enc.end()'));
  if (!desc || samples.length !== i) throw new Error(`The encoder gave ${samples.length} pictures for ${i}${desc ? '' : ', and no settings'}.`);
  const out = resolve(process.env.OUT ?? 'recordings/crownbreakers-fight.mp4');
  mkdirSync(dirname(out), { recursive: true });
  const save = (file, list) => { const b = mp4(list, desc, W, H, FPS); writeFileSync(file, b); console.log(`${file}  ${(list.length / FPS).toFixed(1)} s  ${(b.length / 1048576).toFixed(1)} MB`); };
  save(out, samples);
  if (lastRound > 0 && samples[lastRound]?.key) save(out.replace(/(\.[a-z0-9]+)$/i, '-final-round$1'), samples.slice(lastRound));
  console.log(`took ${Math.round((Date.now() - t0) / 1000)} s`);
  void send('Browser.close').catch(() => {});
  await Promise.race([new Promise((ok) => browser.once('exit', ok)), sleep(5000)]);
} finally {
  if (browser.exitCode === null) browser.kill();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the system cleans its temporary folder */ }
}
