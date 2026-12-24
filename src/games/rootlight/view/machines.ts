/** Pictures of everything that moves or can be used: plants, coils, doors, lifts, beetles, the Warden… */
import * as THREE from 'three';
import type { Room } from '../sim/room';
import { FIST, type World } from '../sim/world';
import type { Biome } from './biomes';
import { combatItems, type Item } from './foes';
import { LAYER, Ribbon, col, plane, propMaterial, ribbonMaterial, type Shared } from './gfx';
import type { LightMap } from './light';

type U = Record<string, { value: any }>;
const GOLD = new THREE.Color('#ffb54a'), GREEN = new THREE.Color('#7ee86a'), VIOLET = new THREE.Color('#b27aff'), RED = new THREE.Color('#ff3b5c'), TEAL = new THREE.Color('#58e0d0'), WHITE = new THREE.Color('#fff0d0');

const BUD = `void draw(vec2 q){ q.y += .5; float o = uOn, sw = sin(uTime*2.+vP.x)*.03;
  vec3 g0 = mix(${col('#3c7a34')}, ${col('#6a6f7a')}, uSun*(1.-uLit)), g1 = mix(${col('#a8e85c')}, ${col('#ffd86a')}, uSun*uLit); g1 = mix(g1, ${col('#8b8f9a')}, uSun*(1.-uLit));
  for (int i=-1;i<=1;i+=2){ vec2 p = rot(float(i)*(1.05+.1*sw))*(q-vec2(0.,.05)); float w = .1*sin(3.14*clamp(p.y/.42,0.,1.)); put(max(abs(p.x)-w,max(-p.y,p.y-.42))*.8, g0*(.6+.5*float(i>0)), .05); }
  put(cone(q, vec2(0.), vec2(sw,.28), .05,.04), g0*.8, .04);
  vec2 b = q-vec2(sw,.42); float br = 1.+.05*sin(uTime*3.+vP.x);
  for (int i=-2;i<=2;i++){ float a = float(i)*(.16+.5*o); vec2 p = rot(a)*(b+vec2(0.,.14)); float w = .115*sin(3.14*clamp(pow(clamp(p.y/.36,0.,1.),.7),0.,1.)); put(max(abs(p.x)-w,max(-p.y,p.y-.36))*.8, mix(g0,g1,smoothstep(-.1,.35,p.y))*(1.-.13*abs(float(i))), .05); }
  float awake = mix(1., uLit, uSun); glow(smoothstep(.13,.0,length(b-vec2(0.,.03)))*(.35+.6*o+.15*sin(uTime*4.))*awake, mix(${col('#aaff7a')},${col('#ffe07a')},uSun)); glow(halo(length(b),.6*br)*.3*awake, mix(${col('#5fd04a')},${col('#ffc04a')},uSun)); }`;

const COIL = `void draw(vec2 q){ q.y += .8; vec3 br = ${col('#c98f45')}, dk = ${col('#2a2436')};
  put(rbox(q-vec2(0.,.1),vec2(.46,.1),.04), br*.75, .05); put(rbox(q-vec2(0.,.25),vec2(.32,.08),.03), dk, .04);
  for (int i=0;i<4;i++) put(rbox(q-vec2(0.,.36+.085*float(i)),vec2(.25-.012*float(i),.032),.03), mix(br, ${col('#ff9a4a')}, .4)*(.8+.1*float(i)), .03);
  float g = smin(circ(q-vec2(0.,1.02),.3), rbox(q-vec2(0.,.76),vec2(.14,.08),.03), .12); float inn = 1.-smoothstep(-.02,.01,g);
  C.rgb = mix(C.rgb, mix(${col('#25304a')},${col('#ffce7a')},uOn), inn*.75); C.a = max(C.a, inn*.55); tint(smoothstep(.03,.01,abs(g))*.8, mix(${col('#8fb0d8')},${col('#fff0c0')},uOn));
  put(rbox(q-vec2(0.,1.34),vec2(.12,.05),.02), br, .03); put(min(seg(q,vec2(-.4,.2),vec2(-.36,1.1),.03),seg(q,vec2(.4,.2),vec2(.36,1.1),.03)), br*.8, .03);
  vec2 s = q-vec2(.05*sin(uTime*7.),1.02+.04*sin(uTime*5.)); float n = texture2D(uNoise, vec2(atan(s.y,s.x)*.3, uTime*.7)).r;
  glow(smoothstep(.17,.0,length(s)-.1*(n-.4))*uOn*1.4, ${col('#ffe9b0')}); glow(halo(length(s),1.3)*.6*uOn, ${col('#ff9a30')}); glow(inn*(1.-uOn)*(.1+.07*sin(uTime*2.5)), ${col('#ffb04a')}); 
  float ring = smoothstep(.03,.0,abs(length(q-vec2(0.,1.02))-.42-.06*sin(uTime*2.5)))*(1.-uOn)*.28; glow(ring, ${col('#ffb04a')}); }`;

const PLATE = `void draw(vec2 q){ float d = uDown*.12; q.y += d; float w = uW*.5; vec3 c = mix(${col('#caa05a')}, ${col('#b0553c')}, uHeavy);
  put(rbox(q-vec2(0.,-.12+d*1.),vec2(w+.06,.1),.04), ${col('#2a2834')}, .04); put(rbox(q-vec2(0.,.02),vec2(w-.06,.1),.05), c, .06);
  if (uHeavy > .5) { put(rbox(q-vec2(0.,.03),vec2(.16,.045),.02), ${col('#ffd59a')}, .02); }
  glow(smoothstep(.03,.0,abs(q.y+.06))*step(abs(q.x),w-.1)*(.12+uDown*1.1), mix(${col('#ffb04a')}, ${col('#9dff7a')}, uDown)); }`;

const LEVER = `void draw(vec2 q){ q.y += .5; vec3 on = mix(${col('#ff5a4a')}, ${col('#7dffa0')}, uOn);
  vec2 k = vec2(sin(uAng)*.52, .16+cos(uAng)*.52); put(cone(q,vec2(0.,.16),k,.05,.035), ${col('#c9b48a')}, .04); put(circ(q-k,.105), on*.8, .08); glow(smoothstep(.1,.0,length(q-k)-.03)*.6, on); glow(halo(length(q-k),.6)*.22, on);
  put(max(circ(q-vec2(0.,.06),.24), -q.y), ${col('#4d4a60')}, .1); put(rbox(q-vec2(0.,.03),vec2(.34,.05),.02), ${col('#8a6a45')}, .03); }`;

const DOOR = `void draw(vec2 q){ vec2 h = uSize*.5; vec2 o = q; bool wide = uSize.x > uSize.y; if (wide) { o.x -= sign(q.x)*uOpen*h.x; if (abs(q.x) > h.x || abs(o.x) > h.x || o.x*q.x < 0.) return; } else o.y -= uOpen*uSize.y;
  float d = rbox(o,h-vec2(.04),.06); vec3 c = mix(uA*.5, uA*1.05, texture2D(uNoise,vP*.21).g); put(d, c, .1);
  vec2 p = wide ? o.yx : o; float hw = wide ? h.y : h.x; float band = abs(fract(p.y*.8)-.5); tint(smoothstep(.2,.17,band)*(1.-smoothstep(-.02,.0,d+.08))*.5, uA*.25); 
  tint(smoothstep(.05,.03,length(vec2(abs(p.x)-hw+.18,(fract(p.y*.8)-.5)/.8))), uA*1.9);
  float line = smoothstep(.05,.02,abs(p.x))*(1.-smoothstep(-.02,.0,d+.1)); glow(line*(.35+.25*sin(uTime*3.+p.y*3.)), mix(${col('#ff5a3c')}, ${col('#8dffa0')}, uOn)); }`;

const LIFT = `void draw(vec2 q){ float w = uW*.5; float d = rbox(q-vec2(0.,-.02),vec2(w,.22),.07); put(rbox(q-vec2(0.,-.24),vec2(w*.55,.12),.05), ${col('#2c2a3a')}, .05); put(d, mix(uA*.7,uA*1.2,texture2D(uNoise,q*.3).g), .09);
  tint(smoothstep(.03,.0,abs(q.y-.12))*step(abs(q.x),w-.05)*.8, uA*2.2); for (int i=-1;i<=1;i+=2) put(circ(q-vec2(float(i)*(w-.2),-.05),.075), ${col('#1c1a28')}, .03);
  for (int i=-1;i<=1;i+=2){ float l = length(q-vec2(float(i)*(w-.2),-.05)); glow(smoothstep(.07,.02,l)*(.15+uOn), ${col('#ffd27a')}); glow(halo(l,.4)*.35*uOn, ${col('#ffb04a')}); } }`;

const CRATE = `void draw(vec2 q){ q = rot(uTilt)*q; float h = .65; float d = rbox(q,vec2(h),.07); float n = texture2D(uNoise, vec2(q.x*.07+vP.x*.0, q.y*.45)).g; put(d, mix(${col('#5a3a24')}, ${col('#a8733f')}, n), .06);
  float x = min(abs(q.x-q.y),abs(q.x+q.y))*.707-.07; put(max(x,d+.1), mix(${col('#7a5230')}, ${col('#c08a4e')}, n), .04); put(max(-(d+.15),d), mix(${col('#6a452a')}, ${col('#b88248')}, n), .05);
  vec2 k = abs(q)-vec2(h-.08); put(circ(k,.05), ${col('#ffcf8a')}, .03); }`;

const LAMP = `void draw(vec2 q){ vec3 br = ${col('#b98a4a')}; q.x += sin(uTime*1.1+vP.y)*.02*(1.-q.y); put(seg(q,vec2(0.,.35),vec2(0.,2.2),.02), br*.5, .02); put(rbox(q-vec2(0.,.33),vec2(.2,.06),.03), br, .04);
  float g = ell(q-vec2(0.,.02),vec2(.26,.31)); float inn = 1.-smoothstep(-.02,.01,g); C.rgb = mix(C.rgb, mix(${col('#2b3044')},${col('#ffd890')},uOn), inn*.85); C.a = max(C.a,inn*.8);
  glow(inn*uOn*(.7+.5*exp(-dot(q,q)*20.)), ${col('#ffcf80')}); glow(halo(length(q),1.5)*.5*uOn, ${col('#ff9d3c')});
  put(max(abs(abs(q.x)-.13*sqrt(max(0.,1.-q.y*q.y*9.)))-.012, g), br*.8, .01); put(rbox(q-vec2(0.,-.31),vec2(.1,.035),.02), br, .03); }`;

const CRUMBLE = `void draw(vec2 q){ float w = uW*.5; q.y -= .0; float n = texture2D(uNoise, vP*.17).g; float d = rbox(q-vec2(0.,.1),vec2(w-.03,.36),.1)+(n-.5)*.1; vec3 c = mix(uA*.45,uA*1.15,texture2D(uNoise,vP*.4).b); put(d, c, .12);
  float cr = abs(texture2D(uNoise,vP*.12+.4).b-.5); tint(smoothstep(.02+.05*uGo,.0,cr)*(1.-smoothstep(-.02,.0,d)), vec3(.01)); glow(smoothstep(.02,.0,cr)*(1.-smoothstep(-.02,.0,d))*uGo*.9, ${col('#ff9a4a')}); C *= uA1; E *= uA1; }`;

const HUSK = `void draw(vec2 q){ q.x *= uDir; if (uFlip > .5) q = vec2(q.x, -q.y+.1*sin(uTime*30.)*smoothstep(.0,1.,uFlip-.5)); q.y += .4; vec3 sh = ${col('#4a1f38')}, sl = ${col('#a83a62')};
  for (int i=0;i<3;i++){ float a = sin(uTime*(uFlip>.5?22.:11.)+float(i)*2.1), x = -.26+.26*float(i); put(min(seg(q,vec2(x,.2),vec2(x+.1*a-.03,.1),.032),seg(q,vec2(x+.1*a-.03,.1),vec2(x+.17*a,.0+.05*max(0.,a)),.026)), sh*.7, .02); }
  put(ell(q-vec2(.42,.22),vec2(.15,.13)), sh*1.1, .06); put(max(ell(q-vec2(0.,.16),vec2(.47,.5)),-(q.y-.14)), mix(sh,sl,smoothstep(.1,.7,q.y)), .2);
  float s = abs(fract((q.x+.02)*3.2+q.y*.35)-.5); tint(smoothstep(.07,.0,s)*step(.16,q.y)*.6, sh*.4); for (int i=0;i<3;i++) put(cone(q,vec2(-.22+.2*float(i),.54+.06*float(i==1)),vec2(-.27+.2*float(i),.72+.06*float(i==1)),.05,.005), sl*1.3, .03);
  glow(smoothstep(.06,.02,length(q-vec2(.49,.26)))*1.3, ${col('#ff4a5a')}); glow(halo(length(q-vec2(.49,.26)),.4)*.4, ${col('#ff2a4a')}); float core = smoothstep(.16,.0,length(q-vec2(0.,.12)))*step(.5,uFlip); glow(core, ${col('#ffb07a')}); }`;

const ARC = `void draw(vec2 q){ vec2 h = uSize*.5; bool tall = h.y >= h.x; vec2 p = tall ? q : q.yx; float L = tall ? h.y : h.x; vec3 br = ${col('#8a7aa8')};
  if (uOn > .01) { float t = floor(uTime*24.); for (int i=0;i<3;i++){ float s = float(i)*7.3+t*.37; float k = 1.-pow(abs(p.y)/L,4.); float x = (texture2D(uNoise, vec2(p.y*.09+s, s*.31)).r-.5)*1.25*k + (texture2D(uNoise, vec2(p.y*.4+s, s*.17)).g-.5)*.35*k; float d = abs(p.x-x);
    float in0 = step(abs(p.y),L); glow(smoothstep(.055,.0,d)*in0*uOn*(i==0?1.6:.7), ${col('#f3e6ff')}); glow(smoothstep(.45,.0,d)*in0*uOn*.22, ${col('#a86aff')}); } }
  for (int i=-1;i<=1;i+=2){ vec2 e = p-vec2(0.,float(i)*L); e.y *= -float(i); put(rbox(e-vec2(0.,.02),vec2(.3,.1),.04), ${col('#2c2838')}, .05); put(cone(e,vec2(0.,.1),vec2(0.,.3),.13,.05), br, .06); glow(smoothstep(.09,.0,length(e-vec2(0.,.33)))*(.25+uOn), ${col('#d8b0ff')}); } }`;

const FANBASE = `void draw(vec2 q){ float w = uW*.5; put(rbox(q-vec2(0.,-.08),vec2(w,.3),.08), ${col('#2a3040')}, .06); put(sub(rbox(q-vec2(0.,-.02),vec2(w-.02,.24),.08),rbox(q-vec2(0.,-.02),vec2(w-.12,.15),.05)), uA, .05);
  for (int i=-1;i<=1;i++){ if (uW < 2.2 && i != 0) continue; vec2 c = q-vec2(float(i)*w*.62,-.02); float sq = cos(uSpin+float(i)*1.7); put(max(ell(c,vec2(.32*abs(sq)+.05,.07)),abs(c.y)-.1), uA*1.5, .03); }
  glow(smoothstep(.02,.0,abs(q.y-.2))*step(abs(q.x),w-.1)*uOn*.5, ${col('#a8f0ff')}); }`;
const WIND = `void draw(vec2 q){ vec2 h = uSize*.5, p = q/h; vec2 a = uDir.y > .5 ? vec2(q.x, q.y) : vec2(q.y, q.x*uDir.x); float L = uDir.y > .5 ? h.y : h.x, W = uDir.y > .5 ? h.x : h.y;
  float col0 = floor(a.x*2.2), r = fract(sin(col0*91.7+3.)*437.5), v = a.y*.16*(.8+.4*r) - uTime*(1.1+.9*r) + r*9.; float s = fract(v), w = sin((a.x+sin(a.y*.9+r*6.)*.12)*13.8);
  float line = smoothstep(.55,1.,w)*smoothstep(.0,.6,s)*smoothstep(1.,.85,s)*step(.35,r); float f = smoothstep(1.,.8,abs(a.x)/W)*smoothstep(1.,.55,a.y/L)*smoothstep(-1.,-.93,a.y/L);
  glow(line*f*uOn*.34, ${col('#cfeaff')}); glow(f*uOn*.03, ${col('#a8d8ff')}); }`;

const RING = `void draw(vec2 q){ vec3 br = ${col('#d9a24e')}; q.x += sin(uTime*1.4+vP.x)*.02; put(seg(q,vec2(0.,.3),vec2(0.,1.7),.025), ${col('#4a4458')}, .02); put(sub(circ(q,.3),circ(q,.185)), mix(br*.7,br*1.3,smoothstep(-.3,.3,q.y)), .05);
  put(ell(rot(.7)*(q-vec2(.2,.3)),vec2(.05,.15)), ${col('#7ac04a')}, .04); put(ell(rot(-.7)*(q-vec2(-.2,.3)),vec2(.05,.15)), ${col('#5aa03a')}, .04); glow(smoothstep(.05,.0,abs(length(q)-.24-.12*fract(uTime*.8)*uNear))*uNear*.9, ${col('#b8ff7a')}); glow(halo(abs(length(q)-.24),.3)*.16, ${col('#8fe05a')}); }`;

const SEED = `void draw(vec2 q){ q.y += .08*sin(uTime*2.+vP.x); float f = sin(uTime*9.+vP.x*3.)*.35; for (int i=-1;i<=1;i+=2){ vec2 w = rot(float(i)*(-1.05+f))*q; w.y -= .24; put(ell(w,vec2(.075,.19)), ${col('#fff2c0')}*.8, .05); }
  put(ell(q,vec2(.115,.155)), ${col('#ffd45a')}, .1); glow(smoothstep(.16,.0,length(q-vec2(-.02,.03)))*.9, ${col('#ffe08a')}); glow(halo(length(q),.9)*(.4+.1*sin(uTime*3.)), ${col('#ffb83a')}); C *= uA1; E *= uA1; }`;

const GATE = `void draw(vec2 q){ q.y -= uOpen*3.; float d = rbox(q,vec2(.46,1.5),.1); put(d, mix(uA*.45,uA,texture2D(uNoise,vP*.2).g), .12); float r = length(q); put(sub(circ(q,.42),circ(q,.33)), ${col('#e3b25a')}, .05);
  for (int i=0;i<2;i++){ vec2 e = q-vec2(0.,i==0?.0+.17:-.17); float on = i==0?uSock.x:uSock.y; vec3 c = i==0?${col('#8dff7a')}:${col('#ffc05a')}; put(circ(e,.12), ${col('#15131f')}, .04); glow(smoothstep(.1,.02,length(e))*(.12+1.3*on), c); glow(halo(length(e),.7)*on*.6, c); }
  for (int i=-1;i<=1;i+=2){ put(rbox(q-vec2(0.,float(i)*.95),vec2(.36,.14),.05), uA*1.3, .05); } }`;
const SIGIL = `void draw(vec2 q){ float a = uLeft; vec2 p = q; float d; if (uKind < .5) { d = min(ell(rot(.6)*(p-vec2(.13,.1)),vec2(.09,.24)), ell(rot(-.6)*(p-vec2(-.13,.1)),vec2(.09,.24))); d = min(d, seg(p,vec2(0.,-.25),vec2(0.,.0),.03)); } else { d = min(abs(circ(p-vec2(0.,.08),.17))-.025, rbox(p-vec2(0.,-.2),vec2(.08,.05),.02)); d = min(d, abs(length(p-vec2(0.,.06))-.05)-.02); }
  float ring = abs(length(q)-.44)-.018; vec3 c = uKind < .5 ? ${col('#8dff7a')} : ${col('#ffc05a')}; float m = 1.-smoothstep(-.01,.015,min(d,ring)); glow(m*(.22+.9*uOn+.06*sin(uTime*2.)), c); glow(halo(length(q),.9)*.35*uOn, c); }`;

const BLOOM = `void draw(vec2 q){ float g = uP, s = uSq; q.y += .5; q.y /= (1.-s*.45)*max(g,.05); q.x /= (1.+s*.25)*max(g,.05); vec3 a = ${col('#d8478a')}, b = ${col('#ffb0c8')};
  for (int i=-2;i<=2;i++){ float k = float(i); vec2 p = rot(k*.52)*(q-vec2(0.,.12)); float w = .34*sin(3.14*clamp(pow(clamp(p.y/1.02,0.,1.),1.25),0.,1.)); put(max(abs(p.x)-w,max(-p.y,p.y-1.02))*.8, mix(a*.4,mix(a,b,.25),smoothstep(.1,1.,p.y)), .12); }
  put(ell(q-vec2(0.,.62),vec2(.93,.3)), mix(a,b,smoothstep(.4,.95,q.y)), .2); put(ell(q-vec2(0.,.74),vec2(.62,.17)), ${col('#ffe08a')}, .12); for (int i=-3;i<=3;i++) glow(smoothstep(.05,.0,length(q-vec2(float(i)*.16,.76+.05*sin(float(i)*2.)))), ${col('#fff0a0')});
  glow(halo(length(q-vec2(0.,.75)),1.2)*.28*g, ${col('#ff7ab0')}); if (g < .04) { C = vec4(0.); E = vec3(0.); } }`;
const LADDER = `void draw(vec2 q){ float y = (uDown > .5 ? uLen*.5-q.y : q.y+uLen*.5), g = uP*uLen; if (y > g+.3 || y < -.2) return; float tip = smoothstep(0.,.9,g-y);
  for (int i=0;i<2;i++){ float s = i==0?1.:-1.; float x = s*(.13+.03*sin(y*3.))*sin(y*2.2+.4)*tip; float d = max(abs(q.x-x)-mix(.02,.075,tip), y-g); put(d, i==0?${col('#4f8f35')}:${col('#6fb545')}, .06); }
  float r = fract(y*1.25)-.5; put(max(rbox(vec2(q.x,r*.8),vec2(.34*tip,.035),.03),y-g+.25), ${col('#8a6236')}, .03);
  for (int i=0;i<2;i++){ float s = i==0?1.:-1., yy = y*1.25+.25+.5*float(i), id = floor(yy); vec2 p = vec2(q.x*s-.1, (fract(yy)-.5)*.8); float big = smoothstep(0.,1.2,g-(id/1.25))*(.8+.4*fract(id*.37)); p = rot(-.95+.15*sin(uTime*1.5+id))*p; float L = .42*big+.001, w = .13*big*sin(3.14*clamp(p.y/L,0.,1.)); put(max(abs(p.x)-w,max(-p.y,p.y-L))*.8, mix(${col('#3f8a30')},${col('#a8e060')},fract(id*.61)), .06); tint(smoothstep(.015,.0,abs(p.x))*step(abs(p.x),w)*step(0.,p.y)*step(p.y,L)*.5, ${col('#d8ff9a')}); }
  glow(halo(length(vec2(q.x,y-g)),.6)*step(uP,.995)*.9, ${col('#baff7a')}); }`;
const BRIDGE = `void draw(vec2 q){ float x = q.x*uDir+uLen*.5, g = uP*uLen; if (x > g+.35 || x < -.3) return; float tip = smoothstep(0.,1.4,g-x); float y = q.y+uSag;
  for (int i=0;i<3;i++){ float k = float(i); float c = -.14-.09*k+.07*sin(x*(1.7+.3*k)+k*2.1); float d = max(abs(y-c)-mix(.02,.1-.015*k,tip), x-g); put(d, mix(${col('#5a3d26')},${col('#a0713f')},.3+.25*k+.4*texture2D(uNoise,vec2(x*.3,k)).g), .08); }
  put(max(rbox(vec2(0.,y+.05),vec2(9.,.07),.05), max(x-g+.2,-x)), ${col('#7a5732')}, .06); 
  for (int i=0;i<2;i++){ float xx = x*1.6+.5*float(i), id = floor(xx); vec2 p = vec2((fract(xx)-.5)/1.6, y+.03+.24*float(i)); if (i==1) p.y = -p.y; float big = smoothstep(0.,1.2,g-id/1.6)*(.7+.5*fract(id*.37)); p = rot((fract(id*.71)-.5)*1.4+.1*sin(uTime*1.7+id))*p; float L = .3*big+.001, w = .1*big*sin(3.14*clamp(p.y/L,0.,1.)); put(max(abs(p.x)-w,max(-p.y,p.y-L))*.8, mix(${col('#3f8a30')},${col('#a8e060')},fract(id*.61))*(i==1?.6:1.), .05); if (i==0 && fract(id*.29)>.72) { float f = length(p-vec2(0.,L)); put(f-.07*big, uSun>.5?${col('#ffd35a')}:${col('#ff9ac0')}, .05); glow(smoothstep(.1,.0,f)*.35*big, ${col('#ffd0a0')}); } }
  glow(halo(length(vec2(x-g,y+.1)),.7)*step(uP,.995)*.9, ${col('#baff7a')}); }`;

const TIDE = `void draw(vec2 q){ vec2 p = vP; float along = uDir.x*(p.x-uPos)+uDir.y*(p.y-uPos), side = uDir.y > .5 ? p.x : p.y; float n = texture2D(uNoise, vec2(side*.06+uTime*.02, along*.05-uTime*.09)).r, n2 = texture2D(uNoise, vec2(side*.21-uTime*.05, along*.1-uTime*.2)).g;
  float e = along - (n-.5)*2.6 - (n2-.5)*1.1 - .5*pow(max(0.,sin(side*2.3+uTime*1.1+n*6.)),6.)*1.6; float a = 1.-smoothstep(-.35,.25,e); C = vec4(vec3(.004,.002,.008), a);
  float rim = exp(-abs(e+.15)*3.5); glow(rim*(.35+.5*n2), ${col('#ff2a55')}); glow(smoothstep(.62,.75,n2)*smoothstep(-6.,-.5,e)*a*.25, ${col('#7a1a6a')});
  vec2 c = vec2(floor(side/2.6), floor((along+uTime*.0)/2.6)), f = vec2(fract(side/2.6)-.5, fract(along/2.6)-.5)*2.6; float h = fract(sin(dot(c,vec2(12.9,78.2)))*437.5); if (h > .55 && along < -1.) { float bl = smoothstep(.96,.9,abs(sin(uTime*.6+h*40.))); vec2 fe = uDir.y > .5 ? f : vec2(f.y,f.x).yx; vec2 ep = uDir.y > .5 ? f : vec2(f.y, f.x); for (int i=-1;i<=1;i+=2){ float d = ell(vec2((uDir.y>.5?f.x:f.y)-float(i)*.2, (uDir.y>.5?f.y:f.x)), vec2(.1,.05+.05*bl)); glow((1.-smoothstep(-.01,.02,d))*bl, ${col('#ff4a6a')}); } } }`;

const FISTB = `void draw(vec2 q){ q.x += uShake*sin(uTime*70.)*.05; vec3 a = ${col('#2c2030')}, b = ${col('#7a4a5a')}, brass = ${col('#8a6a4a')}; float n = texture2D(uNoise, vec2(q.x*.12,q.y*.05)).g, n2 = texture2D(uNoise,q*.3).b;
  for (int i=0;i<4;i++){ float k = float(i); float x = (k-1.5)*.5+.18*sin(q.y*.9+k*2.)*smoothstep(1.5,4.,q.y); float d = max(abs(q.x-x)-.34-.05*sin(q.y*3.+k), 1.4-q.y); put(d, mix(a,b,.2+.6*n+.1*k), .2); }
  put(rbox(q-vec2(0.,1.72),vec2(1.3,.26),.12), mix(brass*.6,brass*1.2,n2), .12);
  float palm = rbox(q-vec2(0.,.75),vec2(1.55,.78),.4)+(n2-.5)*.12; put(palm, mix(a,b,.25+.6*n2), .4);
  for (int i=0;i<4;i++){ float k = float(i)-1.5; float d = rbox(q-vec2(k*.78,.12+.05*abs(k)),vec2(.37,.62),.3)+(n2-.5)*.08; put(d, mix(a*1.2,b*1.2,.3+.5*n), .28); put(circ(q-vec2(k*.78,.5),.17), mix(a,b,.9), .12); }
  put(rbox(rot(-.35)*(q-vec2(1.5,.85)),vec2(.3,.62),.26), mix(a,b,.6), .24);
  float cr = abs(texture2D(uNoise,q*.11+.2).r-.5); float inn = 1.-smoothstep(-.05,.0,palm); glow(smoothstep(.03,.0,cr)*inn*(.35+uCrack*1.5), mix(${col('#ff2a50')},${col('#ffb04a')},uCrack)); 
  float eye = ell(q-vec2(0.,.92),vec2(.42,.05+.2*uEye)); put(eye, ${col('#12060c')}, .02); glow((1.-smoothstep(-.03,.02,ell(q-vec2(uLook*.2,.92),vec2(.14,.04+.16*uEye))))*1.4, ${col('#ff4a5a')}); glow(halo(max(eye,0.),.8)*.4*uEye, ${col('#ff2a50')});
  if (uTied > .01) for (int i=0;i<5;i++){ float k = float(i); float y = .15+.42*k-.1; float c = y+.16*sin(q.x*2.3+k*1.7); float d = max(abs(q.y-c)-.085, abs(q.x)-uTied*(1.85-.05*k)); put(d, mix(${col('#3f7a2c')},${col('#9adf5a')},.3+.5*fract(k*.6)), .07); vec2 l = vec2(fract(q.x*1.4+k*.3)-.5, (q.y-c-.1)*1.4); put(max(ell(l,vec2(.09,.2)),d-.3+step(uTied*1.8,abs(q.x))), ${col('#8fd050')}, .05); } }`;
const WAVEB = `void draw(vec2 q){ float a = smoothstep(1.,.0,q.y+.5)*step(-.5,q.y); float n = texture2D(uNoise, vec2(q.x*.6-uTime*2.*uDir, q.y*.4)).g; float s = q.x*uDir; float d = smoothstep(.35,.0,abs(s-.1*n)-.2*(.6-q.y)); glow(a*d*(.6+n), ${col('#ff4a6a')}); glow(a*halo(abs(s),1.)*.3, ${col('#ff2a50')}); }`;

export class RoomView {
  readonly group = new THREE.Group();
  private items: Item[] = [];
  private own: { dispose(): void }[] = [];
  seedsLeft: boolean[] = [];

  constructor(private sh: Shared, private w: World, readonly r: Room, private ci: number, private biome: Biome, px = 80) {
    const A = new THREE.Color(biome.metal[0]), rock = new THREE.Color(biome.rock[0]);
    this.wires();
    r.buds.forEach((b) => {
      const sun = b.def.sun ? 1 : 0, len = b.def.len ?? 4, k = b.def.kind;
      if (k === 'ladder') { const u: U = { uP: { value: 0 }, uLen: { value: len }, uDown: { value: b.def.dir === 'd' ? 1 : 0 } }; this.quad(1.6, len + 0.8, LADDER, u, b.x, b.def.dir === 'd' ? b.cy + 1 - len / 2 : b.cy + len / 2, LAYER.plantBack); this.items.push({ up: () => { u.uP.value = b.p; } }); }
      if (k === 'bridge') { const u: U = { uP: { value: 0 }, uLen: { value: len }, uDir: { value: b.def.dir === 'l' ? -1 : 1 }, uSun: { value: sun }, uSag: { value: 0 } }; const m = this.quad(len + 1, 1.8, BRIDGE, u, b.def.dir === 'l' ? b.cx + 1 - len / 2 : b.cx + len / 2, b.cy + 1, LAYER.plantBack); this.items.push({ up: () => { u.uP.value = b.p; m.visible = b.p > 0.01; } }); }
      if (k === 'bloom') { const u: U = { uP: { value: 0 }, uSq: { value: 0 } }; let sq = 0, v = 0, last = 0; const m = this.quad(2.6, 2.4, BLOOM, u, b.x, b.cy + 0.45, LAYER.plantBack); this.items.push({ up: (dt) => { if (b.squash > last) v = 14; last = b.squash; v += (-sq * 300 - v * 11) * dt; sq += v * dt; u.uSq.value = sq; u.uP.value = b.p; m.visible = b.p > 0.02; }, light: (m2) => m2.add(b.x, b.y + 0.6, 4, PINK, 0.35 * b.p) }); }
      if (k === 'nerve') this.nerve(b);
      const u: U = { uOn: { value: 0 }, uSun: { value: sun }, uLit: { value: 0 } };
      this.quad(1.4, 1.5, BUD, u, b.x, b.y, LAYER.machine);
      this.items.push({ up: (dt) => { u.uOn.value += ((b.order ? 1 : 0) - u.uOn.value) * (1 - Math.exp(-dt * 8)); u.uLit.value += ((!sun || this.w.isLit(b.x, b.y) ? 1 : 0) - u.uLit.value) * (1 - Math.exp(-dt * 6)); }, light: (m) => m.add(b.x, b.y, 2.6, GREEN, (0.18 + 0.25 * u.uOn.value) * (sun ? u.uLit.value : 1)) });
    });
    r.coils.forEach((c) => { const u: U = { uOn: { value: 0 } }; this.quad(2.8, 2.9, COIL, u, c.x, c.y + 0.3, LAYER.machine); this.items.push({ up: (dt) => { const on = c.spark ? 1 : c.left > 0 ? 0.35 + 0.25 * Math.sin(this.t * 24) : 0; u.uOn.value += (on - u.uOn.value) * (1 - Math.exp(-dt * 14)); }, light: (m) => m.add(c.x, c.y + 0.5, 6.4, GOLD, 1.35 * u.uOn.value * this.flick(c.x)) }); });
    r.plates.forEach((p) => { const u: U = { uDown: { value: 0 }, uW: { value: p.box.w }, uHeavy: { value: p.def.heavy ? 1 : 0 } }; this.quad(p.box.w + 0.6, 0.8, PLATE, u, p.box.x + p.box.w / 2, p.box.y + 0.12, LAYER.machine); this.items.push({ up: (dt) => { u.uDown.value += ((p.down ? 1 : 0) - u.uDown.value) * (1 - Math.exp(-dt * 22)); } }); });
    r.levers.forEach((l) => { const u: U = { uAng: { value: -0.7 }, uOn: { value: 0 } }; let v = 0; this.quad(1.8, 1.8, LEVER, u, l.x, l.y, LAYER.machine); this.items.push({ up: (dt) => { v += (((l.on ? 0.7 : -0.7) - u.uAng.value) * 380 - v * 20) * dt; u.uAng.value += v * dt; u.uOn.value += ((l.on ? 1 : 0) - u.uOn.value) * (1 - Math.exp(-dt * 12)); } }); });
    r.doors.forEach((d) => { const b = d.box, u: U = { uSize: { value: new THREE.Vector2(b.w, b.h) }, uOpen: { value: 0 }, uOn: { value: 0 }, uA: { value: A } }; this.quad(b.w, b.h, DOOR, u, b.x + b.w / 2, b.y + b.h / 2, LAYER.machineBack); this.items.push({ up: () => { u.uOpen.value = easeInOut(d.open); u.uOn.value = d.open; } }); });
    r.arcs.forEach((a) => { const b = a.box, u: U = { uSize: { value: new THREE.Vector2(b.w, b.h) }, uOn: { value: 0 } }, tall = b.h >= b.w; this.quad(tall ? 2 : b.w + 1, tall ? b.h + 1 : 2, ARC, u, b.x + b.w / 2, b.y + b.h / 2, LAYER.machine); this.items.push({ up: (dt) => { u.uOn.value += ((a.on ? 1 : 0) - u.uOn.value) * (1 - Math.exp(-dt * 25)); }, light: (m) => { const n = Math.max(1, Math.round(Math.max(b.w, b.h) / 4)); for (let i = 0; i < n; i++) { const k = (i + 0.5) / n; m.add(tall ? b.x + b.w / 2 : b.x + b.w * k, tall ? b.y + b.h * k : b.y + b.h / 2, 4.2, VIOLET, 0.75 * u.uOn.value * (0.7 + 0.3 * Math.sin(this.t * 40 + i * 3))); } } }); });
    r.lifts.forEach((l) => {
      const x0 = l.box.x + l.box.w / 2, y0 = l.box.y + 1, dx = l.def.dx ?? 0, dy = l.def.dy ?? 0, rail = this.line([[x0, y0 - 0.3], [x0 + dx, y0 + dy - 0.3]], 0.05, `void draw(vec2 q){ put((abs(q.y)-.8)*.05, ${col('#3a3648')}, .0); tint(step(.5,fract(q.x*2.))*.6, ${col('#6a6478')}); C.a *= .8; }`, LAYER.decoBack);
      void rail;
      const u: U = { uW: { value: l.box.w }, uOn: { value: 0 }, uA: { value: A } }, m = this.quad(l.box.w + 0.4, 1.2, LIFT, u, x0, y0, LAYER.machine);
      this.items.push({ up: (dt) => { m.position.set(l.x + l.box.w / 2, l.y - 0.22, 0); u.uOn.value += ((l.def.when ? (r.test(l.when) ? 1 : 0) : 1) - u.uOn.value) * (1 - Math.exp(-dt * 8)); }, light: (q) => q.add(l.x + l.box.w / 2, l.y - 0.4, 2.8, GOLD, 0.3 * u.uOn.value) });
    });
    r.crates.forEach((c) => { const u: U = { uTilt: { value: 0 } }; const m = this.quad(1.7, 1.7, CRATE, u, c.x, c.y + 0.65, LAYER.machine + 1); m.scale.setScalar(c.h / 1.3); this.items.push({ up: () => { m.position.set(c.x, c.y + c.h / 2, 0); const wet = this.w.waterAt(c.x, c.y + 0.1); u.uTilt.value = wet ? Math.sin(this.t * 1.7 + c.x0) * 0.06 : 0; } }); });
    r.cables.forEach((c) => {
      const u: U = { uOn: { value: 0 } };
      this.line(c.pts.map((p) => [p.x, p.y]), 0.16, `void draw(vec2 q){ float d = abs(q.y)*.16; put(d-.035, mix(${col('#3a3040')},${col('#ffca7a')},uOn), .03); float s = fract(q.x*.18-uTime*1.6); float k = smoothstep(.75,1.,s); glow((smoothstep(.09,.0,d)*(.35+1.4*k)+smoothstep(.16,.0,d)*.25)*uOn, ${col('#ffb040')}); }`, LAYER.machineBack + 1, u);
      const knob = `void draw(vec2 q){ put(rbox(q,vec2(.09,.24),.05), ${col('#c98f45')}, .05); put(circ(q,.16), ${col('#e8dcc0')}, .08); glow(halo(length(q),.8)*.6*uOn, ${col('#ffb040')}); }`;
      for (const p of c.pts) this.quad(1.6, 1.6, knob, u, p.x, p.y, LAYER.machine);
      this.items.push({ up: (dt) => { u.uOn.value += ((c.on ? 1 : 0) - u.uOn.value) * (1 - Math.exp(-dt * 12)); }, light: (m) => { for (const p of c.pts) m.add(p.x, p.y, 3.4, GOLD, 0.5 * u.uOn.value); } });
    });
    r.fans.forEach((f) => {
      const b = f.box, dir = f.def.dir ?? 'u', up = dir === 'u', u: U = { uSize: { value: new THREE.Vector2(b.w, b.h) }, uDir: { value: new THREE.Vector2(dir === 'l' ? -1 : 1, up ? 1 : 0) }, uOn: { value: 0 } }, v: U = { uW: { value: up ? b.w : b.h }, uSpin: { value: 0 }, uOn: u.uOn, uA: { value: A } };
      this.quad(b.w, b.h, WIND, u, b.x + b.w / 2, b.y + b.h / 2, LAYER.front);
      if (up) this.quad(b.w + 0.2, 0.9, FANBASE, v, b.x + b.w / 2, b.y + 0.2, LAYER.machine);
      else { const m = this.quad(b.h + 0.2, 0.9, FANBASE, v, dir === 'r' ? b.x + 0.2 : b.x + b.w - 0.2, b.y + b.h / 2, LAYER.machine); m.rotation.z = dir === 'r' ? -Math.PI / 2 : Math.PI / 2; }
      this.items.push({ up: (dt) => { u.uOn.value += ((f.on ? 1 : 0) - u.uOn.value) * (1 - Math.exp(-dt * 6)); v.uSpin.value += dt * 26 * u.uOn.value; } });
    });
    r.lamps.forEach((l) => { const big = l.r > 30, u: U = { uOn: { value: 0 } }; if (big) { this.heart(l); return; } this.quad(3.2, 4.4, LAMP, u, l.x, l.y, LAYER.decoBack); this.items.push({ up: (dt) => { u.uOn.value += ((l.on ? 1 : 0) - u.uOn.value) * (1 - Math.exp(-dt * 7)); }, light: (m) => m.add(l.x, l.y, l.r * 1.18, GOLD, 1.15 * u.uOn.value * this.flick(l.x)) }); });
    r.crumbles.forEach((c) => { const b = c.box, u: U = { uW: { value: b.w }, uGo: { value: 0 }, uA1: { value: 1 }, uA: { value: rock } }, x = b.x + b.w / 2, y = b.y + 0.5; let fall = 0, v = 0; const m = this.quad(b.w + 0.4, 1.4, CRUMBLE, u, x, y, LAYER.machine); this.items.push({ up: (dt) => { if (c.gone) { v -= 40 * dt; fall += v * dt; u.uA1.value = Math.max(0, u.uA1.value - dt * 2.6); if (c.gone < 25) { fall = v = 0; u.uA1.value = (25 - c.gone) / 25; } } else { fall = v = 0; u.uA1.value = Math.min(1, u.uA1.value + dt * 5); } u.uGo.value = c.left ? 1 - c.left / 34 : 0; m.position.set(x + (c.left ? Math.sin(this.t * 70) * 0.04 : 0), y + fall, 0); } }); });
    r.husks.forEach((h) => { const u: U = { uDir: { value: 1 }, uFlip: { value: 0 } }; const m = this.quad(1.7, 1.6, HUSK, u, h.x, h.y, LAYER.creature); let hop = 0, v = 0, was = 0; this.items.push({ up: (dt) => { if (h.flip > was) { v = 7; hop = 0.01; } was = h.flip; if (hop > 0) { v -= 40 * dt; hop = Math.max(0, hop + v * dt); } u.uDir.value += (h.dir - u.uDir.value) * (1 - Math.exp(-dt * 14)); u.uFlip.value = h.flip > 0 ? (h.flip < 70 ? 1.5 : 1) : 0; m.position.set(h.x, h.y + 0.4 + hop + (h.flip ? 0 : Math.abs(Math.sin(this.t * 11)) * 0.03), 0); }, light: (q) => q.add(h.x + h.dir * 0.4, h.y + 0.4, 2.4, RED, 0.4) }); });
    r.ch.hooks.forEach((h) => { const u: U = { uNear: { value: 0 } }; this.quad(1.6, 3.4, RING, u, h.x, h.y, LAYER.decoBack); this.items.push({ up: (dt) => { const b = this.w.burr, d = Math.hypot(b.x - h.x, b.y + 0.7 - h.y); u.uNear.value += ((this.ci === this.w.ci && !b.ground && d < 6.4 && h.y > b.y ? 1 : 0) - u.uNear.value) * (1 - Math.exp(-dt * 12)); }, light: (m) => m.add(h.x, h.y, 2, GREEN, 0.16) }); });
    r.ch.seeds.forEach((s, i) => { const bit = 1 << (w.seedBase(ci) + i), u: U = { uA1: { value: 1 } }; const m = this.quad(2, 2, SEED, u, s.x, s.y, LAYER.machine + 2); this.items.push({ up: (dt) => { const got = (this.w.seeds & bit) !== 0; u.uA1.value = got ? Math.max(0, u.uA1.value - dt * 5) : 1; m.scale.setScalar(1 + (1 - u.uA1.value) * 1.5); m.visible = u.uA1.value > 0.01; }, light: (q) => q.add(s.x, s.y, 3, GOLD, 0.5 * u.uA1.value) }); });
    // The way out and the two places in front of it.
    const g = r.ch.gate, gu: U = { uOpen: { value: 0 }, uSock: { value: new THREE.Vector2() }, uA: { value: A } };
    this.quad(2, 6.2, GATE, gu, g.x + 0.5, g.y + 1.5, LAYER.machineBack);
    [0, 1].forEach((k) => { const u: U = { uKind: { value: k }, uOn: { value: 0 }, uLeft: { value: 0 } }; this.quad(2, 2, SIGIL, u, g.x - 3.3 + k * 1.7, g.y + 1.5, LAYER.decoBack); this.items.push({ up: (dt) => { const h = this.w.heroes[k], e = r.ch.exit, on = r.gateOpen || (this.ci === this.w.ci && !h.dead && h.x > e.x && h.x < e.x + e.w + 0.5 && h.y > e.y && h.y < e.y + e.h); u.uOn.value += ((on ? 1 : 0) - u.uOn.value) * (1 - Math.exp(-dt * 10)); (gu.uSock.value as THREE.Vector2).setComponent(k, u.uOn.value); }, light: (m) => m.add(g.x - 3.3 + k * 1.7, g.y + 1.5, 3, k ? GOLD : GREEN, 0.55 * u.uOn.value) }); });
    let shut = 0;
    this.items.push({ up: (dt) => { shut = this.w.ci > this.ci ? Math.min(1, shut + dt * 2.5) : 0; gu.uOpen.value = easeInOut(r.gate) * (1 - easeInOut(shut)); }, light: (m) => m.add(g.x + 0.5, g.y + 2, 4, WHITE, 0.35 + 0.5 * r.gate) });
    this.items.push(...combatItems(sh, w, r, ci, px, this.group, this.own, (a, b, c, d, e, f, g) => this.quad(a, b, c, d, e, f, g), (a, b, c, d, e) => this.line(a, b, c, d, e)));
    r.tides.forEach((t) => this.tide(t));
    r.wardens.forEach((x) => this.warden(x));
  }

  private get t() { return this.sh.uTime.value; }
  private flick(k: number) { return 0.94 + 0.05 * Math.sin(this.t * 9 + k) + 0.03 * Math.sin(this.t * 23 + k * 2); }

  private quad(w: number, h: number, body: string, u: U, x: number, y: number, order: number) {
    const m = propMaterial(this.sh, body, u), q = new THREE.Mesh(plane(w, h), m);
    q.position.set(x, y, 0); q.renderOrder = order;
    this.group.add(q); this.own.push(m);
    return q;
  }
  private line(pts: number[][], w: number, body: string, order: number, u: U = {}) {
    // Points in even steps, so that corners stay corners.
    const seg: number[] = [0];
    for (let i = 1; i < pts.length; i++) seg.push(seg[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const L = seg[seg.length - 1], n = Math.max(2, Math.min(120, Math.ceil(L * 1.5) + 1)), m = ribbonMaterial(this.sh, body, u), r = new Ribbon(n, m, order);
    r.set((i, o) => { const s = (i / (n - 1)) * L; let k = 1; while (k < pts.length - 1 && s > seg[k]) k++; const f = (s - seg[k - 1]) / Math.max(1e-4, seg[k] - seg[k - 1]); o.x = pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f; o.y = pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f; o.w = w; });
    this.group.add(r.mesh); this.own.push(m, r);
    return r;
  }

  /** The root that carries current: sleeping (thin, grey) or grown and glowing. */
  private nerve(b: Room['buds'][number]) {
    const u: U = { uP: { value: 0 }, uOn: { value: 0 }, uLen: { value: 1 } }, dx = b.tx - b.x, dy = b.ty - b.y, L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L, pts: number[][] = [];
    for (let i = 0; i <= 28; i++) { const k = i / 28, s = Math.sin(k * Math.PI) * (Math.sin(k * 11 + b.x) * 0.45 + Math.sin(k * 23) * 0.2); pts.push([b.x + dx * k + nx * s, b.y - 0.3 + (dy + 0.3) * k + ny * s]); }
    const r = this.line(pts, 0.3, `void draw(vec2 q){ float g = uP*(uLen+.5), k = smoothstep(.0,1.2,g-q.x); float w = .05+.1*k+.04*sin(q.x*3.)*k, y = q.y*.3+.05*sin(q.x*4.)*k; put(abs(y)-w*.75, mix(${col('#4a4652')}, mix(${col('#4a7a34')},${col('#8fcf55')},.5+.5*sin(q.x*9.)), k), .06); C.a *= mix(.55,1.,k);
  float s = fract(q.x*.22-uTime*.9), pu = smoothstep(.8,1.,s)*smoothstep(1.,.97,s); glow((smoothstep(.13,.0,abs(y))*(.25+1.8*pu))*uOn*k, ${col('#c8ff7a')}); glow(halo(abs(q.x-g),.7)*step(uP,.99)*step(.01,uP), ${col('#baff7a')}); }`, LAYER.nerve, u);
    u.uLen.value = r.length;
    const e: U = { uOn: u.uOn };
    this.quad(1.4, 1.4, `void draw(vec2 q){ put(sub(circ(q,.26),circ(q,.17)), ${col('#c98f45')}, .04); put(circ(q,.17), ${col('#17201a')}, .0); glow(smoothstep(.17,.02,length(q))*(.1+1.1*uOn), ${col('#b8ff6a')}); glow(halo(length(q),.7)*.5*uOn, ${col('#7ee04a')}); }`, e, b.tx, b.ty, LAYER.machineBack + 2);
    this.items.push({ up: () => { u.uP.value = b.p; u.uOn.value = b.p >= 1 && this.r.sig[b.sig] ? 1 : 0; }, light: (m) => { if (b.p > 0.5) m.add(b.tx, b.ty, 3.4, GREEN, 0.5 * u.uOn.value); } });
  }

  /** Thin wires from every switch to what it switches, so that a room can be read. */
  private wires() {
    const r = this.r, from = new Map<number, { x: number; y: number; c: string }[]>();
    const src = (s: number, x: number, y: number, c: string) => { const l = from.get(s) ?? []; l.push({ x, y, c }); from.set(s, l); };
    for (const c of r.coils) src(c.sig, c.x, c.y - 0.4, '#ffb54a');
    for (const p of r.plates) src(p.sig, p.box.x + p.box.w / 2, p.box.y - 0.1, '#ffb54a');
    for (const l of r.levers) src(l.sig, l.x, l.y - 0.4, '#58e0d0');
    for (const b of r.buds) if (b.sig) src(b.sig, b.tx, b.ty, '#9be86a');
    for (const t of r.targets) src(t.sig, t.x, t.y - 0.45, '#a9cf62');
    for (const t of r.torches) if (t.sig) src(t.sig, t.x, t.y - 0.8, '#ffb54a');
    for (const l of r.latches) for (const all of l.when) for (const s of all) for (const q of from.get(Math.abs(s)) ?? []) src(l.sig, q.x, q.y, q.c);
    const go = (when: number[][] | null, x: number, y: number) => {
      if (!when) return;
      const seen = new Set<number>();
      for (const all of when) for (const sg of all) { const s = Math.abs(sg); if (seen.has(s)) continue; seen.add(s); for (const q of from.get(s) ?? []) {
        if (Math.hypot(q.x - x, q.y - y) < 1.2) continue;
        const u: U = { uOn: { value: 0 } }, mid = q.y + (y - q.y) * 0.5, pts = Math.abs(q.y - y) < 1.5 ? [[q.x, q.y], [q.x, Math.min(q.y, y) - 0.7], [x, Math.min(q.y, y) - 0.7], [x, y]] : Math.abs(q.x - x) < 1 ? [[q.x, q.y], [x, y]] : [[q.x, q.y], [q.x, mid], [x, mid], [x, y]];
        this.line(pts, 0.09, `void draw(vec2 q){ float y = abs(q.y)*.09; put(y-.028, mix(${col('#1c1a24')}, ${col(q.c)}, uOn*.6), .02); C.a *= .6+.4*uOn; float s = fract(q.x*.3-uTime*1.1); glow(smoothstep(.05,.0,y)*(.2+1.1*smoothstep(.7,1.,s))*uOn, ${col(q.c)}); }`, LAYER.terrain + 1, u);
        this.items.push({ up: (dt) => { u.uOn.value += ((r.sig[s] ? 1 : 0) - u.uOn.value) * (1 - Math.exp(-dt * 12)); } });
      } }
    };
    for (const d of r.doors) go(d.when, d.box.x + d.box.w / 2, d.box.y + d.box.h);
    for (const l of r.lifts) go(l.when, l.box.x + l.box.w / 2, l.box.y + 0.4);
    for (const f of r.fans) { const di = f.def.dir ?? 'u'; go(f.when, di === 'u' ? f.box.x + f.box.w / 2 : di === 'r' ? f.box.x : f.box.x + f.box.w, di === 'u' ? f.box.y : f.box.y + f.box.h / 2); }
    for (const l of r.lamps) if (l.r < 30) go(l.when, l.x, l.y + 0.4);
    for (const a of r.arcs) go(a.when, a.box.x + a.box.w / 2, a.box.y + a.box.h);
    for (const c of r.cables) go(c.when, c.pts[0].x, c.pts[0].y);
    for (const w of r.waters) if (w.when) go(w.when, w.box.x + 0.2, w.box.y + 0.5);
  }

  private tide(t: Room['tides'][number]) {
    const b = this.r.ch.box, u: U = { uPos: { value: 0 }, uDir: { value: new THREE.Vector2(t.def.dir === 'r' ? 1 : t.def.dir === 'l' ? -1 : 0, t.def.dir === 'u' ? 1 : 0) } };
    const m = this.quad(b.w + 70, b.h + 60, TIDE, u, b.x + b.w / 2, b.y + b.h / 2, LAYER.light);
    this.items.push({ up: () => { u.uPos.value = t.pos; m.visible = t.going && this.ci === this.w.ci; } });
  }

  private warden(x: Room['wardens'][number]) {
    const u: U = { uShake: { value: 0 }, uCrack: { value: 0 }, uEye: { value: 1 }, uLook: { value: 0 }, uTied: { value: 0 } }, m = this.quad(5, 13, FISTB.replace('void draw(vec2 q){', 'void draw(vec2 q){ q.y += 6.;'), u, x.x, x.y + 6, LAYER.creature + 2);
    // A mask of both peoples, sewn together: half carved wood, half china and brass. It hangs on threads.
    const face = `void draw(vec2 q){ float n = texture2D(uNoise,vec2(q.x*.12,q.y*.035)).g, n2 = texture2D(uNoise,q*.21).b; vec3 red = ${col('#ff2a50')};
  for (int i=0;i<6;i++){ float x = (float(i)-2.5)*1.35, fx = q.x-x*(1.+.05*(q.y-2.))-.1*sin(q.y*1.7+uTime*1.2+x); float th = smoothstep(.06,.015,abs(fx))*smoothstep(.5,1.6,q.y); glow(th*(.5+.8*pow(.5+.5*sin(q.y*1.1-uTime*3.+x*4.),8.)), red); }
  for (int i=0;i<2;i++){ float s = i==0?-1.:1.; vec2 p = q-vec2(s*uGap*.55, .12*sin(uTime*.8+s*.6)-.12*uGap); p = rot(s*uGap*.05)*p;
   float cx = .16*sin(p.y*2.1)+.09*sin(p.y*5.7+1.), m = smin(ell(p-vec2(0.,.75),vec2(4.3,2.9)), ell(p-vec2(0.,-1.5),vec2(2.35,2.5)), 1.6); float d = max(m, -s*(p.x-cx));
   vec3 c; float bev = .5;
   if (i==0) { float ring = .5+.5*sin(length(p-vec2(-1.8,.6))*7.+n*9.); c = mix(${col('#3a2418')},${col('#9a6238')}, .25+.45*n+.25*ring); for (int k=0;k<4;k++){ vec2 r = p-vec2(-.7-float(k)*.95, 3.1-.32*float(k)*float(k)*.6); r = rot(-.25-.28*float(k))*r; put(cone(r,vec2(0.),vec2(.12*sin(float(k)*2.),1.5-.18*float(k)),.24,.03), ${col('#6a4026')}*(.6+.7*n), .15); } }
   else { c = mix(${col('#8f8a92')},${col('#e6dccb')}, .45+.5*n2); float cr = abs(texture2D(uNoise,p*.07+.4).r-.5); c *= 1.-.6*smoothstep(.012,.0,cr); for (int k=0;k<3;k++){ vec2 r = p-vec2(.9+float(k)*1.15, 3.35-.42*float(k)); put(rbox(r,vec2(.3,.42),.12), ${col('#a87a3e')}, .1); } }
   put(d, c, bev); if (i==1) { put(max(abs(m+.22)-.13, d), ${col('#a87a3e')}*(.7+.6*n2), .1); }
   E += c*(1.-smoothstep(-.1,.0,d))*(.10+.10*smoothstep(-2.5,2.5,p.y));
   vec2 e = rot(s*-.28)*(p-vec2(s*1.95,.65)); float so = ell(e,vec2(1.35,.82)); put(max(so,d+.05), ${col('#0b0409')}, .12); float ed = ell(e,vec2(1.05,.10+.5*uEye)); vec2 pu = e-vec2(uLook*.42,0.); glow((1.-smoothstep(-.04,.03,max(circ(pu,.36),ed)))*1.5, ${col('#ff4a5a')}); glow((1.-smoothstep(-.03,.03,max(circ(pu,.15),ed)))*2., ${col('#ffd0c0')}); glow(halo(max(ed,0.),2.)*.30*uEye, red);
   put(rbox(rot(s*-.2)*(p-vec2(s*2.,1.85)),vec2(1.25,.17),.12), c*.55, .1);
   float my = p.y+2.05+.13*p.x*p.x, mo = max(abs(my)-.07-.13*uEye, abs(p.x)-1.55); mo = max(mo, -s*(p.x-cx)); put(mo, ${col('#0b0409')}, .04); glow((1.-smoothstep(-.1,.0,mo))*.55, red);
   for (int k=0;k<4;k++){ vec2 t = p-vec2(s*(.2+.4*float(k)),-2.05-.13*pow(.2+.4*float(k),2.)); put(seg(t,vec2(-.05,-.3),vec2(.05,.3),.035), ${col('#c01c3c')}, .03); } }
  for (int k=0;k<9;k++){ float y = 3.2-float(k)*.78, x = .16*sin(y*2.1)+.09*sin(y*5.7+1.), w = .26+uGap*.55; float sg = seg(q-vec2(x,y), vec2(-w,-.1), vec2(w,.1), .035); if (uGap < 1.9) { put(sg, ${col('#c01c3c')}, .03); glow(smoothstep(.05,.0,sg)*.25, red); } }
  C *= uA1; E *= uA1; }`;
    const f: U = { uEye: { value: 1 }, uLook: { value: 0 }, uGap: { value: 0 }, uA1: { value: 1 } };
    this.quad(15, 13, face.replace('void draw(vec2 q){', 'void draw(vec2 q){ q.y += 1.6;'), f, x.x, x.y + 9.6, LAYER.decoBack + 1);
    const waves = [1, -1].map((d) => { const wu: U = { uDir: { value: d } }; return { d, m: this.quad(2.6, 1.6, WAVEB, wu, x.x, x.y + 0.5, LAYER.front) }; });
    let y = 9, cr = 0;
    this.items.push({ up: (dt) => {
      const goal = x.phase === 1 ? 9.6 : x.phase >= 2 && x.phase <= 4 ? 0 : x.phase === 9 ? 16 : 8;
      if (x.phase === 2) y = Math.max(0, 9.6 * (1 - (x.t / 9) * (x.t / 9))); else y += (goal - y) * (1 - Math.exp(-dt * (goal === 0 ? 60 : 4)));
      cr = x.phase === 5 && x.t < 20 && x.hits ? 1 : Math.max(0, cr - dt * 1.5);
      m.position.set(x.hx, x.y + 6 + y, 0); m.visible = x.phase !== 9 || y < 15;
      const near = this.w.burr.dead ? this.w.filo : this.w.burr;
      u.uShake.value = x.phase === 1 ? 1 : x.phase === 3 ? 0.5 : x.phase === 4 ? 0.8 : 0; u.uCrack.value = Math.max(cr, x.hits * 0.25); u.uEye.value += ((x.phase === 4 ? 0.25 : x.phase === 1 ? 1.3 : 1) - u.uEye.value) * (1 - Math.exp(-dt * 10));
      u.uLook.value = Math.max(-1, Math.min(1, (near.x - x.hx) * 0.3)); u.uTied.value += ((x.phase === 4 ? 1 : 0) - u.uTied.value) * (1 - Math.exp(-dt * 14));
      f.uLook.value += (Math.max(-1, Math.min(1, (near.x - x.x) * 0.12)) - f.uLook.value) * (1 - Math.exp(-dt * 5)); f.uEye.value = cr > 0.2 ? 0.1 : u.uEye.value; f.uGap.value = Math.min(3, x.hits * 0.35 + (x.phase === 9 ? x.t * 0.03 : 0)); f.uA1.value = x.phase === 9 ? Math.max(0, 1 - x.t / 150) : 1;
      for (const w of waves) { w.m.visible = x.wave >= 0; w.m.position.x = x.hx + w.d * x.wave; }
    }, light: (q) => { q.add(x.x - 2.6, x.y + 8.6, 6, RED, 0.6 * f.uA1.value); q.add(x.x + 2.6, x.y + 8.6, 6, RED, 0.6 * f.uA1.value); if (x.phase !== 9) q.add(x.hx, x.y + y + 1, 4.5, RED, 0.7 + cr * 2); if (x.wave >= 0) for (const w of waves) q.add(x.hx + w.d * x.wave, x.y + 0.5, 3.5, RED, 0.9); } });
  }

  /** The Heartlamp itself. */
  heartOn = 0;
  private heart(l: Room['lamps'][number]) {
    const u: U = { uOn: { value: 0 } };
    this.quad(22, 22, `void draw(vec2 q){ float n = texture2D(uNoise,q*.05).g, n2 = texture2D(uNoise,q*.17).b; vec3 wood = mix(${col('#2a1c1a')},${col('#7a5236')},n2), brass = mix(${col('#5a3f24')},${col('#e0a850')},n);
  for (int i=-3;i<=3;i++){ float k = float(i); float x = k*.55*smoothstep(2.5,-9.,q.y)*2.2+k*.18+.3*sin(q.y*.7+k); float d = max(abs(q.x-x)-(.34-.03*abs(k)), q.y+2.6); put(d, wood*(.7+.1*abs(k)), .25); }
  for (int i=0;i<7;i++){ float a = (float(i)-3.)*.52; vec2 p = rot(a)*(q-vec2(0.,2.)); float w = .3*(1.-clamp(p.y/6.5,0.,1.))+.03; float d = max(abs(p.x+.4*sin(p.y*.9+float(i)))-w, max(-p.y,p.y-6.5)); put(d, wood, .2); for (int j=0;j<4;j++){ vec2 l = p-vec2(-.4*sin((2.6+float(j))*.9+float(i)),2.6+float(j)); l = rot(float(j%2)*2.4-1.2)*l; float L = .9*uOn+.05, ww = .28*uOn*sin(3.14*clamp(l.y/L,0.,1.)); put(max(abs(l.x)-ww,max(-l.y,l.y-L))*.8, mix(${col('#4a9a3a')},${col('#d8ff8a')},fract(float(i*3+j)*.37)), .1); } }
  float g = smin(circ(q,2.3), rbox(q-vec2(0.,-2.2),vec2(1.,.5),.2),.8); float inn = 1.-smoothstep(-.05,.02,g); C.rgb = mix(C.rgb, mix(${col('#1a1822')},${col('#ffcf7a')},uOn), inn*.8); C.a = max(C.a,inn*.85); tint(smoothstep(.12,.03,abs(g))*.9, brass*1.3);
  float beat = .5+.5*sin(uTime*2.4); vec2 h = q*vec2(1.,1.05); float heart = length(vec2(h.x, h.y-.55*sqrt(abs(h.x)+.05)+.2))-.95-.06*beat*uOn; put(max(heart,g), mix(${col('#3a2430')},${col('#ff9a3a')},uOn), .4); glow((1.-smoothstep(-.6,.05,heart))*uOn*(1.1+.5*beat), ${col('#ffc060')}); glow((1.-smoothstep(-.1,.05,heart))*(1.-uOn)*(.08+.12*pow(beat,6.)), ${col('#ff6a3a')});
  put(rbox(q-vec2(0.,-2.55),vec2(1.35,.22),.1), brass, .12); put(rbox(q-vec2(0.,2.4),vec2(.8,.2),.1), brass, .12); glow(inn*uOn*.5, ${col('#ffb050')}); glow(halo(length(q),10.5)*uOn*.7, ${col('#ff9a3c')}); }`, u, l.x, l.y, LAYER.decoBack + 1);
    this.items.push({ up: (dt) => { this.heartOn += ((l.on ? 1 : 0) - this.heartOn) * (1 - Math.exp(-dt * 1.3)); u.uOn.value = this.heartOn; }, light: (m) => { m.add(l.x, l.y, 9, RED, 0.12 * (1 - this.heartOn)); m.add(l.x, l.y, 46, GOLD, 1.7 * this.heartOn, 1); } });
  }

  update(dt: number) { for (const i of this.items) i.up(dt); }
  lights(m: LightMap) { for (const i of this.items) i.light?.(m); }
  dispose() { for (const o of this.own) o.dispose(); this.group.removeFromParent(); }
  get accent() { return TEAL; }
  get fistHeight() { return FIST.h; }
  get look() { return this.biome; }
}
const PINK = new THREE.Color('#ff8ab8');
const easeInOut = (t: number) => t * t * (3 - 2 * t);
