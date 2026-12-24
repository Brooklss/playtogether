/** All missions, in playing order. Add a level: see docs/ADDING_A_ROOTLIGHT_LEVEL.md. */
import type { LevelDef, MissionDef } from '../sim/defs';
import { M1 } from './m1';
import { M2 } from './m2';
import { M3 } from './m3';
import { M4 } from './m4';

export const MISSIONS: MissionDef[] = [M1, M2, M3, M4];
export const LEVELS: LevelDef[] = MISSIONS.flatMap((m) => m.levels);

export function missionOf(level: number): { mission: MissionDef; index: number; inMission: number } {
  let n = level;
  for (let i = 0; i < MISSIONS.length; i++) {
    if (n < MISSIONS[i].levels.length) return { mission: MISSIONS[i], index: i, inMission: n };
    n -= MISSIONS[i].levels.length;
  }
  return { mission: MISSIONS[0], index: 0, inMission: 0 };
}
