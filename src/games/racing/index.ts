/**
 * Turbo Trails — registry entry for the racing game. Keep this file light:
 * the actual game is loaded on demand by `load()`.
 */
import type { GameModule } from '../../platform/types';

const racing: GameModule = {
  id: 'racing',
  name: 'Turbo Trails',
  tagline: 'Arcade kart racing with drifts, jumps and power-ups across huge maps.',
  thumbnail: 'linear-gradient(135deg, #ff9a5a 0%, #ff5fa2 40%, #3a86ff 100%)',
  minPlayers: 1,
  maxPlayers: 8,
  stateRate: 20,
  options: [
    {
      key: 'map', label: 'Track', type: 'select', default: 'vote',
      choices: [
        { value: 'vote', label: 'Players vote' },
        { value: 'coastal', label: 'Sunset Coast' },
        { value: 'canyon', label: 'Red Rock Canyon' },
        { value: 'snow', label: 'Frostpeak Pass' },
        { value: 'test', label: 'Practice Ring' },
      ],
    },
    { key: 'mode', label: 'Mode', type: 'select', default: 'race', choices: [{ value: 'race', label: 'Race' }, { value: 'freeroam', label: 'Free roam' }] },
    { key: 'laps', label: 'Laps', type: 'number', min: 1, max: 5, default: 2 },
    { key: 'bots', label: 'AI racers', type: 'number', min: 0, max: 7, default: 5 },
    { key: 'botSkill', label: 'AI skill', type: 'select', default: 'normal', choices: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }] },
  ],
  async load() {
    const { RacingGame } = await import('./game');
    return (ctx) => new RacingGame(ctx);
  },
};

export default racing;
