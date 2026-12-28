/** Makes the sounds of a fight off the main thread: the blows first, then the rest, then whatever place is asked for. */
import { SOUNDS, makeSound, type Sound } from './duelFoley';
import { REACTION_TAKES, makeBed, makeReaction, makeRoom, type Place, type Reaction } from './duelPlaces';

export type FoleyAsk = { what: 'sounds' } | { what: 'place'; place: Place } | { what: 'room'; place: Place; rate: number };
/** `takes[i][c]` = the samples of take i, channel c. */
export interface FoleyReply { ask: FoleyAsk; name: string; takes: Float32Array[][]; loop: boolean; rate?: number; last?: boolean }

const post = postMessage as unknown as (m: FoleyReply, transfer: Transferable[]) => void;
const send = (m: FoleyReply) => post(m, m.takes.flat().map((d) => d.buffer));

addEventListener('message', ({ data: ask }: MessageEvent<FoleyAsk>) => {
  if (ask.what === 'sounds') {
    const all = Object.entries(SOUNDS as Record<string, Sound>);
    all.forEach(([name, s], i) => send({ ask, name, loop: !!s.loop, takes: Array.from({ length: s.takes }, (_, k) => [makeSound(name, k)]), last: i === all.length - 1 }));
  } else if (ask.what === 'room') send({ ask, name: 'room', loop: false, takes: [makeRoom(ask.place, ask.rate)], rate: ask.rate, last: true });
  else {
    send({ ask, name: 'bed', loop: true, takes: [makeBed(ask.place, 0)] });
    send({ ask, name: 'bedHot', loop: true, takes: [makeBed(ask.place, 1)], last: ask.place !== 'hall' });
    if (ask.place === 'hall') { const all = Object.keys(REACTION_TAKES) as Reaction[]; all.forEach((name, i) => send({ ask, name, loop: false, takes: Array.from({ length: REACTION_TAKES[name] }, (_, k) => makeReaction(name, k)), last: i === all.length - 1 })); }
  }
});
