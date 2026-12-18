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
