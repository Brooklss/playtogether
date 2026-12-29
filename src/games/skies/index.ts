/**
 * Kindred Skies — a two-hero co-op adventure. Registry entry only; the game
 * itself is loaded on demand.
 */
import type { GameModule } from '../../platform/types';
import { SKIES_ART } from './cover';

const skies: GameModule = {
  id: 'skies',
  name: 'Kindred Skies',
  tagline: 'Two heroes, two different powers, one stopped clock. A co-op adventure for two: online or split-screen.',
  thumbnail: 'linear-gradient(160deg, #4f7dff 0%, #9ec9ff 55%, #ffd6e8 100%)',
  art: SKIES_ART,
  accent: '#ffd166',
  tags: ['Co-op', 'Adventure', 'Split-screen'],
  phonePad: () => ({ move: 'stick', look: true, buttons: [{ i: 0, label: 'Jump', icon: 'jump', x: 84, y: 86, r: 50, main: true }, { i: 2, label: 'Dash', icon: 'dash', x: 184, y: 66, r: 38 }, { i: 1, label: 'Power', icon: 'spark', x: 158, y: 158, r: 38 }, { i: 4, label: 'Swap', icon: 'swap', x: 62, y: 181, r: 30 }] }),
  minPlayers: 1,
  maxPlayers: 2,
  stateRate: 20,
  options: [
    { key: 'hostHero', label: 'Host plays', type: 'select', default: '0', choices: [{ value: '0', label: 'Rook (heavy, ground pound)' }, { value: '1', label: 'Wren (glide, freeze)' }] },
  ],
  async load() {
    const { SkiesGame } = await import('./game');
    return (ctx) => new SkiesGame(ctx);
  },
};

export default skies;
