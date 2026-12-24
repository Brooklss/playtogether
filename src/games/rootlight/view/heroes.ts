/**
 * Burr and Filo as living drawings. heroArt.ts knows how they look; this file
 * moves the joints: a run that follows the ground speed, squash and stretch on
 * springs, heads that lag behind, cloth, swords and bows, eyes that look at
 * things. The figure is drawn again for every picture, so the ink stays crisp.
 */
import * as THREE from 'three';
import { BURR, type HeroId } from '../sim/defs';
import { COMMON, LAYER, Ribbon, col, plane, propMaterial, ribbonMaterial, type Shared } from './gfx';
import { paint, type Pose } from './heroArt';
import { Pen, type Pt } from './ink';

export interface HeroLook {
  x: number; y: number; vx: number; vy: number; face: number;
  ground: boolean; swim: boolean; climb: boolean; glide: boolean; wall: number; dash: boolean; zip: boolean; push: number;
  /** Ring being held. */
  hook: { x: number; y: number } | null;
  dead: boolean; dread: number;
  /** Filo has his spark. */
  lit: boolean;
  /** Burr: how many leaves are busy keeping a plant alive. */
  busy: number;
  impact: number;
  talk: boolean;
  /** What the weapon does: 0 nothing, 1-3 cuts, 4 up, 5 down, 6 wave; how far along 0..1. */
  act: number; actT: number;
  /** Bow pulled 0..1 (-1 = no) and where to, seen from a figure that looks right. */
  draw: number; aim: number;
  /** The weapon is out. */
  armed: boolean;
  /** Just got hurt: 1 → 0. */
  hurt: number;
  /** Where to look. */
  look: { x: number; y: number } | null;
}

/** Size of the drawing in units, and where the feet are in it. */
const W = 4.8, H = 4.5, FEET = 1.05;
export const shaders = {
  v: 'varying vec2 vU; varying vec2 vP; void main(){ vU = uv; vec4 w = modelMatrix*vec4(position,1.); vP = w.xy; gl_Position = projectionMatrix*viewMatrix*w; }',
  f: `${COMMON}uniform sampler2D uPic; uniform float uFlash, uA; varying vec2 vU; varying vec2 vP;
// The browser needs twice as long for a drawing whose colours it has to convert, so that happens here.
vec3 toLight(vec3 c){ return mix(c/12.92, pow((c+.055)/1.055, vec3(2.4)), step(.04045, c)); }
void main(){ vec4 c = texture2D(uPic, vU); if (c.a < .004) discard; c.rgb = toLight(c.rgb/c.a)*c.a; vec3 l = max(shine(vP), vec3(.46,.44,.52)); c.rgb = mix(c.rgb*l, vec3(1.,.93,.82)*c.a, uFlash); gl_FragColor = c*uA;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
};

export class HeroView {
  readonly mesh: THREE.Mesh;
  readonly group = new THREE.Group();
  private mat: THREE.ShaderMaterial;
  private canvas = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private pen: Pen;
  private halo: THREE.Mesh;
  private haloOn = { value: 0 };
  private pose: Pose;
  private phase = 0; private squash = 1; private vs = 0; private lean = 0; private headX = 0; private headY = 0; private headA = 0; private vhx = 0; private vhy = 0; private vha = 0;
  private foot = [new THREE.Vector2(0.1, 0), new THREE.Vector2(-0.1, 0)];
  private hand = [new THREE.Vector2(), new THREE.Vector2()];
  private blink = 2; private idle = 0; private pop = 1; private wasDead = false; private lastVx = 0; private lastVy = 0; private flip = 1;
  private leaf = [1, 1]; private spread = 0; private on = 1; private tail = 0; private lx = 0; private ly = 0;
  private armA = -2.5; private armV = 0; private footA = [0, 0]; private talk = 0; private turnOf = 0;
  private sp: { x: number; y: number; px: number; py: number }[] = [];
  private vine: Ribbon | null = null; private vineLen = 0;
  private trail: Ribbon; private tp: { x: number; y: number }[] = []; private trailOn = 0;
  private mats: THREE.ShaderMaterial[] = [];
  /** Middle of the head right now, for speech bubbles and lights. */
  readonly head = new THREE.Vector2();

  constructor(private shared: Shared, readonly id: HeroId, private scale = 100, private thrifty = false) {
    this.canvas.width = Math.round(W * scale); this.canvas.height = Math.round(H * scale);
    this.pen = new Pen(this.canvas.getContext('2d')!, 3 + id);
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.generateMipmaps = false; this.tex.minFilter = THREE.LinearFilter; this.tex.premultiplyAlpha = true;
    this.pose = { hip: [0, 0.4], lean: 0, head: [0, 1], headA: 0, foot: [[0, 0], [0, 0]], footA: [0, 0], hand: [[0, 0], [0, 0]], tail: 0, cloth: [], ex: 0, ey: 0, open: 1, fear: 0, talk: 0, angry: 0, lit: 1, leaf: [1, 1, 0.45, -0.5], used: [0, 0], spread: 0, arm: 0, stow: 0, draw: -1, cut: [0, 0, 0], t: 0 };
    this.mat = new THREE.ShaderMaterial({ uniforms: { ...(shared as unknown as Record<string, THREE.IUniform>), uPic: { value: this.tex }, uFlash: { value: 0 }, uA: { value: 1 } }, vertexShader: shaders.v, fragmentShader: shaders.f, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    this.mats.push(this.mat);
    this.mesh = new THREE.Mesh(plane(W, H), this.mat);
    this.mesh.renderOrder = LAYER.hero + id; this.mesh.frustumCulled = false;
    const hm = propMaterial(shared, `void draw(vec2 q){ glow(halo(length(q),1.5)*uOn*${id === BURR ? '.0' : '.34'}, ${col('#ffb35a')}); }`, { uOn: this.haloOn }, { glowOnly: true });
    this.halo = new THREE.Mesh(plane(3, 3), hm); this.halo.renderOrder = LAYER.hero + 3; this.halo.frustumCulled = false; this.mats.push(hm);
    this.group.add(this.mesh, this.halo);
    const tm = ribbonMaterial(shared, `void draw(vec2 q){ float k = clamp(q.x/max(uLen,.01),0.,1.), a = (1.-abs(q.y)); float n = texture2D(uNoise, vec2(q.x*.5,q.y*.3)).r; float m = smoothstep(.25,.4,a*k+(n-.5)*.5); C = vec4(uCol, m*uA); }`, { uLen: { value: 1 }, uA: { value: 0 }, uCol: { value: new THREE.Color(id === BURR ? '#c9d88a' : '#ffcf7a') } });
    this.trail = new Ribbon(18, tm, LAYER.heroBack - 1);
    this.mats.push(tm);
    this.group.add(this.trail.mesh);
    if (id === BURR) {
      const vm = ribbonMaterial(shared, `void draw(vec2 q){ float w = .55+.25*sin(q.x*9.); put((abs(q.y+.25*sin(q.x*7.))-w)*.1, mix(${col('#5f8048')}, ${col('#93b356')}, step(.0,sin(q.x*13.+q.y*2.))), .08); }`);
      this.vine = new Ribbon(20, vm, LAYER.heroBack);
      this.vine.mesh.visible = false;
      this.mats.push(vm); this.group.add(this.vine.mesh);
    }
  }

  /** Something hit or happened: a kick for the springs. */
  kick(v: number) { this.vs += v; }

  update(dt: number, s: HeroLook) {
    const B = this.id === BURR, t = this.shared.uTime.value, po = this.pose;
    if (s.dead !== this.wasDead) { this.wasDead = s.dead; if (!s.dead) { this.pop = 0; this.vs += 3; this.sp.length = 0; this.tp.length = 0; } }
    this.pop = s.dead ? 0 : Math.min(1, this.pop + dt * 4.5);
    this.group.visible = !s.dead;
    if (s.dead) return;
    const speed = Math.abs(s.vx), h = 1 - Math.exp(-dt * 16), slow = 1 - Math.exp(-dt * 7);
    this.flip += (s.face - this.flip) * (1 - Math.exp(-dt * 26));
    const f = s.face, fvx = s.vx * f, cutting = s.act > 0, aiming = s.draw >= 0;
    // Springs.
    if (s.impact > 5) this.vs -= Math.min(9, s.impact * 0.5);
    if (s.vy > 12 && this.lastVy < 6) this.vs += 5;
    const goal = s.ground || s.swim ? 1 : 1 + Math.max(-0.05, Math.min(0.13, Math.abs(s.vy) * 0.008));
    for (let i = 0; i < 2; i++) { this.vs += ((goal - this.squash) * 420 - this.vs * 21) * dt * 0.5; this.squash += this.vs * dt * 0.5; }
    this.squash = Math.max(0.62, Math.min(1.36, this.squash));
    const lean = cutting ? (s.act === 4 ? -0.15 : s.act === 5 ? 0.5 : 0.3) : aiming ? -0.12 - Math.sin(s.aim) * 0.12 : s.climb || s.hook ? 0 : s.dash ? 0.75 : s.zip ? -0.4 : s.push ? 0.4 : s.swim ? Math.max(-1.15, Math.min(1.15, fvx * 0.16)) : Math.max(-0.3, Math.min(0.42, fvx * (s.ground ? 0.042 : 0.03)));
    this.lean += (lean - this.lean) * h;
    // Feet and hands.
    this.phase += fvx * dt * (B ? 2.75 : 2.15) / 0.72;
    if (s.climb) this.phase += (s.vy + s.vx) * dt * 2.4;
    if (s.swim) this.phase += dt * (5 + speed);
    const run = s.ground ? Math.min(1, speed / 5) : 0, hipY = B ? 0.4 : 0.71, armY = B ? 0.76 : 1.16;
    const bob = run * Math.abs(Math.sin(this.phase)) * 0.06 - run * 0.03 + (run < 0.1 && s.ground ? Math.sin(t * 2.3 + this.id) * 0.012 : 0);
    const stride = B ? 0.27 : 0.42, lift = B ? 0.2 : 0.3;
    const stow = s.climb || s.hook || s.push || s.swim || s.wall || s.glide || (B && !s.armed) ? 1 : 0;
    for (let i = 0; i < 2; i++) {
      const p = this.phase + i * Math.PI, sgn = i ? 1 : -1;
      let fx: number, fy: number, fa = 0, hx: number, hy: number;
      if (s.climb) { fx = 0.12; fy = 0.1 + Math.sin(p) * 0.13; hx = 0.2; hy = armY + 0.12 - Math.sin(p) * 0.17; }
      else if (s.wall) { fx = 0.2; fy = 0.08 + i * 0.22; fa = 1.1; hx = 0.34; hy = armY - 0.05 + i * 0.22; }
      else if (s.swim) { fx = -0.3 + Math.sin(p) * 0.1; fy = 0.1 + Math.sin(p) * 0.17; fa = -0.9; hx = 0.34 * Math.cos(p * 0.6); hy = armY + Math.sin(p * 0.6) * 0.25; }
      else if (s.ground) {
        const c = Math.cos(p), up = Math.max(0, -Math.sin(p));
        fx = c * stride * run + (1 - run) * sgn * (B ? 0.14 : 0.12); fy = up * lift * run + 0.0; fa = run * (up * -0.75 + Math.max(0, c) * 0.28);
        hx = -c * 0.3 * run * (i ? 1 : 0.9) + (1 - run) * sgn * (B ? 0.27 : 0.2); hy = armY - 0.32 + Math.abs(c) * 0.13 * run;
        if (s.push) { hx = 0.36; hy = armY + 0.02 + i * 0.06; }
      } else {
        const up = Math.max(-1, Math.min(1, s.vy / 9));
        fx = sgn * -(0.13 + 0.05 * -up) - 0.06 * up; fy = up > 0 ? 0.03 + i * 0.26 * up : 0.12 + i * 0.07; fa = -0.45 * Math.max(0, up) + 0.1; hx = sgn * (0.28 + 0.06 * -up); hy = armY - 0.1 - up * 0.2;
        if (s.glide) { hx = sgn * 0.2; hy = armY + 0.34; fx = sgn * -0.08 + Math.sin(t * 5) * 0.05; fy = 0.02; fa = -0.5; }
        if (s.dash) { fx = -0.5 + i * 0.1; fy = 0.3 + i * 0.12; fa = -1.1; hx = i ? 0.36 : -0.34; hy = armY - 0.2; }
        if (s.zip) { fx = -0.3 + i * 0.12; fy = 0.06 + i * 0.12; fa = -0.6; hx = i ? 0.1 : -0.3; hy = i ? 1.66 : armY - 0.25; }
        if (s.hook) { const dx = (s.hook.x - s.x) * f, dy = s.hook.y - s.y - 0.7, l = Math.hypot(dx, dy) || 1; hx = (dx / l) * 0.4; hy = armY + (dy / l) * 0.38 - (i ? 0 : 0.1); fx = -fvx * 0.02 + sgn * 0.07; fy = 0; fa = -0.4; }
      }
      if (B && aiming && !s.climb) {
        const c = Math.cos(s.aim), n = Math.sin(s.aim), r = i ? 0.42 : 0.42 - (0.17 + 0.45 * s.draw);
        hx = 0.04 + c * r; hy = armY + n * r; if (s.ground) { fx = i ? 0.24 : -0.24; fy = 0; fa = 0; }
      } else if (B && s.armed && !stow && i) { hx = 0.3; hy = armY - 0.22; }
      const k = s.ground && run > 0.2 ? 1 - Math.exp(-dt * 40) : aiming ? 1 - Math.exp(-dt * 34) : h;
      this.foot[i].x += (fx - this.foot[i].x) * k; this.foot[i].y += (fy - this.foot[i].y) * k; this.footA[i] += (fa - this.footA[i]) * k;
      this.hand[i].x += (hx - this.hand[i].x) * k; this.hand[i].y += (hy - this.hand[i].y) * k;
    }
    // The head follows late.
    const ax = (s.vx - this.lastVx) / Math.max(dt, 0.004), ay = (s.vy - this.lastVy) / Math.max(dt, 0.004);
    this.lastVx = s.vx; this.lastVy = s.vy;
    this.vhx += (-this.headX * 260 - this.vhx * 17 - Math.max(-90, Math.min(90, ax * f)) * 0.075) * dt; this.headX += this.vhx * dt;
    this.vhy += (-this.headY * 300 - this.vhy * 17 - Math.max(-160, Math.min(160, ay)) * 0.045) * dt; this.headY += this.vhy * dt;
    this.vha += ((this.lean * 0.4 - (aiming ? Math.sin(s.aim) * 0.35 : 0) - this.headA) * 170 - this.vha * 14 - Math.max(-90, Math.min(90, ax * f)) * 0.08) * dt; this.headA += this.vha * dt;
    this.headX = Math.max(-0.1, Math.min(0.1, this.headX)); this.headY = Math.max(-0.1, Math.min(0.08, this.headY)); this.headA = Math.max(-0.7, Math.min(0.7, this.headA));
    const crouch = Math.min(0, this.squash - 1) * 0.35 - (cutting && s.ground ? 0.05 : 0) - (aiming && s.ground ? 0.04 : 0), top = B ? 0.72 : 0.8;
    const hx = Math.sin(this.lean) * top + this.headX + 0.03, hy = hipY + bob * 1.4 + crouch + Math.cos(this.lean) * top + this.headY;
    po.hip = [0, hipY + bob + crouch]; po.head = [hx, hy]; po.lean = this.lean; po.headA = this.headA;
    // Coat, cape.
    const sweep = Math.max(-0.75, Math.min(0.25, -fvx * 0.062)), rise = Math.max(0, -s.vy) * 0.02;
    this.tail += (sweep - Math.min(0.35, rise) + Math.sin(t * 7) * 0.03 * Math.min(1, speed) - this.tail) * slow * 1.4;
    po.tail = this.tail;
    // Eyes.
    this.blink -= dt; if (this.blink < -0.13) this.blink = 1.5 + Math.random() * 3.5;
    this.idle = s.ground && speed < 0.3 ? this.idle + dt : 0;
    let tx = 0.35 + Math.min(0.6, speed * 0.08), ty = Math.max(-0.8, Math.min(0.8, s.vy * 0.07));
    if (aiming) { tx = 0.8; ty = Math.sin(s.aim) * 0.8; }
    else if (s.look && speed < 5) { const dx = (s.look.x - s.x) * f, dy = s.look.y - s.y - hy, l = Math.hypot(dx, dy) || 1; tx = (dx / l) * 0.95; ty = (dy / l) * 0.9; }
    else if (this.idle > 3) { tx = Math.sin(t * 0.7) > 0 ? 0.8 : -0.7; ty = Math.sin(t * 0.43) * 0.5; }
    this.lx += (tx - this.lx) * slow; this.ly += (ty - this.ly) * slow;
    const scared = Math.max(s.dread, s.hurt * 0.8, s.vy < -15 ? 0.6 : 0), fight = cutting || aiming || s.armed ? 1 : s.dash ? 0.6 : 0;
    po.ex = this.lx + (scared > 0.3 ? Math.sin(t * 60) * 0.12 * scared : 0); po.ey = this.ly; po.open = this.blink < 0 && !scared ? 0.05 : fight ? 0.78 : 1; po.fear = scared; po.angry += (fight - po.angry) * h;
    this.talk += ((s.talk ? 0.5 + 0.5 * Math.sin(t * 19) * Math.sin(t * 7.3) : 0) - this.talk) * (1 - Math.exp(-dt * 30)); po.talk = this.talk;
    po.t = t; po.stow = stow; po.draw = aiming ? s.draw : -1; po.cut = [0, 0, 0];
    for (let i = 0; i < 2; i++) { po.foot[i] = [this.foot[i].x, this.foot[i].y]; po.hand[i] = [this.hand[i].x, this.hand[i].y]; po.footA[i] = this.footA[i]; }

    if (B) {
      this.spread += ((s.glide ? 1 : 0) - this.spread) * (1 - Math.exp(-dt * 18));
      const sway = this.headX * 2.4 - this.vha * 0.03 + Math.sin(t * 2.1) * 0.06, fall = Math.max(-0.35, Math.min(0.6, -s.vy * 0.03));
      for (let i = 0; i < 2; i++) this.leaf[i] += ((s.busy > i ? 0.72 : 1) - this.leaf[i]) * h;
      po.leaf = [this.leaf[0], this.leaf[1], 0.45 - fall * 0.6 + sway - this.tail * 0.5, -0.5 + fall * 0.5 + sway - this.tail * 0.4];
      po.used = [s.busy > 0 ? 1 : 0, s.busy > 1 ? 1 : 0]; po.spread = this.spread; po.lit = 1;
      po.arm = aiming ? s.aim : -0.35 + Math.sin(t * 2) * 0.03;
      this.updateVine(dt, s);
    } else {
      this.on += ((s.lit ? 1 : 0) - this.on) * (1 - Math.exp(-dt * 12)); po.lit = this.on;
      // The sword is heavy: it swings after the hand.
      const want = s.dash ? Math.PI + 0.05 : s.zip ? -2.3 : !s.ground ? -2.55 - s.vy * 0.035 : run > 0.3 ? -2.95 + Math.sin(this.phase * 2) * 0.09 : -2.5;
      let w = want; while (w - this.armA > Math.PI) w -= Math.PI * 2; while (w - this.armA < -Math.PI) w += Math.PI * 2;
      this.armV += ((w - this.armA) * 130 - this.armV * 13) * Math.min(dt, 0.03); this.armA += this.armV * Math.min(dt, 0.03);
      if (cutting) {
        const [a0, a1] = CUT[s.act], q = Math.min(1, s.actT / 0.42), e = 1 - (1 - q) * (1 - q) * (1 - q), cur = a0 + (a1 - a0) * e, tail = a0 + (a1 - a0) * Math.max(0, e - 0.85 + q * 0.25);
        this.armA = cur; this.armV = 0; po.cut = [tail, cur, s.actT < 0.12 ? s.actT / 0.12 : Math.max(0, 1 - (s.actT - 0.3) / 0.5)];
        const c = Math.cos(cur), n = Math.sin(cur); this.hand[0].set(0.05 + c * 0.38, armY + n * 0.38); po.hand[0] = [this.hand[0].x, this.hand[0].y];
        po.foot = s.ground ? [[-0.3, 0], [0.32, 0]] : po.foot;
      }
      po.arm = this.armA;
      this.updateScarf(dt, s);
    }
    this.mesh.position.set(s.x, s.y + H / 2 - FEET, 0);
    const turn = Math.abs(this.flip) < 0.12 ? 0.12 * (this.flip < 0 ? -1 : 1) : this.flip, big = this.squash * (0.35 + 0.65 * ease(this.pop));
    this.mesh.scale.x = turn < 0 ? -1 : 1;
    this.head.set(s.x + hx * f, s.y + hy * this.squash);
    this.halo.position.set(this.head.x + 0.12 * f, this.head.y + 0.15, 0); this.haloOn.value = B ? 0 : this.on * (0.9 + 0.1 * Math.sin(t * 11)); this.halo.visible = !B && this.on > 0.02;
    this.mat.uniforms.uFlash.value = s.hurt > 0.75 ? (s.hurt - 0.75) * 3.4 : 0;
    this.mat.uniforms.uA.value = s.hurt > 0 && s.hurt < 0.75 && Math.sin(t * 48) > 0.2 ? 0.45 : 1;
    // Drawing costs far more than moving the drawing, so the two heroes take turns.
    const still = this.thrifty && s.ground && Math.abs(s.vx) < 0.2 && !s.act && this.squash > 0.98 && Math.abs(this.flip) > 0.98;
    if (this.turnOf++ % (still ? 4 : 2) === this.id) this.drawPose(Math.abs(turn) / big, big);
    // Streak behind fast moves.
    const fast = s.dash || s.zip || (B && !!s.hook && l2(s.vx, s.vy) > 9);
    this.trailOn += ((fast ? 1 : 0) - this.trailOn) * (1 - Math.exp(-dt * (fast ? 40 : 7)));
    const c = { x: s.x, y: s.y + (B ? 0.6 : 0.8) };
    this.tp.push(c); if (this.tp.length > 18) this.tp.shift();
    if (this.tp.length > 1 && l2(c.x - this.tp[this.tp.length - 2].x, c.y - this.tp[this.tp.length - 2].y) > 3) this.tp = [c];
    const tu = (this.trail.mesh.material as THREE.ShaderMaterial).uniforms;
    this.trail.mesh.visible = this.trailOn > 0.02;
    if (this.trail.mesh.visible) { this.trail.set((i, o) => { const q = this.tp[Math.max(0, this.tp.length - 18 + i)] ?? c; o.x = q.x; o.y = q.y; o.w = 0.1 + 0.42 * (i / 17); }); tu.uLen.value = this.trail.length; tu.uA.value = this.trailOn * 0.75; }
  }

  private drawPose(sx: number, sy: number) {
    const g = this.pen.g, c = this.canvas;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
    g.setTransform(this.scale * sx, 0, 0, -this.scale * sy, c.width / 2, c.height - FEET * this.scale);
    // A new line now and then, as if drawn again: only a hint of it.
    this.pen.begin(3 + this.id); paint(this.id)(this.pen, this.pose);
    this.tex.needsUpdate = true;
  }

  /** Scarf: a chain that hangs from the neck, blown back by running and wind. Kept in world space. */
  private updateScarf(dt: number, s: HeroLook) {
    const n = 11, L = 0.128, po = this.pose, nx = po.hip[0] + Math.sin(this.lean) * 0.54 - 0.08, ny = po.hip[1] + Math.cos(this.lean) * 0.54, ax = s.x + nx * s.face, ay = s.y + ny * this.squash, t = this.shared.uTime.value;
    if (this.sp.length !== n || l2(this.sp[0].x - ax, this.sp[0].y - ay) > 3) this.sp = Array.from({ length: n }, (_, i) => ({ x: ax - s.face * i * L, y: ay, px: ax - s.face * i * L, py: ay }));
    const k = Math.min(0.033, dt), wind = this.shared.uWind.value;
    for (let i = 1; i < n; i++) {
      const p = this.sp[i], vx = (p.x - p.px) * 0.92, vy = (p.y - p.py) * 0.92;
      p.px = p.x; p.py = p.y;
      p.x += vx + (-s.face * 16 + wind * 2.4 * Math.sin(t * 2 + i * 0.5)) * k * k * 3;
      p.y += vy + (-4.5 + Math.sin(t * 6.5 - i * 0.9) * 9) * k * k * 3;
    }
    this.sp[0].x = ax; this.sp[0].y = ay;
    for (let j = 0; j < 4; j++) for (let i = 1; i < n; i++) { const a = this.sp[i - 1], b = this.sp[i], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1e-4, e = (d - L) / d; if (i === 1) { b.x -= dx * e; b.y -= dy * e; } else { a.x += dx * e * 0.5; a.y += dy * e * 0.5; b.x -= dx * e * 0.5; b.y -= dy * e * 0.5; } }
    po.cloth = this.sp.map((p) => [(p.x - s.x) * s.face, (p.y - s.y) / this.squash] as Pt);
  }

  /** The vine Burr swings on, or a whip crack at nothing. */
  whipTo: { x: number; y: number; t: number } | null = null;
  private updateVine(dt: number, s: HeroLook) {
    const v = this.vine!;
    if (this.whipTo) { this.whipTo.t -= dt; if (this.whipTo.t <= 0) this.whipTo = null; }
    const goal = s.hook ?? (this.whipTo as { x: number; y: number } | null);
    this.vineLen += ((goal ? 1 : 0) - this.vineLen) * (1 - Math.exp(-dt * (goal ? 28 : 40)));
    v.mesh.visible = !!goal && this.vineLen > 0.03;
    if (!goal) return;
    const ax = s.x + this.hand[0].x * s.face, ay = s.y + this.hand[0].y * this.squash, slack = s.hook ? 0 : Math.sin(this.vineLen * 9) * 0.5 * (1 - this.vineLen);
    v.set((i, o) => { const k = (i / 19) * this.vineLen; o.x = ax + (goal.x - ax) * k; o.y = ay + (goal.y - ay) * k + Math.sin(k * 9) * slack; o.w = 0.07; });
  }

  /** The shared flat shapes were thrown away with the last level. */
  remesh() { this.mesh.geometry = plane(W, H); this.halo.geometry = plane(3, 3); }

  dispose() { for (const m of this.mats) m.dispose(); this.tex.dispose(); this.trail.dispose(); this.vine?.dispose(); this.group.removeFromParent(); }
}
/** Every cut goes from one angle to another. */
const CUT: [number, number][] = [[0, 0], [2.3, -1.0], [-1.7, 1.75], [2.9, -1.35], [-0.35, 2.75], [0.25, -2.6], [2.6, -0.5]];
const l2 = (x: number, y: number) => Math.hypot(x, y);
const ease = (t: number) => { const k = t - 1; return 1 + 2.7 * k * k * k + 1.7 * k * k; };
