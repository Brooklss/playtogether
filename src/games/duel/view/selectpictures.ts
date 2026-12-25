/**
 * Development only: makes the still pictures the menus use, from the real
 * models. `npm run dev`, then `node scripts/duel-pictures.mjs` calls these two
 * and saves the results as public/hero/duel-<fighter>.webp and
 * public/hero/duel-stage-<stage>.webp. By hand, in the console of a page where
 * Crownbreakers has been loaded:
 *
 *   await __duelPortraits()       one WebP data URL per fighter, in FIGHTERS order
 *   await __duelPortraits([7])    just that one ('png' as second argument for PNG)
 *   await __duelStagePictures()   one per stage (call it outside a match)
 *
 * After adding a fighter, also add where the top of its head is to CUTOUTS in
 * src/platform/ui/broadcast.ts: the script prints that number.
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { AssetLoader } from '../../../platform/assets/loader';
import { FIGHTERS } from '../config/fighters';
import { DuelSim } from '../sim/duel';
import type { FighterState } from '../sim/types';
import { FighterModel, makeRim, preloadHeroes } from './fighters';
import { DuelView, STAGES } from './stage';

/** Size and framing of the cut-outs; the menus count on all of them being alike. */
export const PORTRAIT = { w: 820, h: 836, fov: 20, view: 2.09, y: 0.987, x: 0, turn: -0.55, up: 0.04 };

const canvasOf = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

export async function portraits(core: RenderCore, assets: AssetLoader, which?: number[], type: 'webp' | 'png' = 'webp', frame: Partial<typeof PORTRAIT> = {}): Promise<string[]> {
  await preloadHeroes(assets);
  const F = { ...PORTRAIT, ...frame }, r = core.renderer, S = 2, W = F.w * S, H = F.h * S;
  const scene = new THREE.Scene();
  const env = core.skyEnvironment('#1d2230', '#5a5f72', '#0b0c11', ['#ffffff', '#ffcf5a']);
  scene.environment = env; if (env) scene.environmentIntensity = 0.6;
  const light = (c: number, k: number, x: number, y: number, z: number) => { const l = new THREE.DirectionalLight(c, k); l.position.set(x, y, z); scene.add(l); };
  light(0xfff0dc, 3.2, 4, 7, 6); light(0x8fbaff, 2.6, -5, 4, -6); light(0xffffff, 0.9, -4, 2, 6);
  scene.add(new THREE.HemisphereLight(0xa9b4d0, 0x1a1c24, 1.2));
  const d = F.view / 2 / Math.tan((F.fov / 2) * Math.PI / 180), cam = new THREE.PerspectiveCamera(F.fov, F.w / F.h, 0.1, 60);
  cam.position.set(F.x, F.y + d * Math.sin(F.up), d * Math.cos(F.up)); cam.lookAt(F.x, F.y, 0); cam.updateMatrixWorld();
  const shot = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 }), out = new THREE.WebGLRenderTarget(W, H);
  // Film curve and screen colours, with the outline kept clean (no dark fringe).
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
    uniforms: { t: { value: shot.texture }, toneMappingExposure: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `varying vec2 vUv; uniform sampler2D t;
      #include <tonemapping_pars_fragment>
      void main() { vec4 c = texture2D(t, vUv); vec3 k = c.a > 0.001 ? c.rgb / c.a : vec3(0.0); gl_FragColor = vec4(sRGBTransferOETF(vec4(ACESFilmicToneMapping(clamp(k, 0.0, 80.0)), 1.0)).rgb, c.a); }`,
  }));
  quad.frustumCulled = false;
  const flat = new THREE.Scene(), eye = new THREE.Camera(); flat.add(quad);
  const px = new Uint8Array(W * H * 4), big = canvasOf(W, H), small = canvasOf(F.w, F.h), list: string[] = [];
  const old = { target: r.getRenderTarget(), color: r.getClearColor(new THREE.Color()), alpha: r.getClearAlpha() };
  const table = new THREE.Group(); table.rotation.y = F.turn; scene.add(table);
  for (const i of which ?? FIGHTERS.map((_, k) => k)) {
    const rim = makeRim(); rim.color.value.set('#a8c4ff'); rim.strength.value = 0.5;
    const m = new FighterModel(core, i, 0, '', false, rim, false);
    const fs: FighterState = { fighter: i, x: 0, y: 0, vx: 0, vy: 0, facing: 1, health: 1, maxHealth: 1, meter: 0, state: 'idle', move: null, stateTicks: 0, combo: 0, reel: 'none', recharge: [0, 0], style: 0, holding: -1, wins: 0 };
    table.add(m.root); scene.add(m.world); table.updateMatrixWorld();
    for (let k = 0; k < 150; k++) { fs.stateTicks = k; m.update(fs, undefined, 0, 0, 0, 1 / 60, k / 60, false); }
    r.setClearColor(0, 0);
    r.setRenderTarget(shot); r.clear(); r.render(scene, cam);
    r.setRenderTarget(out); r.clear(); r.render(flat, eye);
    r.readRenderTargetPixels(out, 0, 0, W, H, px);
    const img = big.getContext('2d')!.createImageData(W, H);
    for (let y = 0; y < H; y++) img.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
    big.getContext('2d')!.putImageData(img, 0, 0);
    const c = small.getContext('2d')!;
    c.imageSmoothingQuality = 'high'; c.clearRect(0, 0, F.w, F.h); c.drawImage(big, 0, 0, F.w, F.h);
    list.push(small.toDataURL(`image/${type}`, 0.9));
    m.dispose();
  }
  r.setRenderTarget(old.target); r.setClearColor(old.color, old.alpha);
  shot.dispose(); out.dispose(); quad.geometry.dispose(); (quad.material as THREE.Material).dispose();
  return list;
}

export async function stagePictures(core: RenderCore, assets: AssetLoader, w = 720, h = 450): Promise<string[]> {
  await preloadHeroes(assets);
  const list: string[] = [], small = canvasOf(w, h), src = core.canvas;
  for (let stage = 0; stage < STAGES.length; stage++) {
    const view = new DuelView(core, { fighters: [0, 1], outfits: [0, 0], colors: ['#ff2d46', '#4cc4ff'], stage, roundsToWin: 2 });
    const sim = new DuelSim({ fighters: [0, 1], roundsToWin: 2, roundSeconds: 99, seed: 7, stage });
    // The heroes step out of the picture: this is about the place.
    const v = view as unknown as { models: FighterModel[]; arena: { u: { uHero?: { value: THREE.Vector4[] } } } };
    const none = { x: 0, up: false, down: false, light: false, heavy: false, special: false, block: false } as const;
    for (let k = 0; k < 200; k++) {
      view.update(sim.state, sim.step([none, none]), 1 / 60);
      for (const m of v.models) { m.root.visible = false; m.world.visible = false; }
      for (const q of v.arena.u.uHero?.value ?? []) q.w = 0;
      if (k > 196) core.render(1 / 60);
    }
    const a = w / h, sw = Math.min(src.width, src.height * a), sh = sw / a;
    small.getContext('2d')!.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, w, h);
    list.push(small.toDataURL('image/webp', 0.84));
    view.dispose();
    core.setView(null, null);
  }
  core.finish = null;
  return list;
}

if (import.meta.env.DEV) {
  const w = window as unknown as { __app?: { core: RenderCore; assets: AssetLoader }; __duelPortraits?: unknown; __duelStagePictures?: unknown };
  w.__duelPortraits = (which?: number[], type?: 'webp' | 'png', frame?: Partial<typeof PORTRAIT>) => portraits(w.__app!.core, w.__app!.assets, which, type, frame);
  w.__duelStagePictures = () => stagePictures(w.__app!.core, w.__app!.assets);
}
