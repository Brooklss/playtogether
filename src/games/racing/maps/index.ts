/**
 * Map registry. Each map is a JSON file loaded on demand (its own small chunk),
 * so adding maps never makes the first page load bigger.
 * To add a map: create `my-map.json` (see docs/ADDING_A_MAP.md) and add a line here.
 */
import type { MapDef } from '../sim/mapTypes';

export interface MapEntry {
  id: string;
  name: string;
  description: string;
  /** CSS gradient for the vote card. */
  thumb: string;
  load: () => Promise<MapDef>;
}

const json = (p: Promise<{ default: unknown }>) => p.then((m) => m.default as MapDef);

export const MAPS: MapEntry[] = [
  { id: 'neon', name: 'Neon Bay', description: 'City streets after the rain: neon arches, lit towers, wet asphalt.', thumb: 'linear-gradient(160deg,#12062e,#6a1a7a 50%,#ff3d9a)', load: () => json(import('./neon.json')) },
  { id: 'coastal', name: 'Sunset Coast', description: 'Seaside city streets, beaches and a cliff-top shortcut.', thumb: 'linear-gradient(160deg,#ff9a5a,#ff5fa2 45%,#2e86de)', load: () => json(import('./coastal.json')) },
  { id: 'canyon', name: 'Red Rock Canyon', description: 'Sandstone canyons, big jumps and a dusty dry riverbed.', thumb: 'linear-gradient(160deg,#ffcf7a,#e0703a 50%,#7a2e1d)', load: () => json(import('./canyon.json')) },
  { id: 'snow', name: 'Frostpeak Pass', description: 'Climb snowy mountain switchbacks under towering peaks.', thumb: 'linear-gradient(160deg,#e8f4ff,#8fb8e8 50%,#3a4f7a)', load: () => json(import('./snow.json')) },
  { id: 'sakura', name: 'Cherry Pass', description: 'Up a mountain pass in full blossom, through old gates and down to the lake.', thumb: 'linear-gradient(160deg,#fbe3e8,#f29ab0 50%,#4d7f8f)', load: () => json(import('./sakura.json')) },
  { id: 'ember', name: 'Ember Isle', description: 'Black basalt, rivers of lava and an angry volcano.', thumb: 'linear-gradient(160deg,#1c1216,#7a2a14 50%,#ff7a1a)', load: () => json(import('./ember.json')) },
  { id: 'circuit', name: 'Silverbrook Ring', description: 'A grand-prix circuit in the rain, with full grandstands.', thumb: 'linear-gradient(160deg,#c3ccd3,#6f7d88 50%,#3f5a3a)', load: () => json(import('./circuit.json')) },
  { id: 'test', name: 'Practice Ring', description: 'A short, friendly loop for learning to drift.', thumb: 'linear-gradient(160deg,#bfe3ff,#7fb24a)', load: () => json(import('./test.json')) },
];

export const mapById = (id: string) => MAPS.find((m) => m.id === id);
