/**
 * Chapter 1: "The Stopped Clock".
 *
 * Rook and Wren wake on a drifting sky island. The Great Clock that holds the
 * islands together has stopped, jammed by a rusty clockwork beast. Each part
 * of the chapter needs both heroes:
 *
 *  0  Waking up       – basic jumps
 *  1  Twin Plates     – both stand on a plate to open the gate
 *  2  Weight & Wind   – Rook weighs down a plate to start a vent for Wren,
 *                       Wren pulls a lever to lift Rook
 *  3  Gear Garden     – Wren freezes a spinning plank and a sweeper; Rook
 *                       ground-pounds a pad to launch Wren to a lever
 *  4  Cracked Tower   – Rook pounds through the floors, launch Wren again
 *  5  Paper Theatre   – a flat 2D stage: blinking platforms and teamwork
 *  6  The Rustback    – boss: Wren freezes it, Rook smashes the core
 */
import type { BodyDef, LevelDef, Style, Vec3 } from './types';

/** Block whose top surface is at `top`. */
function blk(x: number, top: number, z: number, w: number, d: number, h = 2, style: Style = 'stone', extra: Partial<BodyDef> = {}): BodyDef {
  return { pos: [x, top - h / 2, z], size: [w, h, d], style, ...extra };
}
const isle = (x: number, top: number, z: number, w: number, d: number, h = 4, extra: Partial<BodyDef> = {}) => blk(x, top, z, w, d, h, 'grass', extra);

const P = -202; // the paper theatre's z plane

const bodies: BodyDef[] = [
  // ---- 0: Waking up
  isle(0, 0, 0, 22, 22, 5),
  blk(0, 0.6, -15.5, 4, 4, 1.2, 'wood'),
  blk(2, 1.6, -22, 4, 4, 1.2, 'wood'),
  blk(-1, 2.6, -28.5, 4, 4, 1.2, 'wood'),
  blk(-7, 1.2, 5, 2, 2, 1.2, 'wood'), // crates on the start island
  blk(-7, 2.4, 5, 1.6, 1.6, 1.2, 'wood'),

  // ---- 1: Twin Plates (courtyard)
  isle(0, 2, -42, 22, 18, 5),
  blk(-11.5, 9, -42, 1, 18, 7), blk(11.5, 9, -42, 1, 18, 7), // side walls
  blk(-8, 9, -51.5, 12, 1, 7), blk(8, 9, -51.5, 12, 1, 7),
  blk(0, 9, -51.5, 4, 1, 2.5),
  blk(0, 6.5, -51.5, 4, 1, 4.5, 'gate', { id: 'gate1', door: { when: 'p1&p2', offset: [0, 4.6, 0], latch: true, speed: 3 } }),
  blk(-9, 3.2, -37, 2, 2, 1.2, 'wood'),

  // ---- 2: Weight & Wind
  isle(0, 2, -61.5, 22, 21, 5),
  blk(-11.5, 12, -62, 1, 20, 12), blk(11.5, 12, -62, 1, 20, 12),
  isle(0, 8, -84, 22, 24, 11),
  blk(-6, 2.3, -69.9, 4, 4, 0.6, 'brass', { id: 'lift1', door: { when: 'lift1', offset: [0, 5.75, 0], speed: 2.5 } }),

  // ---- 3a: Gear Garden – spinning plank
  blk(0, 8, -104, 2.6, 14, 0.6, 'brass', { spin: { speed: 0.9 }, freezable: true }),
  { pos: [0, 7.2, -104], size: [3.2, 1, 3.2], shape: 'cyl', style: 'gear', ghost: true }, // hub (decor)
  isle(0, 8, -116, 10, 10, 4),
  // ---- 3b: ferry under a sweeper
  blk(0, 8, -125, 4, 4, 0.6, 'wood', { move: { to: [0, 0, -12], period: 5 } }),
  blk(0, 9.15, -131, 15, 0.7, 0.5, 'metal', { spin: { speed: 2.1 }, freezable: true, hazard: 'knock' }),
  isle(0, 8, -146, 14, 12, 4),
  // ---- 3c: launch Wren to the bridge lever
  blk(5, 13.5, -150, 4, 4, 0.8, 'wood'),
  blk(0, -12, -165, 3.4, 26, 0.6, 'brass', { id: 'bridge1', door: { when: 'bridge1', offset: [0, 20, 0], speed: 10, latch: true } }),

  // ---- 4: Cracked Tower
  blk(0, 8, -186, 16, 16, 1, 'crack', { crack: true }),
  blk(0, 2, -186, 16, 16, 1, 'crack', { crack: true }),
  blk(0, -4, -186, 16, 16, 2, 'stone'),
  blk(-8.5, 12, -186, 1, 17, 18), blk(8.5, 12, -186, 1, 17, 18), // side walls
  blk(0, 8, -177.5, 18, 1, 14), // front wall (top at floor level)
  blk(-5.25, 12, -194.5, 6.5, 1, 18), blk(5.25, 12, -194.5, 6.5, 1, 18),
  blk(0, 12, -194.5, 4, 1, 12),
  blk(0, 0, -194.5, 4, 1, 4, 'gate', { id: 'gate2', door: { when: 'gate2', offset: [0, 4.2, 0], speed: 3, latch: true } }),
  blk(6.5, 2.4, -191, 3, 3, 0.8, 'wood'), // high ledge with the gate lever

  // ---- 5: Paper Theatre (2D, along -x, z = P)
  blk(0, -4, -199, 8, 10, 2, 'paperB'),
  blk(-8, -4, P, 4, 6, 2, 'paper'),
  blk(-13, -4, P, 6, 6, 2, 'paperC'),
  blk(-19, -3, P, 2.6, 4, 0.6, 'paperB', { blink: { period: 3, on: 1.6 }, freezable: true }),
  blk(-23, -2, P, 2.6, 4, 0.6, 'paperC', { blink: { period: 3, on: 1.6, phase: 0.5 }, freezable: true }),
  blk(-27, -3, P, 2.6, 4, 0.6, 'paperB', { blink: { period: 3, on: 1.6 }, freezable: true }),
  blk(-35, -4, P, 10, 6, 2, 'paper'),
  blk(-34, -3.3, P, 2, 3, 0.7, 'spikes', { hazard: 'kill' }),
  blk(-41, 3, P, 2, 6, 9, 'paperC'),
  blk(-38.5, -4, P, 2.4, 3, 0.6, 'paperB', { id: 'stairs', door: { when: 'stairs', offset: [0, 7, 0], speed: 3 } }),
  blk(-45, 3, P, 6, 6, 1, 'paper'),
  blk(-51, -4, P, 4, 6, 2, 'paperB'),
  blk(-55.5, -4, P, 3, 4, 0.6, 'wood', { move: { to: [-10, 0, 0], period: 5 }, freezable: true }),
  blk(-70, -4, P, 6, 6, 2, 'paperC'),
  blk(-70, -1.2, P, 2.4, 3, 0.6, 'paperB', { move: { to: [0, 2.5, 0], period: 2.4 } }),
  blk(-77, -4, P, 8, 10, 2, 'brass'),
  // Stage set (decor only): painted backdrop, cardboard skyline and clouds, curtain band.
  blk(-43, 15, -195, 72, 0.4, 30, 'paperC', { ghost: true }),
  ...[[-14, -1, 'paper'], [-19, 1, 'paperB'], [-27, -2, 'paper'], [-33, 2, 'paperB'], [-46, 0, 'paper'], [-52, 1.5, 'paperB'], [-60, -1, 'paper'], [-66, 3, 'paperB'], [-73, 0, 'paper']]
    .map(([x, top, style]) => blk(x as number, top as number, -195.6, 4, 0.4, (top as number) + 12, style as Style, { ghost: true })),
  ...[[-17, 11], [-38, 13], [-58, 12], [-72, 14]].map(([x, y]) => blk(x, y, -195.8, 7, 0.3, 2.2, 'cloud', { ghost: true })),
  blk(-43, 10, -199.5, 72, 0.4, 2.2, 'rubber', { ghost: true }),

  // ---- 6: The Rustback's arena
  { pos: [-100, -6, P], size: [40, 4, 40], shape: 'cyl', style: 'brass' },
  { pos: [-100, -9, P], size: [44, 2, 44], shape: 'cyl', style: 'gear', ghost: true },
];

const L = (x: number, z: number) => [x, -4, z] as Vec3;

export const CHAPTER1: LevelDef = {
  name: 'The Stopped Clock',
  killY: -30,
  bodies,
  plates: [
    { id: 'p1', pos: [-5, 2, -45], signal: 'p1' },
    { id: 'p2', pos: [5, 2, -45], signal: 'p2' },
    { id: 'h1', pos: [-6, 2, -58], heavy: true, signal: 'vent1' },
  ],
  levers: [
    { id: 'lift1', pos: [6, 8, -76], signal: 'lift1' },
    { id: 'bridge1', pos: [5, 13.5, -151], signal: 'bridge1', once: true },
    { id: 'gate2', pos: [6.5, 2.4, -192], signal: 'gate2', once: true },
    { id: 'stairs', pos: [-41, 3, P], signal: 'stairs' },
  ],
  stomps: [],
  launches: [
    { stomp: [-2, 8, -144], target: [5, 8, -145.5], power: 20 },
    { stomp: L(-4, -188), target: L(4, -188), power: 20 },
    { stomp: L(-31.5, P), target: L(-36.5, P), power: 20 },
  ],
  vents: [
    { pos: [5, 2, -67.5], size: [3.2, 3.2], height: 10, when: 'vent1' },
  ],
  shards: [
    [0, 1.3, -6], [2, 3.0, -22], [-9, 4.5, -37], [9, 3.3, -47],
    [5, 11.5, -67.5], [0, 9.3, -104], [0, 9.6, -131], [5, 14.8, -149],
    [0, -2.8, -186], [-23, -0.6, P], [-45, 4.3, P], [-70, 2.6, P],
  ],
  checkpoints: [
    { pos: [0, 1, 4], size: [22, 4, 14], spawn: [[-2, 0, 5], [2, 0, 5]], yaw: 0 },
    { pos: [0, 3, -55], size: [22, 4, 5], spawn: [[-2, 2, -55], [2, 2, -55]], yaw: 0 },
    { pos: [0, 9, -78], size: [22, 4, 8], spawn: [[-2, 8, -78], [2, 8, -78]], yaw: 0 },
    { pos: [0, 9, -116], size: [10, 4, 10], spawn: [[-2, 8, -115], [2, 8, -115]], yaw: 0 },
    { pos: [0, 9, -145], size: [14, 4, 12], spawn: [[-2, 8, -142], [2, 8, -142]], yaw: 0 },
    { pos: [0, -3, -186], size: [16, 4, 16], spawn: [[-2, -4, -183], [2, -4, -183]], yaw: 0 },
    { pos: [-34, -3, P], size: [8, 6, 8], spawn: [[-30.5, -4, P], [-32, -4, P]], yaw: Math.PI / 2 },
    { pos: [-80, -3, P], size: [6, 6, 12], spawn: [[-81, -4, P + 2], [-81, -4, P - 2]], yaw: Math.PI / 2 },
  ],
  zones: [
    { pos: [0, 2, 2], size: [22, 8, 18], say: [[0, 'Huh? Wren, wake up. The sky is... quiet.'], [1, 'The Great Clock stopped ticking. The islands are drifting apart!'], [0, "Then let's go wind it back up. Together."]] },
    { pos: [0, 3, -18], size: [10, 10, 12], hint: 'Jump: Space / Ⓐ. Press it again in the air to double jump. Shift / RB to dash.' },
    { pos: [0, 4, -38], size: [22, 8, 8], say: [[1, 'A gate with two pressure plates.'], [0, 'One each. On three!']] },
    { pos: [0, 4, -57], size: [22, 8, 8], say: [[0, "That ledge is way too high for me."], [1, 'That fan is dead... Rook, you are heavy. Stand on the big plate!']], hint: 'Wren: hold Jump in the air to glide. Glide into rising wind to fly up.' },
    { pos: [0, 10, -92], size: [22, 8, 8], say: [[1, "It's spinning too fast to cross."], [0, 'Can you stop it?'], [1, 'Watch this. Time out!']], hint: 'Wren: press E / Ⓑ to freeze moving things for 6 seconds.' },
    { pos: [0, 10, -142], size: [14, 8, 8], say: [[0, 'No way across. But that ledge up there has a lever...'], [1, 'Stand on that pad and give me a boost!']], hint: 'Rook: in the air, press E / Ⓑ to ground-pound. Pound the launch pad to throw Wren up.' },
    { pos: [0, 10, -182], size: [16, 6, 8], say: [[0, 'The floor here is all cracked.'], [1, 'Careful, big guy...'], [0, 'Shortcut!']] },
    { pos: [-6, -2, P], size: [12, 8, 10], say: [[1, 'Wait... everything went flat. Like a paper puppet show!'], [0, "Stay on the stage. And don't tear anything."]] },
    { pos: [-37, -2, P], size: [82, 40, 14], side: { z: P, dist: 14 } },
    { pos: [-84, -2, P], size: [8, 8, 16], say: [[0, "That's what's jamming the Clock!"], [1, "I'll freeze it. You smash that glowing core!"]], hint: 'Wren freezes the Rustback, then Rook ground-pounds the core on its back. Jump over its arm!' },
  ],
  boss: { pos: [-100, -4, P], arena: 19 },
  clockTower: [-100, -4, -262],
};
