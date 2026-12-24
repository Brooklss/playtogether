/** Sparks, leaves, drops, dust and rings: one instanced sheet for all of them. */
import * as THREE from 'three';
import { COMMON, LAYER, type Shared } from './gfx';

/** 0 little star, 1 leaf, 2 streak, 3 crumb, 4 ring of the brush, 5 drop, 6 puff of dust */
export type Kind = 0 | 1 | 2 | 3 | 4 | 5 | 6;
interface P { x: number; y: number; vx: number; vy: number; g: number; drag: number; life: number; max: number; size: number; grow: number; rot: number; spin: number; kind: Kind; r: number; gr: number; b: number; }

const SIZE = [1.25, 1.35, 1.5, 1.5, 1, 1.5, 1.15];

export class Fx {
  readonly mesh: THREE.Mesh;
  /** Is there a wall here? Crumbs bounce off it. */
  solid: ((x: number, y: number) => boolean) | null = null;
  private list: P[] = [];
  private a: Float32Array; private b: Float32Array; private c: Float32Array;
  private geo = new THREE.InstancedBufferGeometry();
  private mat: THREE.ShaderMaterial;
  constructor(shared: Shared, private max: number) {
    this.a = new Float32Array(max * 4); this.b = new Float32Array(max * 4); this.c = new Float32Array(max * 4);
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.geo.setAttribute('aA', new THREE.InstancedBufferAttribute(this.a, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aB', new THREE.InstancedBufferAttribute(this.b, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aC', new THREE.InstancedBufferAttribute(this.c, 4).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: shared as unknown as Record<string, THREE.IUniform>,
      vertexShader: `${COMMON}attribute vec4 aA, aB, aC; varying vec2 q; varying vec4 vC; varying float vK; varying vec3 vL;
void main(){ q = position.xy; vC = aC; vK = aB.z; float c = cos(aB.x), s = sin(aB.x); vec2 p = position.xy*vec2(aA.z*aA.w, aA.z); p = vec2(c*p.x-s*p.y, s*p.x+c*p.y)+aA.xy; vL = shine(aA.xy); gl_Position = projectionMatrix*viewMatrix*vec4(p,0.,1.); }`,
      fragmentShader: `${COMMON}varying vec2 q; varying vec4 vC; varying float vK; varying vec3 vL;
void main(){ float r = length(q), a = 0.; vec3 c = vC.rgb; float add = 0., ink = 0.;
  float d = 9.;                                           // edge of the shape: minus = inside
  if (vK < .5) { vec2 p = abs(q); d = pow(p.x,.6)+pow(p.y,.6)-.98; add = .0; c = mix(c, vec3(1.,.97,.85), step(r,.3)); a = 1.-smoothstep(-.12,.0,d); ink = 0.; }
  else if (vK < 1.5) { float w = .55*sin(3.14*clamp(q.x*.5+.5,0.,1.)); d = abs(q.y)-w; c *= vL*mix(.68,1.,step(0.,q.y)); a = 1.-smoothstep(-.05,.05,d); ink = smoothstep(-.24,-.16,d); }
  else if (vK < 2.5) { d = abs(q.y)-(1.-abs(q.x))*.95; a = 1.-smoothstep(-.12,.05,d); c = mix(c, vec3(1.,.97,.85), step(d,-.5)); }
  else if (vK < 3.5) { d = max(abs(q.x)*.9+abs(q.y)*.5, abs(q.y))-.85; a = 1.-smoothstep(-.05,.05,d); c *= vL*mix(.68,1.,step(0.,q.y+q.x*.4)); ink = smoothstep(-.32,-.24,d); }
  else if (vK < 4.5) { float an = atan(q.y,q.x), n = texture2D(uNoise, vec2(an*.31+vC.r, vC.g)).r; float w = .05+.14*n*vC.a; d = abs(r-.86)-w; a = (1.-smoothstep(-.02,.02,d))*step(.30-.2*vC.a,n); }
  else if (vK < 5.5) { d = r-.72; a = 1.-smoothstep(-.08,.08,d); c = mix(c, vec3(1.), step(length(q-vec2(-.25,.3)),.2)); ink = smoothstep(-.28,-.18,d); }
  else { float n = texture2D(uNoise, q*.21+vC.rg*.7).r; d = r-.62-.55*(n-.5); a = 1.-smoothstep(-.03,.03,d); c *= vL*mix(.8,1.,step(q.x*.4-q.y,.18)); ink = smoothstep(-.17,-.13,d); }
  // Solid paint: things shrink and break up instead of fading like light.
  float al = vK < 4.5 && vK > 3.5 ? min(1.,vC.a*2.2) : min(1.,vC.a*1.6);
  c = mix(c, uInk, ink*.92); a *= al; gl_FragColor = vec4(c*a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = LAYER.light;
  }

  add(kind: Kind, x: number, y: number, color: THREE.Color, o: { vx?: number; vy?: number; g?: number; drag?: number; life?: number; size?: number; grow?: number; rot?: number; spin?: number; power?: number } = {}) {
    if (this.list.length >= this.max) this.list.shift();
    const k = Math.min(1.1, o.power ?? 1);
    this.list.push({ kind, x, y, vx: o.vx ?? 0, vy: o.vy ?? 0, g: o.g ?? 0, drag: o.drag ?? 1.5, life: o.life ?? 0.6, max: o.life ?? 0.6, size: o.size ?? 0.1, grow: o.grow ?? 0, rot: o.rot ?? 0, spin: o.spin ?? 0, r: color.r * k, gr: color.g * k, b: color.b * k });
  }
  burst(kind: Kind, n: number, x: number, y: number, color: THREE.Color, speed: number, o: { up?: number; g?: number; life?: number; size?: number; drag?: number; spread?: number; angle?: number; power?: number } = {}) {
    for (let i = 0; i < n; i++) {
      const a = o.angle !== undefined ? o.angle + (Math.random() - 0.5) * (o.spread ?? 1) : Math.random() * 6.283, v = speed * (0.35 + Math.random() * 0.8);
      this.add(kind, x + (Math.random() - 0.5) * 0.2, y + (Math.random() - 0.5) * 0.2, color, { vx: Math.cos(a) * v, vy: Math.sin(a) * v + (o.up ?? 0), g: o.g ?? 0, drag: o.drag ?? 2, life: (o.life ?? 0.6) * (0.6 + Math.random() * 0.7), size: (o.size ?? 0.1) * (0.6 + Math.random() * 0.8), rot: Math.random() * 6.3, spin: (Math.random() - 0.5) * 12, power: o.power });
    }
  }
  ring(x: number, y: number, color: THREE.Color, size: number, life = 0.4, power = 1) { this.add(4, x, y, color, { size: 0.15, grow: size / life, life, power }); }

  update(dt: number) {
    const L = this.list;
    let n = 0;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i];
      p.life -= dt;
      if (p.life <= 0) { L[i] = L[L.length - 1]; L.pop(); continue; }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy = p.vy * k - p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.size += p.grow * dt; p.rot += p.spin * dt;
      if (p.kind === 3 && this.solid?.(p.x, p.y)) { p.x -= p.vx * dt; p.y -= p.vy * dt; if (Math.abs(p.vy) > Math.abs(p.vx) * 0.6) { p.vy *= -0.35; p.vx *= 0.6; } else p.vx *= -0.4; p.spin *= 0.5; }
      if (p.kind === 1) { p.vx += Math.sin(p.life * 7 + p.rot) * 6 * dt; }
    }
    for (const p of L) {
      const f = p.life / p.max, v = Math.hypot(p.vx, p.vy), streak = p.kind === 2;
      const sz = p.kind === 4 ? p.size : p.size * (p.kind === 6 ? 0.45 + 0.75 * Math.sin(Math.min(1, f * 1.25) * 1.57) : Math.min(1, 0.35 + f * 1.6)) * SIZE[p.kind];
      this.a.set([p.x, p.y, sz, streak ? Math.max(1.5, Math.min(9, v * 0.9)) : p.kind === 5 ? 1 : 1], n * 4);
      this.b.set([streak ? Math.atan2(p.vy, p.vx) : p.rot, 0, p.kind, 0], n * 4);
      this.c.set([p.r, p.gr, p.b, p.kind === 4 ? f * f : Math.min(1, f * 2.2)], n * 4);
      n++;
    }
    this.geo.instanceCount = n;
    for (const k of ['aA', 'aB', 'aC']) this.geo.attributes[k].needsUpdate = true;
  }
  clear() { this.list.length = 0; }
  dispose() { this.geo.dispose(); this.mat.dispose(); this.mesh.removeFromParent(); }
}
