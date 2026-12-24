/**
 * Showroom for the garage: your car with its parts on a turntable, lit like a
 * studio. Drag to turn it; the rockets fire for a moment whenever something
 * about them changes.
 */
import * as THREE from 'three';
import type { LookPreviewFactory } from '../../../platform/types';
import { CarModel, bodyOf, loadCars } from './cars';
import { Look } from './shading';

export const createPreview: LookPreviewFactory = async ({ render: core, assets, stage }) => {
  // The car on the turntable loads first; the others follow while you look at it.
  const cars = await loadCars(assets, []);
  const look = new Look();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0d14);
  scene.fog = new THREE.Fog(0x0a0d14, 16, 38);
  const env = core.skyEnvironment('#1c2433', '#566277', '#0a0c11', ['#ffffff', '#ff2d46', '#36d1ff']);
  scene.environment = env;

  // Studio: a key light, a cool rim light, and a little fill from everywhere.
  // Without reflections (low quality) the lamps have to do all the work.
  const boost = env ? 1 : 1.7;
  const key = new THREE.DirectionalLight(0xfff1dc, 4.6 * boost);
  key.position.set(5, 8, 6);
  const rim = new THREE.DirectionalLight(0x6fb6ff, 3 * boost);
  rim.position.set(-6, 4, -7);
  const fill = new THREE.DirectionalLight(0xffffff, 1.6 * boost);
  fill.position.set(-4, 3, 7);
  scene.add(key, rim, fill, new THREE.HemisphereLight(0xa9bbd8, 0x1a1e28, 1.7 * boost));

  // Turntable: dark gloss with a bright ring, so the underglow has something to land on.
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.32, metalness: 0.6, envMap: env });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64).rotateX(-Math.PI / 2), floorMat);
  const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.18, 0.27).multiplyScalar(1.6) });
  const ring = new THREE.Mesh(new THREE.RingGeometry(3.9, 3.96, 96).rotateX(-Math.PI / 2), ringMat);
  ring.position.y = 0.004;
  const padMat = new THREE.MeshStandardMaterial({ color: 0x12151c, roughness: 0.22, metalness: 0.75, envMap: env });
  const pad = new THREE.Mesh(new THREE.CircleGeometry(3.9, 96).rotateX(-Math.PI / 2), padMat);
  pad.position.y = 0.002;
  scene.add(floor, pad, ring);

  const camera = new THREE.PerspectiveCamera(34, innerWidth / innerHeight, 2.5, 80);
  const turntable = new THREE.Group();
  scene.add(turntable);

  let model: CarModel | null = null;
  let shown = '';
  let wanted: [number, string] | null = null, gone = false;
  let fire = 0;
  let angle = 0.9, spin = 0.32, tilt = 0.2;
  let dragging = false, lastX = 0, lastY = 0, idle = 0;

  const down = (e: PointerEvent) => { dragging = true; lastX = e.clientX; lastY = e.clientY; spin = 0; stage.setPointerCapture(e.pointerId); };
  const move = (e: PointerEvent) => {
    if (!dragging) return;
    spin = (e.clientX - lastX) * 0.012;
    angle += spin;
    tilt = Math.max(0.06, Math.min(0.7, tilt + (e.clientY - lastY) * 0.004));
    lastX = e.clientX; lastY = e.clientY;
    idle = 0;
  };
  const up = () => { dragging = false; };
  stage.addEventListener('pointerdown', down);
  stage.addEventListener('pointermove', move);
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);

  core.finish = { saturation: 1.06, contrast: 1.06, warmth: 0.02, vignette: 0.42, grain: 0.012, motionBlur: 0, bloom: 0.55 };
  core.renderer.toneMappingExposure = 1;
  core.setView(scene, camera);

  const show = {
    set(packed: number, color: string) {
      const key = `${packed}|${color}`;
      if (key === shown) return;
      if (!cars.bodies[bodyOf(packed)]) {
        // Still on its way: show it as soon as it is here, unless another was picked meanwhile.
        wanted = [packed, color];
        void loadCars(assets, [packed], undefined, cars).then(() => {
          if (gone) return;
          if (wanted?.[0] === packed && wanted[1] === color) { wanted = null; show.set(packed, color); }
          void loadCars(assets, null, undefined, cars).catch(() => {});
        }, (e) => console.warn('[garage]', e));
        return;
      }
      wanted = null;
      // Whatever changed, show it burning for a moment.
      if (shown) fire = 1.6;
      shown = key;
      model?.dispose();
      model = new CarModel(core, look, cars, packed, color, { env, night: true, dust: '#8a7a62', envStrength: 1.15 });
      model.park();
      model.setBeams(false);
      turntable.add(model.root);
    },
    update(dt: number) {
      dt = Math.min(dt, 0.05);
      // The stage is the free part of the screen: keep the car in the middle of it.
      const r = stage.getBoundingClientRect();
      const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
      // The stage is beside the panel on wide screens and above it on tall ones.
      const free = r.width > 60 && r.height > 60;
      const cx = free ? ((r.left + r.width / 2) / w - 0.5) * 2 : 0;
      const cy = free ? ((r.top + r.height / 2) / h - 0.5) * 2 + 0.06 : 0.06;
      const fit = free ? Math.max(0.35, Math.min(1, r.width / w / 0.55, r.height / h / 0.5)) : 1;
      camera.aspect = w / h;
      camera.fov = 34;
      const dist = (h > w ? 15.5 : 10.4) / fit;
      camera.position.set(0, 1.0 + dist * Math.sin(tilt) * 0.62, dist * Math.cos(tilt));
      camera.lookAt(0, 0.62, 0);
      // Shift the picture sideways without turning the camera, so the car stays undistorted.
      camera.updateProjectionMatrix();
      camera.projectionMatrix.elements[8] = -cx;
      camera.projectionMatrix.elements[9] = cy;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

      if (!dragging) {
        idle += dt;
        // After a drag the table coasts, then drifts back to its slow turn.
        spin += ((idle > 1.2 ? 0.32 * dt : 0) - spin) * Math.min(1, dt * 3);
        angle += idle > 1.2 ? 0.32 * dt : spin;
      }
      turntable.rotation.y = angle;
      look.update(dt, camera.position, 0);
      if (model) {
        fire = Math.max(0, fire - dt);
        model.flame.visible = fire > 0;
        if (fire > 0) for (const jet of model.flame.children) {
          const k = 0.8 + Math.random() * 0.5;
          jet.scale.set(k, k, 0.7 + Math.random() * 0.7 + Math.min(1, fire) * 0.4);
        }
        const toCam = camera.position.clone().normalize();
        model.setLights(0, toCam.x * Math.sin(angle) + toCam.z * Math.cos(angle));
        model.setBeams(false);
      }
    },
    dispose() {
      gone = true;
      stage.removeEventListener('pointerdown', down);
      stage.removeEventListener('pointermove', move);
      stage.removeEventListener('pointerup', up);
      stage.removeEventListener('pointercancel', up);
      model?.dispose();
      for (const m of [floorMat, ringMat, padMat]) m.dispose();
      for (const o of [floor, ring, pad]) o.geometry.dispose();
      core.finish = null;
    },
  };
  return show;
};
