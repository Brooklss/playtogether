/**
 * Crownbreakers stages as plain data (no 3D code), so the lobby can list them
 * without loading the game. `view/stage.ts` builds one scene per entry, in
 * this order: its `STAGES` must have the same length and names.
 */
export interface StageInfo {
  name: string;
  blurb: string;
}

export const STAGE_LIST: StageInfo[] = [
  { name: 'Foundry Yard', blurb: 'Bells cooling in sand pits under a smoky evening sky.' },
  { name: 'Festival Rooftops', blurb: 'Tiled roofs strung with lanterns and ribbon kites.' },
  { name: 'Glassworks', blurb: 'Glowing furnaces and racks of coloured glass.' },
  { name: 'Crown Hall', blurb: 'The old throne room, cracked crown on its plinth.' },
];
