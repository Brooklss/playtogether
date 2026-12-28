/** Works out pictures off the main thread: gets a task, answers with its pixels. */
import { paint, type Done, type Task } from './paintings';

const post = postMessage as unknown as (m: { done?: Done; error?: string }, transfer?: Transferable[]) => void;
addEventListener('message', (e: MessageEvent<Task>) => {
  paint(e.data).then((done) => post({ done }, done.map((d) => d.buffer)), (err) => post({ error: String(err) }));
});
