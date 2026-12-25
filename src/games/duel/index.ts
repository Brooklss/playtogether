/**
 * Crownbreakers: a 1v1 fighting game. Registry entry only (keep it light);
 * the game itself is loaded on demand by `load()`.
 */
import type { GameModule } from '../../platform/types';
import { DUEL_ART } from './cover';
import { FIGHTERS, FIGHTER_GROUPS } from './config/fighters';
import { STAGE_LIST } from './config/stages';

const duel: GameModule = {
  id: 'duel',
  name: 'Crownbreakers',
  tagline: 'Seven heroes, one crown to break. A 1v1 fighting game: online, on one keyboard or against the computer.',
  thumbnail: 'linear-gradient(160deg, #14070c 0%, #4a0f1c 55%, #ff8a1f 100%)',
  art: DUEL_ART,
  accent: '#ffb000',
  tags: ['Fighting', '1v1', 'Seven fighters'],
  looks: { label: 'Your fighter', groups: FIGHTER_GROUPS },
  async preview() {
    return (await import('./view/preview')).createPreview;
  },
  minPlayers: 1,
  maxPlayers: 2,
  // The host sends 30 snapshots a second; the guest predicts in between (see game.ts).
  stateRate: 30,
  steadySteps: true,
  options: [
    { key: 'rounds', label: 'Rounds to win', type: 'number', min: 1, max: 3, default: 2 },
    { key: 'time', label: 'Round time', type: 'select', default: '99', choices: [{ value: '60', label: '60 seconds' }, { value: '99', label: '99 seconds' }] },
    { key: 'stage', label: 'Stage', type: 'select', default: 'random', choices: [{ value: 'random', label: 'Random' }, ...STAGE_LIST.map((s, i) => ({ value: String(i), label: s.name }))] },
    { key: 'alone', label: 'Playing alone', type: 'select', default: 'cpu', choices: [{ value: 'cpu', label: 'Against the computer' }, { value: 'practice', label: 'Practice: learn the moves' }, { value: 'couch', label: 'Two players on this keyboard' }] },
    { key: 'cpuSkill', label: 'Computer skill', type: 'select', default: 'normal', choices: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }] },
    { key: 'cpuFighter', label: "Computer's fighter", type: 'select', default: 'random', choices: [{ value: 'random', label: 'Random' }, ...FIGHTERS.map((f, i) => ({ value: String(i), label: f.name }))] },
  ],
  training: { label: 'Training', options: { alone: 'practice' } },
  async load() {
    const { DuelGame } = await import('./game');
    return (ctx) => new DuelGame(ctx);
  },
};

export default duel;
