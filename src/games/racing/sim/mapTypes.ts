/**
 * Map file format. Maps are plain JSON in `src/games/racing/maps/` — see
 * docs/ADDING_A_MAP.md. Everything visual is generated from this data.
 */

/** [x, z, y] — horizontal position and road elevation in metres. */
export type TrackPoint = [number, number, number];

export type SceneryKind =
  | 'pine' | 'snowPine' | 'palm' | 'broadleaf' | 'cactus' | 'deadTree'
  | 'rock' | 'boulder' | 'mesa' | 'iceRock'
  | 'building' | 'tower' | 'house' | 'lamp' | 'crate' | 'cone' | 'snowman'
  | 'skyscraper' | 'neonSign'
  | 'cherry' | 'pagoda' | 'basalt' | 'grandstand' | 'tyres' | 'floodlight'
  /** Invisible: the feet of a gate over the road. */
  | 'post';

export interface SceneryRule {
  kind: SceneryKind;
  /** Instances per hectare (100 m × 100 m). */
  density: number;
  /** Keep at least this far from the road edge (m). */
  minRoadDist: number;
  /** Only place within this distance of the road (m). Omit = anywhere. */
  maxRoadDist?: number;
  minHeight?: number;
  maxHeight?: number;
  /** Size multiplier range. */
  scale?: [number, number];
  /** Cars bump into it (only applies near the road). */
  collide?: boolean;
  /** Rotate to face the road (buildings). */
  faceRoad?: boolean;
}

export interface MapDef {
  id: string;
  name: string;
  description: string;
  /** Free-form label (e.g. 'coastal'); purely descriptive. */
  theme: string;
  laps: number;
  seed: number;
  /** Music style name (see platform audio). */
  music: string;
  track: {
    width: number;
    /** Closed loop of control points, driven in this order. */
    points: TrackPoint[];
  };
  shortcuts?: { width: number; points: TrackPoint[] }[];
  /** Ramps: `at` = fraction of the lap where the lip is. */
  jumps?: { at: number; length: number; height: number }[];
  /**
   * Stunt ramps standing on the road. `at` = fraction of the lap where the lip
   * is, `side` = metres right of the centre line. `roll`: always barrel-roll.
   */
  ramps?: { at: number; side: number; width: number; length: number; height: number; roll?: boolean }[];
  /** Fractions of the lap with a boost pad in the middle of the road. */
  boostPads?: number[];
  /** Fractions of the lap with a row of item boxes. */
  itemRows?: number[];
  /** [from, to] fraction ranges with guard rails on both sides. */
  barriers?: [number, number][];
  /** Street lights along the main road: one every `every` metres, sides alternating. */
  lamps?: { every: number; offset?: number };
  /** Rows of traffic cones on the outside of corners (light: cars knock them over). */
  cones?: boolean;
  /** Rows of buildings facing the main road. */
  frontage?: { every: number; setback: number; kinds: SceneryKind[]; ranges?: [number, number][]; gaps?: number }[];
  /** Trees in rows along both sides of the road, `offset` metres from its edge. */
  avenues?: { kind: SceneryKind; every: number; offset: number; ranges?: [number, number][]; gaps?: number }[];
  /** Wooden torii gates over the road at these fractions of the lap. */
  gates?: number[];
  /** Walls of stacked tyres behind the outside of sharp corners. */
  tyres?: boolean;
  /** Glowing neon arches over the road every `every` metres (colours cycle). */
  arches?: { every: number; colors: string[] };
  world: {
    /** Half-size of the world square in metres (terrain extends to ±size). */
    size: number;
    terrain: {
      kind: 'hills' | 'canyon' | 'mountains';
      amplitude: number;
      /** Noise frequency (smaller = broader features). */
      scale: number;
      base: number;
      /** Height of the walls/mountains that rise away from the road. */
      walls?: number;
      /** Linear tilt [x, z] in m per m (e.g. slope down to the sea). */
      tilt?: [number, number];
    };
    /** Sea level; terrain below is water. */
    water?: number;
    /** The sea is molten rock. */
    lava?: boolean;
    /** A volcano: [x, z, radius of its foot, height]. */
    volcano?: [number, number, number, number];
  };
  scenery: SceneryRule[];
  sky: {
    top: string;
    horizon: string;
    ground: string;
    fog: string;
    /** Direction the sunlight travels (pointing downward). */
    sunDir: [number, number, number];
    sunColor: string;
    sunIntensity: number;
    ambient: number;
    /** What is in the air: falling snow, blossom or rain, blowing dust, glowing ash. */
    weather?: 'snow' | 'dust' | 'petals' | 'ash' | 'rain' | 'none';
    /** Wet roads that mirror their surroundings (always so at night). */
    wet?: boolean;
    /** Night look: stars, glowing windows, neon reflections, strong underglow. */
    night?: boolean;
    /** Big striped synthwave sun on the horizon (night maps). */
    retroSun?: boolean;
    /** Cloud cover 0..1 (day maps). Default 0.35. */
    clouds?: number;
  };
  colors: {
    road: string;
    roadEdge: string;
    line: string;
    /** Ground colour from low → high altitude. */
    ground: [string, string, string];
    /** Colour of steep slopes. */
    cliff: string;
    water: string;
    /** Above this height the ground turns to `peak` colour (snow caps). */
    peakHeight?: number;
    peak?: string;
    /** Glowing strips along the left/right road edges (night maps). */
    neon?: [string, string];
    /** Glowing synthwave grid drawn on the ground. */
    grid?: string;
  };
}
