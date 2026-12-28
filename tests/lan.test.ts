/**
 * Same-Wi-Fi play: the small server in scripts/lan.mjs and LanTransport talking
 * to it, with real sockets on this machine.
 */
import { afterAll, beforeAll, describe, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error a plain script, no types
import { startLan } from '../scripts/lan.mjs';
import { LanTransport } from '../src/platform/net/lanTransport';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean, ms = 4000) {
  const end = Date.now() + ms;
  while (!ok()) { if (Date.now() > end) throw new Error('timed out'); await wait(10); }
}

describe('same-Wi-Fi play', () => {
  let server: { port: number; url: string; close(): Promise<void> }, dist: string;
  const open: LanTransport[] = [];
  const peer = () => { const t = new LanTransport(`ws://127.0.0.1:${server.port}/lan`); open.push(t); return t; };

  beforeAll(async () => {
    dist = mkdtempSync(join(tmpdir(), 'pt-lan-'));
    writeFileSync(join(dist, 'index.html'), '<html><head><title>x</title></head><body>game</body></html>');
    writeFileSync(join(dist, 'a.js'), 'export const a = 1;');
    server = await startLan({ port: 0, dist, quiet: true });
  });
  afterAll(async () => {
    await Promise.all(open.map((t) => t.leave()));
    await server.close();
    rmSync(dist, { recursive: true, force: true });
  });

  it('serves the game and tells the page which address friends should open', async ({ expect }) => {
    const page = await fetch(`http://127.0.0.1:${server.port}/`).then((r) => r.text());
    expect(page).toContain('window.__LAN__=');
    const told = JSON.parse(/window\.__LAN__=(\{.*?\})<\/script>/.exec(page)![1]);
    expect(told.url).toMatch(/^http:\/\/[^/]+:\d+\/$/);
    expect(told.url).not.toContain('127.0.0.1');
    const js = await fetch(`http://127.0.0.1:${server.port}/a.js`);
    expect(js.headers.get('content-type')).toContain('javascript');
    expect((await fetch(`http://127.0.0.1:${server.port}/nothing`)).status).toBe(404);
    expect((await fetch(`http://127.0.0.1:${server.port}/..%2f..%2fpackage.json`)).status).not.toBe(200);
  });

  it('two players in a room see each other and exchange every kind of message', async ({ expect }) => {
    const a = peer(), b = peer();
    const got: [string, unknown, string][] = [];
    for (const ch of ['sys', 'game', 'bin'] as const) b.onMessage(ch, (d, from) => got.push([ch, d, from]));
    await a.join('ROOM01');
    await b.join('ROOM01');
    await until(() => a.peers().length === 1 && b.peers().length === 1);
    expect(a.peers()).toEqual([b.selfId]);
    expect(b.peers()).toEqual([a.selfId]);
    a.send('sys', { hello: 'there', n: 1 });
    a.send('game', ['x', 2]);
    a.send('bin', new Uint8Array([1, 2, 3, 250]));
    await until(() => got.length === 3);
    expect(got[0]).toEqual(['sys', { hello: 'there', n: 1 }, a.selfId]);
    expect(got[1]).toEqual(['game', ['x', 2], a.selfId]);
    expect(got[2][0]).toBe('bin');
    expect([...(got[2][1] as Uint8Array)]).toEqual([1, 2, 3, 250]);
    expect(await a.ping(b.selfId)).toBeGreaterThanOrEqual(0);
    expect(a.pathOf(b.selfId)).toBe('direct');
  });

  it('keeps rooms apart, sends to one player only when asked, and keeps order', async ({ expect }) => {
    const a = peer(), b = peer(), c = peer(), other = peer();
    const at = { b: [] as number[], c: [] as number[], other: [] as number[] };
    b.onMessage('game', (d) => at.b.push(d));
    c.onMessage('game', (d) => at.c.push(d));
    other.onMessage('game', (d) => at.other.push(d));
    await Promise.all([a.join('ROOM02'), b.join('ROOM02'), c.join('ROOM02'), other.join('ROOM03')]);
    await until(() => a.peers().length === 2);
    for (let i = 0; i < 200; i++) a.send('game', i);
    a.send('game', -1, c.selfId);
    a.send('game', -2, [b.selfId]);
    await until(() => at.b.length === 201 && at.c.length === 201);
    await wait(50);
    expect(at.b).toEqual([...Array.from({ length: 200 }, (_, i) => i), -2]);
    expect(at.c).toEqual([...Array.from({ length: 200 }, (_, i) => i), -1]);
    expect(at.other).toEqual([]);
    expect(other.peers()).toEqual([]);
  });

  it('tells the others when a player leaves, and carries a large snapshot whole', async ({ expect }) => {
    const a = peer(), b = peer();
    const left: string[] = [];
    let big: Uint8Array | null = null;
    a.onPeerLeave((id) => left.push(id));
    b.onMessage('bin', (d) => { big = d; });
    await a.join('ROOM04');
    await b.join('ROOM04');
    await until(() => a.peers().length === 1);
    const snapshot = Uint8Array.from({ length: 90000 }, (_, i) => (i * 7) & 255);
    a.send('bin', snapshot);
    await until(() => big !== null);
    expect(big!.length).toBe(90000);
    expect(big![89999]).toBe(snapshot[89999]);
    await b.leave();
    await until(() => left.length === 1);
    expect(left).toEqual([b.selfId]);
    expect(a.peers()).toEqual([]);
  });
});
