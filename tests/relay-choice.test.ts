import { expect, it } from 'vitest';
import { OnlineTransport } from '../src/platform/net/onlineTransport';
import type { Wire } from '../src/platform/net/wire';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A pretend relay with a fixed delay each way. */
class Relay {
  wires = new Set<RelayWire>();
  constructor(public delay: number) {}
}
class RelayWire implements Wire {
  name = 'fake';
  connected = false;
  onOpen = () => {};
  onClose = () => {};
  onMessage: (topic: string, payload: Uint8Array) => void = () => {};
  topics = new Set<string>();
  constructor(private relay: Relay) {
    relay.wires.add(this);
    setTimeout(() => { this.connected = true; this.onOpen(); }, 5);
  }
  subscribe(t: string) { this.topics.add(t); }
  unsubscribe(t: string) { this.topics.delete(t); }
  publish(topic: string, payload: Uint8Array) {
    for (const w of this.relay.wires) if (w.topics.has(topic)) setTimeout(() => w.onMessage(topic, payload.slice()), this.relay.delay);
  }
  kick() {}
  close() { this.relay.wires.delete(this); }
}

it('plays over the fastest relay, not the first in the list', async () => {
  const relays = [new Relay(150), new Relay(15)];
  const make = () => new OnlineTransport({ rtc: false, wires: () => relays.map((r) => new RelayWire(r)) });
  const a = make(), b = make();
  await Promise.all([a.join('FASTER'), b.join('FASTER')]);
  await wait(4500);
  const took: number[] = [];
  b.onMessage('bin', (d: Uint8Array) => took.push(performance.now() - new Float64Array(d.slice().buffer)[0]));
  for (let i = 0; i < 12; i++) { a.send('bin', new Uint8Array(new Float64Array([performance.now()]).buffer)); await wait(80); }
  await wait(250);
  await Promise.all([a.leave(), b.leave()]);
  took.sort((x, y) => x - y);
  expect(took.length).toBeGreaterThan(8);
  expect(took[took.length >> 1]).toBeLessThan(80);
}, 15000);
