/**
 * Turbo Trails — registry entry for the racing game. Keep this file light:
 * the actual game is loaded on demand by `load()`.
 */
import type { GameModule } from '../../platform/types';
import { boundTo, type BindAction } from '../../platform/input/bindings';
import type { PhoneButton } from '../../platform/pads/wire';
import { MAPS } from './maps';
import { RACING_ART } from './cover';
import { PART_GROUPS } from './config/cars';

// Dev-only test switch (see game.ts). Captured here because the menu clears the URL.
if (import.meta.env.DEV) {
  const q = new URLSearchParams(location.search);
  if (q.has('autopilot')) sessionStorage.setItem('rc-autopilot', q.get('autopilot') === '0' ? '0' : '1');
}

const racing: GameModule = {
  id: 'racing',
  name: 'Turbo Trails',
  tagline: 'Real-looking cars, real crashes. Drift, boost and race your friends by day, night and snow.',
  thumbnail: 'linear-gradient(135deg, #ff9a5a 0%, #ff5fa2 40%, #3a86ff 100%)',
  art: RACING_ART,
  accent: '#ff3d9a',
  tags: ['Racing', 'Drift', 'Power-ups'],
  looks: { label: 'Your car', groups: PART_GROUPS, screen: 'Garage', note: 'Each car drives differently. Colours and parts only change how it looks.', hint: 'Drag to turn the car' },
  async preview() {
    return (await import('./view/garage')).createPreview;
  },
  phonePad(settings) {
    const at = (id: BindAction) => (boundTo(settings.binds, 'pads', id) as number[])[0] ?? -1;
    const buttons: PhoneButton[] = [{ i: 7, label: 'Gas', icon: 'gas', x: 82, y: 88, r: 54, main: true }, { i: 6, label: 'Brake', icon: 'brake', x: 186, y: 62, r: 38 },
      { i: at('primary'), label: 'Drift', icon: 'drift', x: 166, y: 158, r: 42 }, { i: at('secondary'), label: 'Item', icon: 'item', x: 72, y: 196, r: 36 },
      { i: at('tertiary'), label: 'Behind', icon: 'behind', x: 246, y: 119, r: 27 }];
    // The thumb on the gas slides over to Drift or Item without letting go of it.
    return { move: 'stick', buttons: buttons.filter((b) => b.i >= 0), keep: [7], top: [{ i: at('reset'), label: 'Respawn' }].filter((b) => b.i >= 0) };
  },
  minPlayers: 1,
  maxPlayers: 8,
  stateRate: 20,
  options: [
    {
      key: 'map', label: 'Track', type: 'select', default: 'vote',
      // Built from the map list, so a new map shows up here automatically.
      choices: [{ value: 'vote', label: 'Players vote' }, ...MAPS.map((m) => ({ value: m.id, label: m.name }))],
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
