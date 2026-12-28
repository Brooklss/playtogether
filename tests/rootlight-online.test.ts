import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/games/rootlight/levels';
import { Rollback } from '../src/games/rootlight/net/rollback';
import { World } from '../src/games/rootlight/sim/world';
import { L, R } from '../src/games/rootlight/sim/defs';

/** Host and guest walk about for 20 s. */
export function balance(rttMs: number, relay: boolean, guestLate = 0) {
  const line: { at: number; to: number; data: Uint8Array }[] = [], oneWay = rttMs / 2 / (1000 / 60);
  let now = 0;
  const post = (to: number) => {
    let kept: Uint8Array | null = null, last = -99;
    return (data: Uint8Array) => { kept = data; if (relay && now - last < 3.7) return; last = now; line.push({ at: now + oneWay + ((now * 7919) % 13) / 13, to, data: kept }); };
  };
  const host = new Rollback(new World(LEVELS[0]), 0, 1, post(1)), guest = new Rollback(new World(LEVELS[0]), 1, 1, post(0));
  const wait = [0, 0], redone = [0, 0];
  let ahead = 0, n = 0;
  for (; now < 1500; now++) {
    for (let i = 0; i < line.length; i++) if (line[i].at <= now) { const m = line.splice(i--, 1)[0]; if (m.to) guest.receive(m.data); else host.receive(m.data); }
    const at = [host.frame, guest.frame], back = [host.stats.redone, guest.stats.redone];
    const key = (k: number) => ((now + k * 9) % 40 < 20 ? R : L);
    host.update(key(0));
    if (now >= guestLate) guest.update(key(1));
    if (now < 300) continue;
    [host, guest].forEach((r, i) => { if (r.frame === at[i]) wait[i]++; redone[i] += r.stats.redone - back[i]; });
    ahead += guest.frame - host.frame; n++;
  }
  return { ahead: ahead / n, wait, redone };
}

describe('Rootlight online', () => {
  for (const [rtt, relay] of [[80, false], [200, false], [200, true], [300, true]] as const) {
    it(`costs the guest no more than the host at ${rtt} ms${relay ? ' over the relay' : ''}`, () => {
      const b = balance(rtt, relay);
      expect(Math.abs(b.ahead)).toBeLessThan(1.6);
      expect(b.redone[1]).toBeLessThan(b.redone[0] * 1.6);
      expect(b.wait[0] + b.wait[1]).toBeLessThan(40);
    });
  }
});
