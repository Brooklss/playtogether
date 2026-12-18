/**
 * Level format for Kindred Skies. A level is plain data: solid blocks, things
 * that move, switches, and trigger volumes. Coordinates are metres, y is up.
 * The heroes walk towards -z at the start.
 */
export type Vec3 = [number, number, number];

/** 0 = Rook (heavy: ground pound, weighs down heavy plates), 1 = Wren (light: glide, freeze). */
export type HeroId = 0 | 1;

export type Style =
  | 'grass' | 'stone' | 'wood' | 'brass' | 'metal' | 'gate' | 'crystal' | 'cloud'
  | 'paper' | 'paperB' | 'paperC' | 'crack' | 'spikes' | 'rubber' | 'gear';

export interface BodyDef {
  id?: string;
  /** Centre of the block. */
  pos: Vec3;
  /** Full size (x, y, z). For cylinders x is the diameter. */
  size: Vec3;
  yaw?: number;
  shape?: 'box' | 'cyl';
  style?: Style;
  /** Ping-pong between pos and pos + to, one full cycle per `period` seconds. */
  move?: { to: Vec3; period: number; phase?: number };
  /** Turn around the y axis (rad/s) about `pivot` (default: own centre). */
  spin?: { speed: number; pivot?: Vec3 };
  /** Wren's freeze pulse stops it. */
  freezable?: boolean;
  /** Slide by `offset` while the signal expression is on (`a&b` or `a|b`). */
  door?: { when: string; offset: Vec3; speed?: number; latch?: boolean };
  /** Rook's ground pound breaks it. */
  crack?: boolean;
  /** Solid only part of the time: on for `on` seconds of every `period`. */
  blink?: { period: number; on: number; phase?: number };
  /** Touching it hurts: 'kill' respawns, 'knock' throws you back. */
  hazard?: 'kill' | 'knock';
  /** Landing on top throws you up with this speed (m/s). */
  bounce?: number;
  /** Drawn but not solid. */
  ghost?: boolean;
  /** Grass islands get a rocky underside unless false. */
  float?: boolean;
}

export interface PlateDef { id: string; pos: Vec3; heavy?: boolean; signal: string }
export interface LeverDef { id: string; pos: Vec3; yaw?: number; signal: string; once?: boolean }
/** Big button only Rook's ground pound presses. hold = seconds on (0 = stays on). */
export interface StompDef { id: string; pos: Vec3; signal: string; hold: number }
/** Rook pounds `stomp` → whoever stands on `target` is thrown up. */
export interface LaunchDef { stomp: Vec3; target: Vec3; power: number }
/** Rising wind. Wren rides it by gliding. */
export interface VentDef { pos: Vec3; size: [number, number]; height: number; when?: string }
export interface CheckpointDef { pos: Vec3; size: Vec3; spawn: [Vec3, Vec3]; yaw: number }
/** Story lines and camera changes. `side` = 2D side-scrolling camera, heroes kept on z. */
export interface ZoneDef {
  pos: Vec3;
  size: Vec3;
  say?: [HeroId | -1, string][];
  side?: { z: number; dist: number };
  hint?: string;
}
export interface BossDef { pos: Vec3; arena: number }

export interface LevelDef {
  name: string;
  /** Fall below this and you respawn. */
  killY: number;
  bodies: BodyDef[];
  plates: PlateDef[];
  levers: LeverDef[];
  stomps: StompDef[];
  launches: LaunchDef[];
  vents: VentDef[];
  shards: Vec3[];
  checkpoints: CheckpointDef[];
  zones: ZoneDef[];
  boss?: BossDef;
  /** Decorative landmarks (not solid). */
  clockTower?: Vec3;
}
