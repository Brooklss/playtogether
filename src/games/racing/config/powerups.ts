/**
 * Power-ups, defined as data. To add a new power-up that reuses an existing
 * behaviour (`kind`), just add an entry here. For a brand new behaviour, add
 * the kind to `PowerupKind` and a handler in `sim/items.ts`.
 *
 * `weight` controls how often a player gets it from an item box, depending on
 * race position: `front` applies to the leader, `back` to the last place, and
 * positions in between are interpolated. Higher `back` = catch-up item.
 */
export type PowerupKind = 'boost' | 'missile' | 'shield' | 'trap' | 'shockwave' | 'surge';

export interface PowerupDef {
  id: string;
  name: string;
  /** Emoji shown in the HUD item slot. */
  icon: string;
  /** Colour for effects. */
  color: string;
  kind: PowerupKind;
  /** How many times it can be used before the slot empties. */
  uses: number;
  weight: { front: number; back: number };
  /** Kind-specific tuning. */
  params: Record<string, number>;
  description: string;
}

export const POWERUPS: PowerupDef[] = [
  {
    id: 'nitro', name: 'Nitro', icon: '🔥', color: '#ff9f1c', kind: 'boost', uses: 1,
    weight: { front: 3, back: 1.5 }, params: { duration: 1.4, power: 1.05 },
    description: 'A short burst of speed.',
  },
  {
    id: 'triple-nitro', name: 'Triple Nitro', icon: '⚡', color: '#ffd23f', kind: 'boost', uses: 3,
    weight: { front: 0.3, back: 2.5 }, params: { duration: 1.1, power: 1.05 },
    description: 'Three speed bursts.',
  },
  {
    id: 'missile', name: 'Homing Missile', icon: '🚀', color: '#ff4d4d', kind: 'missile', uses: 1,
    weight: { front: 1.2, back: 3 }, params: { speed: 78, turnRate: 4, life: 7, radius: 2.6, spin: 1.3 },
    description: 'Locks on to the car ahead of you.',
  },
  {
    id: 'shield', name: 'Bubble Shield', icon: '🛡️', color: '#3a86ff', kind: 'shield', uses: 1,
    weight: { front: 3, back: 1 }, params: { duration: 9 },
    description: 'Blocks one hit.',
  },
  {
    id: 'oil', name: 'Oil Slick', icon: '🛢️', color: '#3d2b56', kind: 'trap', uses: 1,
    weight: { front: 4, back: 0.4 }, params: { life: 30, radius: 2.8, spin: 1.0, armDelay: 0.6 },
    description: 'Drop it behind you. Cars that drive over it spin out.',
  },
  {
    id: 'shockwave', name: 'Shockwave', icon: '💥', color: '#8338ec', kind: 'shockwave', uses: 1,
    weight: { front: 0.6, back: 2.2 }, params: { radius: 30, spin: 1.1 },
    description: 'Spins out every nearby car.',
  },
  {
    id: 'comet', name: 'Comet Surge', icon: '☄️', color: '#2ec4b6', kind: 'surge', uses: 1,
    weight: { front: 0, back: 3.5 }, params: { duration: 3.6, power: 1.18 },
    description: 'Catch-up item: a long, invincible super boost. Only for players at the back.',
  },
];

/** Weighted pick for a race position. posFrac 0 = leader, 1 = last. */
export function pickPowerup(posFrac: number, rand: () => number): number {
  const w = POWERUPS.map((p) => Math.max(0, p.weight.front + (p.weight.back - p.weight.front) * posFrac));
  const total = w.reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (let i = 0; i < w.length; i++) {
    r -= w[i];
    if (r <= 0 && w[i] > 0) return i;
  }
  return w.findIndex((x) => x > 0);
}
