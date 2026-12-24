/** A room with everything that has to do with fighting, to look at (see replay.ts, lab()). */
import type { ChamberDef } from '../../src/games/rootlight/sim/defs';

export const LAB: ChamberDef = {
  ents: {
    a: { t: 'foe', kind: 'blot', dir: -1, sig: 'f' }, b: { t: 'foe', kind: 'wisp', sig: 'f' }, c: { t: 'foe', kind: 'shell', dir: -1, sig: 'f' }, e: { t: 'foe', kind: 'spit', dir: -1, sig: 'f' },
    t: { t: 'thicket' }, u: { t: 'thicket', hard: true }, g: { t: 'target', sig: 'g', hold: 5 }, n: { t: 'torch', sig: 'n' }, q: { t: 'torch', on: true }, k: { t: 'crate' }, r: { t: 'rope', holds: 'k' }, d: { t: 'door', when: 'f' },
  },
  map: `
########################################
########################################
###.....r..............................#
###.....r..............................#
###.....r....................%%........#
###.....r....................%%........#
###.....k......g.............%%........#
###...............b..........%%........|
[............................%%....d...|
[.................................ud...|
[....q......n.t....a....c....e....ud...|
########################################
########################################`,
};
