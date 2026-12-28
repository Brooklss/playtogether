/**
 * Real things in the stages. What is built by hand out of boxes reads as a
 * drawing however it is lit; these are not built:
 *   - props scanned from real objects (public/duel/scans/*.glb, Poly Haven, CC0):
 *     a road barrier with its chipped corners, a dented bin, a tyre
 *   - far views cut from photographs taken at night (skyline.webp, harbour.webp),
 *     standing where a row of box towers used to
 * `scripts/fetch-duel-scans.mjs` and `build-duel-scans.mjs` make the files.
 * A stage built before they have arrived simply goes without.
 */
import * as THREE from 'three';
import type { AssetLoader } from '../../../platform/assets/loader';
import type { Bin } from './bin';
import { TAIL, type StageUniforms } from './stagekit';

export const SCANS = ['concrete_road_barrier', 'barrel_03', 'metal_trash_can', 'fire_hydrant', 'old_tyre', 'exterior_aircon_unit', 'modular_chainlink_fence', 'old_military_crate', 'covered_car', 'modular_industrial_pipes_01', 'hanging_industrial_lamp', 'cardboard_box_01'] as const;
export type Scan = (typeof SCANS)[number];
export const VIEWS = ['skyline', 'harbour'] as const;
export type View = (typeof VIEWS)[number];

const props = new Map<Scan, THREE.Object3D>(), views = new Map<View, THREE.Texture>();

/** Fetch the scanned props and the far views. May be called any number of times. */
export function loadScans(assets: Pick<AssetLoader, 'gltf' | 'texture'>): Promise<void> {
  return Promise.all<void>([
    ...SCANS.map(async (n) => {
      if (props.has(n)) return;
      try {
        const g = (await assets.gltf(`duel/scans/${n}.glb`)).scene;
        g.updateMatrixWorld(true);
        props.set(n, g);
      } catch (e) { console.warn(`[duel] no scan of "${n}"`, e); }
    }),
    ...VIEWS.map(async (n) => {
      if (views.has(n)) return;
      try { const t = await assets.texture(`duel/scans/${n}.webp`, { srgb: true }); t.wrapS = THREE.MirroredRepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; views.set(n, t); } catch (e) { console.warn(`[duel] no view of "${n}"`, e); }
    }),
  ]).then(() => undefined);
}

/** One prop: where it stands (metres; `y` is where its own zero goes, the ground for most), turned about the upright by `ry` (and tipped by `rx`, `rz`), scaled by `s`. */
export interface Placed { n: Scan; p: [number, number, number]; ry?: number; rx?: number; rz?: number; s?: number }
/** How a stage's light falls on its props: `k` darkens or brightens their colour, `tint` colours it, `env` is how much of the place's light they mirror. */
export interface DressLook { k?: number; tint?: string; env?: number; shadows?: boolean }

/**
 * Stand scanned props in a stage. They are lit by the same lamps as the fighters
 * and by the light of the place; one material per scan is shared by all its copies.
 */
export function dress(bin: Bin, list: Placed[], look: DressLook = {}): THREE.Group {
  const g = new THREE.Group(), mats = new Map<THREE.Material, THREE.Material>(), tint = new THREE.Color(look.tint ?? '#ffffff').multiplyScalar(look.k ?? 1);
  g.name = 'scans';
  for (const it of list) {
    const src = props.get(it.n);
    if (!src) continue;
    const o = src.clone(true);
    o.position.set(it.p[0], it.p[1], it.p[2]); o.rotation.set(it.rx ?? 0, it.ry ?? 0, it.rz ?? 0, 'YXZ'); o.scale.setScalar(it.s ?? 1);
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = m.receiveShadow = look.shadows !== false;
      const own = (was: THREE.Material) => {
        let mine = mats.get(was);
        if (!mine) {
          const s = (mine = bin.add(was.clone())) as THREE.MeshStandardMaterial;
          if (s.isMeshStandardMaterial) { s.color.multiply(tint); s.envMapIntensity = look.env ?? 1; if (s.transparent && s.opacity > 0.98 && !s.alphaMap) { /* a cut-out, like the mesh of a fence */ s.transparent = false; s.alphaTest = 0.5; } }
          mats.set(was, mine);
        }
        return mine;
      };
      m.material = Array.isArray(m.material) ? m.material.map(own) : own(m.material);
    });
    g.add(o);
  }
  g.updateMatrixWorld(true);
  return g;
}

/** A far view: `z` how far back it stands, `w` and `h` its size and `y` its lower edge in metres, `k` its brightness, `sat` how much of its colour is kept. */
export interface ViewLook { z: number; w: number; h: number; y: number; x?: number; k: number; tint?: string; sat?: number; flip?: boolean; top?: number; /** Shown this many times side by side, every other one mirrored, to make a narrow picture go round a wide view. */ times?: number; /** How bright a dot of the picture must be to count as lit, and so to stay where its sky has faded (0.3; higher for a picture taken at dusk, whose sky is bright). */ key?: number }

/**
 * The far end of a place, from a photograph: a lit skyline, the other bank of a
 * harbour. It fades into the stage's own sky above and at its sides, and into the
 * haze at its foot, so that only what the photograph shows of the place is seen.
 */
export function farView(bin: Bin, u: StageUniforms, name: View, o: ViewLook): THREE.Mesh | null {
  const map = views.get(name);
  if (!map) return null;
  const mat = bin.add(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uFog: u.uFog, uDim: u.uDim, uMap: { value: map }, uTint: { value: new THREE.Color(o.tint ?? '#ffffff').multiplyScalar(o.k) }, uLook: { value: new THREE.Vector4(o.sat ?? 1, o.flip ? 1 : 0, o.top ?? 0.5, o.times ?? 1) }, uKey: { value: o.key ?? 0.3 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D uMap; uniform vec3 uTint, uFog; uniform vec4 uLook; uniform float uDim, uKey; varying vec2 vUv;
      void main() {
        vec3 c = texture2D(uMap, vec2((uLook.y > 0.5 ? 1.0 - vUv.x : vUv.x) * uLook.w, vUv.y)).rgb;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, uLook.x) * uTint * uDim;
        // Haze lies thickest at the foot of a town.
        c = mix(c, uFog * 1.4, 0.55 * smoothstep(0.22, 0.0, vUv.y));
        // What is lit stays to the top of the picture; its dark sky gives way to the stage's own.
        float a = smoothstep(0.0, 0.07, vUv.x) * smoothstep(1.0, 0.93, vUv.x) * mix(smoothstep(1.0, uLook.z, vUv.y), 1.0, smoothstep(uKey * 0.2, uKey, l));
        gl_FragColor = vec4(c, a * smoothstep(1.0, 0.86, vUv.y));${TAIL}}`,
  }));
  const mesh = new THREE.Mesh(bin.add(new THREE.PlaneGeometry(o.w, o.h)), mat);
  mesh.position.set(o.x ?? 0, o.y + o.h / 2, o.z); mesh.frustumCulled = false; mesh.renderOrder = -50; mesh.name = 'far-view';
  mesh.updateMatrixWorld(true);
  return mesh;
}
