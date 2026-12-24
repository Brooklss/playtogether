/**
 * Plays the recorded solutions in the real game, for looking at pictures and
 * measuring. In the browser console of the dev server, inside a Rootlight game:
 *   const { replay } = await import('/tests/rootlight/replay.ts');
 *   await replay.open('2-1'); replay.to(900);   // frame 900 of the solution
 */
import solutions from './solutions.json';
import { unpack } from './solver';
import { LEVELS } from '../../src/games/rootlight/levels';
import type { ChamberDef } from '../../src/games/rootlight/sim/defs';

const w = window as any;
let keys: [number, number][] = [], at = 0, upd: (dt: number) => void, ren: (dt: number, a: number) => void, held: unknown = null;

function take() {
  const g = w.__app.game;
  if (held === g) return g;
  held = g;
  upd = g.update.bind(g); ren = g.render.bind(g);
  // A tab nobody looks at doesn't run its animations.
  const css = document.createElement('style'); css.textContent = '.rl *, .rlm, .rlm * { transition:none !important; animation:none !important }'; document.head.append(css);
  g.update = () => {}; g.render = () => {}; // the platform's loop looks on
  g.input.read = (slot: string) => keys[at]?.[slot === 'p1' ? 0 : 1] ?? 0;
  return g;
}

export const replay = {
  async open(id: string, chamber = 0) {
    const g = take();
    g.mode = 'couch'; g.active = 0; g.said?.clear();
    keys = unpack((solutions as Record<string, string>)[id]) as [number, number][]; at = 0;
    await g.begin({ e: 0, l: LEVELS.findIndex((l) => l.id === id), c: chamber, seeds: 0, time: 0, falls: 0, burr: '' });
    return keys.length;
  },
  /**
   * Online with two tabs: call this in both, then start the level in the host's tab. Each side
   * presses only its own keys of the solution, in real time, even in a tab nobody looks at.
   */
  online(id: string) {
    const g = take(); keys = unpack((solutions as Record<string, string>)[id]) as [number, number][];
    g.input.read = () => (g.rb ? keys[g.rb.frame + 1]?.[g.me] ?? 0 : 0);
    const clock = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 8)']))), t0 = performance.now(); let n = 0;
    clock.onmessage = () => { const want = Math.floor(((performance.now() - t0) * 60) / 1000); if (want - n > 30) n = want - 30; for (; n < want; n++) upd(1 / 60); };
    return () => { const x = g.world, r = g.rb; return x ? { frame: r?.frame, of: keys.length, room: x.ci, done: x.done, burr: [+x.burr.x.toFixed(2), +x.burr.y.toFixed(2), x.burr.hp], filo: [+x.filo.x.toFixed(2), +x.filo.y.toFixed(2), x.filo.hp], falls: x.burr.falls + x.filo.falls, waited: r?.waiting, ...r?.stats } : 'menu'; };
  },
  /** Go on to this frame; the last `show` frames are drawn as well. */
  to(frame: number, show = 90) {
    const core = w.__app.core;
    take();
    for (; at < frame; at++) { upd(1 / 60); if (at <= frame - show) w.__app.game.hud.update(1 / 60, [{ x: 0, y: 0 }, { x: 0, y: 0 }]); if (at > frame - show) { ren(1 / 60, 1); if (at > frame - 3) core.render(1 / 60); } }
    const g = w.__app.game;
    return { at, room: g.world.ci, dead: [g.world.burr.dead, g.world.filo.dead], done: g.world.done };
  },
  /** Frame where a room starts. */
  room(ci: number, extra = 0, show = 90) { const g = take(); while (g.world.ci < ci && at < keys.length) { upd(1 / 60); g.hud.update(1 / 60, [{ x: 0, y: 0 }, { x: 0, y: 0 }]); at++; } return this.to(at + extra, show); },
  /** Many places at once: [level, room, frames after entering it]. Click to close. */
  async sheet(list: [string, number, number][], cols = 3) {
    const src = w.__app.core.renderer.domElement as HTMLCanvasElement, W = 1500 / cols, H = (W * src.height) / src.width;
    const c = document.createElement('canvas'), g = c.getContext('2d')!; c.id = 'sheet'; c.width = 1500; c.height = H * Math.ceil(list.length / cols);
    document.getElementById('sheet')?.remove(); c.style.cssText = 'position:fixed;inset:0;width:100vw;height:auto;max-height:100vh;z-index:99999;background:#000'; c.onclick = () => c.remove(); document.body.append(c);
    const out: string[] = []; let now = '';
    for (let i = 0; i < list.length; i++) {
      const [id, ci, extra] = list[i]; if (now !== id) { await this.open(id); now = id; }
      const r = this.room(ci, extra, 70); w.__app.core.render(1 / 60); g.drawImage(src, (i % cols) * W, Math.floor(i / cols) * H, W, H); g.fillStyle = '#fff'; g.font = '16px sans-serif'; g.fillText(`${id} room ${ci + 1}`, (i % cols) * W + 8, Math.floor(i / cols) * H + H - 10); out.push(`${id}/${r.room + 1}${r.dead.some(Boolean) ? ' dead' : ''}`);
    }
    return out.join(', ');
  },
  /** Try out a room that is in no level, with keys [frames, Burr, Filo] from sim/defs.ts. */
  async lab(chamber: ChamberDef, list: [number, number, number][]) {
    const g = take(), l = LEVELS[0], own = l.chambers; g.mode = 'couch'; g.active = 0;
    keys = list.flatMap(([n, a, b]) => Array.from({ length: n }, () => [a, b] as [number, number])); at = 0;
    l.chambers = [chamber];
    try { await g.begin({ e: 0, l: 0, c: 0, seeds: 0, time: 0, falls: 0, burr: '' }); } finally { l.chambers = own; }
    return keys.length;
  },
  /** Several moments of what runs right now, side by side; `zoom` cuts out the middle. */
  film(frames: number[], cols = 3, zoom = 1) {
    const src = w.__app.core.renderer.domElement as HTMLCanvasElement, W = 1500 / cols, H = (W * src.height) / src.width, c = document.createElement('canvas'), g = c.getContext('2d')!;
    c.id = 'sheet'; c.width = 1500; c.height = H * Math.ceil(frames.length / cols); document.getElementById('sheet')?.remove(); c.style.cssText = 'position:fixed;inset:0;width:100vw;height:auto;max-height:100vh;z-index:99999;background:#000'; c.onclick = () => c.remove(); document.body.append(c);
    frames.forEach((f, i) => { this.to(f, 60); w.__app.core.render(1 / 60); const sw = src.width / zoom, sh = src.height / zoom; g.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, (i % cols) * W, Math.floor(i / cols) * H, W, H); g.fillStyle = '#fff'; g.font = '16px sans-serif'; g.fillText(String(f), (i % cols) * W + 8, Math.floor(i / cols) * H + H - 10); });
    const x = w.__app.game.world; return { at, hp: [x.burr.hp, x.filo.hp], bond: x.bond, foes: x.room.foes.map((q: { hp: number }) => q.hp) };
  },
  /** Real keys and touches again, one picture at a time: `hands(20)` goes on 20 frames with whatever is held now. */
  hands(frames: number) {
    const g = take(); delete g.input.read;
    for (let i = 0; i < frames; i++) { upd(1 / 60); if (i > frames - 20) ren(1 / 60, 1); }
    w.__app.core.render(1 / 60);
    const x = g.world; return { b: [+x.burr.x.toFixed(1), +x.burr.y.toFixed(1)], f: [+x.filo.x.toFixed(1), +x.filo.y.toFixed(1)], active: g.active, shots: x.room.shots.length, room: x.ci };
  },
  /** Average time per picture in ms, with the graphics card really finished. */
  time(n = 60) {
    const core = w.__app.core, gl = core.renderer.getContext(); take();
    const px = new Uint8Array(4), wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let cpu = 0; wait();
    const t0 = performance.now();
    for (let i = 0; i < n; i++) { const a = performance.now(); ren(1 / 60, 1); core.render(1 / 60); cpu += performance.now() - a; wait(); }
    return { ms: +((performance.now() - t0) / n).toFixed(2), cpu: +(cpu / n).toFixed(2) };
  },
};

/** From the home page to a running game, by its own buttons. */
export async function go() {
  const click = async (t: string) => {
    for (let i = 0; i < 80; i++) {
      const b = [...document.querySelectorAll<HTMLElement>('button,[role=radio]')].find((e) => e.textContent!.trim().startsWith(t) && e.offsetParent);
      if (b) { b.click(); return; }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('no button ' + t);
  };
  for (const t of ['Rootlight', 'Play solo', 'Start', 'Two players']) await click(t);
  await new Promise((r) => setTimeout(r, 800));
  w.R = replay;
}
