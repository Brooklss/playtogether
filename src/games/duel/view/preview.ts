/**
 * Customise-screen turntable: one Crownbreakers fighter on a lit plinth. They
 * idle in their own stance and every few seconds show off a move. Drag on the
 * stage to turn them.
 */
import * as THREE from 'three';
import type { LookPreviewFactory } from '../../../platform/types';
import { FIGHTERS, unpackPick } from '../config/fighters';
import { MOVES } from '../sim/moves';
import type { FighterState, MoveDef, MoveSlot } from '../sim/types';
import { FighterModel, makeRim } from './fighters';
import { preloadHeroes } from './heroes';

/** Signature moves first. */
const SHOWCASE: MoveSlot[] = ['special1', 'heavy', 'special2', 'crouchHeavy', 'crownArt'];

/** Height of the showcase version of a flying move at `tick`. */
function airborne(def: MoveDef, tick: number): number {
  const len = def.startup + def.active + def.recovery, u = Math.min(1, Math.max(0, tick / len));
  if (def.anim === 'rise' || (def.anim === 'eyebeam' && def.active > 60)) return 0.55 * Math.min(1, Math.max(0, (tick - def.startup * 0.6) / 14)) * Math.min(1, (1 - u) * 5);
  if (def.anim === 'dive') return 0.6 * Math.sin(Math.min(1, u * 1.25) * Math.PI);
  return 0;
}

export const createPreview: LookPreviewFactory = async ({ render: core, assets, stage }) => {
  await preloadHeroes(assets);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0c12);
  scene.fog = new THREE.Fog(0x0b0c12, 12, 30);
  const env = core.skyEnvironment('#1d2230', '#5a5f72', '#0b0c11', ['#ffffff', '#ffcf5a']);
  scene.environment = env;
  if (env) scene.environmentIntensity = 0.6;

  const boost = env ? 1 : 1.5;
  const key = new THREE.DirectionalLight(0xfff0dc, 3.2 * boost);
  key.position.set(4, 7, 6);
  const rimL = new THREE.DirectionalLight(0x8fbaff, 2.6 * boost);
  rimL.position.set(-5, 4, -6);
  const fill = new THREE.DirectionalLight(0xffffff, 0.9 * boost);
  fill.position.set(-4, 2, 6);
  const hemi = new THREE.HemisphereLight(0xa9b4d0, 0x1a1c24, 1.2 * boost);
  scene.add(key, rimL, fill, hemi);

  const floorMat = new THREE.MeshStandardMaterial({ color: 0x0c0d12, roughness: 0.35, metalness: 0.55 });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 48).rotateX(-Math.PI / 2), floorMat);
  const plinthMat = new THREE.MeshStandardMaterial({ color: 0x15171f, roughness: 0.3, metalness: 0.7 });
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.35, 0.12, 48), plinthMat);
  plinth.position.y = 0.06;
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.012, 6, 96).rotateX(Math.PI / 2), ringMat);
  ring.position.y = 0.12;
  scene.add(floor, plinth, ring);

  const camera = new THREE.PerspectiveCamera(30, innerWidth / Math.max(1, innerHeight), 0.1, 60);
  const turntable = new THREE.Group();
  turntable.position.y = 0.12;
  scene.add(turntable);
  const rim = makeRim();
  rim.color.value.set('#a8c4ff');
  rim.strength.value = 0.5;

  let model: FighterModel | null = null;
  let shown = '';
  let angle = -0.55, spin = 0, tilt = 0.12;
  let dragging = false, lastX = 0, lastY = 0, idle = 2;
  let clock = 0, showT = 2.5, showIdx = 0, ticks = 0;
  let def: MoveDef | undefined;
  const fs: FighterState = {
    fighter: 0, x: 0, y: 0, vx: 0, vy: 0, facing: 1, health: 1, maxHealth: 1, meter: 0,
    state: 'idle', move: null, stateTicks: 0, combo: 0, wins: 0,
  };

  const down = (e: PointerEvent) => { dragging = true; lastX = e.clientX; lastY = e.clientY; spin = 0; stage.setPointerCapture?.(e.pointerId); };
  const move = (e: PointerEvent) => {
    if (!dragging) return;
    spin = (e.clientX - lastX) * 0.012;
    angle += spin;
    tilt = Math.max(0.02, Math.min(0.55, tilt + (e.clientY - lastY) * 0.003));
    lastX = e.clientX; lastY = e.clientY;
    idle = 0;
  };
  const up = () => { dragging = false; };
  stage.addEventListener('pointerdown', down);
  stage.addEventListener('pointermove', move);
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);

  // Dev-only inspection hook: window.__duelPreview.view(dist, lookY, angle) frames a close-up.
  const dbg = { dist: 0, lookY: 0.98, angle: NaN as number, pause: false, state: '', slot: '', tick: 0, anim: '', facing: 1 as 1 | -1, y0: 0, vx: 0, vy: 0, hold: false };
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__duelPreview = { dbg, core, fs, get model() { return model; }, view: (d: number, y: number, a: number) => { dbg.dist = d; dbg.lookY = y; dbg.angle = a; } };

  core.finish = { saturation: 1.08, contrast: 1.06, warmth: 0.02, vignette: 0.45, grain: 0.012, motionBlur: 0, bloom: 0.6 };
  core.renderer.toneMappingExposure = 1;
  core.setView(scene, camera);

  const self: Awaited<ReturnType<LookPreviewFactory>> = {
    set(look, color) {
      const k = `${look}|${color}`;
      if (k === shown) return;
      shown = k;
      const pick = unpackPick(look, 0);
      model?.dispose();
      model = new FighterModel(core, pick.fighter, pick.outfit, color, false, rim, core.preset.shadows !== 'none');
      turntable.add(model.root);
      scene.add(model.world);
      fs.fighter = pick.fighter;
      fs.state = 'idle'; fs.move = null; fs.stateTicks = 0;
      ringMat.color.copy(model.colours.glow).multiplyScalar(1.4);
      model.flare(1);
      showT = 1.6;
    },
    update(dt) {
      dt = Math.min(Math.max(0, dt), 0.05);
      clock += dt;
      // Keep the fighter in the middle of the free part of the screen.
      const r = stage.getBoundingClientRect();
      const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
      // The stage is beside the panel on wide screens and above it on tall ones:
      // centre on it both ways and step back until the whole figure fits in it.
      const free = r.width > 60 && r.height > 60;
      const cx = free ? ((r.left + r.width / 2) / w - 0.5) * 2 : 0;
      const cy = free ? ((r.top + r.height / 2) / h - 0.5) * 2 + 0.02 : 0.02;
      const fit = free ? Math.max(0.3, Math.min(1, r.height / h / 0.86, r.width / h / 0.5)) : 1;
      camera.aspect = w / h;
      const dist = dbg.dist || 5.6 / fit;
      const ly = dbg.dist ? dbg.lookY : 0.98;
      camera.position.set(0, ly + dist * Math.sin(tilt), dist * Math.cos(tilt));
      camera.lookAt(0, ly, 0);
      camera.updateProjectionMatrix();
      camera.projectionMatrix.elements[8] = -cx;
      camera.projectionMatrix.elements[9] = cy;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

      if (!dragging) {
        idle += dt;
        spin += ((idle > 1.2 ? 0.25 * dt : 0) - spin) * Math.min(1, dt * 3);
        angle += idle > 1.2 ? 0.25 * dt : spin;
      }
      turntable.rotation.y = Number.isNaN(dbg.angle) ? angle : dbg.angle;
      if (!model || dbg.hold) return;
      fs.facing = dbg.facing; fs.y = dbg.y0; fs.vx = dbg.vx; fs.vy = dbg.vy;

      // Every few seconds, show a move from start to finish.
      if (dbg.anim) {
        def = { name: '', anim: dbg.anim as MoveDef['anim'], startup: 12, active: 8, recovery: 20, damage: 0, reach: 1, level: 'mid' };
        fs.state = 'attack'; fs.move = 'heavy'; fs.stateTicks = dbg.tick;
      } else
      if (dbg.slot) {
        const id = FIGHTERS[fs.fighter].id;
        def = (MOVES as Record<string, Record<string, MoveDef> | undefined> | undefined)?.[id]?.[dbg.slot];
        fs.state = 'attack'; fs.move = dbg.slot as MoveSlot; fs.stateTicks = dbg.tick;
      } else if (dbg.state) {
        fs.state = dbg.state as FighterState['state']; fs.move = null; fs.stateTicks = dbg.tick; def = undefined;
      } else if (dbg.pause) { fs.state = 'idle'; fs.move = null; } else if (fs.state === 'idle') {
        showT -= dt;
        fs.stateTicks += dt * 60;
        if (showT <= 0) {
          const slot = SHOWCASE[showIdx++ % SHOWCASE.length];
          const id = FIGHTERS[fs.fighter].id;
          def = (MOVES as Record<string, Record<string, MoveDef> | undefined> | undefined)?.[id]?.[slot];
          if (def) { fs.state = 'attack'; fs.move = slot; ticks = 0; if (slot === 'special1' || slot === 'special2') model.flare(1); }
          showT = 2.2;
        }
      } else {
        ticks += dt * 60;
        fs.stateTicks = Math.floor(ticks);
        const len = def ? def.startup + def.active + def.recovery : 0;
        if (!def || ticks > len + 6) { fs.state = 'idle'; fs.move = null; fs.stateTicks = 0; def = undefined; }
      }
      // Moves that leave the floor in a fight leave the plinth here too.
      const up = fs.state === 'attack' && def ? airborne(def, fs.stateTicks) : 0;
      if (up > 0) fs.y = up;
      const lift = fs.y;
      model.update(fs, def, 0, lift, 0, dt, clock, false);
    },
    dispose() {
      stage.removeEventListener('pointerdown', down);
      stage.removeEventListener('pointermove', move);
      stage.removeEventListener('pointerup', up);
      stage.removeEventListener('pointercancel', up);
      model?.dispose();
      for (const m of [floorMat, plinthMat, ringMat]) m.dispose();
      for (const o of [floor, plinth, ring]) o.geometry.dispose();
      for (const l of [key, rimL, fill]) l.dispose();
      scene.environment = null;
      core.finish = null;
    },
  };
  if (import.meta.env.DEV) (window as unknown as { __duelPreview: Record<string, unknown> }).__duelPreview.step = (n: number) => { for (let i = 0; i < n; i++) self.update(1 / 60); };
  return self;
};
