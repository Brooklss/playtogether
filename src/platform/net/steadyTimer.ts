/**
 * setInterval that keeps its pace in background tabs.
 *
 * Browsers slow normal timers to once a second (or once a minute) when a tab
 * is hidden. Timers inside a Web Worker are not slowed down, so a tiny worker
 * ticks for us. Where workers are missing (unit tests) it is a plain interval.
 */
export function steadyInterval(fn: () => void, ms: number): () => void {
  if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL?.createObjectURL === 'function') {
    try {
      const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms});`], { type: 'text/javascript' }));
      const worker = new Worker(url);
      URL.revokeObjectURL(url);
      worker.onmessage = fn;
      return () => worker.terminate();
    } catch {
      // Fall through to a normal timer.
    }
  }
  const t = setInterval(fn, ms);
  return () => clearInterval(t);
}
