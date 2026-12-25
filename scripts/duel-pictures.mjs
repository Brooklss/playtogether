/**
 * Makes the still pictures of Crownbreakers from the real 3D models, for however
 * many fighters and stages there are:
 *
 *   npm run dev                              (in one terminal)
 *   node scripts/duel-pictures.mjs           everything
 *   node scripts/duel-pictures.mjs heroes    public/hero/duel-<n>.webp       (820 x 836, transparent)
 *   node scripts/duel-pictures.mjs heroes 7  just fighter 7
 *   node scripts/duel-pictures.mjs stages    public/hero/duel-stage-<n>.webp (720 x 450)
 *
 * It opens the dev server in a hidden Chrome (or Edge) and asks the page for the
 * pictures; the drawing itself is in src/games/duel/view/selectpictures.ts.
 * Set CHROME to the browser's path if it is not found, URL if the dev server is
 * not at http://localhost:5173/, and OUT to save somewhere else first.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [what = 'all', only] = process.argv.slice(2);
const url = process.env.URL ?? 'http://localhost:5173/', out = resolve(process.env.OUT ?? 'public/hero');
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && existsSync(p));
if (!chrome) throw new Error('No Chrome found: set CHROME to its path.');
mkdirSync(out, { recursive: true });

const profile = mkdtempSync(join(tmpdir(), 'duel-pictures-'));
const browser = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--ignore-gpu-blocklist', '--window-size=1280,800', '--force-device-scale-factor=1', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
try {
  const port = await new Promise((ok, no) => {
    let text = '';
    browser.stderr.on('data', (d) => { text += d; const m = /ws:\/\/127\.0\.0\.1:(\d+)/.exec(text); if (m) ok(m[1]); });
    setTimeout(() => no(new Error('The browser did not start.')), 20000);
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
  await send('Page.navigate', { url });
  for (let i = 0; !(await run('!!window.__app').catch(() => false)); i++) { if (i > 80) throw new Error(`Nothing at ${url}: is the dev server running?`); await new Promise((r) => setTimeout(r, 250)); }
  // The best quality, whatever this computer would pick by itself.
  await run(`(async () => { const a = __app; a.settings.quality = 'high'; a.settings.dynamicResolution = false; a.core.applySettings(); await import('/src/games/duel/view/selectpictures.ts'); })()`);
  const save = (name, data) => { writeFileSync(join(out, name), Buffer.from(data.slice(data.indexOf(',') + 1), 'base64')); console.log(`${name} saved`); };
  if (what !== 'stages') {
    const list = await run(`__duelPortraits(${only === undefined ? '' : `[${Number(only)}]`})`);
    for (const [i, data] of list.entries()) {
      save(`duel-${only ?? i}.webp`, data);
      const head = await run(`(async () => { const i = new Image(); i.src = ${JSON.stringify(data)}; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; for (let y = 0; y < c.height; y++) for (let k = 0; k < c.width; k++) if (d[(y * c.width + k) * 4 + 3] > 128) return y / c.height; return 0; })()`);
      console.log(`  top of the picture's outline at ${head.toFixed(3)} (CUTOUTS in src/platform/ui/broadcast.ts wants the top of the head)`);
    }
  }
  if (what !== 'heroes') for (const [i, data] of (await run('__duelStagePictures()')).entries()) save(`duel-stage-${i}.webp`, data);
  // Ask the browser to leave by itself, so that it lets go of its temporary profile.
  void send('Browser.close').catch(() => {});
  await Promise.race([new Promise((ok) => browser.once('exit', ok)), new Promise((ok) => setTimeout(ok, 5000))]);
} finally {
  if (browser.exitCode === null) browser.kill();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the system cleans its temporary folder */ }
}
