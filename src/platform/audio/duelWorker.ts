/** Records a duel track off the main thread: the short hits first, then the stems one by one. */
import { renderStem, renderStings } from './duelRender';
import { STEMS } from './duelScore';
import type { DuelReply } from './duelMusic';

const post = postMessage as unknown as (m: DuelReply, transfer: Transferable[]) => void;
addEventListener('message', (e: MessageEvent<string>) => {
  const stings = renderStings(e.data);
  post({ stings }, Object.values(stings).flatMap((t) => [t.l.buffer, t.r.buffer]));
  for (const stem of STEMS) {
    const take = renderStem(e.data, stem);
    post({ stem, take }, [take.l.buffer, take.r.buffer]);
  }
});
