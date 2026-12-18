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
  { id: 'neon', name: 'Neon Bay', description: 'Night-time synthwave city: neon arches, glowing towers, wet streets.', thumb: 'linear-gradient(160deg,#12062e,#6a1a7a 50%,#ff3d9a)', load: () => json(import('./neon.json')) },
  { id: 'coastal', name: 'Sunset Coast', description: 'Seaside city streets, beaches and a cliff-top shortcut.', thumb: 'linear-gradient(160deg,#ff9a5a,#ff5fa2 45%,#2e86de)', load: () => json(import('./coastal.json')) },
  { id: 'canyon', name: 'Red Rock Canyon', description: 'Sandstone canyons, big jumps and a dusty dry riverbed.', thumb: 'linear-gradient(160deg,#ffcf7a,#e0703a 50%,#7a2e1d)', load: () => json(import('./canyon.json')) },
  { id: 'snow', name: 'Frostpeak Pass', description: 'Climb snowy mountain switchbacks under towering peaks.', thumb: 'linear-gradient(160deg,#e8f4ff,#8fb8e8 50%,#3a4f7a)', load: () => json(import('./snow.json')) },
  { id: 'test', name: 'Practice Ring', description: 'A short, friendly loop for learning to drift.', thumb: 'linear-gradient(160deg,#bfe3ff,#7fb24a)', load: () => json(import('./test.json')) },
];

export const mapById = (id: string) => MAPS.find((m) => m.id === id);
