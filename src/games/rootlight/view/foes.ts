/**
 * Pictures of everything that has to do with fighting: the ink creatures of the
 * Hush (drawn by pen, a new drawing every few frames, like in an old cartoon),
 * arrows, ink, light waves, brambles, targets, bowls of fire, ropes.
 */
import * as THREE from 'three';
import { BURST_R, FOE, alive, PERCH_TIME, type Foe, type Shot } from '../sim/combat';
import type { Room } from '../sim/room';
import type { World } from '../sim/world';
import { mask } from './biomes';
import { LAYER, col, plane, propMaterial, type Shared } from './gfx';
import { shaders } from './heroes';
import { Pen, mix, rng, type Pt } from './ink';
import type { LightMap } from './light';

type U = Record<string, { value: any }>;
const BODY = '#43283f', DARK = '#2c1a2e', EDGE = '#6d4460', BONE = '#ecdcc0', BONE_D = '#b1957f', RED = '#e2445c', BRASS = '#c79a4e', BRASS_D = '#7f5a34', CLAY = '#b0644a', CLAY_D = '#74403a';
const AMBER = new THREE.Color('#ffb04a'), CRIMSON = new THREE.Color('#ff4a66'), MINT = new THREE.Color('#b8ff8a');

const FLAME = `float flame(vec2 p, float h){ float k = clamp(p.y/h,0.,1.); p.x += (texture2D(uNoise, vec2(p.x*.12+vP.x*.2, p.y*.28-uTime*.75)).r-.5)*.62*k*h; float w = h*.34*sqrt(max(0.,k+.08))*(1.-k*k)+.01; return max(abs(p.x)-w, max(-p.y-.03, p.y-h))*.8; }
void fire(vec2 p, float h){ float d = flame(p,h); put(d, ${col('#f0672e')}, .02); float i = flame(p*1.45,h); put(i, ${col('#ffb83e')}, .0); float j = flame(p*2.4,h); put(j, ${col('#fff0b4')}, .0); glow(halo(length(p-vec2(0.,h*.4)),h*1.9)*.32, ${col('#ff9a3c')}); }
`;
const SHOT = `${FLAME}void draw(vec2 q){ vec2 p = rot(uAng)*q;
  if (uKind < .5) { put(seg(p,vec2(-.42,0.),vec2(.32,0.),.022), ${col('#ecd9ab')}, .03); put(max(abs(p.y)-.1*smoothstep(.52,.3,p.x)*step(.2,p.x), max(.24-p.x,p.x-.5))*.8, uFire > .5 ? ${col('#ffcf55')} : ${col('#8fb04e')}, .05); for (int i=-1;i<=1;i+=2) put(max(abs(p.y-float(i)*(.05+.03*sin(p.x*9.)))-.03, max(-.5-p.x,p.x+.26)), ${col('#d8573a')}, .03);
    if (uFull > .5) for (int i=0;i<3;i++) { float a = p.x*13.+uTime*24.+float(i)*2.1; put(length(vec2(fract(p.x*2.+float(i)*.33+uTime*2.)*.5-.25, p.y-.12*sin(a)))-.035, ${col('#a9cf62')}, .02); }
    if (uFire > .5) fire(rot(-1.57)*(vec2(-p.x,p.y)*vec2(-1.,1.)-vec2(.42,0.))*vec2(1.,-1.), .85); }
  else if (uKind < 1.5) { vec2 c = p-vec2(-.55,0.); float r = length(c), a = atan(c.y,c.x); float w = .24*(1.-smoothstep(0.,1.15,abs(a))); float d = abs(r-1.02+(texture2D(uNoise,vec2(a*.6,uTime*2.)).r-.5)*.1)-w; put(d, ${col('#ffc14e')}, .06); put(abs(r-1.08)-w*.42, ${col('#fff2c4')}, .0); glow(halo(max(d,0.),1.1)*.5, ${col('#ffb04a')}); }
  else { float n = texture2D(uNoise, p*.35+vec2(uTime*1.1,0.)).r; float d = smin(circ(p,.2+.05*sin(uTime*21.)), cone(p,vec2(-.1,0.),vec2(-.62-.1*sin(uTime*17.),.1*sin(uTime*13.)),.15,.02), .2)+(n-.5)*.08; put(d, uFire > .5 ? ${col('#ffb545')} : ${col('#4c2a48')}, .09); put(circ(p-vec2(-.04,.07),.045), uFire > .5 ? ${col('#fff2c4')} : ${col('#8d5f86')}, .0); glow(halo(max(d,0.),.55)*.38, uFire > .5 ? ${col('#ffb545')} : ${col('#ff4a66')}); } }`;
const TORCH = `${FLAME}void draw(vec2 q){ q.y += .9; vec3 br = ${col('#b98a4a')}, dk = ${col('#5c4152')}; put(cone(q,vec2(0.,-.02),vec2(0.,.55),.07,.05), dk, .05); for (int i=-1;i<=1;i+=2) put(seg(q,vec2(0.,.2),vec2(float(i)*.26,-.02),.035), dk, .04);
  if (uOn > .03) fire(q-vec2(0.,.78), 1.15*uOn); else glow(halo(length(q-vec2(0.,.85)),.3)*.2, ${col('#ff8a4a')});
  put(max(ell(q-vec2(0.,.86),vec2(.42,.36)), q.y-.86), br, .12); put(rbox(q-vec2(0.,.87),vec2(.46,.05),.03), br*1.15, .05);
  if (uLeft > .0) { float a = atan(q.x,q.y-.72)/6.2832+.5; float r = abs(length(q-vec2(0.,.68))-.1)-.02; tint((1.-smoothstep(0.,.02,r))*step(a,uLeft), ${col('#fff0b4')}); } }`;
const TARGET = `void draw(vec2 q){ q = rot(sin(uWob*22.)*uWob*.5+.04*sin(uTime*1.3+vP.x))*(q-vec2(0.,.55))+vec2(0.,.55); put(seg(q,vec2(-.16,.6),vec2(0.,.95),.022), ${col('#7f5a34')}, .02); put(seg(q,vec2(.16,.6),vec2(0.,.95),.022), ${col('#7f5a34')}, .02);
  put(circ(q,.52), ${col('#c98f55')}, .1); put(circ(q,.42), mix(${col('#f0e0c0')},${col('#e8f2b4')},uOn), .0); put(abs(length(q)-.42)-.012, uInk, .0); put(circ(q,.29), mix(${col('#d8573a')},${col('#7ea94a')},uOn), .0); put(circ(q,.15), mix(${col('#f0e0c0')},${col('#fff6c8')},uOn), .0); put(circ(q,.07), mix(uInk,${col('#d8573a')},uOn), .0);
  glow(halo(max(length(q)-.3,0.),1.)*.4*uOn, ${col('#c8ff7a')});
  if (uOn > .5) { float a = atan(q.x,q.y)/6.2832+.5; tint((1.-smoothstep(.0,.02,abs(length(q)-.47)-.035))*step(a,uLeft), ${col('#a9cf62')}); vec2 p = rot(-.25)*q; put(seg(p,vec2(-.62,0.),vec2(0.,0.),.02), ${col('#ecd9ab')}, .02); for (int i=-1;i<=1;i+=2) put(max(abs(p.y-float(i)*.05)-.03,max(-.7-p.x,p.x+.5)), ${col('#d8573a')}, .02); } }`;
const PERCH = `void draw(vec2 q){ q.y += .035*sin(uTime*30.)*step(uAge,.18); q.x *= uDir; float g = smoothstep(0.,1.,uGrow); put(cone(q,vec2(.05,0.),vec2(-1.1*g,0.),.075,.05), ${col('#a8733f')}, .06);
  for (int i=0;i<4;i++){ float k = float(i); float x = -.2-.25*k; vec2 p = rot((mod(k,2.)<.5?1.:-1.)*1.0+.12*sin(uTime*2.+k))*(q-vec2(x,(mod(k,2.)<.5?.04:-.04))); if (mod(k,2.)>.5) p.y = -p.y; float L = .3*smoothstep(.1+.18*k,.5+.18*k,g)+.001, w = .1*sin(3.14*clamp(p.y/L,0.,1.)); put(max(abs(p.x)-w,max(-p.y,p.y-L))*.8, mix(${col('#6f9a45')},${col('#c0d873')},fract(k*.37)), .05); }
  for (int i=-1;i<=1;i+=2) put(max(abs(q.y-float(i)*.06)-.035,max(-1.22*g-q.x,q.x+.98*g)), ${col('#d8573a')}, .03); }`;
const THICKET = `void draw(vec2 q){ vec2 h = uSize*.5, uv = q/uSize+.5; if (uv.x < -.2 || uv.x > 1.2) return; float gap = (q.x*.5+q.y)*.9, cut = uHalf*(1.-smoothstep(.07,.1,abs(gap+.05*sin(q.x*9.)))); vec2 t = q; if (uHalf > .5) t += (gap > 0. ? vec2(.05,.02) : vec2(-.04,-.03)); vec4 c = texture2D(uPic, (t/(uSize+vec2(.8,.4)))+.5); float n = texture2D(uNoise, vP*.35).r, b = uBurn*1.5-.2;
  float keep = smoothstep(b-.01,b+.01,n+.0*uTime); c *= (1.-cut); C = vec4(c.a > 0. ? c.rgb/c.a : vec3(0.), c.a*keep*uA1); if (uBurn > 0.) { float e = smoothstep(.16,.0,n-b)*keep*c.a; tint(e, ${col('#ff8a2e')}); glow(e*.6, ${col('#ff8a2e')}); } }`;

/** One creature. */
class FoeView {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private tex: THREE.CanvasTexture;
  private pen: Pen;
  private wait = 0; private dir = 1; private gone = 0; private sx = 1; private sy = 1; private frame = 0;
  static W = 3.2; static H = 3; static FEET = 0.6;
  constructor(shared: Shared, private f: Foe, i: number, private px: number) {
    const c = document.createElement('canvas'); c.width = Math.round(FoeView.W * px); c.height = Math.round(FoeView.H * px);
    this.pen = new Pen(c.getContext('2d')!, 11 + i);
    this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.generateMipmaps = false; this.tex.minFilter = THREE.LinearFilter; this.tex.premultiplyAlpha = true;
    this.mat = new THREE.ShaderMaterial({ uniforms: { ...(shared as unknown as Record<string, THREE.IUniform>), uPic: { value: this.tex }, uFlash: { value: 0 }, uA: { value: 1 } }, vertexShader: shaders.v, fragmentShader: shaders.f, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    this.mesh = new THREE.Mesh(plane(FoeView.W, FoeView.H), this.mat); this.mesh.renderOrder = LAYER.creature + 1; this.wait = i % 3; this.dir = f.dir;
  }
  update(dt: number, t: number) {
    const f = this.f, u = this.mat.uniforms;
    if (!f.here) { this.mesh.visible = false; this.gone = 0; this.sy = 0.05; this.sx = 1.9; return; }
    this.gone = f.hp > 0 ? 0 : Math.min(1, this.gone + dt * 5);
    this.mesh.visible = this.gone < 1;
    if (!this.mesh.visible) return;
    const kind = f.def.kind, leap = f.state === 2, wary = f.state === 1, tired = f.state === 3, k = 1 - Math.exp(-dt * 18);
    const wy = f.hp <= 0 ? 0.5 : kind === 'blot' ? (wary ? 0.68 : leap ? 1.18 : tired ? 0.72 : 1) : kind === 'spit' ? (wary ? 0.86 : 1) : 1;
    this.sy += (wy - this.sy) * k; this.sx += (1 / Math.sqrt(wy) - this.sx) * k;
    this.dir += (f.dir - this.dir) * (1 - Math.exp(-dt * 16));
    u.uFlash.value = f.hit > 0 ? f.hit / 10 : 0; u.uA.value = 1 - this.gone;
    const shake = wary ? Math.sin(t * 70) * 0.03 : 0, turn = Math.abs(this.dir) < 0.15 ? 0.15 * (f.dir < 0 ? -1 : 1) : this.dir;
    this.mesh.scale.set(turn * this.sx * (1 + this.gone * 0.4), this.sy * (1 + this.gone * 0.3), 1);
    this.mesh.position.set(f.x + shake, f.y + (FoeView.H / 2 - FoeView.FEET) * this.mesh.scale.y, 0);
    // A new drawing every few pictures only: it jumps a little, like ink.
    if (--this.wait > 0 && f.hit !== 9) return;
    this.wait = kind === 'blot' && !wary ? 4 : 5; this.frame++;
    const p = this.pen, g = p.g, c = g.canvas;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.setTransform(this.px, 0, 0, -this.px, c.width / 2, c.height - FoeView.FEET * this.px);
    p.begin(11 + (this.frame % 3)); paintFoe(p, f, t);
    this.tex.needsUpdate = true;
  }
  light(m: LightMap) { const f = this.f; if (alive(f)) m.add(f.x + f.dir * 0.2, f.y + FOE[f.def.kind].h * 0.6, f.state === 1 ? 3 : 2, CRIMSON, f.state === 1 ? 0.75 : 0.3); }
  dispose() { this.mat.dispose(); this.tex.dispose(); }
}

function face(p: Pen, x: number, y: number, R: number, a: number, f: Foe, max: number) {
  p.at(x, y, a, () => {
    mask(p, 0, 0, R, BONE, BONE_D, f.hp < max);
    const hot = f.state === 1 || f.state === 2 || f.hit > 0;
    for (const s of [-1, 1]) p.dot(s * R * 0.36 + R * 0.05, R * 0.09, R * (hot ? 0.12 : 0.075), RED);
    if (f.hp <= max * 0.4) p.stroke([[-R * 0.75, R * 0.3], [-R * 0.3, R * 0.05], [-R * 0.4, -R * 0.5]], R * 0.09);
  });
}

function paintFoe(p: Pen, f: Foe, t: number) {
  const max = f.def.hp ?? FOE[f.def.kind].hp, kind = f.def.kind;
  p.w = 0.034;
  if (kind === 'blot') {
    const up = f.state === 2 ? 1 : 0, pts: Pt[] = [], step = Math.sin(t * 12);
    for (let i = 0; i < 3; i++) p.stroke([[-0.28 + i * 0.27, 0.22], [-0.34 + i * 0.3 + step * 0.05 * (i % 2 ? 1 : -1), 0.08], [-0.3 + i * 0.31 + step * 0.1 * (i % 2 ? 1 : -1), 0 - up * 0.12]], 0.1);
    // Ink that has learned to walk: smooth below, licking upwards and back.
    for (let i = 0; i <= 14; i++) { const a = -0.25 + (i / 14) * (Math.PI + 0.5), lick = i > 1 && i < 14 && i % 2 ? 0.17 + 0.1 * Math.sin(t * 7 + i * 2.3) : 0, r = 0.42 + lick; pts.push([Math.cos(a) * r - (lick ? 0.16 + up * 0.12 : 0), 0.3 + Math.sin(a) * r * 0.98]); }
    pts.push([-0.3, 0.07], [-0.1, 0.13], [0.12, 0.05], [0.3, 0.12]);
    p.shape(pts, BODY, { shade: DARK, dx: -0.06, dy: 0.08, round: 0.55, specks: 6 });
    p.stroke([[-0.3, 0.45], [-0.24, 0.62], [-0.1, 0.72]], 0.035, EDGE);
    face(p, 0.13, 0.36, 0.29, -0.12 + up * 0.25 + (f.state === 3 ? -0.35 : 0), f, max);
  } else if (kind === 'wisp') {
    const b = Math.sin(t * 3) * 0.04;
    for (let i = 0; i < 5; i++) { const x = -0.26 + i * 0.12, l = 0.5 + (i % 2) * 0.24, w = Math.sin(t * 5 + i) * 0.09; p.shape([[x - 0.1, 0.5 + b], [x + 0.11, 0.5 + b], [x + 0.02 + w - 0.12, 0.42 - l * 0.5], [x + w * 1.6 - 0.26, 0.4 - l], [x - 0.13 + w * 0.6, 0.44 - l * 0.45]], i % 2 ? BODY : DARK, { round: 0.3, line: 0.8 }); }
    for (const s of [-1, 1]) { const fl = Math.sin(t * 9) * 0.16; p.shape([[s * 0.12, 0.58 + b], [s * 0.45, 0.86 + fl], [s * 0.86, 0.8 + fl * 1.6], [s * 0.66, 0.66 + fl], [s * 0.7, 0.5 + fl * 0.8], [s * 0.46, 0.52 + fl * 0.5], [s * 0.4, 0.36]], BODY, { shade: DARK, round: 0.2, dy: 0.07 }); }
    p.shape([[-0.3, 0.45 + b], [-0.24, 0.72 + b], [0, 0.88 + b], [0.24, 0.72 + b], [0.3, 0.45 + b], [0, 0.2 + b]], BODY, { shade: DARK, round: 0.7 });
    face(p, 0.05, 0.5 + b, 0.27, Math.sin(t * 2.4) * 0.12, f, max);
  } else if (kind === 'shell') {
    const go = f.state === 2, back = f.state === 1, tired = f.state === 3, bob = tired ? Math.sin(t * 9) * 0.03 - 0.12 : Math.sin(t * 6) * 0.015, l = go ? 0.3 : back ? -0.16 : 0, st = Math.abs(f.vx) > 0.3 ? Math.sin(t * 11) * 0.14 : 0.06;
    for (const s of [-1, 1]) p.limb([[s * 0.13 - 0.05, 0.5], [s * 0.15 + s * st, 0.24], [s * 0.15 + s * st * 1.5 + 0.04, 0.05]], 0.12, 0.1, s < 0 ? DARK : BODY);
    p.shape([[-0.42 + l * 0.2, 0.42], [-0.56 + l * 0.3, 0.75], [-0.42 + l * 0.8, 1.22 + bob], [-0.05 + l, 1.38 + bob], [0.28 + l, 1.12 + bob], [0.33 + l * 0.6, 0.62], [0.2, 0.3], [0.05, 0.42], [-0.08, 0.26], [-0.22, 0.44], [-0.34, 0.24]], BODY, { shade: DARK, dx: -0.1, dy: 0.1, round: 0.3, specks: 8, hatch: 8 });
    face(p, 0.12 + l, 1.12 + bob, 0.27, tired ? -0.4 : l * -0.4, f, max);
    p.shape([[-0.2 + l, 1.26 + bob], [-0.26 + l, 1.5 + bob], [-0.08 + l, 1.42 + bob], [0.05 + l, 1.7 + bob], [0.16 + l, 1.42 + bob], [0.34 + l, 1.48 + bob], [0.32 + l, 1.25 + bob], [0.05 + l, 1.34 + bob]], BRASS, { shade: BRASS_D, round: 0.08, dy: 0.05 });
    // Half a broken bell is its shield.
    p.at((tired ? 0.62 : 0.5) + l * 0.7, tired ? 0.3 : 0.76, tired ? -1.15 : l * -0.5, () => {
      p.shape([[-0.13, 0.72], [0.09, 0.74], [0.24, 0.45], [0.27, 0], [0.38, -0.5], [0.4, -0.68], [0.14, -0.6], [0.02, -0.72], [-0.13, -0.62], [-0.08, 0]], BRASS, { shade: BRASS_D, dx: 0.07, dy: 0.05, round: 0.25, specks: 7, hatch: 5 });
      p.stroke([[-0.08, 0.42], [0.08, 0.46], [0.22, 0.42]], 0.045); p.stroke([[-0.07, -0.36], [0.12, -0.32], [0.33, -0.38]], 0.045);
      p.stroke([[0.02, 0.05], [0.12, -0.06], [0.24, 0.04]], 0.05); for (let i = 0; i < 3; i++) p.stroke([[0.05 + i * 0.08, -0.03], [0.05 + i * 0.085, -0.13]], 0.025);
    });
  } else {
    const puff = f.state === 1 ? Math.min(1, f.t / 20) : 0, s = Math.sin(t * 4) * 0.03, a = 0.05 - puff * 0.25, nx = 0.12 - puff * 0.12, ny = 0.98 + s + puff * 0.05;
    for (let i = 0; i < 4; i++) p.stroke([[-0.16 + i * 0.1, 0.55], [-0.32 + i * 0.22, 0.95 + Math.sin(t * 3 + i) * 0.04], [-0.46 + i * 0.32 - (i > 1 ? 0 : 0.05), 0.86 + Math.sin(t * 3 + i) * 0.09]], 0.075);
    p.limb([[-0.05, 0.45], [-0.12 + nx, 0.7], [nx, ny - 0.05]], 0.22, 0.17 + puff * 0.09, BODY, { shade: DARK, specks: 4 });
    p.oval(nx, ny, 0.25 + puff * 0.1, 0.24 + puff * 0.09, BODY, { shade: DARK });
    face(p, nx + 0.09, ny, 0.26, a, f, max);
    p.oval(nx + 0.16, ny - 0.17, 0.05 + puff * 0.05, 0.035 + puff * 0.055, p.ink, { line: 0 });
    p.shape([[-0.42, 0.5], [-0.34, 0.6], [0.34, 0.6], [0.42, 0.5], [0.36, 0.43], [0.5, 0.24], [0.36, 0], [-0.36, 0], [-0.5, 0.24], [-0.36, 0.43]], CLAY, { shade: CLAY_D, dx: -0.08, dy: 0.06, round: 0.4, specks: 6, hatch: 4 });
    p.stroke([[-0.46, 0.25], [-0.2, 0.2], [0.1, 0.24], [0.46, 0.25]], 0.05, BONE); p.stroke([[-0.44, 0.17], [0, 0.11], [0.44, 0.17]], 0.028, BONE);
    p.shape([[0.2, 0.6], [0.36, 0.6], [0.37, 0.4], [0.32, 0.33], [0.27, 0.44], [0.22, 0.36]], DARK, { line: 0.5, round: 0.4 });
  }
  if (f.root > 0) for (let i = 0; i < 3; i++) { const w = FOE[kind].hw + 0.14 + i * 0.03, y = 0.08 + i * 0.17; p.stroke([[-w, y - 0.04], [-w * 0.4, y + 0.09], [w * 0.3, y - 0.06], [w, y + 0.06]], 0.1); p.stroke([[-w, y - 0.04], [-w * 0.4, y + 0.09], [w * 0.3, y - 0.06], [w, y + 0.06]], 0.055, i % 2 ? '#a9cf62' : '#6f9a45'); p.shape([[w * 0.5 * (i - 1), y], [w * 0.5 * (i - 1) - 0.1, y + 0.16], [w * 0.5 * (i - 1) + 0.06, y + 0.2]], '#a9cf62', { line: 0.6 }); }
}

/** A knot of thorny stems, drawn once. */
function paintThicket(w: number, h: number, hard: boolean, px: number, seed: number): THREE.CanvasTexture {
  const c = document.createElement('canvas'), W = w + 0.8, H = h + 0.4; c.width = Math.round(W * px); c.height = Math.round(H * px);
  const g = c.getContext('2d')!, p = new Pen(g, seed), r = rng(seed * 7 + 3); g.setTransform(px, 0, 0, -px, c.width / 2, c.height / 2); p.w = 0.034;
  const a = hard ? '#6b4a52' : '#7b6a45', b = hard ? '#43303f' : '#4f4433', n = Math.ceil(h * 2.4) + Math.ceil(w);
  const pull: Pt[][] = [];
  for (let i = 0; i < n; i++) { const k = i / (n - 1), y = -h / 2 + k * h, s = r() < 0.5 ? 1 : -1; pull.push([[-s * (w / 2 + 0.12), y - 0.5 * r()], [-s * w * 0.2, y + 0.55 * (r() - 0.5)], [s * w * 0.22, y + 0.6 * (r() - 0.5)], [s * (w / 2 + 0.12), y + 0.5 * r()]]); }
  for (let i = 0; i < 2 + w; i++) { const x = -w / 2 + ((i + 0.5) / (2 + w)) * w; pull.push([[x, -h / 2 - 0.1], [x + 0.3 * (r() - 0.5), -h / 5], [x + 0.4 * (r() - 0.5), h / 5], [x, h / 2 + 0.1]]); }
  pull.sort(() => r() - 0.5);
  for (const l of pull) {
    const y = (v: number) => Math.max(-h / 2 - 0.1, Math.min(h / 2 + 0.1, v)), q = l.map((e) => [e[0], y(e[1])] as Pt), t = 0.07 + r() * 0.06;
    for (let j = 0; j < 3; j++) { const m = 0.2 + j * 0.3, i = Math.min(2, Math.floor(m * 3)), f = m * 3 - i, x = q[i][0] + (q[i + 1][0] - q[i][0]) * f, yy = q[i][1] + (q[i + 1][1] - q[i][1]) * f, d = r() * 6.28; p.shape([[x + Math.cos(d + 1.57) * 0.05, yy + Math.sin(d + 1.57) * 0.05], [x + Math.cos(d) * 0.24, yy + Math.sin(d) * 0.24], [x - Math.cos(d + 1.57) * 0.05, yy - Math.sin(d + 1.57) * 0.05]], hard ? '#d8475c' : '#d9b98a', { line: 0.7, round: 0 }); }
    p.limb(q, t, t * 0.8, r() < 0.5 ? a : mix(a, b, 0.5), { shade: b, dy: 0.04, hatch: 3 });
  }
  if (!hard) for (let i = 0; i < h * 2.5; i++) { const x = (r() - 0.5) * w, y = (r() - 0.5) * h, d = r() * 6.28; p.shape([[x, y], [x + Math.cos(d - 0.5) * 0.14, y + Math.sin(d - 0.5) * 0.14], [x + Math.cos(d) * 0.27, y + Math.sin(d) * 0.27], [x + Math.cos(d + 0.5) * 0.14, y + Math.sin(d + 0.5) * 0.14]], r() < 0.5 ? '#8a9a52' : '#b0813f', { line: 0.7 }); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.premultiplyAlpha = true; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
  return t;
}
/** The face that hangs on doors held shut by the Hush. */
function paintSeal(px: number): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = Math.round(2.4 * px); const g = c.getContext('2d')!, p = new Pen(g, 5); g.setTransform(px, 0, 0, -px, c.width / 2, c.height / 2);
  for (let i = 0; i < 6; i++) { const a = i * 1.05 + 0.3; p.stroke([[0, 0], [Math.cos(a) * 0.5, Math.sin(a) * 0.55], [Math.cos(a + 0.2) * 1.02, Math.sin(a + 0.2) * 1.05]], 0.12); }
  mask(p, 0, 0, 0.52, BONE, BONE_D, true); for (const s of [-1, 1]) p.dot(s * 0.2, 0.05, 0.045, RED);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.premultiplyAlpha = true; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
  return t;
}

export interface Item { up(dt: number): void; light?(m: LightMap): void }
type Quad = (w: number, h: number, body: string, u: U, x: number, y: number, order: number) => THREE.Mesh;

/** All pictures of one room that belong to fighting. */
export function combatItems(sh: Shared, w: World, r: Room, ci: number, px: number, group: THREE.Group, own: { dispose(): void }[], quad: Quad, line: (pts: number[][], w: number, body: string, order: number, u?: U) => unknown): Item[] {
  const out: Item[] = [], t = () => sh.uTime.value, ease = (dt: number, v: number) => 1 - Math.exp(-dt * v);
  r.foes.forEach((f, i) => { const v = new FoeView(sh, f, i, Math.min(88, px)); group.add(v.mesh); own.push(v); out.push({ up: (dt) => v.update(dt, t()), light: (m) => v.light(m) }); });
  r.thickets.forEach((k, i) => {
    const tex = paintThicket(k.box.w, k.box.h, k.hard, Math.min(80, px), i + 3), u: U = { uPic: { value: tex }, uSize: { value: new THREE.Vector2(k.box.w, k.box.h) }, uHalf: { value: 0 }, uBurn: { value: 0 }, uA1: { value: 1 } }; own.push(tex);
    const m = quad(k.box.w + 0.8, k.box.h + 0.4, THICKET, u, k.box.x + k.box.w / 2, k.box.y + k.box.h / 2, LAYER.machineBack + 1);
    out.push({ up: (dt) => { u.uHalf.value = k.hp === 1 ? 1 : 0; u.uBurn.value = k.hp > 0 ? 0 : k.burn > 0 ? 1 - k.burn / 34 : u.uBurn.value; u.uA1.value = k.hp > 0 || k.burn > 0 ? 1 : Math.max(0, u.uA1.value - dt * 7); m.visible = u.uA1.value > 0.01; }, light: (q) => { if (k.burn > 0) q.add(k.box.x + k.box.w / 2, k.box.y + k.box.h / 2, 5, AMBER, 1.2); } });
  });
  r.targets.forEach((k) => { const u: U = { uOn: { value: 0 }, uLeft: { value: 1 }, uWob: { value: 0 } }; let was = false; quad(1.8, 2, TARGET, u, k.x, k.y, LAYER.machine); out.push({ up: (dt) => { if (k.on && !was) u.uWob.value = 0.9; was = k.on; u.uWob.value = Math.max(0, u.uWob.value - dt * 1.4); u.uOn.value += ((k.on ? 1 : 0) - u.uOn.value) * ease(dt, 16); u.uLeft.value = k.hold && k.on ? k.left / (k.hold * 60) : 1; }, light: (m) => m.add(k.x, k.y, 2.6, MINT, 0.55 * u.uOn.value) }); });
  r.torches.forEach((k) => { const u: U = { uOn: { value: 0 }, uLeft: { value: 0 } }; quad(2.6, 3, TORCH, u, k.x, k.y + 0.4, LAYER.machine); out.push({ up: (dt) => { u.uOn.value += ((k.on ? 1 : 0) - u.uOn.value) * ease(dt, 9); u.uLeft.value = k.hold && k.on ? k.left / (k.hold * 60) : 0; }, light: (m) => m.add(k.x, k.y + 0.7, k.r * 1.25, AMBER, 1.25 * u.uOn.value * (0.94 + 0.05 * Math.sin(t() * 11 + k.x) + 0.03 * Math.sin(t() * 27))) }); });
  r.ropes.forEach((o) => { const u: U = { uCut: { value: 0 }, uLen: { value: o.box.h + 0.2 } }; line([[o.box.x + 0.5, o.box.y + o.box.h + 0.1], [o.box.x + 0.5, o.box.y - 0.1]], 0.12, `void draw(vec2 q){ if (uCut > .5 && q.x > .55+.1*sin(q.y*9.)) return; float y = q.y*.12; put(abs(y)-.055, ${col('#c9a56a')}, .05); tint(step(.62,fract(q.x*3.4+q.y*.55))*step(abs(y),.055), ${col('#8a6236')}); }`, LAYER.machine, u); out.push({ up: () => { u.uCut.value = o.cut ? 1 : 0; } }); });
  // Doors that only open when a group of creatures is gone wear a face.
  const held = new Set(r.foes.map((f) => f.sig).filter(Boolean));
  if (held.size) {
    const seal = r.doors.filter((d) => d.when?.some((all) => all.some((s) => held.has(Math.abs(s)))));
    if (seal.length) {
      const tex = paintSeal(Math.min(80, px)); own.push(tex);
      for (const d of seal) { const u: U = { uPic: { value: tex }, uA1: { value: 1 } }, b = d.box, m = quad(2.4, 2.4, `void draw(vec2 q){ vec4 c = texture2D(uPic, q/2.4+.5); C = vec4(c.a > 0. ? c.rgb/c.a : vec3(0.), c.a*uA1); }`, u, b.x + b.w / 2, b.y + b.h / 2, LAYER.machine); out.push({ up: (dt) => { u.uA1.value = d.open > 0.02 ? Math.max(0, u.uA1.value - dt * 5) : 1; m.scale.setScalar(1 + (1 - u.uA1.value) * 0.5); m.position.x = b.x + b.w / 2 + Math.sin(t() * 1.3) * 0.03; m.visible = u.uA1.value > 0.01; }, light: (q) => q.add(b.x + b.w / 2, b.y + b.h / 2, 3, CRIMSON, 0.4 * u.uA1.value) }); }
    }
  }
  if (ci >= 0 && (r.foes.length || r.targets.length || r.torches.length || r.thickets.length || r.ropes.length || w.rooms.length)) {
    // Arrows and the like: a handful of pictures that are used again and again.
    const pool: { m: THREE.Mesh; u: U }[] = [], stand: { m: THREE.Mesh; u: U }[] = [];
    const get = (l: typeof pool, i: number, make: () => { m: THREE.Mesh; u: U }) => l[i] ?? (l[i] = make());
    out.push({ up: () => {
      r.shots.forEach((s: Shot, i) => { const { m, u } = get(pool, i, () => { const u: U = { uKind: { value: 0 }, uAng: { value: 0 }, uFire: { value: 0 }, uFull: { value: 0 } }; return { u, m: quad(3, 3, SHOT, u, 0, 0, LAYER.creature + 3) }; }); m.visible = true; m.position.set(s.x, s.y, 0); u.uKind.value = s.kind; u.uAng.value = -Math.atan2(s.vy, s.vx); u.uFire.value = s.kind === 2 ? (s.foe < 0 ? 1 : 0) : s.fire ? 1 : 0; u.uFull.value = s.full && s.kind === 0 ? 1 : 0; });
      for (let i = r.shots.length; i < pool.length; i++) if (pool[i]) pool[i].m.visible = false;
      r.perches.forEach((k, i) => { const { m, u } = get(stand, i, () => { const u: U = { uDir: { value: 1 }, uGrow: { value: 0 }, uAge: { value: 1 } }; return { u, m: quad(3, 1.6, PERCH, u, 0, 0, LAYER.plantBack) }; }); m.visible = true; m.position.set(k.x, k.y - 0.03, 0); u.uDir.value = k.dir; u.uAge.value = k.left / PERCH_TIME; u.uGrow.value = Math.min(1, (PERCH_TIME - k.left) / 12); });
      for (let i = r.perches.length; i < stand.length; i++) if (stand[i]) stand[i].m.visible = false;
    }, light: (m) => { for (const s of r.shots) if (s.fire || s.kind === 1) m.add(s.x, s.y, 4.4, AMBER, 1); else if (s.kind === 2) m.add(s.x, s.y, 2.4, s.foe < 0 ? AMBER : CRIMSON, 0.7); } });
  }
  return out;
}

/** The light that both set free together. */
export function burstMaterial(sh: Shared, u: U) {
  return propMaterial(sh, `void draw(vec2 q){ float r = length(q), a = atan(q.y,q.x), R = ${BURST_R.toFixed(1)}*uGrow; if (r > R+.4) return; float n = texture2D(uNoise, vec2(a*.95493,r*.05-uTime*.05)).r, n2 = texture2D(uNoise, vec2(a*2.8648,r*.12)).g;
  float e = abs(r-R+(n-.5)*.5)-.1*uA1; tint(0.,vec3(0.)); put(e, ${col('#ffd36a')}, .05); put(abs(r-R*.93+(n2-.5)*.6)-.045*uA1, ${col('#a9cf62')}, .03);
  float s = abs(fract(a*1.9099+.12*sin(r*1.3+uTime*.7))-.5)*r*.52; float w = .09*(1.-r/R)*uA1; put(max(s-w, r-R*.92), mix(${col('#7ea94a')},${col('#ffd36a')},fract(floor(a*1.9099)*.5)), .04);
  C.a *= smoothstep(0.,.25,uA1)*.92; glow((1.-smoothstep(0.,R,r))*.20*uA1, ${col('#ffcf7a')}); }`, u);
}
