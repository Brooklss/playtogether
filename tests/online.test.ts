import { afterAll, describe, expect, it } from 'vitest';
import { OnlineTransport, roomKeys } from '../src/platform/net/onlineTransport';
import { MqttParser, mqttPacket, type Wire } from '../src/platform/net/wire';
import { RoomSession, outranks, type LobbyState } from '../src/platform/net/session';
import type { Profile } from '../src/platform/storage';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => boolean, ms = 6000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error('timed out');
    await wait(20);
  }
}
const profile = (name: string): Profile => ({ name, color: '#ff0000', token: `tok-${name}` });

/** A pretend public relay that can lose messages or go down completely. */
class FakeRelay {
  clients = new Set<FakeWire>();
  up = true;
  loss = 0;
  setUp(up: boolean) {
    this.up = up;
    for (const c of this.clients) c.refresh();
  }
}
class FakeWire implements Wire {
  name = 'fake';
  connected = false;
  onOpen = () => {};
  onClose = () => {};
  onMessage: (topic: string, payload: Uint8Array) => void = () => {};
  topics = new Set<string>();
  /** Pulls the plug for this player only. */
  cut = false;
  constructor(private relay: FakeRelay) {
    relay.clients.add(this);
    setTimeout(() => this.refresh(), 10);
  }
  refresh() {
    const on = this.relay.up && !this.cut && this.relay.clients.has(this);
    if (on === this.connected) return;
    this.connected = on;
    if (on) this.onOpen();
    else this.onClose();
  }
  subscribe(t: string) { this.topics.add(t); }
  unsubscribe(t: string) { this.topics.delete(t); }
  publish(topic: string, payload: Uint8Array) {
    if (!this.connected) return;
    for (const c of this.relay.clients) {
      if (!c.connected || !c.topics.has(topic) || Math.random() < this.relay.loss) continue;
      setTimeout(() => c.connected && c.onMessage(topic, payload.slice()), 5 + Math.random() * 15);
    }
  }
  kick() {}
  close() {
    this.relay.clients.delete(this);
    this.connected = false;
  }
}

const open: RoomSession[] = [];
afterAll(async () => {
  for (const s of open.splice(0)) await s.leave();
});
function player(name: string, relays: FakeRelay[]) {
  let wires: FakeWire[] = [];
  const t = new OnlineTransport({ rtc: false, wires: () => (wires = relays.map((r) => new FakeWire(r))) });
  const s = new RoomSession(t, profile(name), 'racing');
  open.push(s);
  return { s, t, wires: () => wires };
}
const names = (s: RoomSession) => s.state.players.map((p) => p.name).sort().join();

describe('mqtt packets', () => {
  it('survive being split and glued together', () => {
    const a = mqttPacket(0x30, new Uint8Array(300).fill(7));
    const b = mqttPacket(0xd0, []);
    const all = new Uint8Array(a.length + b.length);
    all.set(a);
    all.set(b, a.length);
    const parser = new MqttParser();
    const got = [];
    for (let i = 0; i < all.length; i += 41) got.push(...parser.push(all.slice(i, i + 41)));
    expect(got.map((p) => [p.type, p.body.length])).toEqual([[3, 300], [13, 0]]);
  });
});

describe.concurrent('online rooms', () => {
  it('different codes never share a topic', async () => {
    const [a, b] = await Promise.all([roomKeys('ABCDEF'), roomKeys('ABCDEG')]);
    expect(a.topic).not.toBe(b.topic);
    expect(a.topic).not.toContain('ABCDEF');
  });

  it('friends meet even when one relay is down', async ({ expect }) => {
    const relays = [new FakeRelay(), new FakeRelay()];
    relays[0].up = false;
    const host = player('Host', relays);
    const guest = player('Guest', relays);
    await host.s.create('AAAAAA', 'racing', { laps: 3 });
    expect(await guest.s.join('AAAAAA')).toBe('joined');
    await until(() => names(host.s) === 'Guest,Host' && names(guest.s) === 'Guest,Host');
    expect(guest.s.state.options.laps).toBe(3);
  });

  it('delivers every important message in order on a bad connection', async ({ expect }) => {
    const relays = [new FakeRelay(), new FakeRelay()];
    const host = player('Host', relays);
    const guest = player('Guest', relays);
    await host.s.create('BBBBBB', 'racing', {});
    await guest.s.join('BBBBBB');
    for (const r of relays) r.loss = 0.3;
    const got: number[] = [];
    guest.s.onGameMessage.on((type, d) => { if (type === 'n') got.push(d); });
    for (let i = 0; i < 40; i++) host.s.sendGame('n', i);
    await until(() => got.length >= 40, 15000);
    expect(got).toEqual(Array.from({ length: 40 }, (_, i) => i));
  }, 20000);

  it('only passes on the newest fast data', async ({ expect }) => {
    const relays = [new FakeRelay()];
    const host = player('Host', relays);
    const guest = player('Guest', relays);
    await host.s.create('CCCCCC', 'racing', {});
    await guest.s.join('CCCCCC');
    const got: number[] = [];
    guest.s.onGameMessage.on((type, d) => { if (type === '__state') got.push(d[0]); });
    for (let i = 1; i <= 30; i++) {
      host.s.sendGame('__state', new Uint8Array([i]));
      await wait(16);
    }
    await until(() => got.at(-1) === 30);
    expect(got.length).toBeLessThan(20); // the relay is not flooded
    expect(got).toEqual([...got].sort((a, b) => a - b)); // never backwards
  });

  it('keeps everybody in the room through a short outage', async ({ expect }) => {
    const relays = [new FakeRelay()];
    const host = player('Host', relays);
    const guest = player('Guest', relays);
    await host.s.create('DDDDDD', 'racing', {});
    await guest.s.join('DDDDDD');
    await until(() => names(host.s) === 'Guest,Host');
    let left = 0;
    host.s.onPlayerLeave.on(() => left++);
    relays[0].setUp(false);
    guest.s.chat('still there?');
    await wait(1500);
    relays[0].setUp(true);
    await until(() => host.s.chatLog.some((m) => m.text === 'still there?'));
    expect(left).toBe(0);
  }, 10000);

  it('opens the room when nobody is there, and merges two hosts into one', async ({ expect }) => {
    const relays = [new FakeRelay()];
    const a = player('A', relays);
    const b = player('B', relays);
    // Both open the same link while they cannot see each other.
    const steps: string[] = [];
    const ja = a.s.join('EEEEEE', { aloneMs: 300, onStep: (x) => steps.push(x) });
    expect(await ja).toBe('opened');
    a.wires()[0].cut = true;
    a.wires()[0].refresh();
    expect(await b.s.join('EEEEEE', { aloneMs: 300 })).toBe('opened');
    a.wires()[0].cut = false;
    a.wires()[0].refresh();
    await until(() => names(a.s) === 'A,B' && names(b.s) === 'A,B' && a.s.state.hostId === b.s.state.hostId);
    expect([a.s.isHost, b.s.isHost].filter(Boolean).length).toBe(1);
    expect(steps).toEqual(['connecting', 'searching']);
  }, 15000);

  it('lets a player who refreshed back in with the same place', async ({ expect }) => {
    const relays = [new FakeRelay()];
    const host = player('Host', relays);
    const guest = player('Guest', relays);
    await host.s.create('FFFFFF', 'racing', {});
    await guest.s.join('FFFFFF');
    await until(() => host.s.state.players.length === 2);
    await guest.s.leave();
    await until(() => host.s.state.players.length === 1);
    const again = player('Guest', relays);
    await again.s.join('FFFFFF');
    await until(() => names(host.s) === 'Guest,Host');
    expect(host.s.state.players.find((p) => p.name === 'Guest')?.joinOrder).toBe(1);
  }, 10000);
});

describe('choosing between two hosts', () => {
  const st = (o: Partial<LobbyState>): LobbyState => ({
    hostId: 'a', epoch: 0, phase: 'lobby', gameId: 'racing', options: {}, seed: 1, sessionId: 0, players: [], nextJoinOrder: 1, since: 5, ...o,
  });
  it('a running game beats a lobby, then the older room wins', () => {
    expect(outranks(st({ phase: 'ingame' }), st({ hostId: 'b', epoch: 3 }))).toBe(true);
    expect(outranks(st({ since: 1 }), st({ hostId: 'b', since: 2 }))).toBe(true);
    expect(outranks(st({ hostId: 'b' }), st({ hostId: 'a' }))).toBe(false);
  });
});
