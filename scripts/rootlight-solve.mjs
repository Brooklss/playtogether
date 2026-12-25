/**
 * Plays Rootlight levels automatically and saves the key presses.
 *
 *   node scripts/rootlight-solve.mjs            all levels
 *   node scripts/rootlight-solve.mjs 1-2        one level
 *   node scripts/rootlight-solve.mjs 1-2 3      one room of it (nothing saved)
 *   node scripts/rootlight-solve.mjs 1-2 3 reach   what can each hero reach alone?
 *
 * The result (tests/rootlight/solutions.json) is replayed by `npm test`.
 */
import { createServer } from 'vite';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';

const [only, roomArg, mode] = process.argv.slice(2);
const file = 'tests/rootlight/solutions.json';
const load = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {});
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } });
const { Solver, pack } = await vite.ssrLoadModule('/tests/rootlight/solver.ts');
const { World } = await vite.ssrLoadModule('/src/games/rootlight/sim/world.ts');
const { LEVELS } = await vite.ssrLoadModule('/src/games/rootlight/levels/index.ts');
const LANES = Math.max(2, Math.min(8, Math.floor(availableParallelism() / 2)));
let bad = 0;
if (!only) {
  // One process per level, several at a time.
  const todo = LEVELS.map((l) => l.id).sort((a, b) => b.localeCompare(a)); // the long ones first
  const all = {};
  const next = async () => {
    for (let id = todo.shift(); id; id = todo.shift()) await new Promise((done) => {
      const p = spawn(process.execPath, [process.argv[1], id, '', 'child'], { stdio: ['ignore', 'pipe', 'inherit'] });
      let out = '';
      p.stdout.on('data', (d) => (out += d));
      p.on('exit', (code) => { const at = out.indexOf('SAVE '); if (at >= 0) { all[id] = JSON.parse(out.slice(at + 5)); out = out.slice(0, at); } process.stdout.write(out); bad += code ? 1 : 0; done(); });
    });
  };
  await vite.close();
  await Promise.all(Array.from({ length: LANES }, next));
  const sorted = Object.fromEntries(LEVELS.filter((l) => all[l.id]).map((l) => [l.id, all[l.id]]));
  writeFileSync(file, JSON.stringify(sorted, null, 1) + '\n');
  process.exit(bad ? 1 : 0);
}

function drawReach(s, w) {
  const b = w.room.ch.box, rows = w.level.def.chambers[w.ci].map.split('\n').filter((r) => r.trim());
  const burr = s.reach(0), filo = s.reach(1);
  console.log('b = Burr, f = Filo, X = both');
  rows.forEach((row, r) => console.log([...row].map((ch, c) => {
    if ('#=-'.includes(ch)) return ch;
    const i = (b.y + b.h - 1 - r) * w.level.w + b.x + c, p = burr.has(i), q = filo.has(i);
    return p && q ? 'X' : p ? 'b' : q ? 'f' : ch === '.' ? ' ' : ch;
  }).join('')));
}

for (const def of LEVELS) {
  if (only && def.id !== only) continue;
  const from = roomArg ? +roomArg - 1 : 0, to = roomArg ? from : def.chambers.length - 1;
  try {
    const w = new World(def, from), s = new Solver(w);
    if (mode === 'reach') { drawReach(s, w); continue; }
    s.tick(0, 0); // online, nobody's keys count in the very first frame
    for (let i = from; i <= to; i++) {
      const t = performance.now(), n = s.log.length, k = s.stats.nodes;
      if (!def.chambers[i].solve) throw new Error(`room ${i + 1} has no recipe`);
      s.room(def.chambers[i].solve);
      console.log(`ok   ${def.id} room ${i + 1}: ${((s.log.length - n) / 60).toFixed(1)} s of play, ${s.stats.nodes - k} positions, ${((performance.now() - t) / 1000).toFixed(1)} s`);
    }
    if (mode === 'child') console.log('SAVE ' + JSON.stringify(pack(s.log)));
    else if (!roomArg) writeFileSync(file, JSON.stringify({ ...load(), [def.id]: pack(s.log) }, null, 1) + '\n');
  } catch (e) {
    bad++;
    console.log(`FAIL ${e.message}`);
  }
}
await vite.close();
process.exit(bad ? 1 : 0);
