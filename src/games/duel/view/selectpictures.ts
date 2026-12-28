/**
 * Development only: makes the still pictures the menus use, from the real
 * models, materials and stages. `npm run dev`, then `node scripts/duel-pictures.mjs`
 * calls these and saves the results (see there). By hand, in the console of a
 * page where Crownbreakers has been loaded:
 *
 *   await __duelPortraits([7])      WebP data URLs, one per fighter asked for (all without an argument)
 *   await __duelPoses(7)            a sheet of numbered poses to choose from (PNG)
 *   await __duelStagePictures()     one per stage   (outside a match)
 *   await __duelPoster()            the key image   (outside a match, window 1600 x 900)
 *
 * A new fighter needs nothing here: they get a pose that suits everybody. A
 * better one goes into POSES, a stage's best angle into SHOTS.
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { AssetLoader } from '../../../platform/assets/loader';
import { ROSTER as FIGHTERS, moveKey, type FighterId, type MoveKey } from '../config/fighters';
import { DuelSim } from '../sim/duel';
import { MOVES } from '../sim/moves';
import type { FighterState, MoveDef, MoveSlot } from '../sim/types';
import { FighterModel, makeRim, preloadHeroes } from './fighters';
import { placeLight } from './realkit';
import { DuelView, STAGES } from './stage';

/**
 * Size and framing of the cut-outs. The menus count on all of them being alike:
 * everybody at the same scale, the middle of the head at `headX` across and the
 * top of it `head` down the picture (HEAD in src/platform/ui/broadcast.ts).
 */
export const PORTRAIT = { w: 1100, h: 1000, fov: 18, view: 1.72, head: 0.15, headX: 0.5, up: -0.03 };

/** What somebody is doing in a picture: a state or a move, how many ticks into it, and how far they are turned from side on (0) to the camera (-1.57). */
export interface Pose { state?: FighterState['state']; slot?: MoveSlot; tick: number; turn: number }
/** Everybody's picture, chosen from `node scripts/duel-pictures.mjs poses <n>`. */
const POSES: Partial<Record<FighterId, Pose>> = {
  ironroot: { slot: 'heavy', tick: 8, turn: -0.75 },
  zephyra: { slot: 'special1', tick: 4, turn: -0.8 },
  helia: { slot: 'light', tick: 5, turn: -0.75 },
  foldwalker: { state: 'idle', tick: 60, turn: -0.75 },
  tessel: { slot: 'special1', tick: 11, turn: -0.75 },
  ramjack: { slot: 'light', tick: 3, turn: -0.8 },
  thunderhead: { slot: 'light3', tick: 7, turn: -0.8 },
  highwire: { state: 'taunt', tick: 18, turn: -0.85 },
};
const ANY: Pose = { state: 'idle', tick: 60, turn: -0.75 };

const canvasOf = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const stateOf = (fighter: number): FighterState => ({ fighter, x: 0, y: 0, vx: 0, vy: 0, facing: 1, health: 1, maxHealth: 1, meter: 0, state: 'idle', move: null, stateTicks: 0, combo: 0, reel: 'none', recharge: [0, 0], style: 0, holding: -1, wins: 0 });
const moveOf = (id: MoveKey, slot: MoveSlot) => (MOVES as Record<string, Record<string, MoveDef> | undefined>)[id]?.[slot];

/** A photographer's studio: the light of Crown Hall, a lens, and film with a clear background. */
class Studio {
  private readonly scene = new THREE.Scene();
  private readonly cam: THREE.PerspectiveCamera;
  private readonly table = new THREE.Group();
  private readonly key: THREE.DirectionalLight;
  private readonly quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly flat = new THREE.Scene(); private readonly eye = new THREE.Camera();

  constructor(private core: RenderCore, private F: typeof PORTRAIT) {
    const s = this.scene;
    const env = placeLight(core, 'studio_small_08', { turn: 0.3, sat: 0.4, sky: '#fff6ea', ground: '#1c1a17', contrast: 1.5, max: 30 }).env;
    s.environment = env; if (env) s.environmentIntensity = 0.2;
    const light = (c: number, k: number, x: number, y: number, z: number) => { const l = new THREE.DirectionalLight(c, k); l.position.set(x, y, z); s.add(l, l.target); return l; };
    // A warm key from high in front of them, hard enough to throw shadows; two cold lamps behind; a breath of fill.
    this.key = light(0xffe2ba, 3.7, 4.2, 6.6, 6.2);
    light(0xcfe0ff, 5.5, -4.6, 4.2, -5.5); light(0xcfe0ff, 2.4, 5.5, 3.2, -5.5); light(0xdfe8ff, 0.3, -5, 1.6, 6);
    s.add(new THREE.HemisphereLight(0xb4bcc8, 0x2a2622, 0.28));
    this.key.castShadow = true; this.key.shadow.mapSize.set(2048, 2048); this.key.shadow.bias = -0.0006; this.key.shadow.normalBias = 0.018; this.key.shadow.radius = 2.2;
    const c = this.key.shadow.camera; c.left = -1.8; c.right = 1.8; c.top = 2; c.bottom = -2; c.near = 1; c.far = 20; this.key.target.position.y = 1;
    this.cam = new THREE.PerspectiveCamera(F.fov, F.w / F.h, 0.1, 60);
    s.add(this.table);
    // The film the fights are shot on (platform/render/film.ts), with the outline kept clean.
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
      uniforms: { t: { value: null }, toneMappingExposure: { value: 1.1 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `varying vec2 vUv; uniform sampler2D t;
        #include <tonemapping_pars_fragment>
        void main() {
          vec4 c = texture2D(t, vUv); vec3 k = c.a > 0.001 ? c.rgb / c.a : vec3(0.0);
          k = sRGBTransferOETF(vec4(AgXToneMapping(clamp(k * vec3(1.01, 1.0, 0.99), 0.0, 80.0)), 1.0)).rgb;
          k = clamp((k - 0.46) * 1.32 + 0.47, 0.0, 1.0);
          k = clamp(mix(vec3(dot(k, vec3(0.2126, 0.7152, 0.0722))), k, 1.12), 0.0, 1.0);
          gl_FragColor = vec4(k, c.a);
        }`,
    }));
    this.quad.frustumCulled = false; this.flat.add(this.quad);
  }

  /** Stand a fighter there, let them get into the pose, and take the picture (drawn `S` times larger, then made smaller). */
  shoot(fighter: number, p: Pose, w = this.F.w, S = 2): HTMLCanvasElement {
    const F = this.F, h = Math.round(w * F.h / F.w), W = w * S, H = h * S, r = this.core.renderer, rim = makeRim();
    rim.color.value.set('#dfe8f6'); rim.strength.value = 0.05;
    const m = new FighterModel(this.core, fighter, 0, '', false, rim, true), fs = stateOf(fighter), def = p.slot ? moveOf(moveKey(m.info), p.slot) : undefined;
    this.table.rotation.y = p.turn; this.table.add(m.root); this.scene.add(m.world); this.table.updateMatrixWorld();
    let time = 0;
    const go = (d?: MoveDef) => { this.table.updateMatrixWorld(); m.update(fs, d, 0, 0, 0, 1 / 60, time += 1 / 60, false); };
    for (let k = 0; k < 90; k++) { fs.stateTicks = k; go(); }
    if (def) { fs.state = 'attack'; fs.move = p.slot!; } else if (p.state && p.state !== 'idle') fs.state = p.state;
    for (let k = 0; k <= p.tick; k++) { fs.stateTicks = fs.state === 'idle' ? 90 + k : k; go(def); }
    // Frame them by the head, wherever the pose has put it.
    const tall = m.info.costume.height, at = m.anchor('head', new THREE.Vector3()), d = F.view / 2 / Math.tan((F.fov / 2) * Math.PI / 180);
    const cx = at.x + (0.5 - F.headX) * F.view * F.w / F.h, cy = at.y + 0.13 * tall + (F.head - 0.5) * F.view;
    this.cam.position.set(cx, cy + d * Math.sin(F.up), d * Math.cos(F.up)); this.cam.lookAt(cx, cy, 0); this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld(true);

    const shot = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 }), out = new THREE.WebGLRenderTarget(W, H), px = new Uint8Array(W * H * 4);
    const old = { target: r.getRenderTarget(), color: r.getClearColor(new THREE.Color()), alpha: r.getClearAlpha() };
    r.setClearColor(0, 0);
    r.setRenderTarget(shot); r.clear(); r.render(this.scene, this.cam);
    this.quad.material.uniforms.t.value = shot.texture;
    r.setRenderTarget(out); r.clear(); r.render(this.flat, this.eye);
    r.readRenderTargetPixels(out, 0, 0, W, H, px);
    r.setRenderTarget(old.target); r.setClearColor(old.color, old.alpha);
    shot.dispose(); out.dispose(); m.root.removeFromParent(); m.world.removeFromParent(); m.dispose();

    const big = canvasOf(W, H), g = big.getContext('2d')!, img = g.createImageData(W, H), small = canvasOf(w, h), c = small.getContext('2d')!;
    for (let y = 0; y < H; y++) img.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
    g.putImageData(img, 0, 0);
    c.imageSmoothingQuality = 'high'; c.drawImage(big, 0, 0, w, h);
    return small;
  }

  dispose() { this.quad.geometry.dispose(); this.quad.material.dispose(); this.key.shadow.map?.dispose(); this.scene.environment = null; }
}

export async function portraits(core: RenderCore, assets: AssetLoader, which = FIGHTERS.map((_, k) => k), pose?: Pose, type: 'webp' | 'png' = 'webp', frame: Partial<typeof PORTRAIT> = {}): Promise<string[]> {
  await preloadHeroes(assets);
  const s = new Studio(core, { ...PORTRAIT, ...frame });
  try { return which.map((i) => s.shoot(i, pose ?? POSES[FIGHTERS[i].id] ?? ANY).toDataURL(`image/${type}`, 0.8)); } finally { s.dispose(); }
}

/** Moments worth looking at when choosing a pose. */
const TRY: Pose[] = [
  { state: 'idle', tick: 60, turn: -0.75 }, ...[14, 26, 40].map((tick): Pose => ({ state: 'taunt', tick, turn: -0.85 })), ...[20, 40, 70, 110].map((tick): Pose => ({ state: 'win', tick, turn: -0.85 })),
  ...[20, 45].map((tick): Pose => ({ state: 'intro', tick, turn: -0.85 })), { state: 'block', tick: 12, turn: -0.85 },
];
export async function poseSheet(core: RenderCore, assets: AssetLoader, fighter: number, list?: Pose[], w = 300, cols = 5): Promise<string> {
  await preloadHeroes(assets);
  const id = moveKey(FIGHTERS[fighter]), moves = (['light', 'light3', 'heavy', 'heavy2', 'special1', 'special2', 'crownArt'] as MoveSlot[]).flatMap((slot): Pose[] => { const d = moveOf(id, slot); return d ? [0.7, 1.3].map((k) => ({ slot, tick: Math.round(d.startup * k), turn: -0.75 })) : []; });
  const poses = list ?? [...TRY, ...moves], h = Math.round(w * PORTRAIT.h / PORTRAIT.w), sheet = canvasOf(w * cols, h * Math.ceil(poses.length / cols)), g = sheet.getContext('2d')!, s = new Studio(core, PORTRAIT);
  g.fillStyle = '#39424f'; g.fillRect(0, 0, sheet.width, sheet.height); g.font = '13px sans-serif';
  poses.forEach((p, i) => { const x = (i % cols) * w, y = Math.floor(i / cols) * h; g.drawImage(s.shoot(fighter, p, w), x, y); g.fillStyle = '#fff'; g.fillText(`${p.slot ?? p.state} ${p.tick} (${p.turn})`, x + 6, y + h - 8); });
  s.dispose();
  return sheet.toDataURL('image/png');
}

// ---------------------------------------------------------------- places

type Vec = [number, number, number];
/** Two heroes in a picture: who, metres between them, how far they turn towards the camera, where their middle is, and what they do (their own picture's pose if it is not said). */
interface Duo { who: [number, number]; gap: number; turn: number; x?: number; poses?: [Pose?, Pose?] }
/** A camera in a real stage: how heated the fight is (0…2), seconds to let it live, where the camera is, what it looks at, its lens, and the two heroes, if they are in it. */
interface Shot { heat: number; wait: number; from: Vec; at: Vec; fov: number; heroes?: Duo; exposure?: number }
const SHOT: Shot = { heat: 0, wait: 3.5, from: [0, 1.5, 9.5], at: [0, 2.1, 0], fov: 36 };
/** Every stage from its best side; the ones that are not here are seen from the front, with nobody there. */
const SHOTS: Record<string, Partial<Shot>> = {
  'Halden Rooftops': { from: [1.6, 1.3, 9], at: [0.4, 2.3, -2], heroes: { who: [3, 6], gap: 2.2, turn: 0.2 } },
  'Broken Avenue': { heat: 2, from: [1.2, 1.2, 8.6], at: [0, 2, -2], heroes: { who: [0, 1], gap: 2.2, turn: 0.2 } },
  'Reactor Core': { from: [1.8, 1.2, 8.6], at: [0, 2.2, -2], heroes: { who: [4, 5], gap: 2.2, turn: 0.2 } },
  'Crown Hall': { heat: 2, exposure: 1.7, from: [1.4, 1.1, 8.6], at: [0, 2.2, -2], heroes: { who: [2, 3], gap: 2.2, turn: 0.2 } },
  'Night Line': { heat: 1, wait: 8, exposure: 1.5, from: [-3, 1.3, 9], at: [1, 1.9, -3], heroes: { who: [6, 1], gap: 2.2, turn: 0.2 } },
  'Greywater Docks': { from: [1.6, 1.3, 9], at: [-0.6, 2.3, -3], heroes: { who: [5, 2], gap: 2.2, turn: 0.2 } },
};

/** Build a stage, let it live for a moment and photograph it onto a canvas of w x h. */
function photograph(core: RenderCore, stage: number, s: Shot, w: number, h: number): HTMLCanvasElement {
  const H = s.heroes, pair: [number, number] = H?.who ?? [0, 1];
  const view = new DuelView(core, { fighters: pair, outfits: [0, 0], colors: ['#ff2d46', '#4cc4ff'], stage, roundsToWin: 2 });
  const sim = new DuelSim({ fighters: pair, roundsToWin: 2, roundSeconds: 99, seed: 7, stage });
  const v = view as unknown as { models: FighterModel[]; mood: { force: number; heat: number }; camera: THREE.PerspectiveCamera; core: { reducedMotion: boolean }; props: { group: THREE.Object3D }; scene: THREE.Scene; updateCamera(state: unknown, dt: number): void };
  const none = { x: 0, up: false, down: false, light: false, heavy: false, special: false, block: false } as const;
  const src = core.canvas, big = src.width / src.height, a = w / h;
  v.mood.force = v.mood.heat = s.heat;
  // Our own camera, in place of the one that follows the fight.
  v.updateCamera = () => {
    const c = v.camera; c.aspect = big;
    // (the picture is cut out of the middle of the window: a wide window shows more at the sides, a tall one less)
    c.fov = 2 * Math.atan(Math.tan(s.fov * Math.PI / 360) * (big < a ? a / big : 1)) * 180 / Math.PI;
    c.position.set(...s.from); c.lookAt(...s.at); c.updateProjectionMatrix(); c.updateMatrixWorld();
  };
  // No crates and barrels, and the two of them turned out towards us.
  v.props.group.visible = false;
  const X = [-1, 1].map((k) => (H?.x ?? 0) + k * (H?.gap ?? 2.4) / 2), poses = pair.map((f, i) => H?.poses?.[i] ?? POSES[FIGHTERS[f].id] ?? ANY);
  if (H) v.models.forEach((m, i) => { const g = new THREE.Group(), q = new THREE.Group(); g.position.x = X[i]; g.rotation.y = (i ? 1 : -1) * H.turn; q.position.x = -X[i]; g.add(q); q.add(m.root); v.scene.add(g); g.updateMatrixWorld(true); });
  // Past the opening, then everybody takes their place.
  const n = Math.round(s.wait * 60);
  for (let k = 0; k < 100; k++) sim.step([none, none]);
  const st = sim.state, still = structuredClone(st);
  for (let k = 0; k <= n; k++) {
    still.tick = st.tick + k; still.phase = 'fight'; still.timer = 99 * 60; still.projectiles.length = 0;
    still.fighters.forEach((f, i) => {
      f.x = X[i]; f.y = 0; f.vx = f.vy = 0; f.facing = i ? -1 : 1; f.health = f.maxHealth;
      const p = poses[i], t = k - (n - p.tick);
      if (H && t >= 0) { f.state = p.slot ? 'attack' : p.state!; f.move = p.slot ?? null; f.stateTicks = p.state === 'idle' ? k : t; } else { f.state = 'idle'; f.move = null; f.stateTicks = k; }
    });
    view.update(still, [], 1 / 60);
    if (!H) for (const m of v.models) { m.root.visible = m.world.visible = false; }
    if (!H) for (const q of (v as unknown as { arena: { u: { uHero?: { value: THREE.Vector4[] } } } }).arena.u.uHero?.value ?? []) q.w = 0;
    if (s.exposure) core.renderer.toneMappingExposure = s.exposure;
    if (k > n - 3) core.render(1 / 60);
  }
  const out = canvasOf(w, h), g = out.getContext('2d')!, sw = Math.min(src.width, src.height * a), sh = sw / a;
  g.imageSmoothingQuality = 'high'; g.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, w, h);
  view.dispose(); core.setView(null, null); core.finish = null;
  return out;
}

export async function stagePictures(core: RenderCore, assets: AssetLoader, which = STAGES.map((_, i) => i), shot: Partial<Shot> = {}, w = 800, h = 500): Promise<string[]> {
  await preloadHeroes(assets);
  return which.map((i) => photograph(core, i, { ...SHOT, ...SHOTS[STAGES[i].name], ...shot }, w, h).toDataURL('image/webp', 0.82));
}

const KEY_IMAGE: Shot = { heat: 2, wait: 4, exposure: 1.3, from: [0.9, 1.3, 3.15], at: [0.05, 1.14, 0], fov: 30, heroes: { who: [3, 6], gap: 1.9, turn: 0.5 } };
/** The same on a small card: closer. */
const KEY_SMALL: Partial<Shot> = { from: [0.75, 1.3, 2.7], at: [0.05, 1.3, 0], exposure: 1.45 };
/** The game at a glance: two of them face to face in Crown Hall. */
export async function poster(core: RenderCore, assets: AssetLoader, small = false, shot: Partial<Shot> = {}, w = small ? 640 : 1600, h = small ? 360 : 900): Promise<string> {
  await preloadHeroes(assets);
  const hall = Math.max(0, STAGES.findIndex((s) => s.name === 'Crown Hall'));
  return photograph(core, hall, { ...KEY_IMAGE, ...(small ? KEY_SMALL : {}), ...shot }, w, h).toDataURL('image/webp', 0.86);
}

if (import.meta.env.DEV) {
  const w = window as unknown as Record<string, unknown> & { __app?: { core: RenderCore; assets: AssetLoader } }, app = () => w.__app!;
  w.__duelPortraits = (which?: number[], pose?: Pose, type?: 'webp' | 'png', frame?: Partial<typeof PORTRAIT>) => portraits(app().core, app().assets, which, pose, type, frame);
  w.__duelPoses = (fighter: number, list?: Pose[], size?: number, cols?: number) => poseSheet(app().core, app().assets, fighter, list, size, cols);
  w.__duelStagePictures = (which?: number[], shot?: Partial<Shot>, width?: number, height?: number) => stagePictures(app().core, app().assets, which, shot, width, height);
  w.__duelPoster = (small?: boolean, shot?: Partial<Shot>, width?: number, height?: number) => poster(app().core, app().assets, small, shot, width, height);
  w.__duelCounts = { fighters: FIGHTERS.length, stages: STAGES.length, names: [FIGHTERS.map((f) => f.name), STAGES.map((s) => s.name)] };
}
