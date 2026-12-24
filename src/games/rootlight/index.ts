/** Rootlight: a 2D puzzle adventure for two. Registry entry only; the game itself is loaded on demand. */
import type { GameModule } from '../../platform/types';
import { ROOTLIGHT_ART } from './cover';

const rootlight: GameModule = {
  id: 'rootlight',
  name: 'Rootlight',
  tagline: 'A bow, a sword and one small spark against the dark. A hand-inked 2D puzzle adventure that only works together.',
  thumbnail: 'linear-gradient(160deg, #0b2833 0%, #2f7a68 55%, #ffcf7a 100%)',
  art: ROOTLIGHT_ART,
  accent: '#a5e86a',
  tags: ['Co-op', 'Puzzle', '2D'],
  minPlayers: 1,
  maxPlayers: 2,
  stateRate: 0,
  options: [
    { key: 'hostHero', label: 'Host plays', type: 'select', default: '0', choices: [{ value: '0', label: 'Burr (bow, climbs, swims, grows plants)' }, { value: '1', label: 'Filo (sword, dashes, rides wires, gives light)' }] },
  ],
  async load() {
    const { RootlightGame } = await import('./game');
    return (ctx) => new RootlightGame(ctx);
  },
};

export default rootlight;
