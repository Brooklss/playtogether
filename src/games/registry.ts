/**
 * Game registry: one line per game. The menu shows games in this order.
 * See docs/ADDING_A_GAME.md.
 */
import type { GameModule } from '../platform/types';
import rootlight from './rootlight';
import racing from './racing';
import skies from './skies';
import duel from './duel';
import template from './_template';

export const GAMES: GameModule[] = [
  racing,
  rootlight,
  skies,
  duel,
  template,
];
