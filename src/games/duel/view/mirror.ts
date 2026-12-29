/**
 * The floor as a mirror: the stage is drawn a second time, from where the
 * camera would stand under the ground, into a small picture that the floor
 * shader then looks into (stagekit.ts). Puddles show the heroes and the lamps
 * as they are; dry stone shows a blurred version of them.
 *
 * It costs a second drawing of the scene at a quarter of the pixels, so the
 * Low preset goes without it.
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { StageUniforms } from './stagekit';

/** The ground the fight stands on. */
const UP = new THREE.Vector3(0, 1, 0);
/** Lifts the cut a hair above the ground, so that nothing lying in it flickers. */
const BIAS = 0.003;

export class FloorMirror {
  readonly target: THREE.WebGLRenderTarget;
  private cam = new THREE.PerspectiveCamera();
  private plane = new THREE.Plane(); private clip = new THREE.Vector4(); private q = new THREE.Vector4();
  private eye = new THREE.Vector3(); private at = new THREE.Vector3(); private turn = new THREE.Matrix4(); private size = new THREE.Vector2();
  /** Part of the canvas's pixels, each way. */
  private scale: number;
  /** On Medium the picture is made every other frame. It stays in its place in the world meanwhile (the way into it is kept with it), so only what moves is a frame late in it. */
  private everyOther: boolean;

  /** `hide`: what must not be in the picture (the floor itself). */
  constructor(private core: RenderCore, private u: StageUniforms, private hide: THREE.Object3D[]) {
    this.everyOther = core.preset.name === 'medium';
    this.scale = this.everyOther ? 0.34 : 0.5;
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    u.uPlanar.value = this.target.texture;
  }

  /**
   * Draw the picture for this frame. Call when the camera and everything else is in place.
   * `busy`: this frame already draws the shadow picture. On Medium the two take turns: both in one frame and none in the next is a stutter.
   */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, busy = false) {
    const r = this.core.renderer, u = this.u, cam = this.cam;
    r.getDrawingBufferSize(this.size);
    const w = Math.max(64, Math.min(960, Math.round(this.size.x * this.scale))), h = Math.max(36, Math.round(w * this.size.y / Math.max(1, this.size.x)));
    if (w !== this.target.width || h !== this.target.height) this.target.setSize(w, h);
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    if (this.eye.y <= 0.02) { u.uPlanarK.value = 0; return; }
    if (this.everyOther && busy && u.uPlanarK.value > 0.5) return;

    // The same camera, seen in the ground.
    this.turn.extractRotation(camera.matrixWorld);
    this.at.set(0, 0, -1).applyMatrix4(this.turn).add(this.eye); this.at.y = -this.at.y;
    cam.position.set(this.eye.x, -this.eye.y, this.eye.z);
    cam.up.set(0, 1, 0).applyMatrix4(this.turn); cam.up.y = -cam.up.y;
    cam.lookAt(this.at);
    cam.near = camera.near; cam.far = camera.far;
    cam.updateMatrixWorld();
    cam.projectionMatrix.copy(camera.projectionMatrix);
    cam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    // From a point of the world to where it is in the picture.
    u.uPlanarM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    // Nothing below the ground may show: the near side of what the camera sees is laid into the ground (an oblique frustum).
    this.plane.setFromNormalAndCoplanarPoint(UP, this.at.set(0, 0, 0)).applyMatrix4(cam.matrixWorldInverse);
    const c = this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant), e = cam.projectionMatrix.elements, q = this.q;
    q.set((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    c.multiplyScalar(2 / c.dot(q));
    e[2] = c.x; e[6] = c.y; e[10] = c.z + 1 - BIAS; e[14] = c.w;

    const before = r.getRenderTarget(), shadows = r.shadowMap.autoUpdate, shown = this.hide.map((o) => o.visible);
    for (const o of this.hide) o.visible = false;
    r.shadowMap.autoUpdate = false;
    u.uPlanarK.value = 0; // (whatever else looks into the mirror must not while it is being made)
    r.setRenderTarget(this.target);
    if (!r.autoClear) r.clear();
    r.render(scene, cam);
    r.setRenderTarget(before);
    r.shadowMap.autoUpdate = shadows;
    this.hide.forEach((o, i) => (o.visible = shown[i]));
    u.uPlanarK.value = 1;
  }

  dispose() { this.u.uPlanar.value = null; this.u.uPlanarK.value = 0; this.target.dispose(); }
}
