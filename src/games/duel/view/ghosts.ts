/**
 * Afterimages: a hero's body as it stood a moment ago, a smear of light that
 * fades like movement in a long exposure. Used when somebody slips through an attack.
 *
 * Each ghost shares the hero's geometry and keeps its own frozen copy of the
 * bones, so taking one only copies numbers. All are made up front.
 */
import * as THREE from 'three';

const LIFE = 0.34;

interface Ghost { parts: THREE.SkinnedMesh[]; skeletons: THREE.Skeleton[]; mat: THREE.ShaderMaterial; life: number }

export class Ghosts {
  readonly group = new THREE.Group();
  private src: THREE.SkinnedMesh[];
  private skel: THREE.Skeleton[];
  private pool: Ghost[] = [];
  private next = 0;
  private left = 0;
  private wait = 0;

  /** `meshes`: everything the hero is drawn with; only the skinned body and clothes leave an image. */
  constructor(meshes: THREE.Mesh[], colour: THREE.Color, count: number) {
    this.src = meshes.filter((m): m is THREE.SkinnedMesh => (m as THREE.SkinnedMesh).isSkinnedMesh && m.geometry.getAttribute('position').count > 600).slice(0, 3);
    this.skel = [...new Set(this.src.map((m) => m.skeleton))];
    if (!this.src.length) return;
    for (let i = 0; i < count; i++) {
      const skeletons = this.skel.map((s) => {
        const k = new THREE.Skeleton(s.bones, s.boneInverses);
        k.computeBoneTexture();
        k.update = () => { /* frozen: only `take` writes the bones */ };
        return k;
      });
      const mat = new THREE.ShaderMaterial({
        uniforms: { uC: { value: colour.clone() }, uK: { value: 0 } },
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: `varying vec3 vN, vV;
          #include <common>
          #include <skinning_pars_vertex>
          void main() {
            #include <beginnormal_vertex>
            #include <skinbase_vertex>
            #include <skinnormal_vertex>
            #include <begin_vertex>
            #include <skinning_vertex>
            #include <project_vertex>
            vN = normalMatrix * objectNormal; vV = -mvPosition.xyz;
          }`,
        fragmentShader: `uniform vec3 uC; uniform float uK; varying vec3 vN, vV;
          void main() {
            float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
            gl_FragColor = vec4(uC * (0.10 + 1.5 * f * f) * uK, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      });
      const parts = this.src.map((m) => {
        const g = new THREE.SkinnedMesh(m.geometry, mat);
        g.bind(skeletons[this.skel.indexOf(m.skeleton)], m.bindMatrix);
        g.bindMode = m.bindMode;
        g.matrixAutoUpdate = false; g.frustumCulled = false; g.visible = false; g.renderOrder = 5;
        this.group.add(g);
        return g;
      });
      this.pool.push({ parts, skeletons, mat, life: 0 });
    }
  }

  /** Leave a few images behind over the next moments. */
  start() { this.left = this.pool.length; this.wait = 0; }

  private take() {
    const g = this.pool[this.next];
    this.next = (this.next + 1) % this.pool.length;
    this.skel.forEach((s, i) => {
      const to = g.skeletons[i], a = s.boneMatrices, b = to.boneMatrices;
      if (!a || !b) return;
      const n = Math.min(a.length, b.length);
      for (let k = 0; k < n; k++) b[k] = a[k];
      if (to.boneTexture) to.boneTexture.needsUpdate = true;
    });
    g.parts.forEach((p, i) => { p.matrix.copy(this.src[i].matrixWorld); p.matrixWorldNeedsUpdate = true; p.visible = true; });
    g.life = LIFE;
  }

  update(dt: number) {
    if (this.left > 0 && (this.wait -= dt) <= 0) { this.take(); this.left--; this.wait = 0.055; }
    for (const g of this.pool) {
      if (g.life <= 0) continue;
      g.life -= dt;
      const k = Math.max(0, g.life / LIFE);
      g.mat.uniforms.uK.value = k * k * 0.3;
      if (g.life <= 0) for (const p of g.parts) p.visible = false;
    }
  }

  clear() { this.left = 0; for (const g of this.pool) { g.life = 0; for (const p of g.parts) p.visible = false; } }

  dispose() {
    this.group.removeFromParent();
    // The geometry belongs to the hero.
    for (const g of this.pool) { g.mat.dispose(); for (const s of g.skeletons) s.dispose(); }
  }
}
