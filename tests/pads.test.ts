/** Phones as controllers: the messages, the virtual gamepad, and pairing over the real Wi-Fi server. */
import { afterEach, describe, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error a plain script, no types
import { startLan } from '../scripts/lan.mjs';
import { LanTransport } from '../src/platform/net/lanTransport';
import { connectedPads, padDirs } from '../src/platform/input/pads';
import { PadHost, MAX_PHONES } from '../src/platform/pads/host';
import { VirtualPad } from '../src/platform/pads/virtual';
import { BUTTONS, MENU_LAYOUT, PLAIN_LAYOUT, emptyState, packState, padRoom, readState, type PadState } from '../src/platform/pads/wire';
import { loadSettings } from '../src/platform/storage';

const press = (s: PadState, i: number) => { s.held |= 1 << i; s.presses[i] = (s.presses[i] + 1) & 255; };
const release = (s: PadState, i: number) => { s.held &= ~(1 << i); };
const over = (s: PadState) => readState(packState(s))!;

describe('controller messages', () => {
  it('arrive as they were sent', ({ expect }) => {
    const s = emptyState();
    press(s, 0); press(s, 15); s.axes = [-1, 1, 0.5, 0]; s.presses[3] = 255;
    const r = over(s);
    expect(r.held).toBe(s.held);
    expect(r.axes[0]).toBe(-1); expect(r.axes[1]).toBe(1); expect(r.axes[2]).toBeCloseTo(0.5, 1); expect(r.axes[3]).toBe(0);
    expect([...r.presses]).toEqual([...s.presses]);
  });
  it('are refused when they are something else', ({ expect }) => {
    for (const x of [null, undefined, {}, 'x', new Uint8Array(0), new Uint8Array(23), new Uint8Array(400).fill(1)]) expect(readState(x)).toBeNull();
  });
});

describe('a phone as a gamepad', () => {
  const make = () => { let t = 1000; const pad = new VirtualPad(16, () => {}, () => t); const seen = new Map<number, boolean>(), down = (i: number) => { const on = pad.buttons[i].pressed; seen.set(i, on); return on; }; return { pad, seen, down, wait: (ms: number) => { t += ms; } }; };
  /** How often button i goes down in the next `ms`, looked at 60 times a second. */
  const count = (p: ReturnType<typeof make>, i: number, ms: number) => { let n = 0, was = p.seen.get(i) ?? false; for (let t = 0; t < ms; t += 16) { p.wait(16); const now = p.down(i); if (now && !was) n++; was = now; } return n; };

  it('shows a tap whose "down" was lost on the way', ({ expect }) => {
    const p = make(), s = emptyState();
    p.pad.receive(over(s));
    press(s, 2); release(s, 2); // the message in between never arrived
    p.pad.receive(over(s));
    expect(count(p, 2, 300)).toBe(1);
    expect(p.down(2)).toBe(false);
  });
  it('shows two quick taps as two, even when the release between them was lost', ({ expect }) => {
    const p = make(), s = emptyState();
    p.pad.receive(over(s));
    press(s, 14); p.pad.receive(over(s));
    expect(p.down(14)).toBe(true);
    release(s, 14); press(s, 14); p.pad.receive(over(s));
    expect(count(p, 14, 200)).toBe(1); // up, and down again
    expect(p.down(14)).toBe(true);
  });
  it('lets go when the phone falls silent, and ignores late old messages', ({ expect }) => {
    const p = make(), s = emptyState();
    p.pad.receive(over(s));
    const old = over(s);
    press(s, 0); s.axes[0] = 1; p.pad.receive(over(s));
    expect(p.down(0)).toBe(true); expect(p.pad.axes[0]).toBe(1);
    p.wait(800);
    expect(p.down(0)).toBe(false); expect(p.pad.axes[0]).toBe(0);
    p.pad.receive(old);
    expect(count(p, 0, 300)).toBe(0);
  });
  it('does not count presses from before it was plugged in', ({ expect }) => {
    const p = make(), s = emptyState();
    s.presses.fill(77);
    p.pad.receive(over(s));
    for (let i = 0; i < BUTTONS; i++) expect(p.down(i)).toBe(false);
  });
});

describe('every game', () => {
  it('has a phone layout that one thumb can play', async ({ expect }) => {
    // (the racing game reads a test switch from the address as it loads)
    vi.stubGlobal('location', { search: '' });
    const { GAMES } = await import('../src/games/registry');
    vi.unstubAllGlobals();
    const settings = loadSettings();
    for (const l of [MENU_LAYOUT, PLAIN_LAYOUT, ...GAMES.map((g) => g.phonePad?.(settings))]) {
      if (!l) continue;
      const all = [...l.buttons, ...(l.top ?? [])];
      expect(new Set(all.map((b) => b.i)).size).toBe(all.length);
      for (const b of l.buttons) {
        expect(b.i).toBeLessThan(BUTTONS);
        // 9 mm is the least a thumb hits without looking; 48 mm from the corner is as far as it goes without letting go of the phone.
        expect(b.r * 2, b.label).toBeGreaterThanOrEqual(52);
        expect(b.x - b.r, b.label).toBeGreaterThanOrEqual(16); expect(b.y - b.r, b.label).toBeGreaterThanOrEqual(16);
        expect(Math.hypot(b.x, b.y), b.label).toBeLessThanOrEqual(310); expect(b.y + b.r, b.label).toBeLessThanOrEqual(240);
        const near = l.buttons.filter((o) => o !== b).map((o) => [Math.hypot(b.x - o.x, b.y - o.y) - b.r - o.r, o.label] as const).sort((p, q) => p[0] - q[0]);
        expect(near[0][0], `${b.label} and ${near[0][1]} overlap`).toBeGreaterThan(3); expect(near[0][0], `${b.label} stands alone`).toBeLessThan(20);
      }
    }
    // The hits and what goes with them lie side by side.
    const fight = GAMES.find((g) => g.id === 'duel')!.phonePad!(settings).buttons, of = (n: string) => fight.find((b) => b.label === n)!;
    for (const [p, q] of [['Light', 'Dodge'], ['Light', 'Heavy'], ['Light', 'Block'], ['Heavy', 'Special']]) expect(Math.hypot(of(p).x - of(q).x, of(p).y - of(q).y) - of(p).r - of(q).r, `${p} to ${q}`).toBeLessThan(22);
  });
});

describe('pairing over Wi-Fi', () => {
  const end: (() => Promise<unknown>)[] = [];
  afterEach(async () => { for (const f of end.splice(0).reverse()) await f(); });
  const until = async (ok: () => boolean, ms = 4000) => { const stop = Date.now() + ms; while (!ok()) { if (Date.now() > stop) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); } };

  it('gives each phone a seat, its presses reach the game, and a phone that returns gets its seat back', async ({ expect }) => {
    const dist = mkdtempSync(join(tmpdir(), 'pt-pads-'));
    writeFileSync(join(dist, 'index.html'), '<html><head></head><body></body></html>'); writeFileSync(join(dist, 'pad.html'), '<html><head></head><body>pad</body></html>');
    const server = await startLan({ port: 0, dist, quiet: true });
    end.push(async () => rmSync(dist, { recursive: true, force: true }), () => server.close());
    const at = `http://127.0.0.1:${server.port}`;
    expect(await fetch(`${at}/pad.html?s=ABCDEF`).then((r) => r.text())).toContain('window.__LAN__=');
    expect((await fetch(`${at}/tv`, { redirect: 'manual' })).headers.get('location')).toBe('/?tv=1');

    const link = () => new LanTransport(`ws://127.0.0.1:${server.port}/lan`);
    const host = new PadHost(link(), 'ABCDEF');
    await host.open();
    end.push(() => host.close());
    const phone = async (key: string) => {
      const t = link(), got: any[] = [];
      let screen = '';
      // (the hello of another phone goes to the whole room)
      t.onMessage('sys', (m, from) => { if (m.t !== 'hello') got.push(m); if (m.t === 'seat') screen = from; });
      await t.join(padRoom('ABCDEF'));
      t.send('sys', { t: 'hello', key, name: key });
      end.push(() => t.leave());
      await until(() => got.length > 0);
      return { t, got, send: (s: PadState) => t.send('bin', packState(s), screen) };
    };
    const a = await phone('a'), b = await phone('b');
    expect(a.got[0]).toMatchObject({ t: 'seat', n: 1 }); expect(b.got[0]).toMatchObject({ t: 'seat', n: 2 });

    const s = emptyState();
    b.send(s); press(s, 15); b.send(s);
    const right = () => connectedPads().filter((p) => padDirs(p).x === 1).map((p) => p.index);
    await until(() => right().length > 0);
    expect(right()).toEqual([17]);

    host.show({ move: 'stick', buttons: [{ i: 7, label: 'Gas', x: 27, y: 27, r: 21 }] });
    await until(() => a.got.length > 1 && b.got.length > 1);
    expect(a.got[1].layout.move).toBe('stick');

    await a.t.leave();
    await until(() => host.list().length === 1);
    expect(connectedPads().map((p) => p.index)).toEqual([17]);
    const c = await phone('c'), a2 = await phone('a');
    expect(c.got[0].n).toBe(1); // the seat was free
    expect(a2.got[0].n).toBe(3);
    const d = await phone('d'), e = await phone('e');
    expect(d.got[0].n).toBe(MAX_PHONES); expect(e.got[0]).toEqual({ t: 'full' });
  });
});
