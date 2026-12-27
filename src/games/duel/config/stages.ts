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
  { name: 'Halden Rooftops', blurb: 'A wet roof between the towers. Trains pass, an airship watches, and the storm is on its way.' },
  { name: 'Broken Avenue', blurb: 'Downtown at dusk, still burning. Something very large is walking behind the skyline.' },
  { name: 'Reactor Core', blurb: 'A live containment column, three spinning rings, and an alarm nobody has turned off in time yet.' },
  { name: 'Crown Hall', blurb: 'The arena of the Crown Circuit, full to the last seat, and every one of them is watching you.' },
  { name: 'Night Line', blurb: 'The roof of a goods train at full speed. Tunnels put the lights out, and the wire overhead is live.' },
  { name: 'Greywater Docks', blurb: 'A container quay on a bad night. The ship strains at her lines, and the sea is coming over the wall.' },
];
