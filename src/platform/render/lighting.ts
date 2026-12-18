/**
 * Sun + sky lighting that scales with the quality preset:
 *  - Low:    hemisphere + sun, no real-time shadows (games use blob shadows)
 *  - Medium: one shadow map that follows the player
 *  - High+:  cascaded shadow maps (sharp near, wide far)
 */
import * as THREE from 'three';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import type { MaterialHook, RenderCore } from './renderCore';

export interface SunOptions {
  direction: THREE.Vector3; // direction the light travels (pointing down)
  color: THREE.ColorRepresentation;
  intensity: number;
  skyColor: THREE.ColorRepresentation;
  groundColor: THREE.ColorRepresentation;
  ambientIntensity: number;
}

export class SunLighting implements MaterialHook {
  readonly hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight | null = null;
  private csm: CSM | null = null;
  readonly castsShadows: boolean;

  constructor(private core: RenderCore, private scene: THREE.Scene, camera: THREE.PerspectiveCamera, private o: SunOptions) {
    this.hemi = new THREE.HemisphereLight(o.skyColor, o.groundColor, o.ambientIntensity);
    scene.add(this.hemi);
    const p = core.preset;
    const dir = o.direction.clone().normalize();
    this.castsShadows = p.shadows !== 'none';

    if (p.shadows === 'csm') {
      this.csm = new CSM({
        camera,
        parent: scene,
        cascades: p.cascades,
        maxFar: p.cascades >= 4 ? 450 : 320,
        mode: 'practical',
        shadowMapSize: p.shadowMapSize,
        lightDirection: dir,
        lightIntensity: o.intensity,
        lightNear: 1,
        lightFar: 1500,
        lightMargin: 120,
        shadowBias: -0.0002,
      });
      this.csm.fade = true;
      for (const l of this.csm.lights) l.color.set(o.color);
    } else {
      this.sun = new THREE.DirectionalLight(o.color, o.intensity);
      if (p.shadows === 'simple') {
        this.sun.castShadow = true;
        this.sun.shadow.mapSize.set(p.shadowMapSize, p.shadowMapSize);
        const s = this.sun.shadow.camera;
        s.left = -70; s.right = 70; s.top = 70; s.bottom = -70; s.near = 1; s.far = 600;
        this.sun.shadow.bias = -0.0005;
        this.sun.shadow.normalBias = 0.05;
      }
      scene.add(this.sun, this.sun.target);
    }
    core.setMaterialHook(this);
  }

  setupMaterial(m: THREE.Material) {
    if (this.csm) this.csm.setupMaterial(m);
  }

  /** Call every frame with the point the player cares about. */
  update(focus: THREE.Vector3) {
    if (this.csm) {
      this.csm.update();
    } else if (this.sun) {
      const d = this.o.direction.clone().normalize();
      // Snap to texel-ish grid to reduce shadow shimmering.
      const fx = Math.round(focus.x / 2) * 2;
      const fz = Math.round(focus.z / 2) * 2;
      this.sun.target.position.set(fx, focus.y, fz);
      this.sun.position.set(fx - d.x * 300, focus.y - d.y * 300, fz - d.z * 300);
    }
  }

  dispose() {
    this.core.setMaterialHook(null);
    this.csm?.remove();
    this.csm?.dispose();
    this.scene.remove(this.hemi);
    if (this.sun) {
      this.sun.shadow.map?.dispose();
      this.scene.remove(this.sun, this.sun.target);
    }
  }
}
