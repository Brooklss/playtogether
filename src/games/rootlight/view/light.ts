/**
 * The light map: every lamp is one soft circle drawn into a small picture.
 * For each dot the shader walks towards the lamp and counts how much wall is in
 * between, so walls cast soft shadows and light still creeps a little way into them.
 */
import * as THREE from 'three';
import type { Shared } from './gfx';

const MAX = 40;

export class LightMap {
  readonly target: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  private geo = new THREE.InstancedBufferGeometry();
  private a = new Float32Array(MAX * 4);
  private b = new Float32Array(MAX * 4);
  private n = 0;
  private mat: THREE.ShaderMaterial;

  constructor(private shared: Shared, private res: number, steps: number) {
    this.target = new THREE.WebGLRenderTarget(res, Math.round(res * 0.6), { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    shared.uLight.value = this.target.texture;
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.geo.setAttribute('aPos', new THREE.InstancedBufferAttribute(this.a, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aCol', new THREE.InstancedBufferAttribute(this.b, 4).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uSdf: shared.uSdf, uLevel: shared.uLevel } as unknown as Record<string, THREE.IUniform>,
      defines: { STEPS: steps },
      vertexShader: `attribute vec4 aPos, aCol; varying vec2 p; varying vec4 L; varying vec3 c;
        void main(){ p = aPos.xy + position.xy*aPos.z; L = vec4(aPos.xyz, aCol.w); c = aCol.rgb; gl_Position = projectionMatrix*vec4(p,0.,1.); }`,
      fragmentShader: `uniform sampler2D uSdf; uniform vec2 uLevel; varying vec2 p; varying vec4 L; varying vec3 c;
        void main(){
          vec2 d = p - L.xy; float r = length(d), k = 1.-r/L.z;
          if (k <= 0.) discard;
          float wall = 0., len = r/float(STEPS), j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9,78.2)))*437.5);
          for (int i = 0; i < STEPS; i++) { vec2 s = L.xy + d*((float(i)+j)/float(STEPS)); wall += smoothstep(.12, -.25, texture2D(uSdf, s/uLevel).r)*len; }
          float thru = exp(-wall*mix(1.9, .5, L.w));
          gl_FragColor = vec4(c*(k*k*(.55+.45*k)*1.6 + .5*exp(-r*r*1.6))*thru, 1.);
        }`,
      blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true, toneMapped: false,
    });
    const m = new THREE.Mesh(this.geo, this.mat);
    m.frustumCulled = false;
    this.scene.add(m);
  }

  begin() { this.n = 0; }
  /** `soft` 1 = shines through walls a good deal (big atmospheric lights). */
  add(x: number, y: number, r: number, color: THREE.Color, power: number, soft = 0) {
    if (this.n >= MAX || power <= 0.004) return;
    const v = this.shared.uView.value;
    if (x + r < v.x || x - r > v.x + v.z || y + r < v.y || y - r > v.y + v.w) return;
    this.a.set([x, y, r, 0], this.n * 4);
    this.b.set([color.r * power, color.g * power, color.b * power, soft], this.n * 4);
    this.n++;
  }

  draw(renderer: THREE.WebGLRenderer) {
    const v = this.shared.uView.value, h = Math.max(8, Math.round((this.res * v.w) / v.z));
    if (Math.abs(this.target.height - h) > 3) this.target.setSize(this.res, h);
    this.cam.left = v.x; this.cam.right = v.x + v.z; this.cam.bottom = v.y; this.cam.top = v.y + v.w;
    this.cam.updateProjectionMatrix();
    this.geo.instanceCount = this.n;
    this.geo.attributes.aPos.needsUpdate = true; this.geo.attributes.aCol.needsUpdate = true;
    const old = renderer.getRenderTarget(), clear = renderer.getClearAlpha(), auto = renderer.autoClear;
    renderer.getClearColor(OLD);
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0, 1);
    renderer.autoClear = true;
    renderer.render(this.scene, this.cam);
    renderer.setRenderTarget(old);
    renderer.setClearColor(OLD, clear);
    renderer.autoClear = auto;
  }

  dispose() { this.target.dispose(); this.geo.dispose(); this.mat.dispose(); }
}
const OLD = new THREE.Color();
