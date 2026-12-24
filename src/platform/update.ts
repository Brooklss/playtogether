/**
 * Getting the game's files, also when something goes wrong on the way.
 *
 * Every published version has new file names and the old files disappear from
 * the site. A page that was opened before an update therefore asks for files
 * that no longer exist, and only a reload helps. A dropped connection looks
 * the same to the browser, but there trying again is enough. This file tells
 * the two apart and remembers where the player was across a reload.
 */
import type { GameOptions } from './types';

/** Did the browser fail to download a part of the program? (Each browser words it differently.) */
export function isLoadError(e: unknown): boolean {
  const text = e instanceof Error ? e.message : String(e);
  return /dynamically imported module|importing a module script failed|unable to preload css/i.test(text);
}

/** The start file a page names, e.g. "index-C0YOyQuq.js". It changes with every version. */
export function entryOf(html: string): string | null {
  const src = /<script\b(?=[^>]*\btype="module")[^>]*\bsrc="([^"]+)"/i.exec(html)?.[1];
  return src ? fileName(src) : null;
}

const fileName = (url: string) => url.split(/[?#]/)[0].split('/').pop()!;

/** 'updated': the site has a newer version than this page. 'offline': the site can't be reached. */
export type SiteState = 'same' | 'updated' | 'offline';

/** Compares this page with the one on the site right now, past every cache. */
export async function askSite(): Promise<SiteState> {
  const running = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src;
  try {
    const res = await fetch(`${location.pathname}?u=${Date.now().toString(36)}`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!res.ok) return 'offline';
    const newest = entryOf(await res.text());
    // A page without a start file is not ours, e.g. the sign-in page of a public wifi.
    if (!newest) return 'offline';
    return running && fileName(running) !== newest ? 'updated' : 'same';
  } catch {
    return 'offline';
  }
}

/** Thrown when only a fresh page can help. */
export class NeedsReload extends Error {
  constructor(readonly updated: boolean) {
    super('The page has to reload to get the game');
  }
}

export interface RetryOptions {
  ask?: () => Promise<SiteState>;
  wait?: (ms: number) => Promise<void>;
  /** Called while the connection is down, to tell the player. */
  onOffline?: () => void;
  /** Called when we are back online and try again. */
  onRetry?: () => void;
  /** True once nobody waits for the result any more. */
  cancelled?: () => boolean;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Runs `load` and, if the files don't arrive, finds out why: waits for the
 * connection to come back, or throws `NeedsReload` if this page is too old.
 */
export async function loadPatiently<T>(load: () => Promise<T>, o: RetryOptions = {}): Promise<T> {
  const ask = o.ask ?? askSite;
  const wait = o.wait ?? sleep;
  let reachable = 0;
  for (;;) {
    try {
      return await load();
    } catch (e) {
      if (!isLoadError(e) || o.cancelled?.()) throw e;
      let site = await ask();
      while (site === 'offline') {
        o.onOffline?.();
        await wait(2000);
        if (o.cancelled?.()) throw e;
        site = await ask();
      }
      if (site === 'updated') throw new NeedsReload(true);
      // The site is fine, so the file got lost on the way. Some browsers
      // remember that failure for as long as the page is open.
      if (++reachable > 2) throw new NeedsReload(false);
      o.onRetry?.();
      await wait(400 * reachable);
    }
  }
}

// ------------------------------------------------------------- across a reload

/** Where the player was before the page reloaded itself. */
export interface Resume {
  updated: boolean;
  /** They had pressed Start. */
  start: boolean;
  /** The room they were in. If everyone had to reload, somebody opens it again exactly like this. */
  room: { solo: boolean; gameId: string; options: GameOptions; players: number } | null;
}

const RESUME_KEY = 'pt.resume.v1';
const RELOADS_KEY = 'pt.reloads.v1';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Notes a reload. False if we already reloaded twice just now: then it clearly doesn't help. */
export function noteReload(r: Resume, store: Store = sessionStorage, now = Date.now()): boolean {
  try {
    const recent = (JSON.parse(store.getItem(RELOADS_KEY) ?? '[]') as number[]).filter((t) => now - t < 90_000);
    if (recent.length >= 2) return false;
    store.setItem(RELOADS_KEY, JSON.stringify([...recent, now]));
    store.setItem(RESUME_KEY, JSON.stringify({ ...r, at: now }));
    return true;
  } catch {
    return false; // storage blocked: we could not tell a loop from a first try
  }
}

/** What to continue after a reload, once. */
export function takeResume(store: Store = sessionStorage, now = Date.now()): Resume | null {
  try {
    const r = JSON.parse(store.getItem(RESUME_KEY) ?? 'null') as (Resume & { at: number }) | null;
    store.removeItem(RESUME_KEY);
    return r && now - r.at < 60_000 ? r : null;
  } catch {
    return null;
  }
}

/** Opens this address again; the extra part makes sure no cache answers with the old page. */
export function reloadFresh() {
  const url = new URL(location.href);
  url.searchParams.set('u', Date.now().toString(36));
  location.replace(url.href);
}

/** Takes that extra part out of the address bar again. */
export function tidyAddress() {
  const url = new URL(location.href);
  if (!url.searchParams.has('u')) return;
  url.searchParams.delete('u');
  history.replaceState(null, '', url.href);
}
