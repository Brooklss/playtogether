/**
 * Crownbreakers does much of its slow work ahead of time (see
 * scripts/build-duel-ahead.mjs). This decides whether the results still fit the
 * source code, by a mark of every file that has a say in them, and tells the
 * page which it can use (src/games/duel/view/aheadlist.ts).
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

const V = 'src/games/duel/view', D = 'public/duel';
const dir = (d: string, ext: string) => (existsSync(d) ? readdirSync(d) : []).filter((f) => f.endsWith(ext)).sort().map((f) => `${d}/${f}`);
/** What each kind of result is made from. `KIT` changes when the way the files are written does. */
const KIT = 'src/games/duel/view/ahead.ts';
export const SOURCES = {
  wear: () => [KIT, `${V}/costume.ts`, `${V}/garment.ts`, `${V}/bodies.ts`, ...dir(`${D}/heroes`, '.glb')],
  poses: () => [KIT, `${V}/clips.ts`, `${V}/rig.ts`, `${V}/bodies.ts`, `${D}/clips/clips.bin`, `${D}/clips/clips.json`],
  light: () => [KIT, `${V}/stagelight.ts`],
  /** What else the build tool looks at before it does the light again. The page need not: every piece of light in a file says what it was made from. */
  stages: () => [`${V}/stagekit.ts`, `${V}/realkit.ts`, `${V}/rng.ts`, `${V}/scenery.ts`, `${V}/arena.ts`, 'src/games/duel/sim/types.ts', 'src/games/duel/config/stages.ts', ...dir(`${V}/stages`, '.ts'), ...dir(`${D}/env`, '.hdr')],
};
export type Part = keyof typeof SOURCES;
export const INDEX = `${D}/ahead/index.json`;

/** The same on every machine: line ends do not count. */
export function stamp(part: Part, root = '.'): string {
  const h = createHash('sha256');
  for (const f of SOURCES[part]().map((f) => join(root, f))) {
    if (!existsSync(f)) { h.update(`no ${f}`); continue; }
    h.update(/\.(ts|json)$/.test(f) ? readFileSync(f, 'utf8').replace(/\r\n/g, '\n') : readFileSync(f));
  }
  return h.digest('hex').slice(0, 16);
}

export interface Index { stamps: Partial<Record<Part, string>>; built: string; wear: Record<string, string>; poses: string; light: Record<string, string> }
export function readIndex(root = '.'): Partial<Index> { try { return JSON.parse(readFileSync(join(root, INDEX), 'utf8')) as Index; } catch { return {}; } }

/** The parts that can be used as they are. */
export function fresh(root = '.') {
  const ix = readIndex(root), ok = (p: Part) => ix.stamps?.[p] === stamp(p, root);
  return { wear: ok('wear') ? ix.wear ?? {} : {}, poses: ok('poses') ? ix.poses ?? null : null, light: ok('light') ? ix.light ?? {} : {} };
}

export function duelAhead(): Plugin {
  let root = '.', serving = false;
  const id = () => resolve(root, `${V}/aheadlist.ts`).replace(/\\/g, '/');
  return {
    name: 'duel-ahead',
    configResolved(c) { root = c.root; serving = c.command === 'serve'; },
    load(file) {
      if (file.split('?')[0].replace(/\\/g, '/').toLowerCase() !== id().toLowerCase()) return null;
      const list = fresh(root);
      if (!serving) for (const [what, on] of [['costumes', Object.keys(list.wear).length], ['clips', list.poses], ['stage light', Object.keys(list.light).length]] as const) if (!on) this.warn(`Crownbreakers: the ${what} made ahead of time are missing or out of date, so players wait longer. Run: node scripts/build-duel-ahead.mjs`);
      return `export const AHEAD = ${JSON.stringify(list)};`;
    },
    configureServer(server) {
      const look = (f: string) => {
        f = f.replace(/\\/g, '/');
        if (!/\/games\/duel\/view\/|\/duel\/ahead\/index\.json$/.test(f)) return;
        const m = server.moduleGraph.getModuleById(id()); if (m) server.moduleGraph.invalidateModule(m);
      };
      server.watcher.on('change', look); server.watcher.on('add', look);
    },
  };
}
