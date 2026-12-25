/**
 * Development only: measures how smoothly a match runs.
 *
 * Start any Crownbreakers match, wait for "Fight!", then in the console:
 *
 *   await __duelPerf()                          // 1800 frames, both sides played by the computer
 *   await __duelPerf({ frames: 900, mood: 2 })  // hold the stage at its climax (0 calm, 1 tense, 2 climax)
 *
 * It steps the platform's own loop frame by frame, so it also works in a tab
 * that is not shown. `programs`, `geometries` and `textures` count what was
 * made after the first frame: all three must be 0, or something is still being
 * prepared in the middle of a fight. The frame times are the page's own work;
 * `gpu` is the graphics chip's, where the browser tells. Compare runs made on
 * the same machine, at the same size, and leave the page alone meanwhile.
 */
import type { RenderCore } from '../../../platform/render/renderCore';
import type { DuelEvent, DuelState } from '../sim/types';
import type { Mood } from './mood';

export interface PerfOptions { frames?: number; mood?: -1 | 0 | 1 | 2 }
export interface PerfReport {
  quality: string; pixels: string; frames: number;
  median: number; p95: number; max: number; over16: number;
  gpu: { median: number; p95: number } | null;
  drawCalls: number; triangles: number;
  programs: number; geometries: number; textures: number;
  /** The slowest frames: which, how long, and what happened in them. */
  worst: { frame: number; ms: number; phase: string; events: string }[];
}

interface Loop { core: RenderCore; tick(now: number, draw: boolean): void; game: unknown }
interface Match { sim?: { state: DuelState }; ctrl: string[]; view: { update(s: DuelState, e: DuelEvent[], dt: number): void } | null }

const at = (sorted: number[], q: number) => +(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0).toFixed(2);

async function run({ frames = 1800, mood = -1 }: PerfOptions = {}): Promise<PerfReport> {
  const w = window as unknown as { __app?: Loop; __stage?: { mood: Mood } }, app = w.__app, game = app?.game as Match | null, view = game?.view;
  if (!app || !game?.sim || !view || !w.__stage) throw new Error('Start a Crownbreakers match first.');
  const { core } = app, r = core.renderer, gl = r.getContext() as WebGL2RenderingContext, timer = gl.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number } | null;
  const mine = Object.hasOwn(app, 'tick'), tick = app.tick, update = view.update, reset = r.info.reset, ctrl = game.ctrl, was = w.__stage.mood.force;
  const ms: number[] = [], calls: number[] = [], tris: number[] = [], gpu: number[] = [], waiting: WebGLQuery[] = [], log: PerfReport['worst'] = [];
  let seen: DuelEvent[] = [], now = performance.now();
  const count = () => [r.info.programs?.length ?? 0, r.info.memory.geometries, r.info.memory.textures];
  const collect = () => {
    while (waiting.length && gl.getQueryParameter(waiting[0], gl.QUERY_RESULT_AVAILABLE)) { const q = waiting.shift()!; gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(q); }
  };
  // The page's own animation frames do nothing meanwhile.
  app.tick = () => undefined;
  game.ctrl = ['cpu', 'cpu'];
  view.update = function (s, e, dt) { seen = e; update.call(this, s, e, dt); };
  r.info.reset = () => { calls.push(r.info.render.calls); tris.push(r.info.render.triangles); reset.call(r.info); };
  try {
    tick.call(app, now, true);
    ms.length = calls.length = tris.length = 0;
    const start = count();
    for (let i = 0; i < frames; i++) {
      const s = game.sim.state;
      if (s.phase === 'fight' && i % 400 === 100) for (const f of s.fighters) f.meter = 1000; // Crown Arts, now and then
      w.__stage.mood.force = mood;
      const q = timer && waiting.length < 8 ? gl.createQuery() : null;
      if (q) gl.beginQuery(timer!.TIME_ELAPSED_EXT, q);
      seen = [];
      const began = performance.now();
      tick.call(app, (now += 1000 / 60), true);
      const took = performance.now() - began;
      if (q) { gl.endQuery(timer!.TIME_ELAPSED_EXT); waiting.push(q); }
      ms.push(took);
      log.push({ frame: i, ms: +took.toFixed(1), phase: s.phase, events: seen.map((e) => e.type).join(' ') });
      if (log.length > 64) { log.sort((a, b) => b.ms - a.ms); log.length = 8; }
      collect();
      await new Promise((ok) => setTimeout(ok, 0));
      if (game.sim.state.phase === 'matchEnd') break;
    }
    for (let i = 0; i < 50 && waiting.length; i++) { await new Promise((ok) => setTimeout(ok, 10)); collect(); }
    const end = count(), sorted = [...ms].sort((a, b) => a - b), g = gpu.sort((a, b) => a - b), size = core.canvas;
    log.sort((a, b) => b.ms - a.ms);
    return {
      quality: core.preset.name, pixels: `${size.width}x${size.height}, scale ${core.scale.toFixed(2)}`, frames: ms.length,
      median: at(sorted, 0.5), p95: at(sorted, 0.95), max: at(sorted, 1), over16: ms.filter((v) => v > 1000 / 60).length,
      gpu: g.length ? { median: at(g, 0.5), p95: at(g, 0.95) } : null,
      drawCalls: at([...calls].sort((a, b) => a - b), 0.5), triangles: at([...tris].sort((a, b) => a - b), 0.5),
      programs: end[0] - start[0], geometries: end[1] - start[1], textures: end[2] - start[2], worst: log.slice(0, 8),
    };
  } finally {
    if (mine) app.tick = tick; else delete (app as Partial<Loop>).tick;
    delete (view as { update?: unknown }).update;
    r.info.reset = reset; game.ctrl = ctrl; w.__stage.mood.force = was;
    for (const q of waiting) gl.deleteQuery(q);
  }
}

(window as unknown as { __duelPerf: typeof run }).__duelPerf = run;
