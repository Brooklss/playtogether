/**
 * Loads and prepares the bespoke 3D .glb asset bundle for Kindred Skies,
 * adapting materials for the active RenderCore quality preset and CSM hook.
 */
import * as THREE from 'three';
import type { AssetLoader } from '../../../platform/assets/loader';
import type { RenderCore } from '../../../platform/render/renderCore';

export interface SkiesAssetKit {
  rook: THREE.Group;
  wren: THREE.Group;
  rustback: THREE.Group;
  props: Map<string, THREE.Object3D>;
}

/** Convert PBR materials to Lambert on Low preset and attach active CSM hooks. */
export function prepareAssetMaterials(root: THREE.Object3D, render: RenderCore, castShadow = true, receiveShadow = false) {
  const matMap = new Map<THREE.Material, THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    const orig = mesh.material as THREE.MeshStandardMaterial;
    if (!orig) return;
    let next = matMap.get(orig);
    if (!next) {
      if (!render.preset.pbr) {
        next = new THREE.MeshLambertMaterial({
          color: orig.color,
          emissive: orig.emissive,
          emissiveIntensity: orig.emissiveIntensity,
          side: orig.side,
          transparent: orig.transparent,
          opacity: orig.opacity,
        });
      } else {
        next = orig;
      }
      render.patchMaterial(next);
      matMap.set(orig, next);
    }
    mesh.material = next;
  });
}

export async function loadSkiesAssets(
  assets: AssetLoader,
  render: RenderCore,
  onProgress?: (f: number) => void,
): Promise<SkiesAssetKit | null> {
  try {
    let p0 = 0, p1 = 0, p2 = 0, p3 = 0;
    const emit = () => onProgress?.((p0 + p1 + p2 + p3) / 4);
    const [rookG, wrenG, bossG, propsG] = await Promise.all([
      assets.gltf('assets/skies/rook.glb', (f) => { p0 = f; emit(); }),
      assets.gltf('assets/skies/wren.glb', (f) => { p1 = f; emit(); }),
      assets.gltf('assets/skies/rustback.glb', (f) => { p2 = f; emit(); }),
      assets.gltf('assets/skies/props.glb', (f) => { p3 = f; emit(); }),
    ]);

    const rook = rookG.scene.clone(true);
    const wren = wrenG.scene.clone(true);
    const rustback = bossG.scene.clone(true);

    const props = new Map<string, THREE.Object3D>();
    const pack = propsG.scene.getObjectByName('PropsPack') ?? propsG.scene;
    for (const child of pack.children) {
      if (child.name) {
        const clone = child.clone(true);
        prepareAssetMaterials(clone, render, true, true);
        props.set(child.name, clone);
      }
    }
    return { rook, wren, rustback, props };
  } catch (err) {
    console.warn('[skies] Could not load GLB assets, falling back to procedural geometry:', err);
    return null;
  }
}
