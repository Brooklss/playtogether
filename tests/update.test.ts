import { describe, expect, it } from 'vitest';
import { repairFile } from '../scripts/oldPages';
import { NeedsReload, entryOf, isLoadError, loadPatiently, noteReload, takeResume, type SiteState } from '../src/platform/update';

const lost = () => new TypeError('Failed to fetch dynamically imported module: https://x.io/playtogether/assets/game-BoZNxNMp.js');

/** Runs loadPatiently with a scripted site; time does not really pass. */
function run(fails: number, answers: SiteState[], error: () => Error = lost) {
  const log: string[] = [];
  let calls = 0;
  const result = loadPatiently(async () => {
    calls++;
    if (calls <= fails) throw error();
    return 'game';
  }, {
    ask: async () => answers.shift() ?? 'same',
    wait: async () => {},
    onOffline: () => log.push('offline'),
    onRetry: () => log.push('retry'),
    cancelled: () => calls > 50,
  });
  return { result, log, calls: () => calls };
}

function memoryStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

describe('getting the game files', () => {
  it('knows a failed download in every browser, and nothing else', () => {
    expect(isLoadError(lost())).toBe(true); // Chrome, Edge
    expect(isLoadError(new TypeError('error loading dynamically imported module: https://x.io/a.js'))).toBe(true); // Firefox
    expect(isLoadError(new TypeError('Importing a module script failed.'))).toBe(true); // Safari
    expect(isLoadError(new Error('Unable to preload CSS for /assets/a.css'))).toBe(true); // Vite
    expect(isLoadError(new Error("Cannot read properties of undefined (reading 'x')"))).toBe(false);
  });

  it('reads the version out of a page', () => {
    expect(entryOf('<script>var a = 1</script><script type="module" crossorigin src="./assets/index-C0YOyQuq.js"></script>')).toBe('index-C0YOyQuq.js');
    expect(entryOf('<script type="module" src="/src/main.ts?t=17"></script>')).toBe('main.ts');
    expect(entryOf('<html>Please sign in to the hotel wifi</html>')).toBeNull();
  });

  it('starts the game when the second try works', async () => {
    const r = run(1, ['same']);
    expect(await r.result).toBe('game');
    expect(r.log).toEqual(['retry']);
  });

  it('waits as long as the internet is gone', async () => {
    const r = run(1, ['offline', 'offline', 'offline', 'same']);
    expect(await r.result).toBe('game');
    expect(r.log).toEqual(['offline', 'offline', 'offline', 'retry']);
  });

  it('asks for a reload at once when the site was updated', async () => {
    const r = run(99, ['updated']);
    await expect(r.result).rejects.toMatchObject({ updated: true });
    expect(r.calls()).toBe(1);
  });

  it('asks for a reload when trying again never helps', async () => {
    const r = run(99, []);
    await expect(r.result).rejects.toBeInstanceOf(NeedsReload);
    expect(r.calls()).toBe(3);
  });

  it('passes on real mistakes in a game', async () => {
    const r = run(1, [], () => new Error('boom'));
    await expect(r.result).rejects.toThrow('boom');
    expect(r.calls()).toBe(1);
  });
});

describe('coming back after a reload', () => {
  const where = { updated: true, start: true, room: { solo: false, gameId: 'rootlight', options: { hostHero: '1' }, players: 2 } };

  it('continues where the player was, once', () => {
    const store = memoryStore();
    expect(noteReload(where, store, 1000)).toBe(true);
    expect(takeResume(store, 3000)).toMatchObject(where);
    expect(takeResume(store, 3000)).toBeNull();
  });

  it('forgets an old note', () => {
    const store = memoryStore();
    noteReload(where, store, 1000);
    expect(takeResume(store, 100_000)).toBeNull();
  });

  it('never reloads in a loop', () => {
    const store = memoryStore();
    expect(noteReload(where, store, 1000)).toBe(true);
    expect(noteReload(where, store, 5000)).toBe(true);
    expect(noteReload(where, store, 9000)).toBe(false);
    expect(noteReload(where, store, 200_000)).toBe(true);
  });
});

describe('pages from before this existed', () => {
  /** Runs the repair file of one old name inside a pretend old page. */
  function visit(name: string, app: unknown, store = memoryStore()) {
    const file = repairFile(name, 'RacingGame');
    const location = { href: 'https://x.io/playtogether/?room=UTQSW4', replace: (to: string) => { moved = to; } };
    let moved = '';
    const body = file.slice(0, file.indexOf('await new Promise'));
    new Function('window', 'location', 'sessionStorage', body)({ __app: app }, location, store);
    return { file, moved, store };
  }
  const app = { solo: false, session: { state: { gameId: 'racing', options: { laps: 2 }, players: [{}, {}] } } };

  it('move to the newest version, back into the room and on with Start', () => {
    const { file, moved, store } = visit('game-C9YoLJVq.js', app);
    expect(file).toContain('export { gone as RacingGame }');
    expect(moved).toMatch(/\?room=UTQSW4&u=\w+$/);
    expect(takeResume(store)).toMatchObject({ updated: true, start: true, room: { solo: false, gameId: 'racing', options: { laps: 2 }, players: 2 } });
  });

  it('also when the page never got as far as starting', () => {
    expect(takeResume(visit('index-pAPojAai.js', undefined).store)).toMatchObject({ start: false, room: null });
  });

  it('do not reload in a loop', () => {
    const store = memoryStore();
    for (let i = 0; i < 3; i++) visit('game-C9YoLJVq.js', app, store);
    expect(() => visit('game-C9YoLJVq.js', app, store)).toThrow('out of date');
  });
});
