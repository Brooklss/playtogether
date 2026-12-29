/**
 * Crownbreakers: a 1v1 fighting game. Registry entry only (keep it light);
 * the game itself is loaded on demand by `load()`.
 */
import type { GameModule } from '../../platform/types';
import { fightBound, type FightAction } from '../../platform/input/fightbinds';
import type { PhoneButton } from '../../platform/pads/wire';
import { DUEL_ART } from './cover';
import { ROSTER as FIGHTERS, FIGHTER_GROUPS } from './config/fighters';
import { STAGE_LIST } from './config/stages';
import { loadGameData } from '../../platform/storage';
import { getPart } from '../../platform/ui/looks';
import { RECORD_KEY, outfitLock, progressText, readRecord } from './ladder';

/** What the player has won in the Crown Circuit so far. */
const circuit = () => readRecord(loadGameData('duel', RECORD_KEY));

const duel: GameModule = {
  id: 'duel',
  name: 'Crownbreakers',
  tagline: 'Twelve fighters, one crown. Fight online, on one keyboard or against the computer.',
  thumbnail: 'linear-gradient(160deg, #14070c 0%, #4a0f1c 55%, #ff8a1f 100%)',
  art: DUEL_ART,
  accent: '#f6b73c',
  tags: ['Fighting', '1v1', '12 fighters'],
  looks: {
    label: 'Your fighter', screen: 'Fighter studio', groups: FIGHTER_GROUPS,
    locked: (look, group, choice) => (FIGHTER_GROUPS[group].key === 'outfit' ? outfitLock(circuit(), getPart(look, FIGHTER_GROUPS, 0), choice) : null),
  },
  async preview() {
    return (await import('./view/preview')).createPreview;
  },
  // One arc under the right thumb: it rests between Light and Heavy, with Dodge and Block right beside Light.
  phonePad(settings) {
    const at = (id: FightAction) => (fightBound(settings.fight, 'pad', id) as number[])[0] ?? -1;
    const all: PhoneButton[] = [
      { i: at('light'), label: 'Light', icon: 'fist', x: 168, y: 78, r: 40, main: true }, { i: at('heavy'), label: 'Heavy', icon: 'hammer', x: 82, y: 112, r: 40, main: true },
      { i: at('dodge'), label: 'Dodge', icon: 'dodge', x: 253, y: 86, r: 32 }, { i: at('block'), label: 'Block', icon: 'shield', x: 212, y: 158, r: 34 },
      { i: at('special'), label: 'Special', icon: 'star', x: 128, y: 176, r: 34 }, { i: at('dash'), label: 'Dash', icon: 'dash', x: 50, y: 200, r: 30 }];
    return { move: 'dpad', buttons: all.filter((b) => b.i >= 0), pairs: [[at('light'), at('heavy')], [at('block'), at('special')]], top: [{ i: 8, label: 'Moves' }] };
  },
  minPlayers: 1,
  maxPlayers: 2,
  // The host sends 30 snapshots a second; the guest predicts in between (see game.ts).
  stateRate: 30,
  steadySteps: true,
  options: [
    { key: 'blood', label: 'Blood effects', type: 'select', default: 'on', choices: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }] },
    { key: 'rounds', label: 'Rounds to win', type: 'number', min: 1, max: 3, default: 2 },
    { key: 'time', label: 'Round time', type: 'select', default: '99', choices: [{ value: '60', label: '60 seconds' }, { value: '99', label: '99 seconds' }] },
    { key: 'stage', label: 'Stage', type: 'select', default: 'random', choices: [{ value: 'random', label: 'Random' }, ...STAGE_LIST.map((s, i) => ({ value: String(i), label: s.name }))] },
    { key: 'alone', label: 'Playing alone', type: 'select', default: 'cpu', choices: [{ value: 'cpu', label: 'Against the computer' }, { value: 'circuit', label: 'The Crown Circuit', solo: true }, { value: 'practice', label: 'Practice: learn the moves' }, { value: 'couch', label: 'Two players on this screen' }] },
    { key: 'cpuSkill', label: 'Computer skill', type: 'select', default: 'normal', choices: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }] },
    { key: 'cpuFighter', label: "Computer's fighter", type: 'select', default: 'random', choices: [{ value: 'random', label: 'Random' }, ...FIGHTERS.map((f, i) => ({ value: String(i), label: f.name }))] },
  ],
  soloEntries: [{ label: 'Crown Circuit', icon: 'crown', options: { alone: 'circuit' }, progress: () => progressText(circuit()) }],
  training: { label: 'Training', options: { alone: 'practice' } },
  async load() {
    const { DuelGame } = await import('./game');
    return (ctx) => new DuelGame(ctx);
  },
};

export default duel;
