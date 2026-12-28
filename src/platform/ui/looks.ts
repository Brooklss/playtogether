/**
 * A player's look for a game is one whole number: every group of choices
 * (`GameModule.looks.groups`) owns a few bits of it, the first group the
 * lowest. -1 means "let the game decide".
 */
import type { GameModule, LookGroup } from '../types';

function shiftOf(groups: LookGroup[], i: number) {
  let s = 0;
  for (let k = 0; k < i; k++) s += groups[k].bits;
  return s;
}

/** Which choice of group `i` a look holds (0 when out of range). */
export function getPart(look: number, groups: LookGroup[], i: number): number {
  if (!(look >= 0)) return 0;
  const { bits, extensionBit } = groups[i];
  const low = (Math.floor(look) >>> shiftOf(groups, i)) & ((1 << bits) - 1);
  const part = extensionBit === undefined ? low : low | (((look >>> extensionBit) & 1) << bits);
  return part < groups[i].choices.length ? part : 0;
}

export function setPart(look: number, groups: LookGroup[], i: number, part: number): number {
  const s = shiftOf(groups, i), mask = ((1 << groups[i].bits) - 1) << s;
  const v = ((look >= 0 ? Math.floor(look) : 0) & ~mask) | ((part << s) & mask);
  const { bits, extensionBit } = groups[i];
  return extensionBit === undefined ? v : (v & ~(1 << extensionBit)) | (((part >>> bits) & 1) << extensionBit);
}

/** Change the main choice. What the new one has not earned yet goes back to standard. */
export function setMain(look: number, def: NonNullable<GameModule['looks']>, part: number): number {
  const { groups } = def;
  if (look >= 0 && getPart(look, groups, 0) === part) return look;
  let v = setPart(look, groups, 0, part);
  for (let i = 1; i < groups.length; i++) if (def.locked?.(v, i, getPart(v, groups, i))) v = setPart(v, groups, i, 0);
  return v;
}

/** How many groups differ from their first ("standard") choice, the first group aside. */
export function extras(look: number, groups: LookGroup[]): number {
  let n = 0;
  for (let i = 1; i < groups.length; i++) if (getPart(look, groups, i) > 0) n++;
  return n;
}
