/**
 * _template — a minimal but complete multiplayer game to copy when you make a
 * new one. "Orb Rush": everyone rolls an orb around and collects gems.
 *
 * It shows every platform API a game needs:
 *  - registry metadata + lobby options (below)
 *  - building a Three.js scene with the platform's material factory + lighting
 *  - host-authoritative simulation: clients send inputs, the host simulates
 *  - serializeState()/applyState() snapshots (binary, compact)
 *  - players joining/leaving, host migration, HUD, sounds, touch controls
 *
 * Copy this folder, rename it, change `id`/`name`, add one line to
 * src/games/registry.ts, and start editing game.ts.
 */
import type { GameModule } from '../../platform/types';
import { TEMPLATE_ART } from './cover';

const template: GameModule = {
  id: 'orb-rush',
  name: 'Orb Rush (template)',
  tagline: 'Tiny example game: roll around and grab the most gems. Copy it to make your own!',
  thumbnail: 'linear-gradient(135deg, #2ec4b6, #8338ec)',
  art: TEMPLATE_ART,
  accent: '#2ef2dd',
  tags: ['Party', 'Example'],
  minPlayers: 1,
  maxPlayers: 8,
  stateRate: 20,
  options: [
    { key: 'duration', label: 'Round length (s)', type: 'number', min: 30, max: 180, step: 30, default: 60 },
  ],
  async load() {
    const { OrbRushGame } = await import('./game');
    return (ctx) => new OrbRushGame(ctx);
  },
};

export default template;
