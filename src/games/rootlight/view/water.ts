/** Water that rises, falls and answers when someone jumps in: a row of springs per pool. */
import * as THREE from 'three';
import type { Room, Water } from '../sim/room';
import type { World } from '../sim/world';
import type { Biome } from './biomes';
import { LAYER, col, plane, propMaterial, type Shared } from './gfx';
import type { LightMap } from './light';

interface Pool { w: Water; h: Float32Array; v: Float32Array; tex: THREE.DataTexture; data: Float32Array; mesh: THREE.Mesh; u: Record<string, { value: any }>; last: number }
const LIVE = new THREE.Color('#c08aff');

export class WaterView {
  private pools: Pool[] = [];
  readonly group = new THREE.Group();
  constructor(private sh: Shared, private w: World, rooms: Room[], b: Biome) {
    for (const r of rooms) for (const q of r.waters) {
      const n = Math.max(8, Math.min(256, Math.round(q.box.w * 5))), data = new Float32Array(n), tex = new THREE.DataTexture(data, n, 1, THREE.RedFormat, THREE.FloatType);
      tex.magFilter = tex.minFilter = THREE.NearestFilter;
      const top = q.box.y + q.box.h + Math.max(0, q.alt) + 1.2, H = top - q.box.y;
      const u = { uWave: { value: tex }, uN: { value: n }, uW: { value: q.box.w }, uX: { value: q.box.x }, uY0: { value: q.box.y }, uS: { value: q.surf }, uLive: { value: 0 }, uA: { value: new THREE.Color(b.water[0]) }, uB: { value: new THREE.Color(b.water[1]) } };
      const m = propMaterial(sh, `float wave(float i){ return texture2D(uWave, vec2((clamp(i,0.,uN-1.)+.5)/uN,.5)).r; }
void draw(vec2 q){ vec2 p = vP; float g = (p.x-uX)/uW*uN-.5, i = floor(g), f = g-i; f = f*f*(3.-2.*f); float s = uS + mix(wave(i),wave(i+1.),f) + .035*sin(p.x*1.7+uTime*1.6)+.025*sin(p.x*3.1-uTime*2.3); float d = s-p.y; if (d < -.12) return;
  float aa = fwidth(p.x), a = smoothstep(-aa,aa,d+.05); float n = texture2D(uNoise,p*.11+vec2(uTime*.012,uTime*.02)).r, n2 = texture2D(uNoise,p*vec2(.05,.62)+vec2(uTime*.02,0.)).g, n3 = texture2D(uNoise, p*vec2(.035,.5)-vec2(uTime*.015,.2)).b;
  // Three flat tones, borders wobble; strokes of the brush lie across.
  float deep = d+(n-.5)*1.4; vec3 c = mix(mix(uA,uB,.42), uA, step(1.1,deep)); c = mix(c, uA*.72, step(3.1,deep));
  c = mix(c, mix(c,uB,.55), smoothstep(.66,.68,n2)*smoothstep(6.,.4,d)); c = mix(c, uInk, smoothstep(.70,.72,n3)*.35);
  C = vec4(c, a*mix(.40,.62,smoothstep(0.,3.,d)));
  float foam = step(d,.17+.10*sin(p.x*2.1+uTime*1.3)*n)*step(.0,d); C = mix(C, vec4(mix(uB,vec3(1.),.55),a), foam*.9);
  float ln = 1.-smoothstep(.035,.035+aa*1.5,abs(d)); C = mix(C, vec4(uInk,1.), ln*a);
  if (uLive > .01) { float t = floor(uTime*14.); float e = abs(texture2D(uNoise,p*.07+vec2(t*.13,t*.31)).b-.5); C = mix(C, vec4(${col('#7a4fb0')},a*.8), uLive*.55); C = mix(C, vec4(uInk,a), uLive*(1.-smoothstep(.026,.03,e))); C = mix(C, vec4(${col('#f0dcff')},a), uLive*(1.-smoothstep(.013,.016,e))); } }`, u);
      const mesh = new THREE.Mesh(plane(q.box.w, H), m);
      mesh.position.set(q.box.x + q.box.w / 2, q.box.y + H / 2, 0); mesh.renderOrder = LAYER.water;
      this.group.add(mesh);
      this.pools.push({ w: q, h: new Float32Array(n), v: new Float32Array(n), data, tex, mesh, u, last: q.surf });
    }
  }
  splash(x: number, y: number, power: number) {
    for (const p of this.pools) {
      const b = p.w.box;
      if (x < b.x - 0.5 || x > b.x + b.w + 0.5 || Math.abs(y - p.w.surf) > 1.5) continue;
      const n = p.h.length, c = ((x - b.x) / b.w) * n;
      for (let i = 0; i < n; i++) { const d = (i - c) / 4; p.v[i] -= Math.exp(-d * d) * power; }
    }
  }
  update(dt: number) {
    const steps = Math.min(4, Math.ceil(dt / 0.012)), k = dt / steps;
    for (const p of this.pools) {
      const n = p.h.length;
      for (const h of this.w.heroes) if (!h.dead && Math.abs(h.y + 0.4 - p.w.surf) < 0.8 && h.x > p.w.box.x && h.x < p.w.box.x + p.w.box.w) { const c = Math.floor(((h.x - p.w.box.x) / p.w.box.w) * n); if (p.v[c] !== undefined) p.v[c] -= Math.min(3, Math.abs(h.vx) * 0.25 + Math.abs(h.vy) * 0.2); }
      for (let s = 0; s < steps; s++) {
        for (let i = 0; i < n; i++) { const l = p.h[Math.max(0, i - 1)], r = p.h[Math.min(n - 1, i + 1)]; p.v[i] += ((l + r - 2 * p.h[i]) * 620 - p.h[i] * 26 - p.v[i] * 2.4) * k; }
        for (let i = 0; i < n; i++) p.h[i] = Math.max(-0.5, Math.min(0.6, p.h[i] + p.v[i] * k));
      }
      p.data.set(p.h); p.tex.needsUpdate = true;
      p.u.uS.value = p.w.surf; p.u.uLive.value += ((p.w.live ? 1 : 0) - p.u.uLive.value) * (1 - Math.exp(-dt * 12));
      p.mesh.visible = p.w.surf > p.w.box.y + 0.05;
    }
  }
  lights(m: LightMap) { for (const p of this.pools) if (p.u.uLive.value > 0.02) { const b = p.w.box, n = Math.max(1, Math.round(b.w / 5)); for (let i = 0; i < n; i++) m.add(b.x + ((i + 0.5) / n) * b.w, p.w.surf - 0.6, 5, LIVE, 0.55 * p.u.uLive.value * (0.8 + 0.2 * Math.sin(this.sh.uTime.value * 33 + i))); } }
  dispose() { for (const p of this.pools) { p.tex.dispose(); (p.mesh.material as THREE.Material).dispose(); } this.group.removeFromParent(); }
}
