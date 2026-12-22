/** Composes a song off the main thread: gets its name, answers with the finished loop. */
import { renderSong, type SongReply } from './soundtrack';

const post = postMessage as unknown as (m: SongReply, transfer: Transferable[]) => void;
addEventListener('message', (e: MessageEvent<string>) => {
  const [left, right] = renderSong(e.data);
  post({ name: e.data, left, right }, [left.buffer, right.buffer]);
});
