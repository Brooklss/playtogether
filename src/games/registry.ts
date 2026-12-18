/**
 * Game registry: one line per game. The menu shows games in this order.
 * See docs/ADDING_A_GAME.md.
 */
import type { GameModule } from '../platform/types';
import racing from './racing';
import template from './_template';

export const GAMES: GameModule[] = [
  racing,
  template,
];
