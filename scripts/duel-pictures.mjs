/**
 * Makes the still pictures of Crownbreakers from the real 3D models and stages,
 * for however many fighters and stages there are:
 *
 *   npm run dev                                (in one terminal)
 *   node scripts/duel-pictures.mjs             everything
 *   node scripts/duel-pictures.mjs missing     only what has no picture yet: after adding a fighter or a stage
 *   node scripts/duel-pictures.mjs heroes [n]  public/hero/duel-<n>.webp        cut-outs, transparent
 *   node scripts/duel-pictures.mjs stages [n]  public/hero/duel-stage-<n>.webp  stage cards
 *   node scripts/duel-pictures.mjs poster      public/hero/duel.webp and duel-s.webp
 *   node scripts/duel-pictures.mjs poses <n>   a sheet of poses for fighter n, to choose one from (saved in the temporary folder)
 *
 * It opens the dev server in a hidden Chrome (or Edge) and asks the page for the
 * pictures; poses, light and camera angles are in src/games/duel/view/selectpictures.ts.
 * When every fighter has a picture it also brings CUTOUTS in
 * src/platform/ui/broadcast.ts up to date, so that the menus use them.
 * Set CHROME to the browser's path if it is not found, URL if the dev server is
 * not at http://localhost:5173/, OUT to save somewhere else first (CUTOUTS then
 * stays as it is), and PROFILE to choose the browser's temporary folder.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [what = 'all', only] = process.argv.slice(2);
if (!['all', 'missing', 'heroes', 'stages', 'poster', 'poses'].includes(what)) throw new Error(`"${what}"? It is one of: all, missing, heroes [n], stages [n], poster, poses <n>.`);
const url = process.env.URL ?? 'http://localhost:5173/', out = resolve(process.env.OUT ?? 'public/hero');
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && existsSync(p));
if (!chrome) throw new Error('No Chrome found: set CHROME to its path.');
mkdirSync(out, { recursive: true });

const profile = process.env.PROFILE ? resolve(process.env.PROFILE) : mkdtempSync(join(tmpdir(), 'duel-pictures-'));
const browser = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--mute-audio', '--ignore-gpu-blocklist', '--window-size=1600,900', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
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
  const run = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  await send('Page.enable');
  // Drawn larger than the pictures are, then made smaller: clean edges.
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1.5, mobile: false });
  // Somebody saving a file while this runs must not reload the page: no live updates here.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `{ const W = WebSocket; window.WebSocket = class extends W { constructor(u, p) { super(String(p).includes('vite') ? 'ws://127.0.0.1:9/' : u, p); } }; }` });
  // The best quality, whatever this computer would pick by itself. (A file that is only half written: try again.)
  for (let go = 0; ; go++) try {
    await send('Page.navigate', { url });
    for (let i = 0; !(await run('!!window.__app').catch(() => false)); i++) { if (i > 160) throw new Error(`Nothing at ${url}: is the dev server running?`); await sleep(250); }
    await run(`(async () => { const a = __app; a.settings.quality = 'high'; a.settings.dynamicResolution = false; a.core.applySettings(); await import('/src/games/duel/view/selectpictures.ts'); })()`);
    break;
  } catch (e) { if (go >= 5) throw e; await sleep(3000); }

  const { fighters, stages, names } = await run('__duelCounts');
  let total = 0;
  const save = (file, data) => { const b = Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'); writeFileSync(file, b); total += b.length; console.log(`${file}  ${Math.round(b.length / 1024)} KB`); };
  const list = (n, name) => Array.from({ length: n }, (_, i) => i).filter((i) => (only !== undefined && what !== 'missing' ? i === Number(only) : what !== 'missing' || !existsSync(join(out, name(i)))));
  const hero = (i) => `duel-${i}.webp`, stage = (i) => `duel-stage-${i}.webp`;
  if (what === 'poses') save(join(tmpdir(), `duel-poses-${only ?? 0}.png`), await run(`__duelPoses(${Number(only ?? 0)})`));
  if (['all', 'missing', 'heroes'].includes(what)) for (const i of list(fighters, hero)) { console.log(names[0][i]); save(join(out, hero(i)), (await run(`__duelPortraits([${i}])`))[0]); }
  if (['all', 'missing', 'stages'].includes(what)) for (const i of list(stages, stage)) { console.log(names[1][i]); save(join(out, stage(i)), (await run(`__duelStagePictures([${i}])`))[0]); }
  if (what === 'all' || what === 'poster') { save(join(out, 'duel.webp'), await run('__duelPoster()')); save(join(out, 'duel-s.webp'), await run('__duelPoster(true)')); }
  console.log(`${Math.round(total / 1024)} KB in all`);

  // Tell the menus how many cut-outs there are.
  const menus = 'src/platform/ui/broadcast.ts';
  if (!process.env.OUT && existsSync(menus)) {
    let n = 0; while (n < fighters && existsSync(join(out, hero(n)))) n++;
    const text = readFileSync(menus, 'utf8'), now = text.replace(/(const CUTOUTS[^=]*= \{ duel: )\d+/, `$1${n}`);
    if (now !== text) { writeFileSync(menus, now); console.log(`CUTOUTS in ${menus}: duel is now ${n}`); }
    if (n < fighters) console.log(`No picture yet: ${names[0].slice(n).join(', ')}`);
  }
  // Ask the browser to leave by itself, so that it lets go of its temporary profile.
  void send('Browser.close').catch(() => {});
  await Promise.race([new Promise((ok) => browser.once('exit', ok)), sleep(5000)]);
} finally {
  if (browser.exitCode === null) browser.kill();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the system cleans its temporary folder */ }
}
