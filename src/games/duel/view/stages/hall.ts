/**
 * Crown Hall: the arena of the Crown Circuit, full to the last seat. Behind
 * the ring wall: tiers of people who follow the fight, two great screens with
 * the fighters' marks and health, a crown of gilded iron that hangs over the
 * middle and comes apart, moving lights, lasers and flame.
 *   calm    house lights low, warm; the crowd sits and mutters
 *   tense   the lights start to move, people get to their feet
 *   climax  the whole show: lasers, sweeping heads, flames, everybody up
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../../platform/render/renderCore';
import type { ArenaFrame, ArenaLook, Cast, Cue } from '../arena';
import { BLINK, along, beacons, crackedCrown, crowd, markStrip, panels, plumes, type Beacon, type Beacons, type Crowd, type Panel, type Plumes, type Stand } from '../scenery';
import { CELL, rng } from '../sprites';
import { SetKit, tex, type Bake, type Lamp } from '../stagekit';
import { Base, BURST, C, EMBER, FAR_SPARK, P, Parts, SIDES, finish, step01, times } from './base';

const CROWN_L = 0, CROWN_R = 1, HEADS = 2, NHEAD = 9, PARTS = HEADS + NHEAD;
const JETS = [-7.4, -2.6, 2.6, 7.4], HEAD_Y = 6.9, HEAD_Z = -5.2;

export class Hall extends Base {
  look: ArenaLook = {
    keyDir: new THREE.Vector3(0.25, -0.9, -0.5), keyColor: '#fff0d8', keyIntensity: 2.8,
    sky: '#a088c0', ground: '#6a2030', hemiIntensity: 0.9,
    rimDir: new THREE.Vector3(-0.4, -0.5, 0.8), rimColor: '#ffb040', rimIntensity: 3.6,
    edge: '#ffcf7a', edgeStrength: 0.7, background: '#0a0510',
    env: ['#3a2440', '#c08840', '#2a0f18'], finish: finish({ warmth: 0.04, bloom: 0.55 }), exposure: 1.05, dust: '#a8947c', spark: '#ffe0a0',
    intro: { from: [-5, 7.4, 8], at: [1.5, 4.6, -16] },
  };
  private parts = new Parts(PARTS);
  private gold = C('#ffc860'); private white = C('#fff0d0'); private blue = C('#6f9cff'); private crimson = C('#ff3048'); private violet = C('#b060ff'); private fire = C('#ff9030'); private tint = C('#ffffff');
  private spotX = new Float32Array([-2, 2]);
  private people: Crowd; private shots: Beacons; private flows: Plumes; private confetti: ReturnType<Base['drift']>;
  private show = { value: new THREE.Vector4(1, 1, 0, 0) }; private pose = { value: new THREE.Vector4() };
  private open = 0; private turn = 0; private jet = [0, 0, 0, 0]; private jetT = 6;
  private wash: THREE.Color[];

  constructor(core: RenderCore, cast: Cast) {
    super(core, cast);
    const { bin, u, low } = this;
    this.wash = [this.crimson, this.gold, this.blue, this.violet];
    this.fog('#241236', 13, 0.022, '#3a1838'); u.uHot.value.set('#ffd8c8');
    this.shed = { y: 6, z: -3, sparks: 9, dust: C('#8a7868'), spark: C('#ffd070') };
    const lamps: Lamp[] = [
      { p: [0, 5.2, -9], c: '#ffb040', r: 4, k: 1.6 }, { p: [-8.5, 4, -6], c: '#ff3048', r: 3.6, k: 1.3 }, { p: [8.5, 4, -6], c: '#4f7cff', r: 3.6, k: 1.3 },
      { p: [0, 6, 1], c: '#ffe8c0', r: 5, k: 1.3 }, { p: [-13, 4, -4], c: '#ff5a68', r: 4, k: 0.9 }, { p: [13, 4, -4], c: '#7f8cff', r: 4, k: 0.9 }, { p: [0, 8, -18], c: '#a060ff', r: 8, k: 0.8 },
    ];
    const bake: Bake = { sky: '#6a5890', ground: '#5a1c28', amb: 0.34, dir: new THREE.Vector3(0.1, -0.9, -0.4), key: '#ffd8a0', keyK: 0.4, lamps };
    const k = new SetKit(bin, u, this.low), stone = P('#7a6a74'), gold = P('#c8963c', 'panel'), dark = P('#2c2234');

    // ---- ring wall, tiers, galleries
    k.box(P('#4a2c3c', 'panel'), 0, 0, -6.5, 50, 0.95, 0.5); k.box(gold, 0, 0.95, -6.5, 50, 0.12, 0.7); k.box(P('#ffb040', 'plain', 3, 0.3), 0, 0.16, -6.23, 50, 0.05, 0.02);
    for (let x = -21; x <= 21; x += 3) { k.box(gold, x, 0, -6.3, 0.22, 0.95, 0.2); k.box(P('#5a1420', 'panel'), x + 1.5, 0.3, -6.24, 1.9, 0.46, 0.03); }
    for (let i = 0; i < 7; i++) k.box(dark, 0, 0, -8.1 - i * 1.0, 54, 0.45 + i * 0.42, 1.0);
    k.box(P('#3a2838', 'panel'), 0, 2.7, -15, 54, 1.35, 0.7); k.box(gold, 0, 4.05, -14.9, 54, 0.12, 0.9); k.box(gold, 0, 2.62, -14.9, 54, 0.1, 0.8);
    for (let i = 0; i < 6; i++) k.box(dark, 0, 3.2, -15.9 - i * 1.0, 54, 0.8 + i * 0.6, 1.0);
    k.box(P('#30203c', 'panel'), 0, 0, -23.4, 64, 20, 0.6);
    // Arches along the back, lit from inside; the roof's ribs meet over the middle.
    for (let i = -4; i <= 4; i++) { const x = i * 6.4; k.box(stone, x - 3.2, 7, -22.6, 0.8, 7, 0.8); k.add(new THREE.TorusGeometry(2.5, 0.22, 5, 14, Math.PI), stone, x, 9, -22.6); k.add(new THREE.TorusGeometry(2.25, 0.05, 4, 14, Math.PI), P('#ffb040', 'plain', 2.4, 0.3), x, 9, -22.4); k.box(P(i % 2 ? '#5a2c7c' : '#7c2440', 'plain', 0.5, 0.3), x, 7, -22.9, 4.6, 3.4, 0.1); }
    for (let i = -5; i <= 5; i++) k.bar(P('#5a4460', 'panel'), [i * 5.2, 9.5, -22], [i * 1.6, 12.5, -6], 0.16, 5);
    // Pillars with gilded bands, statues of nobody in particular on brackets.
    for (const x of [-15.4, -9.6, 9.6, 15.4]) { k.cyl(stone, x, 0, -7.7, 0.72, 0.6, 12.5, 16); k.cyl(gold, x, 0, -7.7, 0.95, 0.85, 0.5, 16); k.cyl(gold, x, 7.6, -7.7, 0.66, 0.8, 0.35, 16); k.cyl(gold, x, 3.2, -7.7, 0.72, 0.72, 0.14, 16); k.cyl(gold, x, 3.6, -7.7, 0.7, 0.7, 0.07, 16); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; k.bar(P('#5a4a56'), [x + Math.cos(a) * 0.68, 0.5, -7.7 + Math.sin(a) * 0.68], [x + Math.cos(a) * 0.62, 7.6, -7.7 + Math.sin(a) * 0.62], 0.05, 4); } }
    // Lighting rig: two box trusses.
    for (const [y, z] of [[7.3, HEAD_Z], [8.8, -11]] as const) { for (const [dy, dz] of [[0, 0], [0.45, 0], [0.22, 0.4]]) k.bar(P('#6a6078', 'panel'), [-17, y + dy, z + dz], [17, y + dy, z + dz], 0.05, 5); for (let x = -17; x < 17; x += 1.1) { k.bar(P('#6a6078'), [x, y, z], [x + 0.55, y + 0.45, z], 0.025, 3); k.bar(P('#6a6078'), [x + 0.55, y + 0.45, z], [x + 1.1, y, z], 0.025, 3); } }
    // Frames of the two screens and what holds them; speaker stacks; flame pots on the wall.
    for (const s of [-1, 1]) {
      k.at(s * 5.7, 4.75, -11.1, 0, -s * 0.16, 0, () => { k.box(P('#201828', 'panel'), 0, -1.6, -0.2, 5.3, 3.2, 0.3); for (const y of [-1.62, 1.5]) k.box(gold, 0, y, 0.02, 5.5, 0.12, 0.2); for (const x of [-2.7, 2.7]) k.box(gold, x, -1.6, 0.02, 0.12, 3.2, 0.2); for (const x of [-1.8, 1.8]) k.bar(P('#50485c'), [x, 1.6, 0], [x, 4.4, 0], 0.04, 4); });
      k.at(s * 12.6, 0, -6, 0, -s * 0.2, 0, () => { for (let i = 0; i < 4; i++) { k.box(P('#17121e', 'panel'), 0, 1.1 + i * 0.92, 0, 1.5, 0.86, 0.9); k.cyl(P('#3a3246'), -0.36, 1.53 + i * 0.92, 0.46, 0.28, 0.2, 0.06, 12, Math.PI / 2); k.cyl(P('#3a3246'), 0.36, 1.53 + i * 0.92, 0.46, 0.28, 0.2, 0.06, 12, Math.PI / 2); } });
    }
    for (const x of JETS) { k.cyl(P('#2a2230', 'panel'), x, 1.07, -6.5, 0.24, 0.3, 0.22, 12); k.cyl(P('#ff9030', 'plain', 2), x, 1.27, -6.5, 0.2, 0.2, 0.03, 12); }
    for (const x of [-1.2, 1.2]) k.bar(P('#8a7040', 'panel'), [x, 5.7, -10], [x * 0.3, 8.8, -11], 0.03, 4);
    this.put(k.build(bake));

    // ---- everything that moves: the great crown in two halves, and the moving heads
    const m = new SetKit(bin, u, this.low), rich = P('#e0a83c', 'panel');
    for (const [i, s] of [[CROWN_L, -1], [CROWN_R, 1]] as const) {
      m.now = i;
      const arc = (y: number, R: number, r: number, p = rich) => m.add(new THREE.TorusGeometry(R, r, 7, 18, Math.PI - 0.12), p, 0, y, 0, Math.PI / 2, 0, -s * Math.PI / 2 + 0.06);
      arc(-0.45, 1.15, 0.13); arc(-0.1, 1.15, 0.07); arc(-0.28, 1.13, 0.05, P('#ff4860', 'plain', 2.4, 0.4));
      for (let j = 0; j < 4; j++) { const a = -Math.PI / 2 + 0.25 + j * 0.88, x = Math.cos(a) * 1.15 * s, z = Math.sin(a) * 1.15, h = j % 2 ? 0.75 : 1.15; m.at(x, -0.1, z, 0, -a * s, 0, () => { m.add(new THREE.ConeGeometry(0.3, h, 4), rich, s * 0.04, h / 2, 0, 0, 0, -s * 0.12, 1, 1, 0.45); m.add(new THREE.SphereGeometry(0.1, 8, 6), P('#fff0c0', 'plain', 2.6, 0.4), s * (0.04 + h * 0.12), h + 0.05, 0); }); }
    }
    for (let i = 0; i < NHEAD; i++) { m.now = HEADS + i; m.cyl(P('#2a2232', 'panel'), 0, -0.62, 0, 0.24, 0.17, 0.6, 12); m.cyl(P('#8a7c98', 'panel'), 0, -0.64, 0, 0.27, 0.27, 0.08, 12); m.cyl(P('#fff4e0', 'plain', 5), 0, -0.66, 0, 0.2, 0.2, 0.02, 12); }
    this.put(m.build({ ...bake, free: true, amb: 0.7, dir: new THREE.Vector3(0.2, -0.6, -0.7), key: '#ffe8c0', keyK: 0.9, lamps: [] }, undefined, this.parts.m));

    // ---- the people
    const stands: Stand[] = [
      { x0: -17, x1: 17, y: 0.42, z: -7.5, rows: low ? 5 : 7, dy: 0.42, dz: 1.0, step: 0.66, size: 1.25, lum: 1 },
      { x0: -20, x1: 20, y: 3.75, z: -15.5, rows: low ? 3 : 6, dy: 0.6, dz: 1.0, step: 0.74, size: 1.3, lum: 0.72 },
    ];
    this.people = this.put(crowd(core, bin, u, stands)); this.people.colours.value = cast.colours.map((c) => c.clone().multiplyScalar(0.8));

    // Phones, cameras, lamps in the galleries.
    const q = rng(61), points: Beacon[] = [];
    for (const s of stands) for (let i = 0; i < (low ? 26 : 70); i++) { const j = Math.floor(q() * s.rows), x = s.x0 + q() * (s.x1 - s.x0); points.push({ p: [x, s.y + j * s.dy + s.size * (0.78 + q() * 0.2), s.z - j * s.dz + 0.15], c: q() < 0.7 ? '#fff2dc' : '#a8c4ff', s: 0.34, k: 1.3, mode: BLINK.phone }); }
    for (let i = -4; i <= 4; i++) points.push({ p: [i * 6.4, 9.4, -21.8], c: i % 2 ? '#b060ff' : '#ff5070', s: 7, k: 0.35 });
    this.lights(points);
    const flashes: Beacon[] = []; for (const s of stands) for (let i = 0; i < 90; i++) { const j = Math.floor(q() * s.rows); flashes.push({ p: [s.x0 + q() * (s.x1 - s.x0), s.y + j * s.dy + s.size * 0.85, s.z - j * s.dz + 0.2], c: '#eef4ff', s: 1.7, k: 3, mode: BLINK.camera }); }
    this.shots = this.put(beacons(bin, u, flashes));

    // ---- screens, the ribbon of light along the gallery, banners
    const signs: Panel[] = [{ p: [-5.7, 4.72, -10.96], w: 5.1, h: 2.95, ry: 0.16, mode: 0, seed: 0 }, { p: [5.7, 4.72, -10.96], w: 5.1, h: 2.95, ry: -0.16, mode: 1, seed: 1 }];
    for (let i = -3; i <= 3; i++) signs.push({ p: [i * 7.6, 3.4, -14.6], w: 7.6, h: 0.9, mode: 2, seed: i });
    const own = { uMarks: { value: markStrip(bin, cast.marks) }, uShow: this.show, uPose: this.pose, uA: { value: cast.colours[0] }, uB: { value: cast.colours[1] } };
    this.put(panels(bin, u, signs, SCREEN, own, false, 'uniform sampler2D uMarks; uniform vec4 uShow, uPose; uniform vec3 uA, uB;'));
    this.banners();

    this.flows = this.put(plumes(bin, u, JETS.map((x) => ({ p: [x, 1.25, -6.5] as [number, number, number], w: 1.5, h: 4.4, foot: 0.2, lo: '#ffc860', hi: '#e03808', a: 1, v: 9, light: 1 })))); this.flows.on.fill(0);

    this.barriers(bake, (b) => { for (const z of [-5.4, -2.6, 0.2, 3.0]) { b.cyl(P('#c8963c', 'panel'), 0, 0, z, 0.26, 0.18, 0.2, 14); b.cyl(P('#c8963c', 'panel'), 0, 0.2, z, 0.08, 0.08, 1.35, 10); b.add(new THREE.SphereGeometry(0.15, 12, 8), P('#ffcf6a', 'panel'), 0, 1.6, z); } for (const y of [0.55, 0.95, 1.35]) for (const z of [-5.4, -2.6, 0.2]) b.cable(P(y === 0.95 ? '#e8e0d8' : '#c01c34'), [0, y, z], [0, y, z + 2.8], 0.05, 0.05); });

    const marble = tex(bin, 1024, 512, (g, w, h) => {
      const q2 = rng(21); g.fillStyle = '#3a2c3c'; g.fillRect(0, 0, w, h);
      for (let x = 0; x < 8; x++) for (let y = 0; y < 4; y++) { const s = w / 8, v = (x + y) % 2; g.fillStyle = v ? '#4a3a48' : '#2c2032'; g.fillRect(x * s + 1.5, y * s + 1.5, s - 3, s - 3); }
      for (let i = 0; i < 60; i++) { let x = q2() * w, y = q2() * h, a = q2() * 6.28; g.strokeStyle = `rgba(230,200,190,${0.05 + q2() * 0.12})`; g.lineWidth = 0.6 + q2() * 2; g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 14; j++) { a += (q2() - 0.5) * 0.9; x += Math.cos(a) * 14; y += Math.sin(a) * 14; g.lineTo(x, y); } g.stroke(); }
      g.strokeStyle = 'rgba(200,150,60,.55)'; g.lineWidth = 3; for (let x = 0; x <= 8; x += 2) { g.beginPath(); g.moveTo(x * w / 8, 0); g.lineTo(x * w / 8, h); g.stroke(); }
    });
    this.ground({ map: marble, tile: [12, 6], tint: '#c8b4b8', gloss: 0.85, puddles: 0, rough: 0.025, sheen: '#2a1830', zFar: -6.4, mirrors: [
      { p: [-5.7, 4.7, -10.9], c: `#${cast.colours[0].getHexString()}`, r: 1.4, k: 0.7 }, { p: [5.7, 4.7, -10.9], c: `#${cast.colours[1].getHexString()}`, r: 1.4, k: 0.7 }, { p: [0, 5, -10], c: '#ffb840', r: 1, k: 1 }, { p: [-2.4, 6.8, -5], c: '#c0d0ff', r: 0.3, k: 2.4 }, { p: [2.4, 6.8, -5], c: '#ffd890', r: 0.3, k: 2.4 }, { p: [-7.2, 6.8, -5], c: '#ffd890', r: 0.3, k: 2.4 }, { p: [7.2, 6.8, -5], c: '#ffd890', r: 0.3, k: 2.4 },
    ] }, bake);
    this.drift({ n: 90, c: '#ffd890', k: 1.6, box: [-10, 0, -6, 10, 7, 2.5], v: [0.12, -0.15, 0], swirl: 0.2, size: 0.03 });
    this.confetti = this.drift({ n: 420, c: '#fff', k: 1.25, box: [-11, 0, -8, 11, 8.5, 2.2], v: [0.15, -1.7, 0], swirl: 0.35, size: 0.13, flakes: ['#ffc850', `#${cast.colours[0].getHexString()}`, `#${cast.colours[1].getHexString()}`] }); this.confetti.amount = 0;
    this.foreground([...along([{ cell: 0, y: -1.06, w: 0.9, h: 1.0, rate: 1.7 }, { cell: 1, y: -1.05, w: 0.6, h: 2.1, rate: 1.6 }, { cell: 2, y: -1.08, w: 0.95, h: 1.1, rate: 1.7 }], 1.9), ...along([{ cell: 0, y: -1.2, w: 0.75, h: 0.52, rate: 1.9, edge: 'low' }, { cell: 0, y: -1.25, w: 0.7, h: 0.55, rate: 2, edge: 'low', flip: true }], 1.7), { cell: 3, x: -1.8, y: 0.38, w: 1.3, h: 0.75, rate: 1.4, edge: 'top', sway: 1 }, { cell: 3, x: 2, y: 0.38, w: 1.3, h: 0.75, rate: 1.4, edge: 'top', sway: 1, flip: true }], '#ffb868', FORE);
  }

  private banners() {
    const { bin, u } = this;
    const flag = tex(bin, 512, 512, (g, w, h) => {
      for (let i = 0; i < 2; i++) {
        const X = i * w / 2, W = w / 2; const gr = g.createLinearGradient(X, 0, X + W, 0); gr.addColorStop(0, i ? '#1a1238' : '#5c0c1c'); gr.addColorStop(0.5, i ? '#33246a' : '#a01830'); gr.addColorStop(1, i ? '#1a1238' : '#5c0c1c'); g.fillStyle = gr; g.fillRect(X, 0, W, h);
        for (let j = 0; j < 90; j++) { g.fillStyle = `rgba(${j % 2 ? 0 : 255},${j % 2 ? 0 : 220},${j % 2 ? 0 : 200},.035)`; g.fillRect(X + (j * 37) % W, 0, 2, h); }
        g.strokeStyle = '#e0aa48'; g.lineWidth = 9; g.strokeRect(X + 14, -20, W - 28, h - 10); g.lineWidth = 3; g.strokeRect(X + 26, -20, W - 52, h - 24);
        crackedCrown(g, X + W / 2, h * 0.4, 74, '#ffcf6a');
        g.fillStyle = '#e0aa48'; for (const y of [0.62, 0.7, 0.78]) { g.beginPath(); g.moveTo(X + W / 2 - 60, h * y); g.lineTo(X + W / 2, h * (y + 0.06)); g.lineTo(X + W / 2 + 60, h * y); g.lineTo(X + W / 2, h * (y + 0.035)); g.fill(); }
      }
    }, false);
    const bp: number[] = [], bu: number[] = [], bi: number[] = [];
    const banner = (x: number, y: number, z: number, w: number, h: number, v: number) => { const b = bp.length / 3, n = 8; for (let i = 0; i <= n; i++) for (let j = 0; j < 3; j++) { const e = i === n && j === 1 ? 0.35 : 0; bp.push(x + (j / 2 - 0.5) * w, y - (i / n) * h - e, z); bu.push((v + j / 2) / 2, 1 - i / n); } for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) { const a = b + i * 3 + j; bi.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); } };
    for (const [x, v] of [[-9.6, 0], [9.6, 1], [-15.4, 1], [15.4, 0]] as const) banner(x, 7.4, -6.85, 1.7, 4.2, v);
    for (const [x, v] of [[-12.5, 1], [12.5, 0]] as const) banner(x, 8.6, -10.8, 2.0, 4.4, v);
    const geo = bin.add(new THREE.BufferGeometry()); geo.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(bu, 2)); geo.setIndex(bi);
    const flags = this.put(new THREE.Mesh(geo, bin.add(new THREE.ShaderMaterial({
      uniforms: { ...u, map: { value: flag } }, side: THREE.DoubleSide,
      vertexShader: 'uniform float uTime, uHeat; varying vec2 vUv; varying float vS; void main() { vUv = uv; vec3 p = position; float k = 1.0 - uv.y, a = 1.0 + uHeat * 0.4, w = sin(uTime * 1.5 * a + p.x * 1.3 + p.y * 0.9); p.z += w * 0.28 * k; p.x += sin(uTime * 0.9 + p.x) * 0.1 * k; vS = 0.95 + 0.35 * cos(uTime * 1.5 * a + p.x * 1.3 + p.y * 0.9) * k; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
      fragmentShader: 'uniform sampler2D map; uniform float uDim; uniform vec4 uCrown; varying vec2 vUv; varying float vS; void main() { vec3 t = texture2D(map, vUv).rgb; gl_FragColor = vec4(t * vS * (0.5 + 0.6 * vUv.y) * uDim + uCrown.rgb * t.r * 0.35, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
    }))));
    flags.frustumCulled = false;
  }

  protected live(f: ArenaFrame) {
    const { glow, dim, time: t, dt, mood } = f, P2 = this.parts, show = step01(0.5, 1.9, mood.heat), tense = step01(0.1, 1, mood.heat), ko = mood.koAge < 4 ? 1 - mood.koAge / 4 : 0, end = mood.endAge < 20, crown = mood.crown, party = Math.max(show, ko, end ? 1 : 0, crown, mood.fightAge < 1.5 ? 1 : 0);
    this.u.uPulse.value = 0.85 + 0.15 * Math.sin(t * 2) + 0.6 * party * Math.max(0, Math.sin(t * 7));
    for (let i = 0; i < 2; i++) this.spotX[i] += (f.heroX[i] - this.spotX[i]) * Math.min(1, dt * 3);

    // The people.
    const mv = this.people.mood.value; mv.x += (Math.min(1, mood.loud) - mv.x) * Math.min(1, dt * 6); const up = ko > 0.15 || end ? 1 : show * 0.5 + crown * 0.4; mv.y += (up - mv.y) * Math.min(1, dt * 5); if (mv.w < 60) mv.w += dt * 13;
    this.shots.flash.value = 0.004 + 0.02 * tense + 0.05 * mood.loud * mood.loud + (ko > 0.4 || crown > 0.3 ? 0.14 : 0); this.shots.px.value = this.lamps!.px.value;
    this.show.value.set(mood.hp[0], mood.hp[1], mood.loud, crown > 0.2 ? 1 + mood.crownWho : 0);
    this.pose.value.set(party, end && mood.winner >= 0 ? 1 + mood.winner : 0, ko, mood.fightAge < 1.2 ? 1 - mood.fightAge / 1.2 : 0);

    // The great crown turns; it comes apart as the fight does, and light pours out of the crack.
    this.turn += dt * (0.25 + 0.5 * tense + 1.4 * Math.max(crown, ko)); const goal = 0.05 + 0.14 * tense + 0.3 * show + 0.45 * Math.max(ko, crown * 0.8, end ? 0.7 : 0); this.open += (goal - this.open) * Math.min(1, dt * 4);
    const sway = Math.sin(t * 0.8) * 0.03, cy = 4.9 + Math.sin(t * 0.6) * 0.06, ang = Math.sin(this.turn) * 0.55, ca = Math.cos(ang), sa = Math.sin(ang), o = this.open;
    P2.set(CROWN_L, -o * ca, cy, -10 + o * sa, 0, ang, sway + o * 0.35); P2.set(CROWN_R, o * ca, cy, -10 - o * sa, 0, ang, sway - o * 0.35);
    this.tint.copy(this.gold); if (crown > 0.05) this.tint.lerp(mood.crownC, crown);
    glow.put(CELL.dot, 0, cy + 0.1, -10, 5 + 5 * o, 4 + 4 * o, 0, this.tint, (0.35 + o) * (0.4 + 0.6 * dim)); glow.put(CELL.flare, 0, cy, -9.9, 3 + 9 * o, 1.4 + 6 * o, Math.PI / 2, this.tint, Math.min(1, o * 1.6), 2.4);
    if (o > 0.2) for (let i = 0; i < 3; i++) { const a = t * 0.7 + i * 2.1; this.beams.add(0, cy, -10, 0.1, Math.cos(a) * 9, cy - 5.5, -7 + Math.sin(a) * 3, 1.6, this.tint, 0.4 * o, 0.9); }

    // Follow spots on the heroes.
    for (let i = 0; i < 2; i++) { const x = i ? 5.4 : -5.4; this.beams.add(x, 7.2, -3.4, 0.16, this.spotX[i], 0, 0, 1.5, this.white, 0.36 * (0.35 + 0.65 * dim), 0.7); glow.put(CELL.dot, this.spotX[i], 0.02, 0, 3.6, 2.2, 0, this.white, 0.2 * dim, 1, true); }
    // Moving heads: they idle, then search, then dance; an art or a win paints them all one colour.
    const speed = 0.35 + 0.5 * tense + 1.1 * show;
    for (let i = 0; i < NHEAD; i++) {
      const x = (i - (NHEAD - 1) / 2) * 2.1, ph = i * 0.7 + (i % 2) * 1.4, focus = Math.max(crown, ko, end ? 0.4 : 0);
      let ax = Math.sin(t * speed + ph) * (0.25 + 0.4 * party), az = 0.35 + 0.45 * Math.sin(t * speed * 0.8 + ph * 1.7) * party;
      const tx = crown > 0.2 ? mood.crownX : this.spotX[mood.winner === 1 ? 1 : 0]; ax += (Math.atan2(tx - x, 7) - ax) * focus * 0.8;
      const L = 8.4, bx = x + Math.sin(ax) * L, by = HEAD_Y - Math.cos(ax) * Math.cos(az) * L, bz = HEAD_Z - Math.sin(az) * L;
      P2.set(HEADS + i, x, HEAD_Y + 0.3, HEAD_Z, az, 0, ax);
      this.tint.copy(crown > 0.2 ? mood.crownC : end && mood.winner >= 0 ? this.cast.colours[mood.winner] : this.wash[(i + Math.floor(t * 0.25 * (1 + show * 3))) % 4]);
      if (!this.low || i % 2 === 0) this.beams.add(x, HEAD_Y - 0.3, HEAD_Z, 0.14, bx, by, bz, 0.95, this.tint, (0.2 + 0.32 * party) * (0.35 + 0.65 * dim) * (1 - 0.85 * mood.hush) * (show > 0.8 && Math.sin(t * 13 + i) < -0.4 ? 0.2 : 1), 1);
      glow.put(CELL.flare, x, HEAD_Y - 0.35, HEAD_Z + 0.25, 1.9, 1.1, 0, this.tint, (0.4 + 0.5 * party) * dim, 1.6);
    }
    // Laser fans from both sides.
    const las = this.low ? 0 : (1 - mood.hush) * Math.max(show, crown * 0.8, end ? 1 : 0) * (Math.sin(t * 0.55) > -0.5 || crown > 0.2 ? 1 : 0);
    if (las > 0.02) for (const s of SIDES) for (let i = 0; i < 6; i++) { const a = 0.25 + (i / 5) * (0.55 + 0.3 * Math.sin(t * 0.9)) + 0.2 * Math.sin(t * 1.3 + s); this.tint.copy(crown > 0.2 ? mood.crownC : s < 0 ? this.cast.colours[0] : this.cast.colours[1]); this.beams.add(s * 12.6, 4.9, -7, 0.045, s * 12.6 - s * Math.cos(a) * 30, 3.6 + (a - 0.55) * 17, -9 - i * 0.4, 0.06, this.tint, 0.85 * las, 0, 1); }

    // Flame: on cue, and in the full show every few seconds.
    if (show > 0.6 && (this.jetT -= dt) < 0) { this.jetT = 3.5 + Math.random() * 4; const w = Math.floor(Math.random() * 3); for (let i = 0; i < 4; i++) if (w === 0 || i % 2 === w - 1) this.jet[i] = 0.7; }
    for (let i = 0; i < 4; i++) { this.jet[i] = Math.max(0, this.jet[i] - dt); const k = Math.min(1, this.jet[i] * 3); this.flows.on[i] = k; if (k > 0.02) { glow.put(CELL.dot, JETS[i], 2.6, -6.3, 7 * k, 7.5 * k, 0, this.fire, 0.55 * k * dim); glow.emit(EMBER, JETS[i], 2.4, -6.3, times(20 * k, dt), this.fire, 1.57, 1.5); } }
    this.confetti.amount += ((end ? 1 : 0) - this.confetti.amount) * Math.min(1, dt * 2.5); if (!end) this.confetti.amount = 0;
    if (end && Math.random() < dt * 2.2) this.fountain(f, Math.random() < 0.5 ? -1 : 1);
    if (this.flash > 0) { const q = this.flash * this.flash * 0.09; this.u.uFlash.value.setRGB(q * 1.2, q, q * 0.7); } else this.u.uFlash.value.setRGB(0, 0, 0);
    this.gain = this.flash * 0.3;
  }

  /** Sparks thrown up from behind the wall. */
  private fountain(f: ArenaFrame, side: number) { for (const x of [5, 10]) { f.glow.emit(FAR_SPARK, side * x, 1.2, -6.8, this.low ? 6 : 14, this.gold, 1.57, 0.42); f.glow.emit(BURST, side * x, 1.4, -6.6, this.low ? 5 : 12, this.white, 1.57, 1.1); } }
  private ripple(x: number) { const m = this.people.mood.value; m.z = x; m.w = 0; }
  private fireAll(s: number) { this.jet.fill(s); }

  cue(c: Cue, x: number, f: ArenaFrame) {
    switch (c) {
      case 'fight': this.fireAll(0.85); this.ripple(0); this.flash = 0.6; break;
      case 'blow': this.ripple(x); break;
      case 'crown': this.ripple(x); this.fireAll(0.6); break;
      case 'ko': this.ripple(x); this.fireAll(1.5); this.flash = 1; this.fountain(f, -1); this.fountain(f, 1); this.rumble = 0.3; break;
      case 'match': this.ripple(x); this.fireAll(1.2); break;
      default: break;
    }
  }
  bump(side: number, y: number, f: ArenaFrame) { super.bump(side, y, f); this.ripple(side * 9); this.fountain(f, side); }
  play(i: number) { if (i === 0) this.fireAll(1.4); else if (i === 1) this.ripple(0); }
}

/** Two great screens (a mark, a health bar, moving bands in the fighter's colour) and the ribbon along the gallery. */
const SCREEN = /* glsl */ `
  float t = uTime, party = uPose.x; vec3 A = uA, B = uB, c;
  if (mode > 1.5) {
    float x = q.x + seed * vAsp * 2.0, h = abs(x) / 30.0, side = step(0.0, x); vec3 k = mix(A, B, side), G = vec3(1.0, 0.7, 0.25); if (uPose.y > 0.5) k = uPose.y > 1.5 ? B : A; if (uShow.w > 0.5) k = uCrown.rgb * 1.4;
    float s = sign(x + 0.001), a = fract(abs(x) * 0.42 - t * (0.35 + 1.2 * party) + abs(q.y) * 0.28 ); c = k * 0.12 + k * smoothstep(0.5, 0.42, abs(a - 0.5) + 0.25) * 1.5 * step(abs(q.y), 0.72);
    c = mix(c, G * step(0.5, fract(x * 1.5 - t * 2.0 * s)) * 1.4, step(0.8, abs(q.y))); c += vec3(1.0) * uShow.z * uShow.z * step(0.86, hash1(floor(x * 5.0) + floor(t * 12.0))) * 0.8;
  } else {
    vec3 k = mode < 0.5 ? A : B; float hp = mode < 0.5 ? uShow.x : uShow.y, me = mode, mark = me; if (uShow.w > 0.5) { mark = uShow.w - 1.0; k = uCrown.rgb * 1.5; } if (uPose.y > 0.5) { mark = uPose.y - 1.0; k = mark < 0.5 ? A : B; }
    float low = smoothstep(0.42, 0.3, hp); c = k * (0.1 + 0.12 * (1.0 - length(q) * 0.5));
    // Bands sweep up behind the mark.
    float b = fract((q.y + abs(q.x) * 0.55) * 1.3 - t * (0.18 + 0.7 * party)); c += k * smoothstep(0.32, 0.0, abs(b - 0.5)) * 0.42;
    vec2 p = (q - vec2(0.0, 0.16)) / (0.74 + 0.05 * sin(t * 3.0) * (0.4 + party)); float ghost = 0.0; if (abs(p.x) < 1.0 && abs(p.y) < 1.0) { vec2 e = p * 0.5 + 0.5; float m = texture2D(uMarks, vec2((e.x + mark) * 0.25, e.y)).a; ghost = texture2D(uMarks, vec2((e.x + mark) * 0.25 + 0.006, e.y - 0.02)).a; c = mix(c * (1.0 - 0.6 * ghost), mix(k, vec3(1.0, 0.95, 0.85), 0.6) * (1.1 + 0.6 * party), m); }
    // The bar drains towards the middle of the hall, like the one on top of the picture.
    float w = vAsp - 0.22, x = (mode < 0.5 ? q.x : -q.x) / w * 0.5 + 0.5; float bar = box2(q + vec2(0.0, 0.76), vec2(w, 0.1)); c = mix(c, vec3(0.02), fill(bar - 0.035)); vec3 full = mix(vec3(1.0, 0.75, 0.25), vec3(1.0, 0.15, 0.08), low);
    c = mix(c, full * full * (1.25 + 0.7 * low * sin(t * 12.0)) * step(0.06, fract(x * 10.0)), fill(bar) * step(1.0 - hp, x));
    c += full * low * 0.25 * (0.5 + 0.5 * sin(t * 12.0)) * smoothstep(0.75, 1.0, max(abs(q.x) / vAsp, abs(q.y)));
    c += vec3(1.0, 0.9, 0.7) * uPose.w * 1.2;
  }
  vec2 g = fract(q * 30.0) - 0.5; c *= 0.72 + 0.5 * smoothstep(0.5, 0.2, max(abs(g.x), abs(g.y))); c *= 0.94 + 0.06 * sin(q.y * 40.0 - t * 12.0);
  return c * 1.15;`;

/** People by the ring with their arms up, a lamp stand, a camera on a crane, a bunch of ribbons. */
function FORE(g: CanvasRenderingContext2D, cell: number) {
  const dark = '#000', lit = '#b0b0b0';
  const line = (p: number[][], w: number, c = dark) => { g.strokeStyle = c; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.beginPath(); for (const [x, y] of p) g.lineTo(x, y); g.stroke(); };
  switch (cell) {
    case 0: for (const [x, s, up] of [[-0.5, 1, 1], [0.45, 0.88, 0]] as const) { g.fillStyle = dark; g.beginPath(); g.ellipse(x, 0.1, 0.21 * s, 0.26 * s, 0, 0, 7); g.fill(); g.beginPath(); g.moveTo(x - 0.5 * s, 1.2); g.quadraticCurveTo(x - 0.48 * s, 0.45, x, 0.4); g.quadraticCurveTo(x + 0.48 * s, 0.45, x + 0.5 * s, 1.2); g.fill(); g.strokeStyle = lit; g.lineWidth = 0.025; g.beginPath(); g.ellipse(x, 0.1, 0.2 * s, 0.25 * s, 0, 3.6, 5.8); g.stroke(); if (up) { line([[x + 0.4, 0.7], [x + 0.5, 0.0], [x + 0.36, -0.62]], 0.15); line([[x - 0.36, 0.7], [x - 0.44, 0.1], [x - 0.3, -0.45]], 0.14); } else line([[x + 0.36, 0.75], [x + 0.46, 0.15], [x + 0.4, -0.35]], 0.13); } break;
    case 1: line([[0, 1.2], [0, -0.75]], 0.13); line([[0.04, 1.2], [0.04, -0.75]], 0.02, lit); g.fillStyle = dark; for (let i = 0; i < 3; i++) { g.fillRect(-0.55, -1 + i * 0.36, 1.1, 0.3); g.fillStyle = '#fff'; g.fillRect(-0.42, -0.93 + i * 0.36, 0.34, 0.15); g.fillRect(0.08, -0.93 + i * 0.36, 0.34, 0.15); g.fillStyle = dark; } break;
    case 2: line([[-1, 1.1], [0.35, -0.35]], 0.12); line([[-0.8, 1.2], [0.42, -0.2]], 0.06); g.save(); g.translate(0.4, -0.45); g.rotate(-0.2); g.fillStyle = dark; g.fillRect(-0.3, -0.22, 0.75, 0.44); g.fillRect(0.4, -0.13, 0.25, 0.26); g.fillRect(-0.2, -0.38, 0.35, 0.18); g.fillStyle = lit; g.fillRect(-0.3, -0.22, 0.75, 0.03); g.fillStyle = '#ff0000'; g.beginPath(); g.arc(-0.2, -0.1, 0.045, 0, 7); g.fill(); g.restore(); break;
    case 3: { // a string of pennants
      const at = (k: number) => [-1.05 + k * 2.1, -0.75 + 0.75 * Math.sin(k * Math.PI)]; const p: number[][] = []; for (let i = 0; i <= 14; i++) p.push(at(i / 14)); line(p, 0.035);
      for (let i = 0; i < 9; i++) { const [x, y] = at((i + 0.5) / 9); g.fillStyle = dark; g.beginPath(); g.moveTo(x - 0.09, y); g.lineTo(x + 0.09, y); g.lineTo(x, y + 0.32); g.fill(); g.strokeStyle = lit; g.lineWidth = 0.02; g.beginPath(); g.moveTo(x - 0.08, y + 0.01); g.lineTo(x, y + 0.29); g.stroke(); }
      break;
    }
    default: break;
  }
}
