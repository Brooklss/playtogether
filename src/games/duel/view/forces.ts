/**
 * Two things you feel more than see: the swell of air and grit a hero throws up when they burst out
 * of a combo, and the wall of pressure between two fighters locked in a clash.
 * Both are there from the start and simply hidden while nothing happens.
 */
import * as THREE from 'three';
import type { Bin } from './bin';
import { LOOKS, type PowerKey } from './powers';
import type { StageUniforms } from './stagekit';

/** Seconds a dome lasts, and how far it grows (metres): the reach of a burst in the simulation. */
const DOME = 0.5, WIDE = 2.8;

export class Forces {
  readonly group = new THREE.Group();
  private domes: { mesh: THREE.Mesh; u: Record<string, THREE.IUniform>; age: number }[] = [];
  private wall: THREE.Mesh; private wu: Record<string, THREE.IUniform>;
  private pulse = 0; private k = 0; private shift = 0;

  constructor(bin: Bin, u: StageUniforms, colours: [THREE.Color, THREE.Color], keys: readonly [PowerKey, PowerKey] = ['helia', 'helia']) {
    const ball = bin.add(new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2));
    for (let i = 0; i < 2; i++) {
      const uu = { uNoise: u.uNoise, uTime: u.uTime, uC: { value: colours[i].clone() }, uC2: { value: new THREE.Color(LOOKS[keys[i]].second) }, uH: { value: new THREE.Vector4(...LOOKS[keys[i]].haze) }, uA: { value: 0 } };
      const mesh = new THREE.Mesh(ball, bin.add(new THREE.ShaderMaterial({
        uniforms: uu, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        vertexShader: 'varying vec3 vN, vW, vP; void main() { vP = position; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(position); gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: `uniform sampler2D uNoise; uniform vec3 uC, uC2; uniform vec4 uH; uniform float uA, uTime; varying vec3 vN, vW, vP;
          void main() {
            float fr = pow(1.0 - abs(dot(normalize(vN), normalize(cameraPosition - vW))), 2.2), a = atan(vP.z, vP.x) / 6.2832;
            float n = texture2D(uNoise, vec2(a * 4.0, vP.y * 0.9 - uTime * 1.3)).r, ribs = smoothstep(0.5, 0.66, n), foot = smoothstep(0.22, 0.0, vP.y);
            vec3 c = mix(uC, vec3(0.8), 0.45) * (fr * 0.5 + ribs * fr * 0.8 + foot * (0.4 + ribs) * 0.9 + 0.01);
            // cut by the same rays and rings as the haze behind this hero's Crown Art
            float w = smoothstep(-0.3, 0.7, cos(atan(vP.z, vP.x) * uH.x * 2.0 + vP.y * uH.y * 4.0 - uTime * uH.z * 3.0));
            c = mix(c, c * w * 1.7 + uC2 * (1.0 - w) * fr * 0.35, uH.w);
            gl_FragColor = vec4(c * uA, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      })));
      mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 7;
      this.domes.push({ mesh, u: uu, age: 9 }); this.group.add(mesh);
    }
    this.wu = { uNoise: u.uNoise, uTime: u.uTime, uA: { value: colours[0].clone() }, uB: { value: colours[1].clone() }, uK: { value: new THREE.Vector4() } };
    this.wall = new THREE.Mesh(bin.add(new THREE.PlaneGeometry(6, 5)), bin.add(new THREE.ShaderMaterial({
      uniforms: this.wu, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      // uK: strength 0…1, how far it is pushed over (-1…1), pulse of the last shove, how grown it is
      fragmentShader: `uniform sampler2D uNoise; uniform vec3 uA, uB; uniform vec4 uK; uniform float uTime; varying vec2 vP;
        void main() {
          vec2 p = vP; float r = length(p * vec2(1.0, 0.82)), an = atan(p.y, p.x) / 6.2832, t = uTime, R = 0.85 + 0.75 * uK.w;
          float n = texture2D(uNoise, vec2(an * 5.0, r * 0.3 - t * 1.1)).r, m = texture2D(uNoise, p * 0.45 + vec2(0.0, -t * 0.7)).r;
          float bend = p.x - uK.y * 0.28 * (1.0 - min(1.0, r / 2.0)) + (m - 0.5) * 0.16 * (1.0 + uK.w);
          vec3 side = mix(uA, uB, smoothstep(-0.12, 0.12, bend));
          // the seam where the two powers meet, the bubble round it, and rays pressed outward
          float seam = exp(-abs(bend) * 26.0) * smoothstep(R * 1.1, R * 0.2, abs(p.y)), halo = exp(-abs(bend) * 5.0) * smoothstep(R, 0.0, r);
          float shell = exp(-pow((r - R - (n - 0.5) * 0.3) * 9.0, 2.0)) * (0.5 + 1.0 * smoothstep(0.45, 0.65, n)), second = exp(-pow((r - R * 0.68 - (m - 0.5) * 0.35) * 14.0, 2.0)) * 0.5;
          float rays = smoothstep(0.54, 0.7, n) * smoothstep(R * 0.35, R, r) * smoothstep(R * 1.9, R, r), wave = exp(-pow((r - (1.0 - uK.z) * 2.6) * 7.0, 2.0)) * uK.z;
          vec3 c = side * (halo * 1.0 + shell * 1.5 + second + rays * (0.4 + 0.8 * uK.w) + wave * 1.8) + vec3(1.0, 0.98, 0.94) * (seam * 2.4 + wave * 0.6);
          c *= smoothstep(2.95, 2.2, abs(p.x)) * smoothstep(2.45, 1.8, abs(p.y));
          gl_FragColor = vec4(c * uK.x * 0.26, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })));
    this.wall.visible = false; this.wall.frustumCulled = false; this.wall.renderOrder = 6; this.group.add(this.wall);
  }

  /** A dome of the hero's colour jumps up at `x`. */
  dome(who: number, x: number, y: number) { const d = this.domes[who]; d.age = 0; d.mesh.position.set(x, Math.max(0, y), 0); }

  /** Hold the wall between the two for this frame. `grown` 0…1 with the time it has gone on. */
  hold(x: number, y: number, shift: number, grown: number, dt: number) {
    this.k = Math.min(1, this.k + dt * 9); this.shift += (shift - this.shift) * Math.min(1, dt * 14);
    this.wall.position.set(x, y, -0.12); (this.wu.uK.value as THREE.Vector4).w = grown; this.held = true;
  }
  private held = false;
  /** Somebody shoved: a ring runs outward. */
  shove() { this.pulse = 1; }

  update(dt: number) {
    for (const d of this.domes) {
      d.age += dt; const u = d.age / DOME, on = u < 1; d.mesh.visible = on; if (!on) continue;
      const e = 1 - Math.pow(1 - u, 3), s = 0.4 + (WIDE - 0.4) * e; d.mesh.scale.set(s, s * 0.82, s); d.u.uA.value = (1 - u) * (1 - u * u) * 1.15;
    }
    if (!this.held) this.k = Math.max(0, this.k - dt * 7);
    this.held = false; this.pulse = Math.max(0, this.pulse - dt * 3.2);
    this.wall.visible = this.k > 0.01;
    const v = this.wu.uK.value as THREE.Vector4; v.x = this.k; v.y = this.shift; v.z = this.pulse;
  }
  clear() { for (const d of this.domes) { d.age = 9; d.mesh.visible = false; } this.k = this.pulse = this.shift = 0; this.wall.visible = false; }
}
