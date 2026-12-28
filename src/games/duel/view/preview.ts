/**
 * Customise-screen turntable: one Crownbreakers fighter on a lit plinth. They
 * idle in their own stance and every few seconds show off a move. Drag on the
 * stage to turn them.
 */
import * as THREE from 'three';
import type { LookPreviewFactory } from '../../../platform/types';
import { ROSTER as FIGHTERS, moveKey, unpackPick } from '../config/fighters';
import { MOVES, MOVE_DATA } from '../sim/moves';
import { throwPose } from '../sim/throws';
import type { FighterState, MoveDef, MoveSlot } from '../sim/types';
import { FighterModel, makeRim } from './fighters';
import { preloadHeroes } from './heroes';
import { clothTexture, placeLight } from './realkit';

/** What they show off, in turn: the light string, the heavy string, a throw on a stand-in, and a special. */
const SHOWCASE: MoveSlot[][] = [['light', 'light2', 'light3'], ['special1'], ['heavy', 'heavy2'], ['special2'], ['throw']];
/** Ticks after a blow has landed at which the next one of the string takes over. */
const CHAIN = 5;

/** Height of the showcase version of a flying move at `tick`. */
function airborne(def: MoveDef, tick: number): number {
  const len = def.startup + def.active + def.recovery, u = Math.min(1, Math.max(0, tick / len));
  if (def.anim === 'rise' || (def.anim === 'eyebeam' && def.active > 60)) return 0.55 * Math.min(1, Math.max(0, (tick - def.startup * 0.6) / 14)) * Math.min(1, (1 - u) * 5);
  // Storm Leap: up the planted shaft, and down (the same numbers as its `lift`).
  if (def.anim === 'polevault') { const t = (tick - 8) / 60, r = 13 / 60; return t <= 0 ? 0 : t < r ? 6.6 * t : Math.max(0, 6.6 * t - 23 * (t - r) * (t - r)); }
  if (def.anim === 'overswing') return 0.54 * Math.sin(Math.PI * Math.max(0, Math.min(1, (tick - 6) / 43)));
  if (def.anim === 'dive') return 0.6 * Math.sin(Math.min(1, u * 1.25) * Math.PI);
  return 0;
}

export const createPreview: LookPreviewFactory = async ({ render: core, assets, stage }) => {
  await preloadHeroes(assets, false);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x141943);
  scene.fog = new THREE.Fog(0x141943, 4.5, 12);
  const env = placeLight(core, 'studio_small_08', { turn: 0.3, sat: 0.5, sky: '#fff6ea', ground: '#1c1a17', contrast: 1.3, max: 30 }).env;
  scene.environment = env;
  if (env) scene.environmentIntensity = 0.3;

  const boost = env ? 1 : 1.5;
  const key = new THREE.DirectionalLight(0xfff0dc, 3.8 * boost);
  key.position.set(4, 7, 6);
  const rimL = new THREE.DirectionalLight(0x70dfff, 5.4 * boost);
  rimL.position.set(-5, 4, -6);
  const fill = new THREE.DirectionalLight(0xffffff, 0.25 * boost);
  fill.position.set(-4, 2, 6);
  const hemi = new THREE.HemisphereLight(0xfff4ff, 0x4a3577, 0.46 * boost);
  scene.add(key, rimL, fill, hemi);

  // The plinth is a steel disc on a dark studio floor; its stains come from the picture the suits are worn with.
  const wear = clothTexture().clone(); wear.repeat.set(2, 2); wear.needsUpdate = true;
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x151538, roughness: 0.8, metalness: 0 });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 48).rotateX(-Math.PI / 2), floorMat);
  const plinthMat = new THREE.MeshStandardMaterial({ color: 0x3c4d89, roughness: 0.75, metalness: 0.7, roughnessMap: wear });
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.3, 0.12, 64), plinthMat);
  plinth.position.y = 0.06;
  const ringMat = new THREE.MeshStandardMaterial({ color: 0x1a1b1d, roughness: 0.5, metalness: 0.4 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.28, 0.014, 8, 96).rotateX(Math.PI / 2), ringMat);
  ring.position.y = 0.12;
  if (core.preset.shadows !== 'none') {
    key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.02; key.shadow.radius = 2.5;
    const c = key.shadow.camera; c.left = -2.6; c.right = 2.6; c.top = 2.8; c.bottom = -2.6; c.near = 1; c.far = 18; floor.receiveShadow = plinth.receiveShadow = true;
  }
  scene.add(floor, plinth, ring);

  const camera = new THREE.PerspectiveCamera(30, innerWidth / Math.max(1, innerHeight), 0.1, 60);
  const turntable = new THREE.Group();
  turntable.position.y = 0.12;
  scene.add(turntable);
  const rim = makeRim();
  rim.color.value.set('#dfe8f6');
  rim.strength.value = 0.24;

  let model: FighterModel | null = null;
  let shown = '';
  let angle = -0.55, spin = 0, tilt = 0.12;
  let dragging = false, lastX = 0, lastY = 0, idle = 2;
  let clock = 0, showT = 2.5, showIdx = 0, ticks = 0;
  let def: MoveDef | undefined, string: MoveSlot[] = [], link = 0;
  const moveOf = (slot: MoveSlot) => (MOVES as Record<string, Record<string, MoveDef> | undefined> | undefined)?.[moveKey(FIGHTERS[fs.fighter])]?.[slot];
  const fs: FighterState = {
    fighter: 0, x: 0, y: 0, vx: 0, vy: 0, facing: 1, health: 1, maxHealth: 1, meter: 0,
    state: 'idle', move: null, stateTicks: 0, combo: 0, reel: 'none', recharge: [0, 0], style: 0, holding: -1, wins: 0,
  };

  // The stand-in who gets thrown: made the first time it is needed, hidden the rest of the time.
  let extra: FighterModel | null = null, colour = '#ffffff', outfit = 0;
  const foe: FighterState = { ...fs, facing: -1 };
  const showFoe = (on: boolean) => { if (extra) { extra.root.visible = on; extra.world.visible = on; } };
  const throwTick = (dt: number) => {
    const m = fs.move === 'throw' ? MOVE_DATA[moveKey(FIGHTERS[fs.fighter])].throw : null, t = m?.throw;
    if (!model || !m || !t || fs.state !== 'attack' || fs.stateTicks > t.release + 34) { showFoe(false); return; }
    if (!extra) { extra = new FighterModel(core, fs.fighter, outfit, colour, true, rim, core.preset.shadows !== 'none'); turntable.add(extra.root); scene.add(extra.world); extra.snap(); }
    const k = fs.stateTicks, S = m.def.startup;
    foe.fighter = fs.fighter;
    if (k < t.release) {
      foe.state = k < S ? 'idle' : 'thrown'; foe.stateTicks = Math.max(0, k - S); foe.vx = foe.vy = 0;
      const at = throwPose(t, Math.max(0, (k - S) / (t.release - S)), 0.9, 1.9, S);
      foe.x = at.dx; foe.y = at.y;
    } else {
      if (foe.state !== 'launched') { foe.state = 'launched'; foe.vx = t.out.vx * 0.45; foe.vy = t.out.vy; foe.reel = m.reel; }
      foe.stateTicks = k - t.release; foe.vy -= 34 * dt; foe.x += foe.vx * dt; foe.y = Math.max(0, foe.y + foe.vy * dt);
    }
    showFoe(true);
    model.setRival(foe, foe.x, foe.y, undefined); extra.setRival(fs, 0, 0, m.def);
    extra.update(foe, undefined, foe.x, foe.y, -0.03, dt, clock + 1, false);
  };

  // Keep the camera still in detail view so a player can inspect a suit from any angle.
  let detail = false, zoom = 0;
  const inspect = document.createElement('button');
  inspect.className = 'crown-inspect';
  inspect.type = 'button';
  inspect.textContent = 'Close-up';
  inspect.addEventListener('pointerdown', e => e.stopPropagation());
  inspect.addEventListener('click', () => {
    detail = !detail;
    inspect.textContent = detail ? 'Full body' : 'Close-up';
    fs.state = 'idle'; fs.move = null; fs.stateTicks = 0; def = undefined;
    showT = 1.6; idle = spin = 0;
    if (detail) { angle = -1.18; tilt = 0.04; }
  });
  const powers = document.createElement('div');
  powers.className = 'crown-powers';
  powers.setAttribute('role', 'group');
  powers.setAttribute('aria-label', 'Preview signature moves');
  powers.addEventListener('pointerdown', e => e.stopPropagation());
  const controls = (['special1', 'special2'] as const).map(slot => {
    const button = document.createElement('button');
    button.type = 'button';
    button.addEventListener('click', () => {
      const move = moveOf(slot);
      if (!model || !move) return;
      if (detail) inspect.click();
      angle = -0.64; tilt = 0.07; idle = -0.9; spin = 0;
      string = [slot]; link = 0; ticks = 0; showT = 3; def = move;
      fs.state = 'attack'; fs.move = slot; fs.stateTicks = 0;
      model.flare(1);
    });
    powers.appendChild(button);
    return { button, slot };
  });
  stage.append(inspect, powers);
  if (import.meta.env.DEV && new URLSearchParams(location.search).get('view') === 'detail') inspect.click();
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

  core.finish = { saturation: 1.12, contrast: 1.3, warmth: 0.01, vignette: 0.45, grain: 0.03, motionBlur: 0, bloom: 0.16, curve: 'soft' };
  core.renderer.toneMappingExposure = 1;
  core.setView(scene, camera);

  const self: Awaited<ReturnType<LookPreviewFactory>> = {
    set(look, color) {
      const k = `${look}|${color}`;
      if (k === shown) return;
      shown = k;
      const pick = unpackPick(look, 0);
      model?.dispose(); extra?.dispose(); extra = null; colour = color; outfit = pick.outfit;
      model = new FighterModel(core, pick.fighter, pick.outfit, color, false, rim, core.preset.shadows !== 'none');
      model.studio = true;
      for (const { button, slot } of controls) {
        const power = FIGHTERS[pick.fighter][slot];
        button.textContent = power.name;
        button.title = power.blurb;
      }
      def = undefined;
      rim.color.value.copy(model.colours.glow);
      ringMat.emissive.copy(model.colours.glow);
      ringMat.emissiveIntensity = 1.6;
      rimL.color.copy(model.colours.glow).lerp(new THREE.Color(0xffffff), 0.22);
      const backdrop = new THREE.Color(0x0c1031).lerp(model.colours.glow, 0.046);
      scene.background = backdrop;
      scene.fog?.color.copy(backdrop);
      stage.style.setProperty('--light', '#' + model.colours.glow.getHexString());
      turntable.add(model.root);
      scene.add(model.world);
      if (pick.fighter !== fs.fighter) { angle = -1.18; spin = idle = 0; }
      fs.fighter = pick.fighter;
      fs.state = 'idle'; fs.move = null; fs.stateTicks = 0;
      model.flare(1);
      showT = 1.6; showIdx = 0;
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
      zoom += ((detail ? 1 : 0) - zoom) * (core.reducedMotion ? 1 : 1 - Math.exp(-dt * 10));
      const height = FIGHTERS[fs.fighter].costume.height;
      const casting = model?.id === 'thunderhead' && def?.anim === 'summon' && fs.state === 'attack';
      const follow = casting ? Math.sin(Math.PI * Math.min(1, fs.stateTicks / 37)) : 0;
      const dist = dbg.dist || THREE.MathUtils.lerp(5.32 + follow * 2, 2.2 * height, zoom) / fit;
      const ly = dbg.dist ? dbg.lookY : THREE.MathUtils.lerp(0.98, 0.12 + 1.415 * height, zoom);
      camera.position.set(0, ly + dist * Math.sin(tilt), dist * Math.cos(tilt));
      camera.lookAt(0, ly, 0);
      camera.updateProjectionMatrix();
      camera.projectionMatrix.elements[8] = -cx + follow * 0.19;
      camera.projectionMatrix.elements[9] = cy;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

      if (!dragging && !detail && !core.reducedMotion) {
        idle += dt;
        spin += ((idle > 1.2 ? 0.25 * dt : 0) - spin) * Math.min(1, dt * 3);
        angle += idle > 1.2 ? 0.25 * dt : spin;
      }
      turntable.rotation.y = Number.isNaN(dbg.angle) ? angle : dbg.angle;
      if (!model || dbg.hold) return;
      turntable.updateMatrixWorld(true);
      fs.facing = dbg.facing; fs.y = dbg.y0; fs.vx = dbg.vx; fs.vy = dbg.vy;

      // Every few seconds, show a move from start to finish.
      if (dbg.anim) {
        def = { name: '', anim: dbg.anim as MoveDef['anim'], startup: 12, active: 8, recovery: 20, damage: 0, reach: 1, level: 'mid' };
        fs.state = 'attack'; fs.move = 'heavy'; fs.stateTicks = dbg.tick;
      } else
      if (dbg.slot) {
        const id = moveKey(FIGHTERS[fs.fighter]);
        def = (MOVES as Record<string, Record<string, MoveDef> | undefined> | undefined)?.[id]?.[dbg.slot];
        fs.state = 'attack'; fs.move = dbg.slot as MoveSlot; fs.stateTicks = dbg.tick;
      } else if (dbg.state) {
        fs.state = dbg.state as FighterState['state']; fs.move = null; fs.stateTicks = dbg.tick; def = undefined;
      } else if (dbg.pause || detail) { fs.state = 'idle'; fs.move = null; } else if (fs.state === 'idle') {
        showT -= dt;
        fs.stateTicks += dt * 60;
        if (showT <= 0) {
          string = SHOWCASE[showIdx++ % SHOWCASE.length]; link = 0;
          const slot = string[0];
          def = moveOf(slot);
          if (def) { fs.state = 'attack'; fs.move = slot; ticks = 0; if (slot === 'special1' || slot === 'special2') model.flare(1); }
          showT = 2.2;
        }
      } else {
        // Give the eye time to follow the hammer out and back on the turntable.
        ticks += dt * (model.id === 'thunderhead' && def?.anim === 'summon' ? 30 : 60);
        fs.stateTicks = Math.floor(ticks);
        const len = def ? def.startup + def.active + def.recovery : 0;
        if (def && link < string.length - 1 && ticks >= (def.hitTicks?.[def.hitTicks.length - 1] ?? def.startup) + CHAIN) { fs.move = string[++link]; def = moveOf(fs.move); ticks = 0; fs.stateTicks = 0; } else
        if (!def || ticks > len + 6) { fs.state = 'idle'; fs.move = null; fs.stateTicks = 0; def = undefined; }
      }
      // Moves that leave the floor in a fight leave the plinth here too.
      const up = fs.state === 'attack' && def ? airborne(def, fs.stateTicks) : 0;
      if (up > 0) fs.y = up;
      // Float in the studio between actions so the flight pose is visible.
      if (!detail && !dbg.state && !dbg.pause && fs.state === 'idle' && model.info.flies && !core.reducedMotion) {
        const lift = Math.min(1, fs.stateTicks / 18, showT * 3);
        fs.y = Math.max(0, lift) * (0.17 + Math.sin(clock * 2.4) * 0.034);
        if (fs.y > 0.04) {
          showFoe(false);
          fs.state = 'hover';
          model.update(fs, undefined, 0, fs.y, 0, dt, clock, false);
          fs.state = 'idle';
          return;
        }
      }
      const lift = fs.y;
      throwTick(dt);
      model.update(fs, def, 0, lift, 0, dt, clock, false);
    },
    dispose() {
      inspect.remove(); powers.remove();
      stage.removeEventListener('pointerdown', down);
      stage.removeEventListener('pointermove', move);
      stage.removeEventListener('pointerup', up);
      stage.removeEventListener('pointercancel', up);
      model?.dispose(); extra?.dispose();
      for (const m of [floorMat, plinthMat, ringMat, wear]) m.dispose();
      for (const o of [floor, plinth, ring]) o.geometry.dispose();
      for (const l of [key, rimL, fill]) l.dispose();
      scene.environment = null;
      core.finish = null;
    },
  };
  if (import.meta.env.DEV) (window as unknown as { __duelPreview: Record<string, unknown> }).__duelPreview.step = (n: number) => { for (let i = 0; i < n; i++) self.update(1 / 60); };
  return self;
};
