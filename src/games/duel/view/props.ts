/**
 * The things on a stage that fighters can use, drawn from `state.props`: a
 * satellite dish, a car door, a speaker (thrown); a fuel barrel, a coolant
 * canister (struck, they slide away and blow up); a steam vent, an arcing
 * coil, a spark jet (hazards in the floor).
 *
 * The simulation says where each one is and what it is doing; this file only
 * shows it. Cost: one draw call per kind of object on the stage, one for the
 * outline of whatever is within reach, and one for every sign on the floor
 * (danger zones, countdowns, steam, spark columns) together. Nothing is
 * allocated once the stage stands.
 */
import * as THREE from 'three';
import { STAGE_HALF, type DuelState, type PropSkin, type StageProp } from '../sim/types';
import type { ArenaLook } from './arena';
import type { Bin } from './bin';
import type { Fx } from './fx';
import { PROP_TIMES } from './proptimes';
import { CELL } from './sprites';
import { clothTexture } from './realkit';
import { FX_LIGHTS, REFLECT, type StageUniforms } from './stagekit';

// ---------------------------------------------------------------- shapes

/** Colour, and optionally: own glow, how shiny (above 0.85 it is bare metal, below it paint, rubber or wood), whether the glow follows the prop's heat (1) or is always on (0). */
interface Paint { c: string; glow?: number; shine?: number; heat?: number }

/** Collects simple solids into one geometry, with colours in the vertices and smooth outward directions for the outline. */
class Kit {
  private pos: number[] = []; private nor: number[] = []; private col: number[] = []; private mix: number[] = []; private out: number[] = [];
  private c = new THREE.Color();
  add(g0: THREE.BufferGeometry, p: Paint, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    const P = g.getAttribute('position'), N = g.getAttribute('normal');
    this.c.set(p.c);
    // Corners share one outward direction, so the outline has no gaps.
    const sum = new Map<string, THREE.Vector3>(), key = (i: number) => `${Math.round(P.getX(i) * 500)},${Math.round(P.getY(i) * 500)},${Math.round(P.getZ(i) * 500)}`;
    for (let i = 0; i < P.count; i++) { const k = key(i), v = sum.get(k) ?? new THREE.Vector3(); v.x += N.getX(i); v.y += N.getY(i); v.z += N.getZ(i); sum.set(k, v); }
    for (const v of sum.values()) v.normalize();
    for (let i = 0; i < P.count; i++) {
      const o = sum.get(key(i))!;
      this.pos.push(P.getX(i), P.getY(i), P.getZ(i)); this.nor.push(N.getX(i), N.getY(i), N.getZ(i)); this.out.push(o.x, o.y, o.z);
      this.col.push(this.c.r, this.c.g, this.c.b); this.mix.push(p.glow ?? 0, p.shine ?? 0.3, p.heat ?? 0);
    }
    g.dispose(); g0.dispose();
    return this;
  }
  box(p: Paint, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0) { return this.add(new THREE.BoxGeometry(w, h, d), p, x, y, z, rx, ry, rz); }
  cyl(p: Paint, x: number, y: number, z: number, r0: number, r1: number, h: number, seg = 18, rx = 0, ry = 0, rz = 0) { return this.add(new THREE.CylinderGeometry(r1, r0, h, seg), p, x, y, z, rx, ry, rz); }
  ring(p: Paint, x: number, y: number, z: number, R: number, r: number, rx = 0, seg = 24, tube = 6) { return this.add(new THREE.TorusGeometry(R, r, tube, seg), p, x, y, z, rx); }
  bar(p: Paint, a: [number, number, number], b: [number, number, number], r: number) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), g = new THREE.CylinderGeometry(r, r, A.distanceTo(B), 6);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
    const m = A.add(B).multiplyScalar(0.5);
    return this.add(g, p, m.x, m.y, m.z);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), f = (n: string, a: number[], k: number) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
    f('position', this.pos, 3); f('normal', this.nor, 3); f('aCol', this.col, 3); f('aMix', this.mix, 3); f('aOut', this.out, 3);
    return g;
  }
}

const UP = Math.PI / 2;
/** How each skin is built. Origin on the floor under its middle; `mid` = height of its middle; hazards are made 1 m to each side and stretched to their reach. */
const SKINS: Record<PropSkin, { mid: number; build: (k: Kit) => void }> = {
  // ---- thrown
  dish: { mid: 0.46, build: (k) => {
    const white: Paint = { c: '#a9adad', shine: 0.5 }, grey: Paint = { c: '#54585c', shine: 0.88 }, pink: Paint = { c: '#7d8285', shine: 0.88 };
    const bowl = (r: number, d: number) => { const p: THREE.Vector2[] = []; for (let i = 0; i <= 9; i++) { const u = i / 9; p.push(new THREE.Vector2(u * r, u * u * d)); } return p; };
    // It leans back on its bracket and looks up at the viewer.
    const tilt = 1.08, cy = 0.46, at = (x: number, y: number, z: number): [number, number, number] => [x, cy + y * Math.cos(tilt) - z * Math.sin(tilt), y * Math.sin(tilt) + z * Math.cos(tilt)];
    k.add(new THREE.LatheGeometry(bowl(0.44, 0.15), 28), white, 0, cy, 0, tilt);
    k.add(new THREE.LatheGeometry(bowl(0.44, 0.15).reverse().map((v) => new THREE.Vector2(v.x, v.y - 0.025)), 28), grey, 0, cy, 0, tilt);
    k.add(new THREE.TorusGeometry(0.44, 0.012, 6, 32), pink, ...at(0, 0.15, 0), tilt + UP);
    for (const a of [0.5, 2.6, 4.7]) k.bar(grey, at(Math.cos(a) * 0.4, 0.13, Math.sin(a) * 0.4), at(0, 0.44, 0), 0.013);
    k.add(new THREE.CylinderGeometry(0.05, 0.075, 0.12, 10), grey, ...at(0, 0.46, 0), tilt);
    k.add(new THREE.SphereGeometry(0.035, 8, 6), { c: '#1a1b1d', shine: 0.3 }, ...at(0, 0.54, 0));
    k.box(grey, 0, 0.13, -0.2, 0.16, 0.3, 0.14, -0.35); k.box(grey, 0, 0.03, -0.24, 0.5, 0.05, 0.3); k.bar(grey, [-0.2, 0.05, -0.12], [-0.02, 0.36, -0.16], 0.018); k.bar(grey, [0.2, 0.05, -0.12], [0.02, 0.36, -0.16], 0.018);
  } },
  cardoor: { mid: 0.52, build: (k) => {
    const paint: Paint = { c: '#5d7480', shine: 0.75 }, dark: Paint = { c: '#17181a', shine: 0.25 }, metal: Paint = { c: '#9da2a6', shine: 0.9 }, burn: Paint = { c: '#2b2320', shine: 0.05 };
    // Leaning back on a lump of broken kerb.
    const t = -0.2, on = (y: number, z = 0): [number, number] => [y * Math.cos(t) - z * Math.sin(t) + 0.02, y * Math.sin(t) + z * Math.cos(t)];
    const plate = (p: Paint, x: number, y: number, z: number, w: number, h: number, d: number, rz = 0) => { const [Y, Z] = on(y, z); k.box(p, x, Y, Z, w, h, d, t, 0, rz); };
    plate(paint, 0, 0.3, 0, 1.14, 0.54, 0.08); plate(paint, -0.02, 0.32, 0.045, 1.02, 0.16, 0.03); plate(dark, 0, 0.06, 0.01, 1.1, 0.07, 0.09); plate(burn, 0.36, 0.2, 0.048, 0.36, 0.26, 0.012, 0.3); plate(burn, 0.2, 0.42, 0.048, 0.26, 0.12, 0.012, -0.2);
    plate(metal, -0.02, 0.47, 0.06, 1.06, 0.022, 0.02); plate(metal, 0.36, 0.4, 0.075, 0.18, 0.045, 0.03); plate(dark, 0.36, 0.4, 0.05, 0.22, 0.08, 0.02);
    // window frame, a mirror, what is left of the glass
    plate(dark, 0.52, 0.76, 0, 0.055, 0.42, 0.06); plate(dark, 0.13, 0.97, 0, 0.8, 0.055, 0.06); plate(dark, -0.41, 0.77, 0, 0.055, 0.5, 0.06, -0.55); plate(dark, 0, 0.575, 0, 1.1, 0.04, 0.09);
    plate({ c: '#1c2628', shine: 0.84 }, 0.38, 0.66, 0, 0.24, 0.15, 0.012, 0.35); plate({ c: '#1c2628', shine: 0.84 }, -0.16, 0.64, 0, 0.26, 0.1, 0.012, -0.25);
    plate(paint, -0.5, 0.64, 0.12, 0.2, 0.14, 0.12); plate({ c: '#c8ced0', shine: 1 }, -0.5, 0.64, 0.185, 0.15, 0.1, 0.01);
    plate({ c: '#a85a18', shine: 0.7 }, -0.5, 0.36, 0.055, 0.08, 0.04, 0.02);
  } },
  speaker: { mid: 0.46, build: (k) => {
    const wood: Paint = { c: '#1d1d1f', shine: 0.3 }, gold: Paint = { c: '#8b8f93', shine: 0.9 }, cone: Paint = { c: '#323235', shine: 0.2 }, dark: Paint = { c: '#0f0f10', shine: 0.35 };
    k.box(wood, 0, 0.46, 0, 0.7, 0.88, 0.5); k.box(dark, 0, 0.46, 0.255, 0.62, 0.8, 0.015);
    for (const x of [-0.35, 0.35]) for (const z of [-0.25, 0.25]) k.box(gold, x, 0.46, z, 0.03, 0.92, 0.03);
    for (const y of [0.03, 0.89]) { for (const z of [-0.25, 0.25]) k.box(gold, 0, y, z, 0.72, 0.03, 0.03); for (const x of [-0.35, 0.35]) k.box(gold, x, y, 0, 0.03, 0.03, 0.5); }
    k.ring(dark, 0, 0.33, 0.265, 0.235, 0.016, 0, 32); k.cyl(cone, 0, 0.33, 0.255, 0.05, 0.22, 0.06, 24, UP); k.cyl({ c: '#1b1b1d', shine: 0.6 }, 0, 0.33, 0.28, 0.075, 0.05, 0.03, 16, UP);
    k.ring(dark, 0, 0.71, 0.265, 0.11, 0.012, 0, 24); k.cyl(cone, 0, 0.71, 0.26, 0.03, 0.1, 0.04, 18, UP);
    k.ring({ c: '#1a1a1c', shine: 0.5 }, 0, 0.33, 0.268, 0.19, 0.016, 0, 28, 6); k.ring({ c: '#1a1a1c', shine: 0.5 }, 0, 0.71, 0.268, 0.082, 0.01, 0, 22, 6);
    // rental stencil and a power lamp
    for (const [x, w] of [[-0.25, 0.09], [0.25, 0.05]] as const) k.box({ c: '#c9c5ba', shine: 0.2 }, x, 0.62, 0.265, w, 0.028, 0.004); k.box({ c: '#5cff8a', glow: 1.4 }, 0.25, 0.8, 0.265, 0.014, 0.014, 0.006);
    for (const s of [-1, 1]) { k.bar(gold, [s * 0.4, 0.4, 0], [s * 0.4, 0.62, 0], 0.018); for (const y of [0.4, 0.62]) k.bar(gold, [s * 0.35, y, 0], [s * 0.4, y, 0], 0.016); }
  } },
  // ---- struck, then they go off
  barrel: { mid: 0.46, build: (k) => {
    const red: Paint = { c: '#a52a1c', shine: 0.6 }, dark: Paint = { c: '#2a2422', shine: 0.5 }, yellow: Paint = { c: '#c9a13a', shine: 0.4 };
    k.cyl(red, 0, 0.45, 0, 0.31, 0.31, 0.88, 26); k.cyl(yellow, 0, 0.45, 0, 0.316, 0.316, 0.24, 26);
    for (const y of [0.02, 0.27, 0.63, 0.88]) k.ring(y === 0.02 || y === 0.88 ? dark : red, 0, y, 0, 0.312, 0.022, UP, 26);
    k.cyl(dark, 0, 0.885, 0, 0.29, 0.29, 0.02, 24);
    // a flame, cut out of the band
    const s = new THREE.Shape(); s.moveTo(0, 0.1); s.quadraticCurveTo(0.02, 0.05, 0.06, 0.02); s.quadraticCurveTo(0.085, -0.045, 0.035, -0.085); s.quadraticCurveTo(0.0, -0.1, -0.035, -0.085); s.quadraticCurveTo(-0.085, -0.045, -0.05, 0.025); s.quadraticCurveTo(-0.035, 0.0, -0.022, 0.01); s.quadraticCurveTo(-0.03, 0.06, 0, 0.1);
    for (const a of [0, 2.1, 4.2]) { const g = new THREE.ShapeGeometry(s, 5); g.translate(0, 0.45, 0.322); g.rotateY(a); k.add(g, { c: '#1c1210', shine: 0.1 }); }
    k.cyl(dark, 0.14, 0.92, 0.05, 0.05, 0.04, 0.07, 10); k.cyl({ c: '#ff8a20', glow: 0.8, heat: 1 }, 0.14, 0.965, 0.05, 0.028, 0.02, 0.05, 8);
  } },
  canister: { mid: 0.52, build: (k) => {
    const white: Paint = { c: '#a9afb0', shine: 0.88 }, dark: Paint = { c: '#2b3236', shine: 0.5 }, amber: Paint = { c: '#c98a26', shine: 0.5 }, cool: Paint = { c: '#3fb6c4', glow: 0.55, heat: 0.7 };
    k.cyl(white, 0, 0.24, 0, 0.27, 0.27, 0.24, 24); k.cyl(white, 0, 0.77, 0, 0.27, 0.27, 0.18, 24); k.cyl(cool, 0, 0.52, 0, 0.225, 0.225, 0.36, 20);
    for (const y of [0.36, 0.68]) k.ring(dark, 0, y, 0, 0.262, 0.026, UP, 24);
    for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283 + 0.26; k.box(dark, Math.sin(a) * 0.25, 0.52, Math.cos(a) * 0.25, 0.05, 0.34, 0.03, 0, a); }
    k.cyl(white, 0, 0.9, 0, 0.27, 0.13, 0.09, 24); k.cyl(dark, 0, 0.98, 0, 0.06, 0.06, 0.1, 10); k.ring(amber, 0, 1.04, 0, 0.1, 0.018, UP, 16); k.bar(amber, [-0.1, 1.04, 0], [0.1, 1.04, 0], 0.012); k.bar(amber, [0, 1.04, -0.1], [0, 1.04, 0.1], 0.012);
    k.cyl(dark, 0, 0.06, 0, 0.31, 0.27, 0.12, 24);
    for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283; k.box(i % 2 ? amber : dark, Math.sin(a) * 0.271, 0.24, Math.cos(a) * 0.271, 0.1, 0.13, 0.012, 0, a, 0.5); }
  } },
  // ---- in the floor (1 m to each side)
  steamvent: { mid: 0.1, build: (k) => {
    const iron: Paint = { c: '#6a6e72', shine: 0.88 }, dark: Paint = { c: '#1b1c1e', shine: 0.88 }, yellow: Paint = { c: '#c79a2c', shine: 0.3 };
    for (const z of [-0.36, 0.42]) k.box(iron, 0, 0.035, z, 2, 0.07, 0.09); for (const x of [-0.96, 0.96]) k.box(iron, x, 0.035, 0.03, 0.09, 0.07, 0.8);
    for (let i = 0; i < 9; i++) k.box(i % 2 ? iron : yellow, -0.8 + i * 0.2, 0.036, 0.42, 0.1, 0.074, 0.094);
    k.box({ c: '#ff8a40', glow: 0.12, heat: 1 }, 0, 0.008, 0.03, 1.86, 0.01, 0.7);
    for (let i = 0; i < 11; i++) k.box(dark, -0.85 + i * 0.17, 0.05, 0.03, 0.055, 0.035, 0.72, 0.0, 0, 0.35);
    // the pipe that feeds it, with a gauge that everybody can see
    k.cyl(iron, -0.6, 0.17, -0.62, 0.11, 0.11, 0.34, 12); k.cyl(iron, 0.6, 0.17, -0.62, 0.11, 0.11, 0.34, 12); k.cyl(iron, 0, 0.36, -0.62, 0.1, 0.1, 1.3, 12, 0, 0, UP); for (const x of [-0.35, 0.35]) k.cyl(yellow, x, 0.36, -0.62, 0.125, 0.125, 0.06, 12, 0, 0, UP);
    k.cyl(dark, 0, 0.56, -0.6, 0.15, 0.15, 0.06, 18, UP); k.cyl({ c: '#ffd9b0', glow: 0.35, heat: 1 }, 0, 0.56, -0.565, 0.125, 0.125, 0.012, 18, UP);
  } },
  coil: { mid: 0.12, build: (k) => {
    const plate: Paint = { c: '#43484b', shine: 0.88 }, copper: Paint = { c: '#b06a3c', shine: 0.95 }, white: Paint = { c: '#8a5a44', shine: 0.8 }, live: Paint = { c: '#8fd8ff', glow: 0.25, heat: 1 };
    k.box(plate, 0, 0.02, 0, 2, 0.04, 0.95); for (const s of [-1, 1]) k.box({ c: '#c79a2c', shine: 0.3 }, s * 0.97, 0.03, 0, 0.06, 0.06, 0.95);
    for (const R of [0.18, 0.3, 0.42]) { const g = new THREE.TorusGeometry(R, 0.032, 6, 30); g.rotateX(UP); g.scale(1.9, 1, 1); k.add(g, R === 0.3 ? live : copper, 0, 0.065, 0); }
    k.cyl(live, 0, 0.07, 0, 0.1, 0.06, 0.07, 12);
    // a stack of insulators at each end, behind the walking line, with a ball on top
    for (const s of [-1, 1]) { for (let i = 0; i < 4; i++) k.cyl(white, s * 0.86, 0.12 + i * 0.11, -0.56, 0.12, 0.075, 0.07, 14); k.cyl(plate, s * 0.86, 0.3, -0.56, 0.05, 0.05, 0.56, 8); k.add(new THREE.SphereGeometry(0.1, 12, 8), copper, s * 0.86, 0.62, -0.56); k.ring(live, s * 0.86, 0.62, -0.56, 0.115, 0.014, UP, 16, 4); }
  } },
  sparkjet: { mid: 0.08, build: (k) => {
    const gold: Paint = { c: '#85888b', shine: 0.95 }, dark: Paint = { c: '#1c1c1e', shine: 0.4 }, hot: Paint = { c: '#ff9a38', glow: 0.22, heat: 1 };
    k.box(dark, 0, 0.025, 0, 2, 0.05, 0.62); for (const z of [-0.31, 0.31]) k.box(gold, 0, 0.03, z, 2.02, 0.06, 0.04); for (const x of [-1, 1]) k.box(gold, x, 0.03, 0, 0.05, 0.06, 0.62);
    for (const x of [-0.62, 0, 0.62]) { k.cyl(gold, x, 0.065, 0, 0.2, 0.13, 0.07, 18); k.cyl(hot, x, 0.103, 0, 0.1, 0.1, 0.012, 14); k.ring(gold, x, 0.1, 0, 0.115, 0.018, UP, 18); }
    for (const x of [-0.31, 0.31]) k.add(new THREE.CircleGeometry(0.09, 4), hot, x, 0.054, 0, -UP);
    // a taped edge so that nobody trips over it
    for (let i = 0; i < 10; i++) k.box({ c: i % 2 ? '#c79a2c' : '#1a1a1b', shine: 0.2 }, -0.9 + i * 0.2, 0.052, 0.31, 0.2, 0.02, 0.05);
    // and a row of small lamps along it
    for (let i = 0; i < 9; i++) k.cyl(hot, -0.88 + i * 0.22, 0.045, 0.335, 0.022, 0.022, 0.02, 8, UP);
  } },
  // ---- the Night Line
  strapbox: { mid: 0.38, build: (k) => {
    // A small crate of ply on two runners, steel corners, two ratchet straps round it.
    const ply: Paint = { c: '#8a6d48', shine: 0.2 }, batten: Paint = { c: '#6d5437', shine: 0.15 }, steel: Paint = { c: '#6c7277', shine: 0.88 }, strap: Paint = { c: '#b4641a', shine: 0.3 }, ink: Paint = { c: '#231d17', shine: 0.1 };
    k.box(ply, 0, 0.4, 0, 0.78, 0.6, 0.56); for (const x of [-0.27, 0.27]) k.box(batten, x, 0.05, 0, 0.12, 0.1, 0.56);
    for (const y of [0.13, 0.67]) for (const z of [-0.29, 0.29]) k.box(batten, 0, y, z, 0.8, 0.07, 0.025);
    for (const x of [-0.378, 0.378]) for (const z of [-0.268, 0.268]) for (const y of [0.135, 0.668]) k.box(steel, x, y, z, 0.036, 0.075, 0.036);
    for (const x of [-0.17, 0.17]) { k.box(strap, x, 0.708, 0, 0.055, 0.008, 0.62); for (const z of [-0.306, 0.306]) k.box(strap, x, 0.4, z, 0.055, 0.62, 0.006); k.box(steel, x, 0.5, 0.32, 0.075, 0.12, 0.03); k.box(steel, x, 0.55, 0.345, 0.05, 0.05, 0.02); }
    for (const x of [-0.045, 0.045]) { k.box(ink, x, 0.37, 0.282, 0.014, 0.13, 0.004); k.box(ink, x - 0.018, 0.425, 0.282, 0.014, 0.05, 0.004, 0, 0, -0.7); k.box(ink, x + 0.018, 0.425, 0.282, 0.014, 0.05, 0.004, 0, 0, 0.7); } k.box(ink, 0, 0.28, 0.282, 0.16, 0.014, 0.004);
  } },
  fuelcan: { mid: 0.48, build: (k) => {
    // A pressure bottle for the train's heaters, in a cage with skids: it slides.
    const green: Paint = { c: '#3f5a48', shine: 0.6 }, white: Paint = { c: '#b9b6aa', shine: 0.4 }, red: Paint = { c: '#8e2a1c', shine: 0.5 }, steel: Paint = { c: '#6c7277', shine: 0.88 }, dark: Paint = { c: '#1d1f21', shine: 0.4 };
    k.cyl(green, 0, 0.44, 0, 0.25, 0.25, 0.6, 26); k.add(new THREE.SphereGeometry(0.25, 24, 8, 0, 6.2832, 0, Math.PI / 2).scale(1, 0.5, 1), green, 0, 0.74, 0); k.cyl(dark, 0, 0.11, 0, 0.2, 0.25, 0.08, 24);
    k.cyl(white, 0, 0.5, 0, 0.2535, 0.2535, 0.15, 26); k.cyl(red, 0, 0.4, 0, 0.2535, 0.2535, 0.035, 26); k.cyl(red, 0, 0.6, 0, 0.2535, 0.2535, 0.035, 26);
    for (const a of [0.78, 2.36, 3.93, 5.5]) k.bar(steel, [Math.sin(a) * 0.32, 0.06, Math.cos(a) * 0.32], [Math.sin(a) * 0.32, 0.9, Math.cos(a) * 0.32], 0.016);
    for (const y of [0.2, 0.9]) k.ring(steel, 0, y, 0, 0.32, 0.016, UP, 28); for (const x of [-0.23, 0.23]) k.box(steel, x, 0.03, 0, 0.07, 0.05, 0.72);
    k.cyl(steel, 0, 0.9, 0, 0.045, 0.035, 0.1, 10); k.ring(red, 0, 0.96, 0, 0.065, 0.012, UP, 14); k.cyl({ c: '#ff8a20', glow: 0.8, heat: 1 }, 0.09, 0.89, 0.03, 0.02, 0.02, 0.04, 8);
  } },
  livewire: { mid: 0.1, build: (k) => {
    // An earthed plate let into the roof, right under the wire; striped ends, copper rails that glow when it strikes.
    const plate: Paint = { c: '#43484b', shine: 0.88 }, copper: Paint = { c: '#a8643a', shine: 0.95 }, brown: Paint = { c: '#5c3426', shine: 0.8 }, live: Paint = { c: '#9fdcff', glow: 0.2, heat: 1 };
    k.box(plate, 0, 0.015, 0, 2, 0.03, 0.9); for (let i = 0; i < 6; i++) for (const s of [-1, 1]) k.box({ c: i % 2 ? '#c79a2c' : '#17171a', shine: 0.3 }, s * 0.95, 0.034, -0.375 + i * 0.15, 0.09, 0.012, 0.15);
    for (const z of [-0.26, 0, 0.26]) k.box(z ? copper : live, 0, 0.042, z, 1.7, 0.024, 0.05); for (const x of [-0.7, 0, 0.7]) k.box(copper, x, 0.036, 0, 0.05, 0.02, 0.6);
    for (const s of [-1, 1]) { for (let i = 0; i < 3; i++) k.cyl(brown, s * 0.84, 0.08 + i * 0.09, -0.58, 0.1, 0.06, 0.06, 14); k.cyl(plate, s * 0.84, 0.2, -0.58, 0.035, 0.035, 0.4, 8); k.cyl(live, s * 0.84, 0.42, -0.58, 0.05, 0.05, 0.05, 12); }
    k.bar(copper, [-0.84, 0.4, -0.58], [0.84, 0.4, -0.58], 0.014);
  } },
  // ---- Greywater Docks
  lifering: { mid: 0.41, build: (k) => { // off its post, leaning on a coil of its own line
    const red: Paint = { c: '#b8431f', shine: 0.35 }, white: Paint = { c: '#c4c0b2', shine: 0.35 }, rope: Paint = { c: '#8d8468', shine: 0.1 }, t = -0.2;
    k.add(new THREE.TorusGeometry(0.3, 0.1, 12, 36), red, 0, 0.41, 0, t);
    for (let i = 0; i < 4; i++) { const g = new THREE.TorusGeometry(0.3, 0.104, 12, 8, 0.42); g.rotateZ(i * UP + 0.785 - 0.21); k.add(g, white, 0, 0.41, 0, t); }
    for (let i = 0; i < 4; i++) { const g = new THREE.TorusGeometry(0.29, 0.011, 5, 10, 1.1); g.rotateZ(i * UP - 0.55); g.scale(1.42, 1.42, 1); k.add(g, rope, 0, 0.41, 0.01, t); }
    for (let i = 0; i < 5; i++) k.ring(rope, 0.02 * (i % 2), 0.02 + i * 0.03, -0.16, 0.2 - (i % 2) * 0.03, 0.017, UP, 20, 5);
  } },
  gasbottle: { mid: 0.56, build: (k) => { // a tall steel bottle with a collar round the valve, on a sledge
    const paint: Paint = { c: '#8e3a22', shine: 0.6 }, grey: Paint = { c: '#6b7074', shine: 0.88 }, dark: Paint = { c: '#222426', shine: 0.4 }, brass: Paint = { c: '#a98842', shine: 0.92 };
    const p: THREE.Vector2[] = [[0.0, 0.05], [0.19, 0.05], [0.225, 0.1], [0.225, 0.78], [0.205, 0.87], [0.14, 0.94], [0.07, 0.97], [0.0, 0.97]].map(([x, y]) => new THREE.Vector2(x, y));
    k.add(new THREE.LatheGeometry(p, 26), paint); k.cyl({ c: '#b9b6aa', shine: 0.4 }, 0, 0.52, 0, 0.228, 0.228, 0.2, 26);
    for (const y of [0.24, 0.72]) k.ring(dark, 0, y, 0, 0.228, 0.014, UP, 26);
    const s = new THREE.Shape(); s.moveTo(0, 0.085); s.lineTo(0.085, 0); s.lineTo(0, -0.085); s.lineTo(-0.085, 0); s.lineTo(0, 0.085); for (const a of [0, 2.1, 4.2]) { const g = new THREE.ShapeGeometry(s); g.translate(0, 0.52, 0.231); g.rotateY(a); k.add(g, { c: '#a8201a', shine: 0.3 }); }
    k.cyl(brass, 0, 1.02, 0, 0.04, 0.035, 0.1, 10); k.cyl(brass, 0.06, 1.02, 0, 0.022, 0.022, 0.08, 8, 0, 0, UP); k.cyl({ c: '#ff8a20', glow: 0.7, heat: 1 }, 0, 1.085, 0, 0.055, 0.055, 0.025, 12);
    k.ring(grey, 0, 1.13, 0, 0.13, 0.014, UP, 20); for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5; k.bar(grey, [Math.cos(a) * 0.13, 0.93, Math.sin(a) * 0.13], [Math.cos(a) * 0.13, 1.13, Math.sin(a) * 0.13], 0.012); }
    for (const z of [-0.15, 0.15]) k.box(grey, 0, 0.025, z, 0.62, 0.035, 0.05); for (const x of [-0.24, 0.24]) k.box(grey, x, 0.05, 0, 0.04, 0.03, 0.34);
  } },
  breaker: { mid: 0.08, build: (k) => { // a scupper across the quay: a drain with a grating, a worn kerb and a warning lamp behind it
    const iron: Paint = { c: '#54595b', shine: 0.88 }, dark: Paint = { c: '#141617', shine: 0.5 }, yellow: Paint = { c: '#b08a2a', shine: 0.3 }, live: Paint = { c: '#ff9a38', glow: 0.25, heat: 1 };
    k.box(dark, 0, 0.012, 0.05, 1.96, 0.012, 0.62); for (const z of [-0.29, 0.39]) k.box(iron, 0, 0.022, z, 2, 0.044, 0.06); for (const x of [-0.98, 0.98]) k.box(iron, x, 0.022, 0.05, 0.05, 0.044, 0.7);
    for (let i = 0; i < 22; i++) k.box(iron, -0.9 + i * 0.0857, 0.03, 0.05, 0.022, 0.026, 0.62); for (const z of [-0.05, 0.16]) k.box(iron, 0, 0.03, z, 1.94, 0.02, 0.02);
    for (let i = 0; i < 10; i++) k.box(i % 2 ? yellow : dark, -0.9 + i * 0.2, 0.024, 0.45, 0.2, 0.048, 0.05);
    for (const s of [-1, 1]) { k.cyl(yellow, s * 0.86, 0.36, -0.62, 0.05, 0.05, 0.72, 10); k.cyl(dark, s * 0.86, 0.74, -0.62, 0.065, 0.065, 0.05, 12); k.cyl(live, s * 0.86, 0.81, -0.62, 0.052, 0.045, 0.1, 12); }
  } },
};

const BY_STAGE: PropSkin[][] = [['dish', 'steamvent'], ['barrel', 'cardoor'], ['canister', 'coil'], ['speaker', 'sparkjet'], ['fuelcan', 'strapbox', 'livewire'], ['gasbottle', 'lifering', 'breaker']];

/** All objects of one skin: the bodies, and the outline round those within reach. */
class Body {
  readonly mesh: THREE.InstancedMesh; readonly line: THREE.InstancedMesh;
  private life: THREE.InstancedBufferAttribute; private lit: THREE.InstancedBufferAttribute;
  private n = 0; private m = 0;
  constructor(bin: Bin, u: StageUniforms, look: ArenaLook, readonly skin: PropSkin, private cap: number) {
    const k = new Kit(); SKINS[skin].build(k);
    const geo = bin.add(k.build()), geo2 = bin.add(geo.clone());
    this.life = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.lit = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.life.setUsage(THREE.DynamicDrawUsage); this.lit.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iLife', this.life); geo2.setAttribute('iLife', this.lit);
    const c = (s: string, v: number) => ({ value: new THREE.Color(s).multiplyScalar(v) });
    const solid = bin.add(new THREE.ShaderMaterial({
      uniforms: { ...u, uWear: { value: clothTexture() }, uSky: c(look.sky, look.hemiIntensity * 0.32), uGnd: c(look.ground, look.hemiIntensity * 0.32), uKey: c(look.keyColor, look.keyIntensity * 0.2), uKeyD: { value: look.keyDir.clone().normalize().negate() }, uRim: c(look.rimColor, look.rimIntensity * 0.2), uRimD: { value: look.rimDir.clone().normalize().negate() } },
      side: THREE.DoubleSide,
      vertexShader: `attribute vec3 aCol, aMix; attribute vec4 iLife; uniform float uTime; varying vec3 vN, vC, vW, vP, vM, vO; varying vec4 vL;
        void main() { vec3 p = position; float r = iLife.y; p.x += sin(uTime * 61.0 + p.y * 9.0) * 0.012 * r; p.y += abs(sin(uTime * 47.0 + p.x * 5.0)) * 0.014 * r;
          vec4 w = instanceMatrix * vec4(p, 1.0); vW = w.xyz; vP = position; vO = normal; vC = aCol; vM = aMix; vL = iLife; vN = mat3(instanceMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform sampler2D uWear; uniform vec3 uSky, uGnd, uKey, uKeyD, uRim, uRimD, uFlash, uLampB; uniform float uDim, uTime, uMain; uniform vec4 uFxPos[${FX_LIGHTS}]; uniform vec3 uFxCol[${FX_LIGHTS}]; varying vec3 vN, vC, vW, vP, vM, vO; varying vec4 vL;
        ${REFLECT}
        void main() {
          vec3 N = normalize(vN), V = normalize(cameraPosition - vW); if (dot(N, V) < 0.0) N = -N;
          vec3 an = abs(vO); vec2 q = an.y > max(an.x, an.z) ? vP.xz : an.x > an.z ? vP.zy : vP.xy;
          vec4 t = texture2D(uWear, q * 1.1), f = texture2D(uWear, q.yx * 4.3 + 0.3);
          // Used things: stains, dust, paint gone where hands and floors rub, rust from the scratches.
          float metal = step(0.85, vM.y), worn = smoothstep(0.5, 0.75, f.b * 0.6 + t.b * 0.5 + f.a), rough = clamp(mix(1.0 - 0.72 * vM.y, 0.36, metal) + (t.b - 0.5) * 0.35 + f.g * 0.1 - 0.05, 0.12, 1.0);
          vec3 a = vC * (0.55 + 0.6 * t.b + 0.25 * f.g); a = mix(a, vec3(0.13, 0.075, 0.045), worn * 0.5 * smoothstep(0.05, 0.2, dot(vC, vec3(0.33))) * (1.0 - metal * 0.4)); a = mix(a, vec3(0.34), f.a * 0.18);
          vec3 F0 = mix(vec3(0.04), a, metal), R = reflect(-V, N); float nv = clamp(dot(N, V), 0.0, 1.0); vec3 F = F0 + (max(vec3(1.0 - rough), F0) - F0) * pow(1.0 - nv, 5.0);
          float low = 0.45 + 0.55 * smoothstep(0.0, 0.6, vW.y);
          vec3 l = (mix(uGnd, uSky, N.y * 0.5 + 0.5) + mirrorOf(N, 1.0)) * low + uKey * uMain * max(0.0, dot(N, uKeyD)) + uRim * 0.6 * max(0.0, dot(N, uRimD)) + uLampB * 0.3;
          float p = clamp(2.0 / (rough * rough * rough * rough + 0.004), 2.0, 160.0), n = (p + 2.0) * 0.5;
          vec3 s = mirrorOf(R, rough) * low + uKey * uMain * n * pow(max(0.0, dot(R, uKeyD)), p) + uRim * n * pow(max(0.0, dot(R, uRimD)), p);
          for (int i = 0; i < ${FX_LIGHTS}; i++) { vec3 d = uFxPos[i].xyz - vW; float k = dot(d, d); vec3 L = d * inversesqrt(k + 0.01); l += uFxCol[i] * max(0.0, dot(N, L)) * 0.9 / (k + 0.7); s += uFxCol[i] * n * pow(max(0.0, dot(R, L)), p) * 0.4 / (k + 1.0); }
          vec3 c = (a * (1.0 - metal) * l + min(s, vec3(5.0)) * F) * (0.4 + 0.6 * uDim) + a * uFlash * 0.5;
          float g = vM.x * mix(1.0, 0.35 + 3.4 * vL.z, vM.z), fr = pow(1.0 - nv, 3.0);
          c += vC * g * 1.1;
          // within reach: it catches the light; about to blow: it glows red from inside
          c += vec3(1.0, 0.86, 0.6) * vL.x * (0.004 + 0.22 * fr + 0.035 * smoothstep(0.12, 0.0, abs(fract(vP.y * 0.45 + vP.x * 0.2 - uTime * 0.4) - 0.5)));
          c += vec3(1.0, 0.16, 0.05) * vL.w * (0.3 + 0.7 * fr);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    const hull = bin.add(new THREE.ShaderMaterial({
      side: THREE.BackSide, uniforms: { uTime: u.uTime },
      vertexShader: 'attribute vec3 aOut; attribute vec4 iLife; varying float vK; void main() { vK = iLife.x; vec4 w = instanceMatrix * vec4(position, 1.0); w.xyz += normalize(mat3(instanceMatrix) * aOut) * 0.012 * iLife.x; w.z -= 0.02; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform float uTime; varying float vK; void main() { gl_FragColor = vec4(vec3(1.0, 0.86, 0.6) * (0.55 + 0.2 * sin(uTime * 5.0)) * vK, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }));
    this.mesh = new THREE.InstancedMesh(geo, solid, cap); this.line = new THREE.InstancedMesh(geo2, hull, cap);
    for (const q of [this.mesh, this.line]) { q.frustumCulled = false; q.visible = false; q.instanceMatrix.setUsage(THREE.DynamicDrawUsage); }
  }
  /** `near` 0…1 within reach, `rattle`, `heat` of its glowing parts, `alarm` red. */
  put(m: THREE.Matrix4, near: number, rattle: number, heat: number, alarm: number) {
    if (this.n >= this.cap) return;
    this.mesh.setMatrixAt(this.n, m); this.life.setXYZW(this.n++, near, rattle, heat, alarm);
    if (near > 0.03) { this.line.setMatrixAt(this.m, m); this.lit.setXYZW(this.m++, near, 0, 0, 0); }
  }
  end() {
    this.mesh.count = this.n; this.mesh.visible = this.n > 0; this.line.count = this.m; this.line.visible = this.m > 0;
    if (this.n) { this.mesh.instanceMatrix.needsUpdate = true; this.life.needsUpdate = true; }
    if (this.m) { this.line.instanceMatrix.needsUpdate = true; this.lit.needsUpdate = true; }
    this.n = this.m = 0;
  }
  dispose() { this.mesh.dispose(); this.line.dispose(); }
}

// ---------------------------------------------------------------- signs

/** What a sign shows. Flat ones lie on the floor. */
export const SIGN = { zone: 0, curtain: 1, steam: 2, sparks: 3, field: 4, ring: 5, alert: 6, wave: 7 } as const;
const N = 12;

/** Danger zones, countdowns and the columns that rise from hazards: quads painted by one shader, one draw call. */
export class Signs {
  readonly mesh: THREE.Mesh;
  private d = new Float32Array(24 * N); private buf: THREE.InstancedInterleavedBuffer; private geo: THREE.InstancedBufferGeometry; private n = 0;
  constructor(bin: Bin, u: StageUniforms) {
    const g = this.geo = bin.add(new THREE.InstancedBufferGeometry()), q = new THREE.PlaneGeometry(2, 2);
    g.index = q.index; g.setAttribute('position', q.getAttribute('position'));
    this.buf = new THREE.InstancedInterleavedBuffer(this.d, N); this.buf.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iP', new THREE.InterleavedBufferAttribute(this.buf, 4, 0)); g.setAttribute('iQ', new THREE.InterleavedBufferAttribute(this.buf, 4, 4)); g.setAttribute('iC', new THREE.InterleavedBufferAttribute(this.buf, 4, 8));
    this.mesh = new THREE.Mesh(g, bin.add(new THREE.ShaderMaterial({
      uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6,
      // Colour already multiplied by coverage, so steam (covers) and light (adds) fit in one mesh.
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
      vertexShader: `attribute vec4 iP, iQ, iC; varying vec2 vQ; varying vec4 vI, vC; varying vec2 vS;
        void main() { vQ = position.xy; vI = iQ; vC = iC; vS = vec2(iP.w, iQ.x);
          bool flatly = iQ.y < 0.5 || (iQ.y > 4.5 && iQ.y < 5.5);
          vec3 p = iP.xyz + (flatly ? vec3(position.x * iP.w, 0.0, -position.y * iQ.x) : vec3(position.x * iP.w, (position.y * 0.5 + 0.5) * iQ.x, 0.0));
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      // vS half width and depth (or height) in metres; vI = size, kind, progress, strength
      fragmentShader: `uniform sampler2D uNoise; uniform float uTime; varying vec2 vQ; varying vec4 vI, vC; varying vec2 vS;
        float box(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
        float tri(vec2 p, float r) { p.x = abs(p.x); return max(p.x * 0.866 + p.y * 0.5, -p.y) - r * 0.5; }
        void main() {
          float mode = vI.y, u = vI.z, k = vI.w, y = vQ.y * 0.5 + 0.5; vec3 c = vC.rgb; float a = 0.0, cover = 0.0; vec2 m = vQ * vS;
          vec3 warn = mix(vec3(1.0, 0.62, 0.05), vec3(1.0, 0.09, 0.03), smoothstep(0.45, 0.95, u));
          float beat = 0.72 + 0.28 * sin(uTime * (5.0 + 9.0 * u));
          if (mode < 0.5) { // the floor a hazard covers: outline always, stripes while it builds, closing in from both ends
            float d = box(m, vS - 0.07), edge = smoothstep(0.075, 0.03, abs(d)), in1 = smoothstep(0.02, -0.02, d);
            float stripes = smoothstep(0.42, 0.5, abs(fract((m.x * 1.0 + m.y) * 1.5 - uTime * 0.7 * step(0.01, u)) - 0.5) * 2.0 - 0.02);
            float shut = step(1.0 - u, abs(vQ.x)); c = u > 0.0 ? warn * beat : c;
            a = u > 0.0 ? edge * 1.2 + in1 * (0.14 + 0.5 * stripes * shut + 0.18 * shut) : edge * 0.5 * smoothstep(0.55, 0.8, abs(vQ.x)) + in1 * stripes * 0.1;
            cover = 0.45;
          } else if (mode < 1.5) { // the same zone standing up: posts at both ends, a level that climbs to the top
            float post = smoothstep(0.05, 0.015, abs(abs(m.x) - vS.x + 0.05)), lvl = smoothstep(0.03, 0.0, abs(y - u) * vS.y), under = step(y, u);
            float bars = smoothstep(0.35, 0.5, abs(fract(m.x * 1.0 + y * vS.y * 1.0 - uTime * 0.6) - 0.5));
            c = warn * beat; a = (post * (0.8 - 0.5 * y) + lvl * 0.7 + under * (0.05 + 0.07 * bars) * (1.0 - 0.5 * y)) * smoothstep(1.0, 0.94, y); cover = 0.3;
          } else if (mode < 2.5) { // steam: thick, white, fast
            float w = mix(0.62, 1.0, pow(y, 0.6)), t = uTime * 2.6, n = texture2D(uNoise, vec2(m.x * 0.22 + 0.3, m.y * 0.0 + y * vS.y * 0.12 - t * 0.33)).r * 0.6 + texture2D(uNoise, vec2(m.x * 0.6, y * vS.y * 0.33 - t * 0.8)).r * 0.4;
            float x = vQ.x / w + (n - 0.5) * 0.8 * y, top = 0.25 + 0.75 * u;
            a = smoothstep(1.0, 0.45, abs(x) + (n - 0.5) * 0.7) * smoothstep(1.0, 0.55, y / top + (n - 0.5) * 0.6) * (0.55 + 0.5 * smoothstep(0.4, 0.6, n));
            float core = smoothstep(0.5, 0.0, abs(vQ.x)) * (1.0 - y);
            c = mix(c * 0.3, vec3(0.62, 0.63, 0.65), smoothstep(0.35, 0.65, n) * 0.6 + core * 0.4) * (0.6 + 0.4 * n); cover = 0.8;
          } else if (mode < 3.5) { // sparks: three tight fountains that fan out
            float s = 0.0, t = uTime * 1.9; for (int i = -1; i <= 1; i++) { float X = (vQ.x - float(i) * 0.62) * vS.x, w = 0.05 + 0.34 * y; float q = X / w; float n = texture2D(uNoise, vec2(q * 0.24 + float(i) * 0.31, y * 0.22 - t * 0.7)).r, e = texture2D(uNoise, vec2(q * 0.8 + 0.2, y * 0.5 - t * 1.4)).r;
              s += smoothstep(1.0, 0.1, abs(q)) * (exp(-abs(q) * 3.0) * (1.0 - y) * 1.3 + smoothstep(0.53, 0.68, n * 0.6 + e * 0.45) * 2.2); }
            a = s * smoothstep(1.0, 0.45, y / (0.2 + 0.8 * u)); c = mix(c, vec3(1.0, 0.95, 0.8), smoothstep(0.8, 2.0, s) * 0.7) * 1.7; cover = 0.0;
          } else if (mode < 4.5) { // the air inside a live coil
            float n = texture2D(uNoise, vec2(m.x * 0.35 + floor(uTime * 14.0) * 0.37, y * 0.7 + floor(uTime * 14.0) * 0.21)).r, r = length(vec2(vQ.x, y * 1.05 - 0.05));
            a = smoothstep(1.0, 0.2, r) * (0.1 + 0.7 * smoothstep(0.025, 0.0, abs(n - 0.52))) * u; c *= 1.2; cover = 0.0;
          } else if (mode < 5.5) { // how far a blast will reach
            float r = length(vQ), an = atan(vQ.y, vQ.x) / 6.2832, rim = smoothstep(0.06, 0.02, abs(r - 0.94)) * step(0.35, fract(an * 14.0 + uTime * 0.6)), shut = smoothstep(0.035, 0.01, abs(r - (1.0 - u) * 0.94));
            c = warn * beat; a = rim * 1.2 + shut + step(r, 0.94) * (0.1 + 0.2 * step(1.0 - u, r)); cover = 0.45;
          } else if (mode > 6.5) { // a sea that has come over the wall: rises fast, curls, falls to pieces, u = how far it has got
            float up = smoothstep(0.0, 0.22, u) * (1.0 - 0.75 * smoothstep(0.45, 1.0, u)), t = uTime, n = texture2D(uNoise, vec2(m.x * 0.16 + 0.2, y * vS.y * 0.09 - t * 0.35 * (1.0 - u)), 3.0).r, n2 = texture2D(uNoise, vec2(m.x * 0.42 + n * 0.12, y * vS.y * 0.2 + t * 0.7 * (u - 0.35)), 2.5).r, n3 = texture2D(uNoise, vec2(m.x * 1.1, y * vS.y * 0.6 + t * 1.3 * (u - 0.35)), 1.5).r;
            float side = 1.0 - pow(abs(vQ.x), 3.0), top = up * (0.62 + 0.38 * side) + (n - 0.5) * 0.7 * up + (n2 - 0.5) * 0.3 * up, e = (top - y) / max(0.05, up), body = smoothstep(0.0, 0.14, e) * smoothstep(1.0, 0.72, abs(vQ.x) + (n2 - 0.5) * 0.55 + 0.12 * y);
            float froth = clamp(smoothstep(0.42, 0.62, n2 * 0.6 + n3 * 0.4 + 0.22 * smoothstep(0.5, 0.0, e) + 0.12 * u), 0.0, 1.0), thin = 1.0 - smoothstep(0.55, 1.0, u);
            c = mix(vec3(0.028, 0.045, 0.047), vec3(0.36, 0.40, 0.41), froth) * (0.55 + 0.75 * n3) * (0.7 + 0.5 * y / max(0.2, up)); a = body * (0.5 + 0.5 * froth) * (0.25 + 0.75 * thin) * mix(1.0, smoothstep(0.35, 0.6, n3), 0.35 + 0.5 * u); cover = 0.95;
          } else { // a warning triangle
            vec2 p = vec2(vQ.x, vQ.y * 1.0 + 0.12); float d = tri(p, 1.25) - 0.06, ink = min(box(p - vec2(0.0, 0.17), vec2(0.075, 0.24)), length(p - vec2(0.0, -0.28)) - 0.1);
            float in1 = smoothstep(0.02, -0.02, d); c = mix(warn * 1.25, vec3(0.05, 0.02, 0.02), max(smoothstep(0.02, -0.02, ink), smoothstep(-0.13, -0.09, d) * smoothstep(-0.04, -0.08, d))); a = in1; cover = 1.0; c *= 0.8 + 0.4 * beat;
          }
          a *= k; if (a < 0.003) discard;
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * min(a, 1.6), min(1.0, a) * cover);
        }`,
    })));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.mesh.visible = false;
  }
  /** `w` = half the width in metres, `h` = half the depth of a flat sign or the height of a standing one; `u` = progress 0…1, `k` = strength. */
  put(kind: number, x: number, y: number, z: number, w: number, h: number, u: number, k: number, c: THREE.Color) {
    if (this.n >= 24 || k < 0.01) return;
    const d = this.d, o = this.n++ * N;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = w; d[o + 4] = h; d[o + 5] = kind; d[o + 6] = u; d[o + 7] = k; d[o + 8] = c.r; d[o + 9] = c.g; d[o + 10] = c.b; d[o + 11] = 1;
  }
  end() { this.geo.instanceCount = this.n; this.mesh.visible = this.n > 0; if (this.n) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, this.n * N); this.buf.needsUpdate = true; } this.n = 0; }
}

// ---------------------------------------------------------------- the objects of a stage

interface Slot { id: number; seen: boolean; skin: PropSkin; state: StageProp['state']; x: number; y: number; z: number; rot: number; turn: number; near: number; pop: number; since: number; vx: number }

/**
 * The lamp that says the hazard at an end of the stage is ready, by stage: how high it sits on what stands there, how far
 * towards the camera, and its colour. (On the rail, a road block, a post of the mesh, the barrier, the container's amber lamp, its door.)
 */
const END_LAMP: [number, number, string][] = [[1.88, 0, '#9fd0ff'], [1.04, 1.1, '#ff8a2a'], [3.28, 1.6, '#7cc4ff'], [1.2, 0.25, '#ff9a40'], [2.82, 0.55, '#ff8a1e'], [2.3, 0.6, '#8fe0d8']];

/** Where a carried object sits: written into `out`; false if there is nothing to go by. */
export type CarryFn = (who: number, out: THREE.Vector3) => boolean;

/** Metres within which an idle object can be used (for the outline and the prompt). */
export const PROP_NEAR = PROP_TIMES.grabRange;

export class PropsView {
  readonly group = new THREE.Group();
  readonly signs: Signs;
  private bodies: Partial<Record<PropSkin, Body>> = {};
  private slots: Slot[] = [];
  private m = new THREE.Matrix4(); private p = new THREE.Vector3(); private q = new THREE.Quaternion(); private q2 = new THREE.Quaternion(); private e = new THREE.Euler(); private s = new THREE.Vector3(); private v = new THREE.Vector3(); private o = new THREE.Vector3();
  private quiet = new THREE.Color('#ffb84a'); private steam: THREE.Color; private sparks = new THREE.Color('#ffab3a'); private live = new THREE.Color('#8fc4ff');
  private time = 0;
  private lamp: readonly [number, number, THREE.Color];

  constructor(private bin: Bin, private u: StageUniforms, private look: ArenaLook, private fx: Fx, private carry: CarryFn, stage: number) {
    this.signs = new Signs(bin, u); this.group.add(this.signs.mesh);
    this.steam = new THREE.Color(look.sky).lerp(new THREE.Color('#ffffff'), 0.72);
    for (const s of BY_STAGE[((stage % BY_STAGE.length) + BY_STAGE.length) % BY_STAGE.length]) this.body(s);
    const [y, z, c] = END_LAMP[((stage % END_LAMP.length) + END_LAMP.length) % END_LAMP.length]; this.lamp = [y, z, new THREE.Color(c)];
    for (let i = 0; i < 10; i++) this.slots.push({ id: -1, seen: false, skin: 'dish', state: 'broken', x: 0, y: 0, z: 0, rot: 0, turn: 0, near: 0, pop: 0, since: 0, vx: 0 });
  }

  /** The meshes for a skin; those of the stage are made at the start, any other when it first turns up. */
  private body(s: PropSkin) {
    let b = this.bodies[s];
    if (!b) { b = this.bodies[s] = new Body(this.bin, this.u, this.look, s, 6); this.group.add(b.mesh, b.line); }
    return b;
  }

  update(state: DuelState, dt: number, frozen: boolean) {
    this.time += dt;
    const list = state.props ?? [];
    for (const s of this.slots) s.seen = false;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      let s: Slot | null = null, free: Slot | null = null;
      for (const q of this.slots) { if (q.id === p.id) { s = q; break; } if (q.id < 0 && !free) free = q; }
      if (!s) { if (!free) continue; s = free; s.id = p.id; s.state = p.state; s.x = p.x; s.y = p.y; s.z = 0; s.rot = 0; s.turn = (p.id * 1.7) % 0.5 - 0.25; s.near = 0; s.pop = p.state === 'broken' ? 0 : 1; }
      s.seen = true; s.skin = p.skin; s.vx = p.vx;
      if (s.state !== p.state) { this.change(s, p); s.state = p.state; s.since = 0; } else s.since += dt;
      this.draw(s, p, state, dt, frozen);
    }
    for (const s of this.slots) if (!s.seen) s.id = -1;
    this.ends(state);
    for (const b of Object.values(this.bodies)) b!.end();
    this.signs.end();
  }

  /**
   * Whether what stands at each end of the stage is ready (sim/ends.ts): a lamp that glows and a marked strip of floor in
   * front of it. Used up, the lamp is out and the strip hardly there; in the last two seconds before it is back the lamp blinks.
   */
  private ends(state: DuelState) {
    if (state.phase !== 'fight' && state.phase !== 'intro') return;
    const [y, z, c] = this.lamp, x = STAGE_HALF + 0.6;
    for (let i = 0; i < 2; i++) {
      const left = state.ends?.[i] ?? 0, s = i ? 1 : -1, ready = left <= 0;
      this.signs.put(SIGN.zone, s * (STAGE_HALF - 0.3), 0.03, 0.05, 0.42, 0.7, 0, ready ? 1.5 : 0.25, c);
      const k = ready ? 0.8 + 0.2 * Math.sin(this.time * 2.6) : left < 120 && Math.sin(this.time * 12) > 0 ? 0.6 : 0;
      if (k) { this.fx.glow.put(CELL.dot, s * x, y, z, 0.22, 0.22, 0, c, k, 4); this.fx.glow.put(CELL.dot, s * x, y, z, 1.3, 1.3, 0, c, 0.32 * k, 1.2); }
    }
  }

  private change(s: Slot, p: StageProp) {
    if (s.state === 'broken') { // back again, with a small pop
      s.pop = 0; s.x = p.x; s.y = p.y; s.rot = 0; s.z = 0;
      if (p.kind !== 'hazard') this.fx.appear(p.x, SKINS[p.skin].mid);
    }
  }

  private draw(s: Slot, p: StageProp, state: DuelState, dt: number, frozen: boolean) {
    const b = this.body(p.skin), k = SKINS[p.skin], fs = state.fighters;
    // Objects lying about would stand in front of the finale: they make way.
    const away = p.state === 'idle' && p.kind !== 'hazard' && (state.phase === 'finale' || (state.phase !== 'fight' && s.pop < 0.5));
    s.pop = Math.max(0, Math.min(1, s.pop + dt * (away ? -4 : 5)));
    if (p.kind === 'hazard') { this.hazard(s, p, b, dt); return; }
    if (p.state === 'broken' || s.pop <= 0) return;
    // Who could use it now?
    let near = 0;
    if (p.state === 'idle' && state.phase === 'fight') for (let i = 0; i < 2; i++) if (Math.abs(fs[i].x - p.x) < PROP_NEAR && fs[i].y < 0.4 && !(fs[i].holding >= 0) && fs[i].state !== 'down') near = 1;
    s.near += (near - s.near) * Math.min(1, dt * 12);
    let x = p.x, y = p.y + k.mid, z = 0, tip = 0, rattle = 0, heat = 0, alarm = 0;
    const face = p.kind === 'throwable' ? -0.12 : s.turn;
    if (p.state === 'held' && p.owner >= 0) {
      const f = fs[p.owner as 0 | 1];
      if (this.carry(p.owner, this.v)) { x = this.v.x; y = this.v.y; z = this.v.z; } else { x = f.x + f.facing * 0.35; y = f.y + 1.2; }
      s.rot += (-f.facing * 0.25 - s.rot) * Math.min(1, dt * 14); tip = s.rot;
      // hands reach it within a few frames
      const e = Math.min(1, s.since * 11); s.x += (x - s.x) * e; s.y += (y - s.y) * e; s.z += (z - s.z) * e;
    } else {
      // `y` is the height of its lower edge.
      const far = Math.abs(x - s.x) > 1.6, e = far ? 1 : Math.min(1, dt * 40);
      s.x += (x - s.x) * e; s.y += (y - s.y) * (far ? 1 : e); s.z += (0 - s.z) * Math.min(1, dt * 12);
      if (p.state === 'flying') {
        const dir = Math.sign(p.vx) || 1;
        if (p.kind === 'throwable') { if (!frozen) s.rot -= dir * dt * 13; tip = s.rot; this.fx.propTrail(s.x, s.y, p.vx, p.vy, p.owner, dt); }
        else {
          const left = PROP_TIMES.fuse, u = Math.min(1, p.ticks / left);
          tip = -dir * 0.13 * Math.min(1, Math.abs(p.vx) / 4) + Math.sin(this.time * 30) * 0.03; rattle = 0.5 + u; heat = 0.4 + 0.6 * u;
          // The blink gets faster, but stays under three a second.
          alarm = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(this.time * (8 + 10 * u))) * (0.4 + 0.6 * u);
          this.signs.put(SIGN.ring, s.x, 0.02, 0, PROP_TIMES.blast, PROP_TIMES.blast * 0.62, u, 1, this.quiet);
          this.fx.fuse(s.x, s.y + k.mid, s.y - k.mid, p.vx, u, dt);
        }
      } else { s.rot *= Math.exp(-dt * 14); tip = s.rot; if (Math.abs(s.rot) > 6.283) s.rot %= 6.283; }
    }
    if (p.state === 'idle' && p.kind === 'explosive') heat = 0.12 + 0.08 * Math.sin(this.time * 2.5);
    // A shadow on the floor for everything that is not in the light's own shadow map.
    const h = Math.max(0, s.y - k.mid), w = Math.max(0.5, 1.5 - h * 0.25); this.fx.blob(s.x, w, 0.62 * Math.exp(-h * 0.7) * s.pop);
    const q = s.pop, size = q < 1 ? q * (1 + 0.5 * Math.sin(q * Math.PI)) : 1;
    // Turn round its middle, not its foot.
    this.q.setFromEuler(this.e.set(0, face, 0)); this.q2.setFromAxisAngle(this.o.set(0, 0, 1), tip); this.q.premultiply(this.q2);
    this.o.set(0, -k.mid * size, 0).applyQuaternion(this.q);
    b.put(this.m.compose(this.p.set(s.x + this.o.x, s.y + this.o.y, s.z + this.o.z), this.q, this.s.setScalar(Math.max(0.01, size))), s.near, rattle, heat, alarm);
  }

  private hazard(s: Slot, p: StageProp, b: Body, dt: number) {
    const x = p.x, R = Math.max(0.3, p.reach), warn = p.state === 'warning', on = p.state === 'active', u = warn ? Math.min(1, (p.ticks + 1) / PROP_TIMES.warning) : 0;
    const heat = on ? 1 : warn ? 0.15 + 0.7 * u : Math.max(0, 0.6 - s.since), rattle = on ? 1 : warn ? u * u * 0.9 : 0;
    b.put(this.m.compose(this.p.set(x, 0, 0), this.q.identity(), this.s.set(R, 1, 1)), 0, rattle, heat, on ? 0.2 : u * 0.25);
    const g = this.signs;
    // The zone is always marked, faintly; the warning fills it, on the floor and standing up, so it can be read from the side.
    g.put(SIGN.zone, x, 0.075, 0.05, R, 0.62, on ? 1 : u, on ? 0.8 : warn ? 1 : 0.8, this.quiet);
    if (warn) {
      const rise = Math.min(1, p.ticks / 8);
      g.put(SIGN.curtain, x, 0.03, -0.45, R, 1.9 * rise, u, 1, this.quiet);
      const sz = 0.23 * (1 + 0.1 * Math.sin(this.time * 12)) * rise; g.put(SIGN.alert, x, 1.42, -0.4, sz, sz * 2, u, 1, this.quiet);
      this.fx.hazardWarn(p.skin, x, R, u, dt);
    } else if (on) {
      const up = Math.min(1, (p.ticks + 1) / 7);
      if (p.skin === 'breaker') { const w = Math.min(1, p.ticks / PROP_TIMES.active); g.put(SIGN.wave, x, 0, -0.75, R * 1.55, 3.9, Math.max(0.02, w * 1.05), 1, this.steam); g.put(SIGN.wave, x + 0.15, 0, 0.45, R * 1.3, 2.3, Math.max(0, w * 1.15 - 0.15), 0.8, this.steam); }
      else if (p.skin === 'steamvent') { g.put(SIGN.steam, x, 0.05, -0.3, R * 1.18, 4.4, up, 0.95, this.steam); g.put(SIGN.steam, x + 0.1, 0.05, 0.4, R * 0.95, 3.5, up, 0.42, this.steam); }
      else if (p.skin === 'sparkjet') { g.put(SIGN.sparks, x, 0.08, 0.1, R * 1.25, 4.2, up, 1, this.sparks); }
      else g.put(SIGN.field, x, 0.02, 0.15, R * 1.1, 2.4, up, 1, this.live);
      this.fx.hazardOn(p.skin, x, R, dt);
    }
  }

  clear() { for (const s of this.slots) s.id = -1; }
  dispose() { for (const b of Object.values(this.bodies)) b!.dispose(); this.group.removeFromParent(); }
}

/** Height of the middle of an object, for effects that start there. */
export const propMiddle = (skin: PropSkin) => SKINS[skin].mid;
