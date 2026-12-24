/**
 * Repairs pages that were opened before `src/platform/update.ts` existed.
 *
 * Such a page asks for files of its own old version when a game starts. Those
 * are gone, and the page can't recover ("Failed to fetch dynamically imported
 * module"). So the build puts a tiny file under each of those old names
 * (`old-files.json`: file name → the names it exported). It moves the page to
 * the newest version and leaves a note about the room, which the new page
 * picks up. Pages from version 1e01dc7 on do this themselves, so the list
 * never has to grow. It can be deleted once nobody has such an old tab open.
 */
import type { Plugin } from 'vite';
import oldFiles from './old-files.json' with { type: 'json' };

/** Runs in the old page. Must not finish: the old page would go on with an empty game. */
function moveOn(pressedStart: boolean) {
  const recent = (JSON.parse(sessionStorage.getItem('pt.reloads.v1') ?? '[]') as number[]).filter((t) => Date.now() - t < 90_000);
  if (recent.length >= 3) throw new Error('This page is out of date. Please close this tab and open PlayTogether again.');
  sessionStorage.setItem('pt.reloads.v1', JSON.stringify([...recent, Date.now()]));
  const app = (window as any).__app;
  const s = app?.session?.state;
  const room = s ? { solo: !!app.solo, gameId: s.gameId, options: s.options, players: s.players.length } : null;
  sessionStorage.setItem('pt.resume.v1', JSON.stringify({ updated: true, start: pressedStart, room, at: Date.now() }));
  const url = new URL(location.href);
  url.searchParams.set('u', Date.now().toString(36));
  location.replace(url.href);
}

export function repairFile(name: string, exported: string): string {
  const names = exported.split(' ').filter(Boolean);
  return `// Moves pages of an old version to the newest one (scripts/oldPages.ts).
let gone;
(${moveOn.toString()})(${name.startsWith('game-')});
await new Promise(() => {});
export { ${names.map((n) => `gone as ${n}`).join(', ')} };
`;
}

export function oldPages(): Plugin {
  return {
    name: 'old-pages',
    apply: 'build',
    generateBundle(_, bundle) {
      for (const [name, exported] of Object.entries(oldFiles)) {
        const fileName = `assets/${name}`;
        if (!(fileName in bundle)) this.emitFile({ type: 'asset', fileName, source: repairFile(name, exported) });
      }
    },
  };
}
