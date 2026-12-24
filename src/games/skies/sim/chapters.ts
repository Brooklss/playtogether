import { CHAPTER1 } from './chapter1';
import { CHAPTER2 } from './chapter2';
import type { LevelDef } from './types';

export const CHAPTERS: Record<'1' | '2', LevelDef> = {
  '1': CHAPTER1,
  '2': CHAPTER2,
};

export function getChapter(id: unknown): LevelDef {
  return String(id) === '2' ? CHAPTER2 : CHAPTER1;
}
