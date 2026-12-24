/** Everything of a level that never changes: far scenery, back wall, ground, plants, thorns, air. */
import * as THREE from 'three';
import type { QualityPreset } from '../../../platform/render/quality';
import { T } from '../sim/defs';
import type { Level } from '../sim/level';
import { firm } from '../sim/world';
import { BIOMES, paintFront, paintLayers, paintProps, type Biome, type BiomeId } from './biomes';
import { rng } from './ink';
import { COMMON, LAYER, SHAPES, col, plane, propMaterial, type Shared } from './gfx';

const C_CORK_A = col('#d9ac72'), C_CORK_B = col('#c08a55');

const PER = 8; // dots of the distance map per tile

/** Signed distance to the nearest wall (minus = inside), up to 2 tiles. */
function distanceMap(l: Level): THREE.DataTexture {
  const W = l.w * PER, H = l.h * PER, out = new Uint16Array(W * H), half = THREE.DataUtils.toHalfFloat;
  const solid = (x: number, y: number) => { if (x < 0 || y < 0 || x >= l.w || y >= l.h) return true; const t = l.tiles[y * l.w + x]; return firm(t); };
  const far = [half(2), half(-2)];
  for (let ty = 0; ty < l.h; ty++) for (let tx = 0; tx < l.w; tx++) {
    const me = solid(tx, ty), other: [number, number][] = [];
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) if (solid(tx + x, ty + y) !== me) other.push([tx + x, ty + y]);
    for (let j = 0; j < PER; j++) for (let i = 0; i < PER; i++) {
      let v = far[me ? 1 : 0];
      if (other.length) {
        const px = tx + (i + 0.5) / PER, py = ty + (j + 0.5) / PER;
        let d2 = 4;
        for (const [x, y] of other) { const dx = Math.max(x - px, 0, px - x - 1), dy = Math.max(y - py, 0, py - y - 1), d = dx * dx + dy * dy; if (d < d2) d2 = d; }
        v = half(Math.sqrt(d2) * (me ? -1 : 1));
      }
      out[(ty * PER + j) * W + tx * PER + i] = v;
    }
  }
  const t = new THREE.DataTexture(out, W, H, THREE.RedFormat, THREE.HalfFloatType);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const FULL_VERT = 'varying vec2 uv0; void main(){ uv0 = position.xy*.5+.5; gl_Position = vec4(position.xy, .999, 1.); }';
const TAIL = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
const BIOME_N: Record<BiomeId, number> = { glasshouse: 0, waterworks: 1, stormcrown: 2, hush: 3 };

/** Brush and pen for whole surfaces. */
const PAINT = /* glsl */ `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5); }
/** Scratches of the pen along x, "dens" of them. */
float hatch(vec2 p, float dens){ float a = texture2D(uNoise, p*vec2(.05,.83)).g, b = texture2D(uNoise, p*vec2(.021,.31)+.37).r; return smoothstep(1.-dens, 1.-dens+.035, a*.62+b*.38); }
float blot(vec2 p, float dens){ return smoothstep(1.-dens, 1.-dens+.03, texture2D(uNoise, p*.83).b); }
`;

const WALL_FRAG = /* glsl */ `
uniform sampler2D uSdf; uniform vec2 uLevel; uniform vec3 uRockA, uRockB, uMetalA, uMetalB, uTrim, uGlow, uWallA, uWallB; varying vec2 vP;
${PAINT}
void main(){
  vec2 p = vP; float sd = texture2D(uSdf, p/uLevel).r, aa = fwidth(p.x);
  float n1 = texture2D(uNoise, p*.021).r, n2 = texture2D(uNoise, p*.09).g, n3 = texture2D(uNoise, p*.31).b;
  vec3 c = uWallA; float a = 0.; vec3 em = vec3(0.); vec3 line = mix(uInk, uWallB, .3);
#if BIOME == 0
  // greenhouse: iron ribs, most of the glass is gone
  vec2 cell = vec2(5.5, 6.5), g = p/cell, id = floor(g), f = (fract(g)-.5)*cell; float w = (n3-.5)*.06;
  float bar = min(cell.x*.5-abs(f.x), cell.y*.5-abs(f.y))+w, on = step(.3, hash(id*1.7+2.));
  float pane = step(.62, hash(id+3.)); float shine = step(.5,fract((f.x+f.y*.8)*.21+hash(id)))*step(abs(f.x),1.9)*step(abs(f.y),2.3);
  c = mix(mix(uWallA, vec3(1.,1.,.92), .35), vec3(1.), shine*.35); a = pane*.32;
  float iron = 1.-smoothstep(-aa,aa,bar-.13), ink = 1.-smoothstep(-aa,aa,bar-.19);
  vec3 ic = mix(uMetalB, uWallB, .45); ic = mix(ic, mix(uMetalA,uWallA,.35), step(.06,bar)); c = mix(c, mix(line, ic, iron), ink); a = max(a, ink);
#elif BIOME == 1
  // pump halls: plaster with bricks showing, tall open windows
  vec2 wc = vec2(12.,14.), w = (fract(p/wc)-.5)*wc; float arch = max(abs(w.x)-2.4, w.y > 1.6 ? length(vec2(w.x,w.y-1.6))-2.4 : -w.y-3.6)+(n3-.5)*.08;
  c = mix(uWallB, uWallA, step(.47,n1+.14*(n3-.5))); c = mix(c, c*.93, hatch(p.yx*vec2(1.,.6),.42));
  vec2 br = vec2(1.15,.52), q = p/br; q.x += .5*mod(floor(q.y),2.); vec2 f = fract(q); float gr = min(min(f.x,1.-f.x)*br.x, min(f.y,1.-f.y)*br.y); float show = step(.56, n2*.55+n1*.45);
  c = mix(c, mix(uWallB, uInk, .14+.14*step(.5,hash(floor(q)))), show); c = mix(c, line, show*(1.-smoothstep(.025,.05,gr))*.8);
  a = 1.; float fr = abs(arch-.18)-.2; c = mix(c, mix(uWallA,vec3(1.),.22), 1.-smoothstep(-aa,aa,fr)); c = mix(c, line, 1.-smoothstep(.03-aa,.03+aa,abs(fr)));
  float open = 1.-smoothstep(-aa,aa,arch), bars = 1.-smoothstep(.05,.05+aa*2.,min(abs(w.x),abs(mod(w.y+.7,2.2)-1.1))); a = mix(a, bars, open); c = mix(c, line, bars*open);
#elif BIOME == 2
  // the crown: a few giant trunks behind the paths
  float x = p.x + sin(p.y*.13)*1.6 + (n1-.5)*2.; float tx = mod(x, 26.)-13., tr = abs(tx)-2.7-.7*sin(p.y*.21+floor(x/26.)*2.)+(n3-.5)*.22;
  a = 1.-smoothstep(-aa,aa,tr-.1); c = tx > .7+.6*sin(p.y*.4) ? uWallB : mix(uWallB,uWallA,.6);
  c = mix(c, line, hatch(vec2(p.y*1.2, tx*1.1+n1),.34)*.75); c = mix(c, line, 1.-smoothstep(-.02-aa,-.02+aa,-tr));
  float hole = length(vec2(tx-.5, mod(p.y,17.)-8.)*vec2(1.,.75))-.75-.2*n2, there = step(.5,hash(vec2(floor(p.y/17.),floor(x/26.))))*a;
  c = mix(c, line, there*(1.-smoothstep(-aa,aa,hole-.1))); c = mix(c, mix(uGlow,uTrim,step(-.35,hole)), there*(1.-smoothstep(-aa,aa,hole)));
#else
  // inside the lamp: old boards, red threads, and drawings of the two peoples
  float bx = p.x/3.1+(n1-.5)*.5, id0 = floor(bx), fx0 = fract(bx); c = mix(uWallB, uWallA, step(.45,hash(vec2(id0,2.)))*.75+.1); a = 1.;
  c = mix(c, uInk, hatch(p.yx*vec2(.8,1.4),.33)*.4); c = mix(c, line, 1.-smoothstep(.012,.03,min(fx0,1.-fx0)));
  vec2 m = vec2(mod(p.x,17.)-8.5, mod(p.y,11.)-5.); float ch = 9.;
  for (int s=-1; s<=1; s+=2) { vec2 q = m-vec2(float(s)*1.5,0.); ch = min(ch, abs(length(q-vec2(0.,1.5))-.36)); ch = min(ch, length(vec2(q.x, max(abs(q.y-.35)-.75,0.)))); vec2 h = q-vec2(0.,.8), hd = vec2(-float(s)*1.1,.55); ch = min(ch, length(h-hd*clamp(dot(h,hd)/dot(hd,hd),0.,1.))); for (int k=-1;k<=1;k+=2){ vec2 l=q-vec2(0.,-.4), ld=vec2(float(k)*.4,-.8); ch=min(ch,length(l-ld*clamp(dot(l,ld)/dot(ld,ld),0.,1.))); } }
  ch = min(ch, abs(length(m-vec2(0.,1.75))-.42)); c = mix(c, mix(uTrim,uWallA,.35), (1.-smoothstep(.05,.08,ch+(n3-.5)*.05))*step(.35,hash(floor(p/vec2(17.,11.)))));
  for (int k=0;k<2;k++) { float w = k==0 ? 4.3 : 7.7, id = floor(p.x/w), fx = p.x-(id+.5)*w - .55*sin(p.y*.21+id*2.1) - .16*sin(p.y*.9+id*5.3+uTime*.4), on = step(.45,hash(vec2(id,float(k)))); float kn = length(vec2(fx, mod(p.y+hash(vec2(id,4.))*9.,9.)-4.5)*vec2(1.,.7)); float th = max(1.-smoothstep(.035,.035+aa,abs(fx)), 1.-smoothstep(.11,.11+aa,kn)); c = mix(c, vec3(.42,.045,.075), th*on); }
#endif
  // Close to the rock the wall is rock as well: one flat darker shape with its own line.
  float e = sd + (n1-.5)*1.5 + (n3-.5)*.5 - .75, back = 1.-smoothstep(-aa,aa,e), bl = 1.-smoothstep(.035,.035+aa*2.,abs(e));
  vec3 rock = mix(uWallB, uInk, .34); rock = mix(rock, mix(rock,uInk,.35), step(.5,n2*.6+n3*.4)); rock = mix(rock, uInk, blot(p*.7,.2)*.4);
  c = mix(c, rock, back); a = max(a, back); em *= 1.-back; c = mix(c, uInk, bl*.8); a = max(a, bl*.8);
  gl_FragColor = vec4((lit(c, p, vec3(0.)) + em)*a, a);${TAIL}}`;

const GROUND_FRAG = /* glsl */ `
uniform sampler2D uSdf, uTiles; uniform vec2 uLevel; uniform vec3 uRockA, uRockB, uTopA, uTopB, uMossA, uMossB, uMetalA, uMetalB, uTrim; varying vec2 vP;
${PAINT}
float sdf(vec2 p){ return texture2D(uSdf, p/uLevel).r; }
void main(){
  vec2 p = vP; float sd = sdf(p);
  if (sd > .3) discard;
  float e = .09; vec2 g = vec2(sdf(p+vec2(e,0.))-sdf(p-vec2(e,0.)), sdf(p+vec2(0.,e))-sdf(p-vec2(0.,e))); g /= length(g)+1e-4;
  float kind = floor(texture2D(uTiles, (p-g*(max(sd,0.)+.12))/uLevel).r*255.+.5), bark = step(8.5, kind), metal = step(1.5, kind)*(1.-bark);
  float n1 = texture2D(uNoise, p*.035).r, n2 = texture2D(uNoise, p*.13).g, n3 = texture2D(uNoise, p*.41).b, n4 = texture2D(uNoise, p*.9).r;
  float up = smoothstep(.45,.9,g.y), aa = fwidth(p.x)*.9;
  float d = sd + (1.-metal)*(1.-bark*.6)*((n2-.5)*.34+(n3-.5)*.07)*mix(1.,.12,up) - .02;
  float a = 1.-smoothstep(-aa, aa, d);
  if (a <= .002) discard;
  float ink = .062+.05*(n2-.3);
  float deep = step(1.05, -sd + (n1-.5)*1.1 + (n3-.5)*.35), dl = 1.-smoothstep(.03,.03+aa*2.,abs(1.05-(-sd+(n1-.5)*1.1+(n3-.5)*.35)));
  vec3 c;
  if (metal > .5) {
    vec2 pl = vec2(2.,1.), id = floor(p/pl), f = fract(p/pl)*pl; float seam = min(min(f.x,pl.x-f.x),min(f.y,pl.y-f.y))+(n4-.5)*.02;
    c = mix(uMetalB, uMetalA, step(.35,hash(id))*.8+.2); c = mix(c, c*vec3(.72,.66,.7), step(f.y+(n3-.5)*.2,.3)); c = mix(c, mix(c,vec3(1.),.25), step(abs(f.x-f.y-.55-hash(id)*.5),.07));
    c = mix(c, uRockB, step(.66,n1*.5+n2*.5)*.55);
    vec2 rv = vec2(min(f.x,pl.x-f.x),min(f.y,pl.y-f.y))-.19; c = mix(c, uInk, 1.-smoothstep(.05,.05+aa,length(rv))); c = mix(c, uInk, 1.-smoothstep(.022,.022+aa*1.5,seam));
    float edge = step(-sd,.2); c = mix(c, mix(uTrim, uTrim*vec3(.68,.6,.6), step(.0,-g.y+.3)), edge); c = mix(c, uInk, 1.-smoothstep(.022,.022+aa*1.5,abs(-sd-.2)));
    c = mix(c, uInk, blot(p,.17)*.8);
  } else if (bark > .5) {
    // Soft bark: pale cork with long grain and eyes. Arrows stay in it.
    vec2 e2 = vec2(fract(p.x)-.5, fract(p.y/3.+hash(vec2(floor(p.x),3.))*.9)-.5)*vec2(1.,3.); float gr = sin((p.x+(n2-.5)*.5+.10*sin(p.y*1.7))*21.+n3*3.), eye = length(e2*vec2(1.25,.8));
    c = mix(${C_CORK_A}, ${C_CORK_B}, step(.35,n2*.6+n3*.4)); c = mix(c, c*vec3(.72,.62,.6), step(.72,gr)); c = mix(c, uInk, step(.965,gr)*step(.4,n1));
    c = mix(c, mix(${C_CORK_A}*.8,uInk,step(.5,fract(eye*7.))*.75), 1.-smoothstep(.30,.32,eye)); c = mix(c, uInk, blot(p,.13)*.6);
  } else {
    // Stones: flat faces, a few cracks between them.
    vec2 q2 = p*vec2(.55,.8)+vec2(n1,n2)*1.1, id2 = floor(q2), f2 = fract(q2); float md = 9., m2 = 9., hh = 0.; vec2 near = vec2(0.);
    for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++){ vec2 k = vec2(float(i),float(j)), h2 = fract(sin(vec2(dot(id2+k,vec2(127.1,311.7)),dot(id2+k,vec2(269.5,183.3))))*43758.5); vec2 r = k+h2*.8+.1-f2; float dd = length(r); if (dd < md) { m2 = md; md = dd; hh = h2.x; near = r; } else m2 = min(m2, dd); }
    c = mix(uRockB, uRockA, step(.42,hh)); c = mix(c, c*vec3(.74,.68,.74), step(.12,near.y+near.x*.35+(n3-.5)*.25)); 
    c = mix(c, uInk, (1.-smoothstep(.02,.05,m2-md))*step(.36,n2)); c = mix(c, uInk, max(hatch(p*vec2(1.2,.7),.3)*.75, blot(p,.145)*.9));
    // The layer one walks on: pale, with strokes of the pen, dripping over the side.
    float drip = .24+.34*texture2D(uNoise,vec2(p.x*.16,p.y*.03)).r+.10*(n4-.5), depth = -d;
    if (g.y > .1) { float in1 = 1.-smoothstep(-aa,aa,depth-drip); vec3 t = mix(uTopA, uTopB, step(drip*.52+(n4-.5)*.08, depth)); t = mix(t, uInk, hatch(p*vec2(.7,1.15)+3.,.37)*.8); c = mix(c, uInk, 1.-smoothstep(.028,.028+aa*1.5,abs(depth-drip))); c = mix(c, t, in1*smoothstep(.1,.35,g.y)); }
  }
  vec3 dc = uDeep*(1.+.22*step(.52,texture2D(uNoise,p*vec2(.09,.02)).g)); deep *= 1.-bark; dl *= 1.-bark; dc = mix(dc, uDeep*1.75, hatch(p.yx*vec2(.7,.9),.26));
  c = mix(c, dc, deep); c = mix(c, uInk*.8, dl);
  c = mix(c, uInk, 1.-smoothstep(ink-aa, ink+aa, -d));
  vec3 o = lit(c, p, vec3(0.)); if (deep > .5) o = mix(dc, o, .5);
  gl_FragColor = vec4(o*a, a);${TAIL}}`;

const BLADE_VERT = /* glsl */ `
attribute vec4 aBase; attribute vec4 aMisc; attribute vec3 aTint; uniform vec4 uHeroes[2]; uniform float uWind;
varying vec2 vUv; varying vec3 vC; varying vec3 vS; varying float vK; varying float vW;
void main(){
  float t = position.y, len = aBase.z, w = aBase.w + .024, k = aMisc.w;
  float stiff = k > 1.5 ? .0 : 1.;
  float gust = sin(uTime*1.7+aMisc.y+aBase.x*.45)*.5 + sin(uTime*.61+aBase.x*.13+aBase.y*.2)*.8 + (uWind > 1.5 ? .9 : 0.);
  float push = gust*.11*uWind;
  for (int i=0;i<2;i++){ vec4 h = uHeroes[i]; vec2 d = aBase.xy - h.xy; float near = exp(-d.x*d.x*2.4)*smoothstep(1.7,.2,abs(d.y-.2)); push += (d.x >= 0. ? 1. : -1.)*near*.75*h.w + h.z*.045*near; }
  float bend = push*stiff*t*t;
  float wid = (k < .5 || k > 1.5) ? 1.-t*.86 : pow(max(sin(3.1416*clamp(t*.96+.02,0.,1.)),0.),.75);
  vec2 q = vec2(position.x*w*wid + (aMisc.z)*len*t*t*.45*stiff, len*t);
  float a = aMisc.x + bend*(aMisc.x > 2. || aMisc.x < -2. ? -1. : 1.)*-.9; float c = cos(a), s = sin(a);
  vec2 p = aBase.xy + vec2(c*q.x - s*q.y, s*q.x + c*q.y);
  vUv = vec2(position.x, t); vC = aTint; vK = k; vW = w*wid; vS = shine(p);
  gl_Position = projectionMatrix*modelViewMatrix*vec4(p, 0., 1.);
}`;
const BLADE_FRAG = /* glsl */ `
varying vec2 vUv; varying vec3 vC; varying vec3 vS; varying float vK; varying float vW;
void main(){
  float x = abs(vUv.x), fw = fwidth(vUv.x), a = 1.-smoothstep(1.-fw*1.6, 1., x), t = vUv.y, side = (1.-x)*vW;
  vec3 c = vC*mix(vec3(.66,.6,.68), vec3(1.), step(vUv.x, .1));
  float ink = 1.-smoothstep(.018, .018+fw*vW, side); ink = max(ink, smoothstep(.93,.95,t)); if (vK > .5 && vK < 1.5) ink = max(ink, 1.-smoothstep(.004,.004+fw*vW,abs(vUv.x)*vW));
  gl_FragColor = vec4(mix(c, uInk, ink)*vS*a, a);${TAIL}}`;

export class Scenery {
  readonly group = new THREE.Group();
  readonly biome: Biome;
  private own: { dispose(): void }[] = [];
  private back: THREE.ShaderMaterial;
  private fore: THREE.ShaderMaterial;
  private air: THREE.ShaderMaterial[] = [];
  /** Lamps that hang around for the mood: x, y, radius. */
  readonly moods: { x: number; y: number; r: number }[] = [];
  flash = 0;
  private flashIn = 6;

  constructor(private shared: Shared, level: Level, id: BiomeId, preset: QualityPreset) {
    const b = (this.biome = BIOMES[id]), n = BIOME_N[id], C = (h: string) => ({ value: new THREE.Color(h) });
    const sdf = distanceMap(level);
    const tiles = new THREE.DataTexture(level.tiles.slice(), level.w, level.h, THREE.RedFormat, THREE.UnsignedByteType);
    tiles.unpackAlignment = 1; tiles.needsUpdate = true;
    this.own.push(sdf, tiles);
    shared.uSdf.value = sdf; shared.uTiles.value = tiles; shared.uLevel.value.set(level.w, level.h);
    shared.uAmb.value.set(b.amb); shared.uLamp.value = b.lamp; shared.uDeep.value.set(b.deep);
    shared.uWind.value = b.wind;
    const pal = { uRockA: C(b.rock[0]), uRockB: C(b.rock[1]), uMossA: C(b.moss[0]), uMossB: C(b.moss[1]), uMetalA: C(b.metal[0]), uMetalB: C(b.metal[1]), uTrim: C(b.trim), uGlow: C(b.glow), uTopA: C(b.top[0]), uTopB: C(b.top[1]), uWallA: C(b.wall[0]), uWallB: C(b.wall[1]) };
    const base = shared as unknown as Record<string, THREE.IUniform>;

    // Far away.
    const layers = paintLayers(id, preset.name === 'low' ? 1024 : 2048);
    this.own.push(...layers);
    const full = new THREE.PlaneGeometry(2, 2);
    this.own.push(full);
    const lay = { uL0: { value: layers[0] }, uL1: { value: layers[1] }, uL2: { value: layers[2] } };
    this.back = new THREE.ShaderMaterial({
      uniforms: { ...base, ...lay, uCam: { value: new THREE.Vector4() }, uFlash: { value: 0 }, uDim: { value: 1 }, uS0: C(b.sky[0]), uS1: C(b.sky[1]), uS2: C(b.sky[2]), uGlow: pal.uGlow },
      vertexShader: FULL_VERT, defines: { BIOME: n },
      fragmentShader: `${COMMON}uniform sampler2D uL0,uL1,uL2; uniform vec4 uCam; uniform float uFlash,uDim; uniform vec3 uS0,uS1,uS2,uGlow; varying vec2 uv0;
/** Strips are drawn with premultiplied colour, one behind the other. */
vec3 over(vec3 c, sampler2D t, vec2 q, float par, float w, float oy, vec3 fog, float f){
  vec2 u = vec2((q.x+uCam.x*par)/w, .5+(q.y+(uCam.y-uCam.w)*par*.6+oy)/(w*.5)); if (u.y > .997) return c;
  vec4 s = texture2D(t, vec2(u.x, max(u.y,.004)));
  // Paint runs down and leaves lighter stripes.
  float st = texture2D(uNoise, vec2(u.x*3.1, u.y*.22)).r; vec3 k = mix(s.rgb, fog*s.a, clamp(f+(st-.5)*.22,0.,1.)); return c*(1.-s.a)+k;
}
void main(){
  vec2 q = (uv0-.5)*vec2(uCam.z,1.)*17.; float y = uv0.y; vec2 s = vec2(q.x+uCam.x*.04, q.y);
  // A wash: three colours that run into each other, stripes where the brush was too wet.
  float n = texture2D(uNoise, s*vec2(.021,.03)).r, m = texture2D(uNoise, s*vec2(.09,.007)+.3).g, f = texture2D(uNoise, s*vec2(.31,.016)).b, k = y+(n-.5)*.5+(m-.5)*.2;
  vec3 c = mix(uS2, uS1, smoothstep(.16,.5,k)); c = mix(c, uS0, smoothstep(.55,.95,k));
  c = mix(c, uS2, .4*smoothstep(.55,.78,m)*smoothstep(.1,.5,y)); c = mix(c, uS0*.86, .35*smoothstep(.56,.72,f)*smoothstep(.2,.9,y)); c *= .97+.06*texture2D(uNoise, s*.27).r;
#if BIOME == 0
  vec2 d = (uv0-vec2(.7-uCam.x*.0004,.77))*vec2(uCam.z,1.); float sun = length(d)+(texture2D(uNoise,d*.9).r-.5)*.016; c = mix(c, vec3(.96,.9,.66), .28*step(sun,.15)); c = mix(c, vec3(1.,.96,.76), .85*(1.-smoothstep(.088,.091,sun)));
#elif BIOME == 2
  float cl = texture2D(uNoise, vec2(s.x*.02+uTime*.006, y*.55)).g+(m-.5)*.1; c = mix(c, mix(uS0,uS1,.25), .8*smoothstep(.56,.575,cl)*smoothstep(.35,.6,y)); c = mix(c, uS0*.72, .7*smoothstep(.62,.635,cl)*smoothstep(.45,.7,y)); c = mix(c, vec3(1.,.97,.9), uFlash*(.25+.6*step(.5,cl)));
#endif
  float sp = texture2D(uNoise, s*.37).b*texture2D(uNoise, s*.11+.5).g; c = mix(c, uS0*.45, smoothstep(.66,.69,sp)*.6);
  c = over(c, uL0, q, .1, 46., 1.5, uS1, .3);
  c = over(c, uL1, q*1.05, .22, 40., 1., uS1, .14);
  c = over(c, uL2, q*1.1, .4, 34., .5, uS1, .0);
  gl_FragColor = vec4(c*uDim, 1.);${TAIL}}`,
      depthTest: false, depthWrite: false,
    });
    this.add(new THREE.Mesh(full, this.back), LAYER.sky);
    // Dark leaves right in front of the lens, at the edges of the picture.
    const front = paintFront(id, preset.name === 'low' ? 1024 : 2048); this.own.push(front);
    this.fore = new THREE.ShaderMaterial({
      uniforms: { ...base, uFront: { value: front }, uCam: this.back.uniforms.uCam }, vertexShader: FULL_VERT,
      fragmentShader: `${COMMON}uniform sampler2D uFront; uniform vec4 uCam; varying vec2 uv0;
void main(){ float x = (uv0.x-.5)*uCam.z*.62, up = clamp((uCam.y-uCam.w)*.012,-.09,.09), wind = sin(uTime*.7+x*9.)*.004;
  vec2 a = vec2(x+uCam.x*.05, (uv0.y+.1+up)*2.3), b = vec2(.37-x-uCam.x*.05, (1.13-uv0.y+up)*2.3); a.x += wind*a.y; b.x += wind*b.y;
  vec4 c = a.y < .99 ? texture2D(uFront, a) : vec4(0.); if (b.y < .99) { vec4 d = texture2D(uFront, b); c = c*(1.-d.a)+d; }
  gl_FragColor = c;${TAIL}}`,
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.add(new THREE.Mesh(full, this.fore), LAYER.fore);

    const sheet = (frag: string, order: number, z: number) => {
      const m = new THREE.ShaderMaterial({ uniforms: { ...base, ...pal }, defines: { BIOME: n }, vertexShader: 'varying vec2 vP; void main(){ vec4 w = modelMatrix*vec4(position,1.); vP = w.xy; gl_Position = projectionMatrix*viewMatrix*w; }', fragmentShader: COMMON + frag, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
      const mesh = new THREE.Mesh(plane(level.w, level.h), m);
      mesh.position.set(level.w / 2, level.h / 2, z);
      this.add(mesh, order);
      this.own.push(m);
    };
    sheet(WALL_FRAG, LAYER.wall, -2.2);
    this.things(level, id, preset);
    sheet(GROUND_FRAG, LAYER.terrain, 0);
    this.plants(level, id, preset);
    this.branches(level);
    if (id === 'waterworks') this.lamps(level, shared);
    this.particles(preset, b);
  }

  private add(m: THREE.Object3D, order: number) { m.renderOrder = order; m.frustumCulled = false; this.group.add(m); }

  /** Old gas lamps between the windows of the pump halls. Only there: elsewhere light means something. */
  private lamps(l: Level, shared: Shared) {
    const m = propMaterial(shared, `void draw(vec2 q){ vec3 br = vec3(.55,.33,.12); put(rbox(q-vec2(0.,-.42),vec2(.07,.3),.03), br*.7, .04); put(rbox(q-vec2(0.,-.12),vec2(.17,.05),.02), br, .04); float g = ell(q-vec2(0.,.12),vec2(.17,.23)); put(g, vec3(1.,.62,.3), .1); float f = .9+.06*sin(uTime*7.+vP.x)+.05*sin(uTime*19.+vP.x*2.); tint(step(g,-.07), vec3(1.,.86,.5)*f); glow(halo(length(q-vec2(0.,.12)),1.9)*.2*f, vec3(1.,.5,.2)); put(cone(q,vec2(0.,.36),vec2(0.,.46),.15,.03), br, .04); }`);
    this.own.push(m);
    const open = (x: number, y: number) => { for (let j = -2; j <= 2; j++) for (let i = -1; i <= 1; i++) { const t = l.tiles[(Math.floor(y) + j) * l.w + Math.floor(x) + i]; if (firm(t)) return false; } return true; };
    for (const c of l.chambers) for (let gx = Math.floor(c.box.x / 10) * 10; gx < c.box.x + c.box.w; gx += 10) for (let y = c.box.y + c.box.h - 3; y > c.box.y + 3; y--) {
      const x = gx + 0.01;
      if (x < c.box.x + 1 || !open(x, y) || c.waters.some((w) => x > w.x && x < w.x + w.w && y < w.y + w.h + 1)) continue;
      const q = new THREE.Mesh(plane(3.9, 3.9), m); q.position.set(x, y, 0); this.add(q, LAYER.decoBack);
      this.moods.push({ x, y: y + 0.1, r: 8 });
      y -= 9;
    }
  }

  /** Ruins, statues, pots, hanging lamps: behind everything one can touch, and paler than it. */
  private things(l: Level, id: BiomeId, preset: QualityPreset) {
    const sheet = paintProps(id, preset.name === 'low' ? 32 : 64), r = rng(l.w * 31 + l.h), pos: number[] = [], uv: number[] = [], idx: number[] = [], back: number[] = [];
    const at = (x: number, y: number) => (x < 0 || y < 0 || x >= l.w || y >= l.h ? T.ROCK : l.tiles[y * l.w + x]), hard = (x: number, y: number) => { const t = at(x, y); return firm(t); };
    const put = (k: number, x: number, y: number, s: number, flip: boolean) => {
      const q = sheet.at[k], w = (q.ox * s) / 2, h = q.oy * s, y0 = q.hang ? y - h + 0.2 : y - 0.24 * s, n = pos.length / 3, z = q.small ? 0 : -0.9;
      pos.push(x - w, y0, z, x + w, y0, z, x + w, y0 + h, z, x - w, y0 + h, z); const u0 = flip ? q.x + q.w : q.x, u1 = flip ? q.x : q.x + q.w; uv.push(u0, q.y, u1, q.y, u1, q.y + q.h, u0, q.y + q.h); back.push(...Array(4).fill(q.small ? 0 : 1)); idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
    };
    const big = sheet.at.map((q, i) => ({ q, i })).filter((e) => !e.q.small && !e.q.hang), small = sheet.at.map((q, i) => ({ q, i })).filter((e) => e.q.small), hang = sheet.at.map((q, i) => ({ q, i })).filter((e) => e.q.hang);
    const pick = <X,>(a: X[]) => a[Math.floor(r() * a.length)];
    for (const c of l.chambers) {
      const b = c.box; let last = -9, lastS = -9, lastH = -9, was = -1;
      const taken = (x: number, y: number) => c.placed.some((p) => p.def.t !== 'point' && p.def.t !== 'tide' && p.def.t !== 'water' && x > p.box.x - 1.2 && x < p.box.x + p.box.w + 1.2 && y > p.box.y - 1.5 && y < p.box.y + p.box.h + 0.6), wet = (x: number, y: number) => c.waters.some((w) => x > w.x && x < w.x + w.w && y < w.y + w.h && y > w.y - 1);
      for (let x = b.x + 2; x < b.x + b.w - 2; x++) for (let y = b.y; y < b.y + b.h; y++) {
        if (hard(x, y)) continue;
        if (hard(x, y - 1) && !wet(x, y)) {
          let free = 0; while (free < 7 && !hard(x, y + free) && !hard(x - 1, y + free) && !hard(x + 1, y + free)) free++;
          const flat = hard(x - 1, y - 1) && hard(x + 1, y - 1);
          if (flat && free >= 4 && x - last > 6 && r() < 0.35 && !taken(x + 0.5, y)) { const e = pick(big.filter((q) => q.q.oy < free + 1.4 && q.i % (sheet.at.length / 2) !== was)); if (e) { put(e.i, x + 0.5, y, 0.92 + r() * 0.16, r() < 0.5); last = x; was = e.i % (sheet.at.length / 2); continue; } }
          if (flat && x - lastS > 3 && r() < 0.16 && !taken(x + 0.5, y)) { put(pick(small).i, x + 0.5, y, 0.75 + r() * 0.4, r() < 0.5); lastS = x; }
        }
        if (hard(x, y + 1) && x - lastH > 5 && r() < 0.18) { let free = 0; while (free < 6 && !hard(x, y - free)) free++; if (free > 4 && !taken(x + 0.5, y - 1)) { put(pick(hang).i, x + 0.5, y + 1.1, 0.8 + r() * 0.3, r() < 0.5); lastH = x; } }
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aBack', new THREE.Float32BufferAttribute(back, 1)); g.setIndex(idx);
    const m = new THREE.ShaderMaterial({ uniforms: { ...(this.shared as unknown as Record<string, THREE.IUniform>), uPic: { value: sheet.tex } }, vertexShader: 'varying vec2 vU; varying vec2 vP; void main(){ vU = uv; vec4 w = modelMatrix*vec4(position,1.); vP = w.xy; gl_Position = projectionMatrix*viewMatrix*w; }', fragmentShader: `${COMMON}uniform sampler2D uPic; varying vec2 vU; varying vec2 vP; void main(){ vec4 c = texture2D(uPic, vU); if (c.a < .004) discard; gl_FragColor = vec4(c.rgb*shine(vP), c.a);${TAIL}}`, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    this.own.push(sheet.tex, g, m);
    this.add(new THREE.Mesh(g, m), LAYER.wall + 1);
  }

  private plants(l: Level, id: BiomeId, preset: QualityPreset) {
    const base: number[] = [], misc: number[] = [], tint: number[] = [], b = this.biome;
    const mossA = new THREE.Color(b.moss[0]), mossB = new THREE.Color(b.moss[1]), thornA = new THREE.Color(id === 'hush' ? '#d23a55' : '#c43a5c'), c = new THREE.Color();
    let s = 99;
    const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    const at = (x: number, y: number) => (x < 0 || y < 0 || x >= l.w || y >= l.h ? T.ROCK : l.tiles[y * l.w + x]);
    const hard = firm;
    const busy = new Set<number>();
    for (const ch of l.chambers) for (const p of ch.placed) if (p.def.t !== 'point' && p.box.w * p.box.h < 80) for (let y = p.box.y; y < p.box.y + p.box.h; y++) for (let x = p.box.x; x < p.box.x + p.box.w; x++) busy.add(y * l.w + x);
    const blade = (x: number, y: number, len: number, w: number, angle: number, curl: number, kind: number, col: THREE.Color) => { base.push(x, y, len, w); misc.push(angle, r() * 6.3, curl, kind); tint.push(col.r, col.g, col.b); };
    const dens = preset.sceneryDensity, lush = { glasshouse: 1, waterworks: 0.45, stormcrown: 0.8, hush: 0.35 }[id];
    const inRoom = (x: number, y: number) => l.chambers.some((k) => x >= k.box.x - 1 && x <= k.box.x + k.box.w && y >= k.box.y - 1 && y <= k.box.y + k.box.h);
    for (let y = 1; y < l.h - 1; y++) for (let x = 1; x < l.w - 1; x++) {
      const t = at(x, y);
      if (t >= T.THORN_UP && t <= T.THORN_LEFT) {
        const a = t === T.THORN_UP ? 0 : t === T.THORN_DOWN ? Math.PI : t === T.THORN_RIGHT ? -Math.PI / 2 : Math.PI / 2, dx = -Math.sin(a), dy = Math.cos(a);
        for (let i = 0; i < 6; i++) { const k = (i + 0.5) / 6 - 0.5 + (r() - 0.5) * 0.1; c.copy(thornA).multiplyScalar(0.8 + r() * 0.3); blade(x + 0.5 - dx * 0.55 + dy * k, y + 0.5 - dy * 0.55 - dx * k * (dy ? 0 : 1) + (dy ? 0 : 0), 0.42 + r() * 0.3, 0.085, a + (r() - 0.5) * 0.7, 0, 2, c); }
        continue;
      }
      if (t === T.IVY) { for (let i = 0; i < 5 * dens; i++) { c.copy(mossA).lerp(mossB, r()); blade(x + r(), y + r(), 0.35 + r() * 0.25, 0.13, (r() - 0.5) * 5, 0.2, 1, c); } continue; }
      if (hard(t) || !inRoom(x, y)) continue;
      const under = at(x, y - 1), over = at(x, y + 1), taken = busy.has(y * l.w + x);
      if ((under === T.ROCK || (under === T.BRANCH && r() < 0.6)) && !taken) {
        const patch = Math.sin(x * 0.7) * 0.5 + Math.sin(x * 0.23 + 2) * 0.6 + 0.6;
        const n = r() < 0.62 ? Math.round((1.5 + patch * 3) * dens * lush * (under === T.BRANCH ? 0.5 : 1)) : 0, tuft = x + 0.15 + r() * 0.7;
        for (let i = 0; i < n; i++) {
          c.copy(mossA).lerp(mossB, r() * r()); 
          const tall = r() < 0.12 ? 1.9 : 1;
          const o = (i / Math.max(1, n - 1) - 0.5) * 0.5; blade(tuft + o, y - 0.05, (0.26 + r() * 0.26) * tall, 0.04 + r() * 0.025, -o * 1.5 + (r() - 0.5) * 0.3, (r() - 0.5) * 1.2, 0, c);
        }
        if (r() < 0.1 * lush * dens) { // fern
          const fx = x + 0.2 + r() * 0.6, h = 0.6 + r() * 0.6;
          for (let i = 0; i < 7; i++) { c.copy(mossA).lerp(mossB, 0.2 + r() * 0.5); blade(fx, y - 0.05, h * (0.75 + r() * 0.35), 0.1, (i / 6 - 0.5) * 2.5, (i / 6 - 0.5) * -0.6, 1, c); }
        }
      }
      if (over === T.ROCK && !taken && r() < 0.5 * dens * (0.4 + lush)) { // hanging things
        const n = 1 + Math.floor(r() * 3);
        for (let i = 0; i < n; i++) {
          const long = r() < 0.2 ? 2.2 : 0.8; c.copy(mossA).lerp(mossB, r() * 0.35);
          const hx = x + r(), len = (0.3 + r() * 0.6) * long;
          blade(hx, y + 1.06, len, 0.035, Math.PI + (r() - 0.5) * 0.25, (r() - 0.5) * 0.5, 0, c);
          if (r() < 0.6) for (let k = 1; k < 4 * long; k++) blade(hx, y + 1 - (len * k) / (4 * long), 0.17 + r() * 0.1, 0.055, Math.PI + (k % 2 ? 1 : -1) * (0.9 + r() * 0.4), 0, 1, c);
        }
      }
      for (const d of [-1, 1]) if (at(x + d, y) === T.ROCK && r() < 0.25 * lush * dens) { c.copy(mossA).lerp(mossB, r() * 0.5); for (let i = 0; i < 3; i++) blade(x + (d > 0 ? 1.04 : -0.04), y + r(), 0.22 + r() * 0.2, 0.06, d * (0.6 + r() * 0.9), 0.3, 1, c); }
    }
    const g = new THREE.InstancedBufferGeometry(), pos: number[] = [], idx: number[] = [], S = 5;
    for (let i = 0; i <= S; i++) pos.push(-1, i / S, 0, 1, i / S, 0);
    for (let i = 0; i < S; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    g.setAttribute('aBase', new THREE.InstancedBufferAttribute(new Float32Array(base), 4));
    g.setAttribute('aMisc', new THREE.InstancedBufferAttribute(new Float32Array(misc), 4));
    g.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(tint), 3));
    g.instanceCount = base.length / 4;
    const m = new THREE.ShaderMaterial({ uniforms: this.shared as unknown as Record<string, THREE.IUniform>, vertexShader: COMMON + BLADE_VERT, fragmentShader: COMMON + BLADE_FRAG, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    this.add(new THREE.Mesh(g, m), LAYER.grass);
    this.own.push(g, m);
  }

  /** One-way branches: runs of "-" become one gnarled bough. */
  private branches(l: Level) {
    const mats = new Map<number, THREE.ShaderMaterial>();
    for (let y = 0; y < l.h; y++) for (let x = 0; x < l.w; x++) {
      if (l.tiles[y * l.w + x] !== T.BRANCH) continue;
      let n = 1;
      while (x + n < l.w && l.tiles[y * l.w + x + n] === T.BRANCH) n++;
      let m = mats.get(n);
      if (!m) {
        m = propMaterial(this.shared, `void draw(vec2 q){ float L = ${(n / 2).toFixed(1)}; float w = texture2D(uNoise, vP*.09).r-.5, w2 = texture2D(uNoise, vP*.33).g;
  float d = rbox(q-vec2(0.,.2+w*.05), vec2(L+.12, .25+w*.16-.06*abs(q.x)/L), .14);
  put(d, uBark, .12); tint((1.-smoothstep(.1,.12,q.y+w*.1))*step(d,-.03), uBark*vec3(.68,.6,.66)); tint(step(.66,texture2D(uNoise, vec2(vP.x*.07,vP.y*.8)).g)*step(d,-.03)*.8, uInk);
  tint(step(.33,q.y+w2*.12)*step(d,-.03), uMoss); tint(step(abs(q.y+w2*.12-.33),.025)*step(d,-.02), uInk); }`, { uBark: { value: new THREE.Color(this.biome.rock[0]) }, uMoss: { value: new THREE.Color(this.biome.moss[1]) } });
        mats.set(n, m); this.own.push(m);
      }
      const q = new THREE.Mesh(plane(n + 0.6, 1.4), m);
      q.position.set(x + n / 2, y + 0.5, 0);
      this.add(q, LAYER.machineBack);
      x += n;
    }
  }

  private particles(preset: QualityPreset, b: Biome) {
    const make = (n: number, frag: string, vert: string, uniforms: Record<string, THREE.IUniform>, order: number) => {
      const g = new THREE.InstancedBufferGeometry(), seeds = new Float32Array(n * 4);
      for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
      g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
      g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4)); g.instanceCount = n;
      const m = new THREE.ShaderMaterial({ uniforms: { ...(this.shared as unknown as Record<string, THREE.IUniform>), ...uniforms }, vertexShader: COMMON + vert, fragmentShader: COMMON + frag, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
      this.air.push(m); this.own.push(g, m);
      this.add(new THREE.Mesh(g, m), order);
    };
    const amount = Math.round(60 + 110 * preset.sceneryDensity);
    make(amount, `uniform vec3 uCol; varying vec2 vUv; varying float vA; varying vec3 vL;
void main(){ float a = (1.-smoothstep(.7,.95,length(vUv)))*clamp(vA*.8,0.,.75); gl_FragColor = vec4(uCol*min(vec3(1.1),uAmb+vL)*a, a);${TAIL}}`,
      `attribute vec4 aSeed; uniform vec3 uMove; varying vec2 vUv; varying float vA; varying vec3 vL;
void main(){ vec2 v = uMove.xy*(.5+aSeed.z); vec2 p = aSeed.xy*uView.zw + v*uTime + vec2(sin(uTime*.7+aSeed.w*40.),cos(uTime*.53+aSeed.z*40.))*.45;
  p = uView.xy + mod(p-uView.xy, uView.zw); vUv = position.xy; vA = .4+.6*sin(uTime*(1.+aSeed.z*2.)+aSeed.w*30.); vL = lightAt(p);
  gl_Position = projectionMatrix*viewMatrix*vec4(p + position.xy*uMove.z*(.5+aSeed.w*1.1), 0., 1.); }`,
      { uCol: { value: new THREE.Color(b.motes.color) }, uMove: { value: new THREE.Vector3(b.motes.speed[0], b.motes.speed[1], b.motes.size) } }, LAYER.front);
    if (b.rain) make(Math.round(420 * b.rain * (0.4 + preset.sceneryDensity)), `varying vec2 vUv; varying float vA; varying vec3 vL;
void main(){ float a = (1.-abs(vUv.x))*(.5+.5*vUv.y)*vA; a *= .5; gl_FragColor = vec4(mix(uInk,vec3(.9,.86,.95),.55)*a, a);${TAIL}}`,
      `attribute vec4 aSeed; uniform sampler2D uSdf; uniform vec2 uLevel; varying vec2 vUv; varying float vA; varying vec3 vL;
void main(){ vec2 dir = normalize(vec2(.33,-1.)); vec2 p = aSeed.xy*uView.zw + dir*(17.+9.*aSeed.z)*uTime; p = uView.xy + mod(p-uView.xy, uView.zw);
  vUv = position.xy; vA = smoothstep(.0,.25,texture2D(uSdf,p/uLevel).r)*(.4+.6*aSeed.w); vL = lightAt(p);
  gl_Position = projectionMatrix*viewMatrix*vec4(p + dir*position.y*.42*-1. + vec2(dir.y,-dir.x)*position.x*.018, 0., 1.); }`, {}, LAYER.creature - 2);
  }

  update(dt: number, camX: number, camY: number, aspect: number, midY: number, dark: number) {
    (this.back.uniforms.uCam.value as THREE.Vector4).set(camX, camY, aspect, midY);
    if (this.biome.rain) {
      this.flashIn -= dt;
      if (this.flashIn < 0) { this.flash = 1; this.flashIn = 5 + Math.random() * 9; }
    }
    this.flash = Math.max(0, this.flash - dt * (this.flash > 0.6 ? 6 : 1.6));
    this.back.uniforms.uFlash.value = this.flash > 0.6 ? this.flash : this.flash * (0.6 + 0.4 * Math.sin(this.flash * 40));
    this.back.uniforms.uDim.value = 1 - dark * 0.72;
    const b = this.biome;
    this.shared.uAmb.value.set(b.amb).multiplyScalar((1 - dark * 0.74) * (1 + this.flash * 0.25)); this.shared.uLamp.value = b.lamp + dark * 0.75;
  }

  dispose() { for (const o of this.own) o.dispose(); this.back.dispose(); this.fore.dispose(); this.group.removeFromParent(); }
}
export { SHAPES };
