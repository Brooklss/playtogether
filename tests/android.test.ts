/** The Wi-Fi server inside the Android app (LanServer.java), run on this computer against the game's own connection code. */
import { afterAll, beforeAll, describe, it } from 'vitest';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { get } from 'node:http';
import { LanTransport } from '../src/platform/net/lanTransport';
import { PadHost } from '../src/platform/pads/host';
import { emptyState, packState, padRoom } from '../src/platform/pads/wire';

const hasJava = spawnSync('javac', ['-version']).status === 0;
const until = async (ok: () => boolean, ms = 6000) => { const stop = Date.now() + ms; while (!ok()) { if (Date.now() > stop) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); } };

describe.skipIf(!hasJava)('the server in the Android app', () => {
  let dir = '', port = 0, child: ChildProcess;
  const open: LanTransport[] = [];
  const peer = () => { const t = new LanTransport(`ws://127.0.0.1:${port}/lan`); open.push(t); return t; };
  /** (fetch tidies the address first; this sends it as it is) */
  const raw = (path: string) => new Promise<number>((done, fail) => { get({ host: '127.0.0.1', port, path }, (r) => { r.resume(); done(r.statusCode!); }).on('error', fail); });

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'pt-android-'));
    mkdirSync(join(dir, 'game', 'sub'), { recursive: true });
    writeFileSync(join(dir, 'secret.txt'), 'no');
    writeFileSync(join(dir, 'game', 'index.html'), '<html><head></head><body>game</body></html>');
    writeFileSync(join(dir, 'game', 'pad.html'), '<html><head></head><body>pad</body></html>');
    writeFileSync(join(dir, 'game', 'sub', 'a.js'), 'export const a = "é";');
    const c = spawnSync('javac', ['-d', dir, 'android/src/app/playtogether/LanServer.java'], { encoding: 'utf8' });
    if (c.status) throw new Error(c.stderr);
    child = spawn('java', ['-Xmx128m', '-cp', dir, 'app.playtogether.LanServer', join(dir, 'game')], { stdio: ['pipe', 'pipe', 'inherit'] });
    port = await new Promise<number>((done, fail) => { child.once('exit', () => fail(new Error('the server stopped'))); child.stdout!.on('data', (d) => { const m = /PORT (\d+)/.exec(String(d)); if (m) done(Number(m[1])); }); });
  }, 60000);
  afterAll(async () => { for (const t of open) await t.leave(); child?.kill(); await new Promise((r) => setTimeout(r, 200)); rmSync(dir, { recursive: true, force: true }); });

  it('serves the game, tells it where it is, and nothing outside its folder', async ({ expect }) => {
    const at = `http://127.0.0.1:${port}`, home = await fetch(`${at}/?tv=1`);
    expect(home.headers.get('content-type')).toContain('text/html');
    expect(await home.text()).toMatch(/window\.__LAN__=\{"url":"http:\/\/[\d.a-z]+:\d+\/","tv":true\}/);
    const js = await fetch(`${at}/sub/a.js?x=1`);
    expect(js.headers.get('content-type')).toContain('text/javascript'); expect(await js.text()).toContain('é');
    expect((await fetch(`${at}/tv`, { redirect: 'manual' })).headers.get('location')).toBe('/?tv=1');
    expect(await fetch(`${at}/pad`).then((r) => r.text())).toContain('pad');
    for (const p of ['/nothing', '/sub', '/../secret.txt', '/%2e%2e/secret.txt', '/..%5csecret.txt', '//etc/hosts', '/%zz']) expect(await raw(p), p).toBe(404);
  });

  it('passes messages of every size on, to everyone or to one', async ({ expect }) => {
    const a = peer(), b = peer(), c = peer(), got: Record<string, any[]> = { a: [], b: [], c: [] }, gone: string[] = [];
    ([['a', a], ['b', b], ['c', c]] as const).forEach(([n, t]) => { t.onMessage('game', (m) => got[n].push(m)); });
    a.onPeerLeave((id) => gone.push(id));
    await a.join('ROOM1'); await b.join('ROOM1'); await c.join('ROOM1');
    a.send('game', { hello: 'é "quoted" \u{1F600}' });
    await until(() => got.b.length === 1 && got.c.length === 1);
    expect(got.b[0]).toEqual({ hello: 'é "quoted" \u{1F600}' }); expect(got.a).toEqual([]);
    for (const n of [100, 300, 70000, 900000]) a.send('game', 'x'.repeat(n), b.selfId);
    await until(() => got.b.length === 5);
    expect(got.b.slice(1).map((s: string) => s.length)).toEqual([100, 300, 70000, 900000]);
    expect(got.c.length).toBe(1);
    await b.leave();
    await until(() => gone.includes(b.selfId));
  });

  it('pairs a phone with the television', async ({ expect }) => {
    const host = new PadHost(peer(), 'TVTVTV'), phone = peer();
    await host.open();
    let screen = '';
    phone.onMessage('sys', (m, from) => { if (m.t === 'seat') screen = from; });
    await phone.join(padRoom('TVTVTV'));
    phone.send('sys', { t: 'hello', key: 'k', name: 'Phone' });
    await until(() => !!screen);
    const s = emptyState();
    phone.send('bin', packState(s), screen);
    s.held = 1; s.presses[0] = 1;
    phone.send('bin', packState(s), screen);
    await until(() => !!navigator.getGamepads().find((p) => p?.buttons[0].pressed));
    expect(host.list()).toEqual([{ name: 'Phone', n: 1 }]);
    await host.close();
  });
});
