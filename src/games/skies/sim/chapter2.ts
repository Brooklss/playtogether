/**
 * Chapter 2: "The Starlight Citadel".
 *
 * High above the twilight cloud sea, the Astral Automaton guards the Citadel's
 * resonance spires. Features twin pendulum sweepers, timed stomp-vent vaults,
 * multi-tier cracked spires, shadow puppet theatre, and a 4-phase boss fight.
 */
import type { BodyDef, LevelDef, PropDef, Style, Vec3 } from './types';

function blk(x: number, top: number, z: number, w: number, d: number, h = 2, style: Style = 'stone', extra: Partial<BodyDef> = {}): BodyDef {
  return { pos: [x, top - h / 2, z], size: [w, h, d], style, ...extra };
}
const isle = (x: number, top: number, z: number, w: number, d: number, h = 4, extra: Partial<BodyDef> = {}) => blk(x, top, z, w, d, h, 'grass', extra);
const spring = (x: number, floor: number, z: number, power = 16.5): BodyDef =>
  blk(x, floor + 0.35, z, 2.2, 2.2, 0.35, 'rubber', { bounce: power });

const P2 = -208;

const bodies: BodyDef[] = [
  // ---- 0: Moonlit Arrival
  isle(0, 0, 0, 24, 24, 5),
  spring(9, 0, -4, 18.5),
  blk(19, 4.5, -6, 10, 10, 2.5, 'crystal'),
  blk(13, 2.2, 2, 10, 3.6, 0.8, 'wood'),
  blk(0, 1.0, -16, 5, 5, 1.2, 'crystal'),
  blk(-4, 2.0, -23, 5, 5, 1.2, 'wood'),
  blk(3, 2.8, -30, 5, 5, 1.2, 'crystal'),

  // ---- 1: Twin Pendulums
  isle(0, 3, -43, 22, 17, 5),
  blk(-10.5, 10, -43, 1, 17, 7), blk(10.5, 10, -43, 1, 17, 7),
  blk(-7.5, 10, -51.5, 11, 1, 7), blk(7.5, 10, -51.5, 11, 1, 7),
  blk(0, 10, -51.5, 4, 1, 2.5),
  blk(0, 7.5, -51.5, 4, 1, 4.5, 'gate', { id: 'c2_gate1', door: { when: 'c2_p1&c2_p2', offset: [0, 4.6, 0], latch: true, speed: 3.2 } }),
  // Causeway with two spinning freezable blades
  blk(0, 3, -64, 7.5, 24, 1.6, 'stone'),
  blk(0, 4.1, -59, 13, 0.65, 0.5, 'metal', { spin: { speed: 1.85 }, freezable: true, hazard: 'knock' }),
  blk(0, 4.1, -67, 13, 0.65, 0.5, 'metal', { spin: { speed: -2.0 }, freezable: true, hazard: 'knock' }),

  // ---- 2: The Resonance Vault
  blk(0, 3, -84, 24, 18, 4, 'stone'),
  blk(-11.5, 14, -84, 1, 18, 12), blk(11.5, 14, -84, 1, 18, 12),
  isle(0, 11, -104, 24, 20, 8),
  blk(-6, 3.3, -93, 4.2, 4.2, 0.6, 'brass', { id: 'c2_lift1', door: { when: 'c2_lift1', offset: [0, 7.75, 0], speed: 2.8 } }),
  // Secret high crystal balcony powered by timed stomp switch
  blk(18, 17, -104, 10, 10, 2, 'crystal'),

  // ---- 3: Sky-Skiff Crossing
  blk(0, 11, -118, 4.6, 4.6, 0.7, 'brass', { move: { to: [0, 0, -9], period: 5 } }),
  blk(0, 11, -135, 3.4, 14, 0.7, 'brass', { spin: { speed: 0.85 }, freezable: true }),
  { pos: [0, 10.2, -135], size: [4, 1, 4], shape: 'cyl', style: 'gear', ghost: true },
  blk(0, 11, -152, 18, 14, 4, 'stone'),
  blk(5, 17.2, -154, 5, 5, 0.8, 'wood'),
  blk(0, -10, -170, 4, 26, 0.7, 'brass', { id: 'c2_bridge1', door: { when: 'c2_bridge1', offset: [0, 21, 0], speed: 11, latch: true } }),

  // ---- 4: The Shattered Spire (3 cracked floors!)
  blk(0, 11, -192, 18, 18, 1, 'crack', { crack: true }),
  blk(0, 5, -192, 18, 18, 1, 'crack', { crack: true }),
  blk(0, -1, -192, 18, 18, 1, 'crack', { crack: true }),
  blk(0, -7, -192, 18, 18, 2, 'stone'),
  blk(-9.5, 14, -192, 1, 19, 23), blk(9.5, 14, -192, 1, 19, 23),
  blk(0, 10, -182.5, 20, 1, 18),
  blk(-5.75, 14, -201.5, 7.5, 1, 23), blk(5.75, 14, -201.5, 7.5, 1, 23),
  blk(0, 14, -201.5, 4, 1, 17),
  blk(0, -3, -201.5, 4, 1, 4, 'gate', { id: 'c2_gate2', door: { when: 'c2_gate2', offset: [0, 4.2, 0], speed: 3, latch: true } }),
  blk(6.5, -0.5, -197, 3.6, 3.6, 0.8, 'wood'),

  // ---- 5: Shadow Puppet Theatre (2D along -x, z = P2)
  blk(0, -7, -205, 8, 10, 2, 'paperC'),
  blk(-8, -7, P2, 5, 6, 2, 'paper'),
  blk(-14, -7, P2, 6, 6, 2, 'paperB'),
  blk(-20, -6, P2, 2.8, 4, 0.6, 'paperC', { blink: { period: 3, on: 1.75 }, freezable: true }),
  blk(-24.5, -5, P2, 2.8, 4, 0.6, 'paper', { blink: { period: 3, on: 1.75, phase: 0.5 }, freezable: true }),
  blk(-29, -6, P2, 2.8, 4, 0.6, 'paperC', { blink: { period: 3, on: 1.75 }, freezable: true }),
  blk(-37, -7, P2, 10, 6, 2, 'paperB'),
  blk(-36, -6.3, P2, 2, 3, 0.7, 'spikes', { hazard: 'kill' }),
  blk(-43, 0, P2, 2, 6, 9, 'paperC'),
  blk(-40.5, -7, P2, 2.4, 3, 0.6, 'paper', { id: 'c2_stairs', door: { when: 'c2_stairs', offset: [0, 7, 0], speed: 3 } }),
  blk(-47, 0, P2, 6, 6, 1, 'paperB'),
  spring(-48.5, 0, P2, 19.5),
  blk(-47, 5.5, P2, 4.5, 4, 0.7, 'crystal'),
  blk(-53, -7, P2, 4, 6, 2, 'paper'),
  blk(-57.5, -7, P2, 3.2, 4, 0.6, 'wood', { move: { to: [-10, 0, 0], period: 5 }, freezable: true }),
  blk(-72, -7, P2, 6, 6, 2, 'paperC'),
  blk(-72, -4.2, P2, 2.6, 3, 0.6, 'paperB', { move: { to: [0, 2.5, 0], period: 2.4 } }),
  blk(-80, -7, P2, 10, 10, 2, 'brass'),
  // Stage set backdrop
  blk(-44, 12, -200.5, 80, 0.4, 32, 'paper', { ghost: true }),
  ...[[-15, -3, 'paperC'], [-22, -1, 'paperB'], [-30, -4, 'paperC'], [-48, -2, 'paper'], [-56, 0, 'paperC'], [-65, -3, 'paperB'], [-75, -1, 'paper']]
    .map(([x, top, style]) => blk(x as number, top as number, -201.2, 4.5, 0.4, (top as number) + 14, style as Style, { ghost: true })),
  ...[[-18, 9], [-40, 11], [-62, 10], [-74, 12]].map(([x, y]) => blk(x, y, -201.5, 7, 0.3, 2.2, 'cloud', { ghost: true })),
  blk(-44, 8, -205.5, 80, 0.4, 2.2, 'rubber', { ghost: true }),

  // ---- 6: The Astral Sanctum (4-HP Boss Arena)
  { pos: [-106, -9, P2], size: [44, 4, 44], shape: 'cyl', style: 'brass' },
  { pos: [-106, -12, P2], size: [48, 2, 48], shape: 'cyl', style: 'gear', ghost: true },
  blk(-106, -7, -236, 7, 16, 1.2, 'crystal', { ghost: true }),
];

const L = (x: number, z: number) => [x, -7, z] as Vec3;

const props: PropDef[] = [
  { kind: 'RuinedArch', pos: [0, 0, -11], scale: 1.3 },
  { kind: 'TreeBlossom', pos: [-9, 0, -6], yaw: 0.4, scale: 1.3 },
  { kind: 'TreePine', pos: [9, 0, 7], scale: 1.4 },
  { kind: 'LanternPost', pos: [-3.5, 0, -10], yaw: 0 },
  { kind: 'LanternPost', pos: [3.5, 0, -10], yaw: Math.PI },
  { kind: 'LanternPost', pos: [19, 4.5, -10], yaw: 0.4 },
  { kind: 'StonePillar', pos: [-9, 3, -49], scale: 1.2 },
  { kind: 'StonePillar', pos: [9, 3, -49], scale: 1.2 },
  { kind: 'GearWheel', pos: [-14, 7, -84], scale: 4.5, spin: 0.4 },
  { kind: 'GearWheel', pos: [14, 7, -84], scale: 4.5, spin: -0.4 },
  { kind: 'TreeBlossom', pos: [9, 11, -109], scale: 1.25 },
  { kind: 'LanternPost', pos: [-8, 11, -102], yaw: 0 },
  { kind: 'GearWheel', pos: [11, 8, -135], scale: 3.8, spin: 0.5 },
  { kind: 'StonePillar', pos: [-122, -7, P2 - 13], scale: 1.5 },
  { kind: 'StonePillar', pos: [-90, -7, P2 - 13], scale: 1.5 },
  { kind: 'StonePillar', pos: [-122, -7, P2 + 13], scale: 1.5 },
  { kind: 'StonePillar', pos: [-90, -7, P2 + 13], scale: 1.5 },
  { kind: 'LanternPost', pos: [-114, -7, P2 - 18], yaw: 0.4 },
  { kind: 'LanternPost', pos: [-98, -7, P2 - 18], yaw: 2.7 },
  { kind: 'Airship', pos: [34, 15, -50], yaw: -0.7, scale: 2.4 },
  { kind: 'Airship', pos: [-40, 20, -135], yaw: 0.6, scale: 2.6 },
  { kind: 'Airship', pos: [-140, 16, -230], yaw: 0.5, scale: 2.8 },
];

export const CHAPTER2: LevelDef = {
  name: 'The Starlight Citadel',
  subtitle: 'Chapter 2 · Twilight Foundry',
  theme: 'twilight',
  killY: -34,
  bodies,
  props,
  plates: [
    { id: 'c2_p1', pos: [-5, 3, -45], signal: 'c2_p1' },
    { id: 'c2_p2', pos: [5, 3, -45], signal: 'c2_p2' },
    { id: 'c2_h1', pos: [-6, 3, -81], heavy: true, signal: 'c2_vent1' },
  ],
  levers: [
    { id: 'c2_lift1', pos: [7, 11, -96], signal: 'c2_lift1', once: true },
    { id: 'c2_bridge1', pos: [5, 17.2, -155], signal: 'c2_bridge1', once: true },
    { id: 'c2_gate2', pos: [6.5, -0.5, -198], signal: 'c2_gate2', once: true },
    { id: 'c2_stairs', pos: [-43, 0, P2], signal: 'c2_stairs' },
  ],
  stomps: [
    { id: 'c2_stomp1', pos: [0, 11, -104], signal: 'c2_stomp1', hold: 12 },
  ],
  launches: [
    { stomp: [-4, 11, -150], target: [5, 11, -150], power: 21 },
    { stomp: L(-4, -194), target: L(4, -194), power: 20.5 },
    { stomp: L(-33.5, P2), target: L(-38.5, P2), power: 20 },
  ],
  vents: [
    { pos: [6, 3, -87], size: [3.4, 3.4], height: 12, when: 'c2_vent1' },
    { pos: [9, 11, -104], size: [3.4, 3.4], height: 9, when: 'c2_stomp1' },
  ],
  shards: [
    [0, 1.3, -6], [19, 5.8, -6], [22, 5.8, -9], [0, 2.3, -16],
    [-4, 3.3, -23], [3, 4.1, -30], [-9, 4.4, -39], [9, 4.4, -39],
    [0, 4.4, -63], [6, 11.5, -87], [-6, 12.3, -104], [18, 18.3, -104],
    [20, 18.3, -101], [0, 12.3, -118], [0, 12.3, -135], [5, 18.6, -153],
    [0, 6.2, -192], [0, 0.2, -192], [0, -5.7, -192], [-24.5, -3.6, P2],
    [-47, 1.3, P2], [-47, 6.8, P2], [-72, -1.6, P2], [-80, -5.6, P2],
  ],
  checkpoints: [
    { pos: [0, 1, 4], size: [24, 4, 14], spawn: [[-2, 0, 5], [2, 0, 5]], yaw: 0 },
    { pos: [0, 4, -77], size: [24, 4, 6], spawn: [[-2, 3, -77], [2, 3, -77]], yaw: 0 },
    { pos: [0, 12, -102], size: [24, 4, 10], spawn: [[-2, 11, -100], [2, 11, -100]], yaw: 0 },
    { pos: [0, 12, -150], size: [18, 4, 14], spawn: [[-2, 11, -148], [2, 11, -148]], yaw: 0 },
    { pos: [0, -6, -192], size: [18, 4, 18], spawn: [[-2, -7, -189], [2, -7, -189]], yaw: 0 },
    { pos: [-35, -6, P2], size: [8, 6, 8], spawn: [[-32.5, -7, P2], [-33.8, -7, P2]], yaw: Math.PI / 2 },
    { pos: [-80, -6, P2], size: [10, 6, 10], spawn: [[-82, -7, P2 + 2], [-82, -7, P2 - 2]], yaw: Math.PI / 2 },
  ],
  zones: [
    { pos: [0, 2, 2], size: [24, 8, 18], region: 'Moonlit Arrival', say: [[1, 'Look at the aurora... the Citadel is still humming!'], [0, 'Stay sharp, Wren. One more clockwork guardian ahead.']] },
    { pos: [0, 4, -40], size: [22, 8, 8], region: 'Twin Pendulums', hint: 'Wren: freeze the sweeping crystal blades with E / Right-Click so both heroes can cross!' },
    { pos: [0, 4, -79], size: [24, 8, 10], region: 'The Resonance Vault', hint: 'Rook stands on the heavy plate to lift Wren; Wren pulls the lever above; Rook pounds the stomp drum for the secret balcony!' },
    { pos: [0, 12, -148], size: [18, 8, 10], region: 'Sky-Skiff Crossing', hint: 'Rook: pound the launch pad to fling Wren up to the bridge lever!' },
    { pos: [0, 12, -186], size: [18, 6, 10], region: 'The Shattered Spire', say: [[0, 'Three floors of ancient stone...'], [1, 'Time to dig deep, Rook!']] },
    { pos: [-6, -5, P2], size: [12, 8, 10], region: 'Shadow Puppet Theatre', say: [[1, 'Another backstage! Watch the moonlit gaps!']] },
    { pos: [-40, -5, P2], size: [86, 42, 14], side: { z: P2, dist: 15 } },
    { pos: [-85, -5, P2], size: [8, 8, 16], region: 'The Astral Sanctum', say: [[0, "That's the Astral Automaton! It's faster than the Rustback!"], [1, 'Freeze its core and smash it four times!']] },
  ],
  boss: { pos: [-106, -7, P2], arena: 20.5, hp: 4, variant: 'astral' },
  clockTower: [-106, -7, -270],
};
