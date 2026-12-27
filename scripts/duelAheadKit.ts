/** The parts of Crownbreakers that scripts/build-duel-ahead.mjs runs under Node. */
export * as THREE from 'three';
export { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
export { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
export { ROSTER as FIGHTERS } from '../src/games/duel/config/fighters';
export { STAGE_LIST } from '../src/games/duel/config/stages';
export * as ahead from '../src/games/duel/view/ahead';
export { arenaLight, buildArena } from '../src/games/duel/view/arena';
export { prepare } from '../src/games/duel/view/bodies';
export { bodyKey, clipsFor, useClips } from '../src/games/duel/view/clips';
export { cut } from '../src/games/duel/view/costume';
export { loadFirst, loadStages } from '../src/games/duel/view/realkit';
export { recordLight } from '../src/games/duel/view/stagelight';
export { readIndex, stamp } from './duelAhead';
