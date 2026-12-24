import { describe, expect, it } from 'vitest';
import { BinReader, BinWriter } from '../src/platform/net/codec';
import { MemoryHub, MemoryTransport } from '../src/platform/net/memoryTransport';
import { RoomSession, makeRoomCode, normalizeRoomCode, packBinary, unpackBinary } from '../src/platform/net/session';
import type { Profile } from '../src/platform/storage';

const flush = () => new Promise((r) => setTimeout(r, 0));
const profile = (name: string): Profile => ({ name, color: '#ff0000', token: `tok-${name}` });

describe('binary codec', () => {
  it('round-trips all field types', () => {
    const w = new BinWriter(4); // small on purpose: must grow
    w.u8(250).i8(-100).u16(60000).i16(-30000).u32(4_000_000_000).f32(3.25).q16(1.234, 0.001).qi16(-2.5, 0.01).str('héllo 🚗');
    const r = new BinReader(w.finish());
    expect(r.u8()).toBe(250);
    expect(r.i8()).toBe(-100);
    expect(r.u16()).toBe(60000);
    expect(r.i16()).toBe(-30000);
    expect(r.u32()).toBe(4_000_000_000);
    expect(r.f32()).toBe(3.25);
    expect(r.q16(0.001)).toBeCloseTo(1.234, 3);
    expect(r.qi16(0.01)).toBeCloseTo(-2.5, 2);
    expect(r.str()).toBe('héllo 🚗');
    expect(r.remaining).toBe(0);
  });

  it('packs typed binary game messages', () => {
    const m = unpackBinary(packBinary('rc:in', new Uint8Array([1, 2, 3])));
    expect(m?.type).toBe('rc:in');
    expect([...m!.payload]).toEqual([1, 2, 3]);
  });
});

describe('room codes', () => {
  it('are 6 unambiguous characters', () => {
    for (let i = 0; i < 50; i++) expect(makeRoomCode()).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(normalizeRoomCode(' ab-c d12 ')).toBe('ABCD12');
  });
});

describe('RoomSession', () => {
  async function room(n: number) {
    const hub = new MemoryHub();
    const sessions: RoomSession[] = [];
    const host = new RoomSession(new MemoryTransport(hub, 'host'), profile('Host'), 'racing');
    await host.create('ROOM01', 'racing', { laps: 2 });
    sessions.push(host);
    for (let i = 1; i < n; i++) {
      const s = new RoomSession(new MemoryTransport(hub, `p${i}`), profile(`P${i}`), 'racing');
      await s.join('ROOM01');
      sessions.push(s);
    }
    await flush();
    return sessions;
  }

  it('starts again for a player whose page reloaded during the start', async () => {
    const [host, a] = await room(2);
    const hub = (host.transport as unknown as { hub: MemoryHub }).hub;
    let starts = 0;
    host.onGameStart.on(() => starts++);
    host.startGame();
    await flush();
    await a.leave();
    const again = new RoomSession(new MemoryTransport(hub, 'p1b'), profile('P1'), 'racing');
    await again.join('ROOM01');
    await flush();
    expect(again.state.phase).toBe('ingame');
    again.startWithMe();
    await flush();
    expect(starts).toBe(2);
    expect(again.state.sessionId).toBe(2);
    // Nobody can restart a game they are already part of.
    again.startWithMe();
    await flush();
    expect(starts).toBe(2);
  });

  it('starts from the lobby when the player who pressed Start is back', async () => {
    const [host, a] = await room(2);
    a.startWithMe();
    await flush();
    expect(host.state.phase).toBe('ingame');
    expect(a.state.phase).toBe('ingame');
  });

  it('joins players and syncs the lobby', async () => {
    const [host, a, b] = await room(3);
    expect(host.state.players.map((p) => p.name).sort()).toEqual(['Host', 'P1', 'P2']);
    expect(a.state.hostId).toBe('host');
    expect(b.state.players.length).toBe(3);
    expect(a.isHost).toBe(false);
  });

  it('gives players with the same name a number suffix', async () => {
    const hub = new MemoryHub();
    const host = new RoomSession(new MemoryTransport(hub, 'host'), profile('Sam'), 'racing');
    await host.create('ROOM02', 'racing', {});
    const twin = new RoomSession(new MemoryTransport(hub, 'p1'), profile('Sam'), 'racing');
    await twin.join('ROOM02');
    await flush();
    expect(host.state.players.map((p) => p.name).sort()).toEqual(['Sam', 'Sam 2']);
  });

  it('syncs ready state, options and game start', async () => {
    const [host, a] = await room(2);
    let started = 0;
    a.onGameStart.on(() => started++);
    expect(host.player('p1')?.ready).toBe(true); // nobody has to press "ready"
    a.setReady(false);
    await flush();
    expect(host.player('p1')?.ready).toBe(false);
    host.configure('racing', { laps: 4 });
    host.startGame();
    await flush();
    expect(a.state.options.laps).toBe(4);
    expect(a.state.phase).toBe('ingame');
    expect(started).toBe(1);
  });

  it('delivers chat to everyone', async () => {
    const [host, a, b] = await room(3);
    a.chat('hello <b>there</b>');
    await flush();
    expect(host.chatLog.some((m) => m.text === 'hello <b>there</b>' && m.name === 'P1')).toBe(true);
    expect(b.chatLog.some((m) => m.fromId === 'p1')).toBe(true);
  });

  it('migrates the host to the longest-connected player', async () => {
    const [host, a, b] = await room(3);
    let changed = '';
    b.onHostChanged.on((id) => (changed = id));
    await host.leave();
    await flush();
    expect(a.isHost).toBe(true);
    expect(b.state.hostId).toBe('p1');
    expect(changed).toBe('p1');
    expect(a.state.players.map((p) => p.id).sort()).toEqual(['p1', 'p2']);
  });

  it('routes game messages (json + binary)', async () => {
    const [host, a] = await room(2);
    const got: unknown[] = [];
    host.onGameMessage.on((type, data, from) => got.push([type, data instanceof Uint8Array ? [...data] : data, from]));
    a.sendGame('vote', { mapId: 'snow' }, 'host');
    a.sendGame('rc:in', new Uint8Array([9, 8]), 'host');
    await flush();
    expect(got).toEqual([['vote', { mapId: 'snow' }, 'p1'], ['rc:in', [9, 8], 'p1']]);
  });

  it('gives a reconnecting player their old join order', async () => {
    const hub = new MemoryHub();
    const host = new RoomSession(new MemoryTransport(hub, 'host'), profile('Host'), 'racing');
    await host.create('R2', 'racing', {});
    const a = new RoomSession(new MemoryTransport(hub, 'a1'), profile('A'), 'racing');
    await a.join('R2');
    const b = new RoomSession(new MemoryTransport(hub, 'b1'), profile('B'), 'racing');
    await b.join('R2');
    await flush();
    const order = host.player('a1')!.joinOrder;
    await a.leave();
    await flush();
    const a2 = new RoomSession(new MemoryTransport(hub, 'a2'), profile('A'), 'racing');
    await a2.join('R2');
    await flush();
    expect(host.player('a2')?.joinOrder).toBe(order);
    expect(host.player('a2')?.token).toBe('tok-A');
  });
});
