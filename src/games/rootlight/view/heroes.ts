/**
 * Burr and Filo as living drawings. heroMoves.ts says how they want to stand,
 * heroArt.ts knows how they look; this file lets everything follow with some
 * weight: squash and stretch, heads and hair that lag behind, cape and scarf,
 * eyes that look at things, ghosts behind a dash. The figure is drawn again for
 * every picture, so the ink stays crisp.
 */
import * as THREE from 'three';
import { BURR, type HeroId } from '../sim/defs';
import { COMMON, LAYER, Ribbon, col, plane, propMaterial, ribbonMaterial, type Shared } from './gfx';
import { paint, type Pose } from './heroArt';
import { BODY, CUT, cutAt, pose, stride } from './heroMoves';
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
  f: `${COMMON}uniform sampler2D uPic; uniform float uFlash, uA, uRim; uniform vec4 uTint; varying vec2 vU; varying vec2 vP;
// The browser needs twice as long for a drawing whose colours it has to convert, so that happens here.
vec3 toLight(vec3 c){ return mix(c/12.92, pow((c+.055)/1.055, vec3(2.4)), step(.04045, c)); }
void main(){ vec4 c = texture2D(uPic, vU); vec3 l = max(shine(vP), vec3(.5,.48,.56));
  if (c.a > .003) c.rgb = toLight(c.rgb/c.a)*c.a;
  c.rgb = mix(c.rgb*l, vec3(1.,.93,.82)*c.a, uFlash); c.rgb = mix(c.rgb, uTint.rgb*c.a, uTint.a);
  // A thin pale edge around the ink keeps the figure apart from busy backgrounds.
  if (uRim > 0. && c.a < .99) { vec2 d = vec2(uRim, 0.); float o = max(max(texture2D(uPic, vU+d.xy).a, texture2D(uPic, vU-d.xy).a), max(texture2D(uPic, vU+d.yx).a, texture2D(uPic, vU-d.yx).a)); d = vec2(uRim*.71, uRim*-.71);
    o = max(o, max(max(texture2D(uPic, vU+d.xx).a, texture2D(uPic, vU-d.xx).a), max(texture2D(uPic, vU+d.xy).a, texture2D(uPic, vU-d.xy).a))); float r = max(0., o-c.a)*.5; c += vec4(vec3(1.,.94,.76)*(.35+.5*l)*r, r); }
  if (c.a < .004) discard; gl_FragColor = c*uA;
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
  /** Whole steps so far, height lost in a landing, lag of the hair. */
  private phase = 0; private land = 0; private hair = [0, 0]; private vhair = [0, 0]; private squash = 1; private vs = 0; private lean = 0; private headX = 0; private headY = 0; private headA = 0; private vhx = 0; private vhy = 0; private vha = 0;
  private foot = [new THREE.Vector2(0.1, 0), new THREE.Vector2(-0.1, 0)];
  private hand = [new THREE.Vector2(), new THREE.Vector2()];
  private blink = 2; private idle = 0; private pop = 1; private wasDead = false; private lastVx = 0; private lastVy = 0; private flip = 1;
  private leaf = [1, 1]; private spread = 0; private on = 1; private tail = 0; private lx = 0; private ly = 0;
  private hipX = 0; private hipY: number; private twist = 0;
  private armA = -2.5; private armV = 0; private footA = [0, 0]; private talk = 0; private turnOf = 0;
  private sp: { x: number; y: number; px: number; py: number }[] = [];
  private vine: Ribbon | null = null; private vineLen = 0;
  private trail: Ribbon; private tp: { x: number; y: number }[] = []; private trailOn = 0;
  private ghosts: { mesh: THREE.Mesh; left: number }[] = []; private ghostIn = 0;
  private mats: THREE.ShaderMaterial[] = [];
  /** Middle of the head right now, for speech bubbles and lights. */
  readonly head = new THREE.Vector2();

  constructor(private shared: Shared, readonly id: HeroId, private scale = 100, private thrifty = false) {
    this.canvas.width = Math.round(W * scale); this.canvas.height = Math.round(H * scale);
    this.pen = new Pen(this.canvas.getContext('2d')!, 3 + id);
    this.pen.res = scale * 1.2;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.generateMipmaps = false; this.tex.minFilter = THREE.LinearFilter; this.tex.premultiplyAlpha = true;
    this.hipY = BODY[id].hip;
    this.pose = { hip: [0, 0.4], lean: 0, twist: 0, hair: [0, 0], head: [0, 1], headA: 0, foot: [[0, 0], [0, 0]], footA: [0, 0], hand: [[0, 0], [0, 0]], tail: 0, cloth: [], ex: 0, ey: 0, open: 1, fear: 0, talk: 0, angry: 0, lit: 1, leaf: [1, 1, 0.45, -0.5], used: [0, 0], spread: 0, arm: 0, stow: 0, draw: -1, cut: [0, 0, 0], t: 0 };
    const mat = (rim: number, tint: THREE.Vector4) => new THREE.ShaderMaterial({ uniforms: { ...(shared as unknown as Record<string, THREE.IUniform>), uPic: { value: this.tex }, uFlash: { value: 0 }, uA: { value: 1 }, uRim: { value: rim }, uTint: { value: tint } }, vertexShader: shaders.v, fragmentShader: shaders.f, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    this.mat = mat(0.02 / W, new THREE.Vector4(0, 0, 0, 0));
    this.mats.push(this.mat);
    if (id !== BURR) for (let i = 0; i < 4; i++) { const m = mat(0, new THREE.Vector4(1, 0.62, 0.24, 0.8)), g = new THREE.Mesh(plane(W, H), m); g.renderOrder = LAYER.heroBack - 1; g.frustumCulled = false; g.visible = false; this.mats.push(m); this.ghosts.push({ mesh: g, left: 0 }); this.group.add(g); }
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
    if (s.dead !== this.wasDead) { this.wasDead = s.dead; if (!s.dead) { this.pop = 0; this.vs += 3; this.sp.length = 0; this.tp.length = 0; this.land = 0; } }
    this.pop = s.dead ? 0 : Math.min(1, this.pop + dt * 4.5);
    this.group.visible = !s.dead;
    if (s.dead) return;
    const speed = Math.abs(s.vx), h = 1 - Math.exp(-dt * 16), slow = 1 - Math.exp(-dt * 7);
    this.flip += (s.face - this.flip) * (1 - Math.exp(-dt * 26));
    const f = s.face, fvx = s.vx * f, cutting = s.act > 0, aiming = s.draw >= 0;
    // Springs.
    if (s.impact > 5) { this.vs -= Math.min(6, s.impact * 0.3); this.land = Math.max(this.land, Math.min(1, s.impact / 17)); }
    this.land = Math.max(0, this.land - dt * (speed > 3 ? 6 : 4));
    if (s.vy > 12 && this.lastVy < 6) this.vs += 5.5;
    const goal = s.ground || s.swim ? 1 : 1 + Math.max(-0.05, Math.min(0.14, Math.abs(s.vy) * 0.0075));
    for (let i = 0; i < 2; i++) { this.vs += ((goal - this.squash) * 420 - this.vs * 21) * dt * 0.5; this.squash += this.vs * dt * 0.5; }
    this.squash = Math.max(0.7, Math.min(1.32, this.squash));
    // Steps follow the ground, so feet that are down stay where they are.
    const body = BODY[this.id], moving = s.push ? speed + 1 : speed;
    if (s.climb) this.phase += (s.vy + s.vx) * dt * (B ? 0.42 : 0.32); else if (s.swim) this.phase += dt * (0.9 + speed * 0.17);
    else if (s.ground) { if (moving > 0.5) this.phase += (moving * dt) / stride(body, moving); else this.phase = Math.round(this.phase * 2) / 2 + 0.12; } else this.phase += dt * 0.2;
    this.idle = s.ground && speed < 0.3 && !cutting && !aiming ? this.idle + dt : 0;
    const want = pose(this.id, s, this.phase, t, this.idle, this.land), hold = 1 - Math.exp(-dt * want.legs), grip = 1 - Math.exp(-dt * want.arms), lead = 1 - Math.exp(-dt * (cutting ? 38 : s.dash ? 40 : 17));
    this.lean += (want.lean - this.lean) * lead; this.twist += (want.twist - this.twist) * lead; this.hipX += (want.hipX - this.hipX) * lead; this.hipY += (want.hipY - this.hipY) * (s.ground ? 1 - Math.exp(-dt * 34) : h);
    const stow = s.climb || s.hook || s.push || s.swim || s.wall || s.glide || (B && !s.armed && !aiming) ? 1 : 0;
    for (let i = 0; i < 2; i++) {
      const [fx, fy, fa] = want.foot[i], [hx, hy] = want.hand[i];
      this.foot[i].x += (fx - this.foot[i].x) * hold; this.foot[i].y += (fy - this.foot[i].y) * hold; this.footA[i] += (fa - this.footA[i]) * hold;
      this.hand[i].x += (hx - this.hand[i].x) * grip; this.hand[i].y += (hy - this.hand[i].y) * grip;
    }
    // The head follows late.
    const ax = (s.vx - this.lastVx) / Math.max(dt, 0.004), ay = (s.vy - this.lastVy) / Math.max(dt, 0.004);
    this.lastVx = s.vx; this.lastVy = s.vy;
    this.vhx += (-this.headX * 260 - this.vhx * 17 - Math.max(-90, Math.min(90, ax * f)) * 0.075) * dt; this.headX += this.vhx * dt;
    this.vhy += (-this.headY * 300 - this.vhy * 17 - Math.max(-160, Math.min(160, ay)) * 0.045) * dt; this.headY += this.vhy * dt;
    this.vha += ((this.lean * 0.55 + want.nod - this.headA) * 170 - this.vha * 14 - Math.max(-90, Math.min(90, ax * f)) * 0.08) * dt; this.headA += this.vha * dt;
    this.headX = Math.max(-0.1, Math.min(0.1, this.headX)); this.headY = Math.max(-0.1, Math.min(0.08, this.headY)); this.headA = Math.max(-0.7, Math.min(0.7, this.headA));
    const top = B ? 0.76 : 0.82, hx = this.hipX + Math.sin(this.lean) * top + this.headX + 0.03, hy = this.hipY + Math.cos(this.lean) * top + this.headY;
    po.hip = [this.hipX, this.hipY]; po.head = [hx, hy]; po.lean = this.lean; po.headA = this.headA; po.twist = this.twist;
    // Hair is light: it trails behind and stands up in a fall.
    const lag = -Math.min(0.24, speed * 0.02) + Math.max(-0.42, Math.min(0.3, s.vy * 0.02)) + Math.sin(t * 9 + speed) * 0.02 * Math.min(1, speed * 0.2);
    for (let i = 0; i < 2; i++) { const k = i ? 0.45 : 1; this.vhair[i] += ((lag * k - this.hair[i]) * 130 - this.vhair[i] * 11 + Math.max(-90, Math.min(90, ax * f)) * 0.05 * k) * dt; this.hair[i] = Math.max(-0.6, Math.min(0.5, this.hair[i] + this.vhair[i] * dt)); po.hair[i] = this.hair[i]; }
    // Coat, cape.
    const sweep = Math.max(-0.75, Math.min(0.25, -fvx * 0.062)), rise = Math.max(0, -s.vy) * 0.02;
    this.tail += (sweep - Math.min(0.35, rise) + Math.sin(t * 7) * 0.03 * Math.min(1, speed) - this.tail) * slow * 1.4;
    po.tail = this.tail;
    // Eyes.
    this.blink -= dt; if (this.blink < -0.13) this.blink = 1.5 + Math.random() * 3.5;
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
      po.leaf = [this.leaf[0], this.leaf[1], 0.5 - fall * 0.7 + sway - this.tail * 0.6 - this.hair[0] * 0.7, -0.5 + fall * 0.6 + sway - this.tail * 0.45 - this.hair[0] * 0.7];
      po.used = [s.busy > 0 ? 1 : 0, s.busy > 1 ? 1 : 0]; po.spread = this.spread; po.lit = 1;
      po.arm = aiming ? s.aim : -0.35 + Math.sin(t * 2) * 0.03;
      this.chain(dt, s, 7, 0.1, this.hipX + Math.sin(this.lean) * 0.36 - 0.1, this.hipY + Math.cos(this.lean) * 0.36 + 0.02, 5, 30, 3);
      this.updateVine(dt, s);
    } else {
      this.on += ((s.lit ? 1 : 0) - this.on) * (1 - Math.exp(-dt * 12)); po.lit = this.on;
      // The sword is heavy: it swings after the hand.
      let w = want.arm; while (w - this.armA > Math.PI) w -= Math.PI * 2; while (w - this.armA < -Math.PI) w += Math.PI * 2;
      const q = Math.min(dt, 0.03);
      this.armV += ((w - this.armA) * 170 - this.armV * 17) * q; this.armA += this.armV * q;
      if (cutting) {
        const [a0, a1] = CUT[s.act], e = cutAt(s.act, s.actT), tail = a0 + (a1 - a0) * Math.max(0, cutAt(s.act, s.actT - 0.24));
        // Afterwards the blade settles on its own.
        if (s.actT < 0.6 || s.act === 5) { this.armA = a0 + (a1 - a0) * e; this.armV = 0; }
        po.cut = [tail, a0 + (a1 - a0) * e, s.actT < 0.05 ? 0 : s.actT < 0.14 ? (s.actT - 0.05) / 0.09 : Math.max(0, 1 - (s.actT - 0.32) / 0.34)];
      }
      po.arm = this.armA;
      this.chain(dt, s, 11, 0.128, this.hipX + Math.sin(this.lean) * 0.54 - 0.08, this.hipY + Math.cos(this.lean) * 0.54, 9 + Math.min(30, speed * 4), s.ground && speed < 1 ? 24 : 11, 34);
    }
    this.mesh.position.set(s.x, s.y + H / 2 - FEET, 0);
    const turn = f * Math.max(0.6, Math.abs(this.flip)), grow = 0.35 + 0.65 * ease(this.pop), big = this.squash;
    this.mesh.scale.x = turn < 0 ? -1 : 1;
    this.head.set(s.x + hx * f, s.y + hy * this.squash);
    this.halo.position.set(this.head.x + 0.12 * f, this.head.y + 0.15, 0); this.haloOn.value = B ? 0 : this.on * (0.9 + 0.1 * Math.sin(t * 11)); this.halo.visible = !B && this.on > 0.02;
    this.mat.uniforms.uFlash.value = s.hurt > 0.75 ? (s.hurt - 0.75) * 3.4 : 0;
    this.mat.uniforms.uA.value = s.hurt > 0 && s.hurt < 0.75 && Math.sin(t * 48) > 0.2 ? 0.45 : 1;
    // Drawing costs far more than moving the drawing: on slow devices the two heroes take turns.
    const still = this.thrifty && s.ground && Math.abs(s.vx) < 0.2 && !s.act && this.squash > 0.98 && Math.abs(this.flip) > 0.98;
    if (!this.thrifty || this.turnOf % (still ? 4 : 2) === this.id) this.drawPose((Math.abs(turn) / big) * grow, big * grow);
    this.turnOf++;
    // Ghosts of a dash.
    this.ghostIn -= dt;
    if ((s.dash || (s.zip && speed > 14)) && this.ghostIn <= 0) { this.ghostIn = 0.032; const g = this.ghosts.reduce((a, b) => (b.left < a.left ? b : a), this.ghosts[0]); if (g) { g.left = 1; g.mesh.position.copy(this.mesh.position); g.mesh.scale.copy(this.mesh.scale); } }
    for (const g of this.ghosts) { g.left = Math.max(0, g.left - dt * 4.6); g.mesh.visible = g.left > 0; (g.mesh.material as THREE.ShaderMaterial).uniforms.uA.value = g.left * 0.5; }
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

  /** Cloth: a chain of n points from the neck, blown back by `blow`, pulled down by `heavy`, fluttering. Kept in world space. */
  private chain(dt: number, s: HeroLook, n: number, L: number, nx: number, ny: number, blow: number, heavy: number, flutter: number) {
    const ax = s.x + nx * s.face, ay = s.y + ny * this.squash, t = this.shared.uTime.value;
    if (this.sp.length !== n || l2(this.sp[0].x - ax, this.sp[0].y - ay) > 3) this.sp = Array.from({ length: n }, (_, i) => ({ x: ax - s.face * i * L * 0.7, y: ay - i * L * 0.7, px: ax - s.face * i * L * 0.7, py: ay - i * L * 0.7 }));
    const k = Math.min(0.033, dt), wind = this.shared.uWind.value, live = flutter * (0.35 + Math.min(1.4, l2(s.vx, s.vy) * 0.12));
    for (let i = 1; i < n; i++) {
      const p = this.sp[i], vx = (p.x - p.px) * 0.92, vy = (p.y - p.py) * 0.92;
      p.px = p.x; p.py = p.y;
      p.x += vx + (-s.face * blow + wind * 7 * Math.sin(t * 2 + i * 0.5)) * k * k;
      p.y += vy + (-heavy + Math.sin(t * (flutter > 9 ? 13 : 11) - i * 0.85) * live * (flutter > 9 ? 1.6 : 1)) * k * k;
    }
    this.sp[0].x = ax; this.sp[0].y = ay;
    for (let j = 0; j < 4; j++) for (let i = 1; i < n; i++) { const a = this.sp[i - 1], b = this.sp[i], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1e-4, e = (d - L) / d; if (i === 1) { b.x -= dx * e; b.y -= dy * e; } else { a.x += dx * e * 0.5; a.y += dy * e * 0.5; b.x -= dx * e * 0.5; b.y -= dy * e * 0.5; } }
    this.pose.cloth = this.sp.map((p) => [(p.x - s.x) * s.face, (p.y - s.y) / this.squash] as Pt);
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
  remesh() { this.mesh.geometry = plane(W, H); for (const g of this.ghosts) g.mesh.geometry = this.mesh.geometry; this.halo.geometry = plane(3, 3); }

  dispose() { for (const m of this.mats) m.dispose(); this.tex.dispose(); this.trail.dispose(); this.vine?.dispose(); this.group.removeFromParent(); }
}
const l2 = (x: number, y: number) => Math.hypot(x, y);
const ease = (t: number) => { const k = t - 1; return 1 + 2.7 * k * k * k + 1.7 * k * k; };
