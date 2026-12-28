/**
 * The four stages, in STAGE_LIST order, all in the made-up city of Halden.
 * Each is a floor the fight happens on (x within ±9, z = 0), a near set with
 * its lamps baked in (stagekit.ts), several layers of scenery behind it
 * (scenery.ts), big machinery that moves, and dark shapes in front of the lens.
 *
 * A stage answers to the fight through its Mood (mood.ts): it has a calm, a
 * tense and a climax state, gives itself over to a Crown Art, and reacts to a
 * knockout. The stages themselves are in stages/.
 */
import type * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { FinishLook } from '../../../platform/render/film';
import { STAGE_LIST } from '../config/stages';
import type { Mood } from './mood';
import type { Grade, Place, PlaceLight } from './realkit';
import { useLight, type Piece } from './stagelight';
import type { Mark } from './scenery';
import type { Sprites } from './sprites';
import type { StageUniforms } from './stagekit';
import { Avenue } from './stages/avenue';
import { Hall } from './stages/hall';
import { Reactor } from './stages/reactor';
import { Rooftops } from './stages/rooftops';
import { NightLine } from './stages/train';
import { Docks } from './stages/docks';

export interface ArenaLook {
  /** Lights on the heroes (the set has its own, baked). Direction the key light travels. */
  keyDir: THREE.Vector3; keyColor: string; keyIntensity: number;
  sky: string; ground: string; hemiIntensity: number;
  rimDir: THREE.Vector3; rimColor: string; rimIntensity: number;
  /** Colour of the shader rim on the fighters. */
  edge: string; edgeStrength: number;
  background: string;
  /** The real place whose light this stage has, how it is graded, and how strong it is on the heroes and in reflections. */
  place: Place; grade: Grade; envK: number;
  finish: FinishLook;
  /** The lamp whose light is seen scattering in the air: where it hangs, its colour, how strongly. */
  shaft?: { p: [number, number, number]; c: string; k: number };
  /** How brightly the main light shows on the floor round the fighters. */
  pool: number;
  exposure: number;
  dust: string;
  /** Hit sparks lean towards this colour. */
  spark: string;
  /** Where the camera starts its move at the beginning of a round, and what it looks at. */
  /** What the rim lights on the heroes turn to at the climax. */
  hot?: { rim: string; edge: string };
  intro: { from: [number, number, number]; at: [number, number, number] };
}

/** What a stage gets every frame. One object, reused. */
export interface ArenaFrame {
  dt: number; time: number;
  /** Camera: middle, distance, metres of the fight plane in the picture's height, aspect, shake. */
  camX: number; camD: number; view: number; midY: number; aspect: number; shakeX: number; shakeY: number;
  /** 0 while the camera is still on its opening move, 1 once it has settled. */
  settled: number;
  heroX: Float32Array; heroY: Float32Array;
  glow: Sprites; soft: Sprites;
  /** 1 = normal, lower while a Crown Art darkens the stage. */
  dim: number;
  mood: Mood;
}

/** Who fights, for screens and crowds. */
export interface Cast { marks: [Mark, Mark]; colours: [THREE.Color, THREE.Color]; names: [string, string] }

/** Moments a stage answers to. */
export type Cue = 'round' | 'fight' | 'crown' | 'ko' | 'match' | 'blow';

export interface Arena {
  group: THREE.Group;
  look: ArenaLook;
  u: StageUniforms;
  /** The captured light of the place. */
  light: PlaceLight;
  /** The ground; `userData.shine` tells how much of a mirror it is. */
  floor: THREE.Mesh | null;
  update(f: ArenaFrame): void;
  /** A blow heavy enough to shake the building: dust and sparks fall from the set near `x`. */
  shake(x: number, strength: number, f: ArenaFrame): void;
  /** Somebody hit the barrier at the left (-1) or right (1) end. */
  bump(side: number, y: number, f: ArenaFrame): void;
  /** What stands at the left (-1) or right (1) end has gone off on somebody (sim/ends.ts). Comes on top of the `bump`. */
  hazard(side: number, f: ArenaFrame): void;
  cue(c: Cue, x: number, f: ArenaFrame): void;
  /** Shaking of the ground the camera should feel; the view takes it and sets it back to 0. */
  rumble: number;
  /** Extra light on the heroes: a passing searchlight, lightning (0 = none). */
  gain: number;
  /** What the main light on the heroes is multiplied with: below 1 when the stage's lamps fail. */
  key: number;
  /** Development: start a set-piece now. */
  play(piece: number): void;
  dispose(): void;
}

/** The light on the stages, where it was worked out ahead of time (see ahead.ts). */
export const arenaLight = new Map<number, Piece[] | null>();

export function buildArena(core: RenderCore, stage: number, cast: Cast): Arena {
  useLight(arenaLight.get(stage) ?? null);
  try { return raise(core, stage, cast); } finally { useLight(null); }
}
function raise(core: RenderCore, stage: number, cast: Cast): Arena {
  switch (((Math.floor(stage) % STAGE_LIST.length) + STAGE_LIST.length) % STAGE_LIST.length) {
    case 1: return new Avenue(core, cast);
    case 2: return new Reactor(core, cast);
    case 3: return new Hall(core, cast);
    case 4: return new NightLine(core, cast);
    case 5: return new Docks(core, cast);
    default: return new Rooftops(core, cast);
  }
}
