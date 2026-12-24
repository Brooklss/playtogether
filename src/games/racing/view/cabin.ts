/**
 * What you see through the windows from outside: a driver in every car, and
 * for the saloon (whose model is an empty shell) a whole stripped-out rally
 * cabin with seats, dashboard and roll cage. The detailed cockpit you sit in
 * yourself is in cockpit.ts.
 */
import * as THREE from 'three';
import type { CockpitShape } from './cockpit';

type V3 = [number, number, number];
export interface PartBin { add(g: THREE.BufferGeometry, at: V3, rot: V3, color: V3, rough: number, metal: number, kind?: number): unknown }

const O: V3 = [0, 0, 0];
const CLOTH: V3 = [0.022, 0.024, 0.03], BLACK: V3 = [0.012, 0.012, 0.014], GREY: V3 = [0.055, 0.057, 0.062], METAL: V3 = [0.4, 0.41, 0.43], WHITE: V3 = [0.72, 0.72, 0.7];

/** Tapered tube with round ends from a to b. */
function limb(k: PartBin, a: V3, b: V3, r1: number, r2: number, color: V3, rough = 0.85, metal = 0) {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), n = d.length();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  k.add(new THREE.CylinderGeometry(r2, r1, n, 12, 1, true).translate(0, n / 2, 0).applyQuaternion(q), a, O, color, rough, metal);
  k.add(new THREE.SphereGeometry(r1, 12, 8), a, O, color, rough, metal);
  k.add(new THREE.SphereGeometry(r2, 12, 8), b, O, color, rough, metal);
}
const blob = (k: PartBin, at: V3, size: V3, color: V3, rough = 0.85, metal = 0) => k.add(new THREE.SphereGeometry(1, 20, 14).scale(...size), at, O, color, rough, metal);

export function buildDriver(k: PartBin, s: CockpitShape, team: THREE.Color) {
  const [x, y, z] = s.eye, c: V3 = [team.r, team.g, team.b], head: V3 = [x, y + 0.015, z - 0.1];
  const wheel: V3 = [x, s.dash - 0.17, z + 0.45];
  // Helmet in the car's colour with a white band, dark visor and a peak.
  k.add(new THREE.SphereGeometry(0.133, 28, 20).scale(0.94, 1.02, 1.1), head, O, c, 0.18, 0.1);
  k.add(new THREE.SphereGeometry(0.1345, 28, 6, 0, Math.PI * 2, 0.62, 0.22).scale(0.94, 1.02, 1.1), head, O, WHITE, 0.2, 0.1);
  k.add(new THREE.SphereGeometry(0.137, 24, 10, Math.PI * 0.12, Math.PI * 0.76, 1.12, 0.58).scale(0.94, 1.02, 1.1), head, O, [0.006, 0.007, 0.01], 0.05, 0.5);
  blob(k, [x, y - 0.075, z + 0.02], [0.066, 0.05, 0.045], c, 0.2, 0.1);
  limb(k, [x, y - 0.2, z - 0.15], [x, y - 0.1, z - 0.11], 0.062, 0.058, BLACK);
  // Racing suit: dark with the team colour on the shoulders, and belts.
  blob(k, [x, y - 0.39, z - 0.17], [0.19, 0.23, 0.125], CLOTH);
  blob(k, [x, y - 0.27, z - 0.17], [0.215, 0.085, 0.105], c, 0.75);
  blob(k, [x, y - 0.6, z - 0.12], [0.185, 0.13, 0.16], CLOTH);
  for (const m of [1, -1]) {
    limb(k, [x + m * 0.075, y - 0.19, z - 0.15], [x + m * 0.035, y - 0.5, z - 0.035], 0.017, 0.017, [0.42, 0.02, 0.02], 0.7);
    const shoulder: V3 = [x + m * 0.2, y - 0.265, z - 0.16], hand: V3 = [wheel[0] + m * 0.165, wheel[1] + 0.045, wheel[2] - 0.02];
    const elbow: V3 = [x + m * 0.265, y - 0.43, z + 0.05];
    limb(k, shoulder, elbow, 0.062, 0.05, CLOTH);
    limb(k, elbow, hand, 0.049, 0.034, CLOTH);
    blob(k, hand, [0.042, 0.048, 0.045], WHITE, 0.6);
    limb(k, [x + m * 0.09, y - 0.62, z - 0.05], [x + m * 0.14, y - 0.53, z + 0.36], 0.09, 0.066, CLOTH);
    limb(k, [x + m * 0.14, y - 0.53, z + 0.36], [x + m * 0.11, y - 0.8, z + 0.7], 0.062, 0.045, CLOTH);
  }
}

/** Bucket seat with side bolsters, head rest and harness slots. */
function seat(k: PartBin, x: number, y: number, z: number, c: V3) {
  k.add(new THREE.BoxGeometry(0.42, 0.1, 0.48), [x, y, z + 0.06], [-0.12, 0, 0], CLOTH, 0.92, 0);
  k.add(new THREE.BoxGeometry(0.4, 0.62, 0.085), [x, y + 0.34, z - 0.23], [-0.2, 0, 0], CLOTH, 0.92, 0);
  k.add(new THREE.BoxGeometry(0.15, 0.6, 0.012), [x, y + 0.35, z - 0.18], [-0.2, 0, 0], c, 0.8, 0);
  k.add(new THREE.BoxGeometry(0.27, 0.17, 0.08), [x, y + 0.7, z - 0.31], [-0.14, 0, 0], CLOTH, 0.92, 0);
  for (const m of [1, -1]) {
    k.add(new THREE.CapsuleGeometry(0.05, 0.42, 4, 10), [x + m * 0.205, y + 0.3, z - 0.185], [-0.2, 0, 0], GREY, 0.85, 0);
    k.add(new THREE.CapsuleGeometry(0.045, 0.34, 4, 10), [x + m * 0.21, y + 0.05, z + 0.07], [Math.PI / 2 - 0.12, 0, 0], GREY, 0.85, 0);
  }
}

export function buildSaloon(k: PartBin, s: CockpitShape, team: THREE.Color) {
  const [ex, ey, ez] = s.eye, d = s.dash, [by, bx] = s.belt, c: V3 = [team.r, team.g, team.b];
  const [floor, front, back] = s.tub ?? [0.27, 1.02, -1.28], hz = s.twoSeats ? back + 0.16 : -0.42;
  // The tub: floor, firewall, sides and the wall behind the rear seats.
  k.add(new THREE.BoxGeometry(bx * 2 - 0.1, 0.03, front - back), [0, floor, (front + back) / 2], O, BLACK, 0.95, 0);
  k.add(new THREE.BoxGeometry(bx * 2 - 0.12, d - floor - 0.06, 0.03), [0, (d + floor) / 2 - 0.03, front], O, BLACK, 0.95, 0);
  k.add(new THREE.BoxGeometry(bx * 2 - 0.12, by - floor, 0.03), [0, (by + floor) / 2, back], [-0.12, 0, 0], CLOTH, 0.95, 0);
  k.add(new THREE.BoxGeometry(bx * 2 - 0.22, 0.02, 0.44), [0, by - 0.03, back - 0.2], [0.04, 0, 0], CLOTH, 0.95, 0); // parcel shelf
  for (const m of [1, -1]) {
    k.add(new THREE.BoxGeometry(0.03, by - floor - 0.04, front - back), [m * (bx - 0.07), (by + floor) / 2 - 0.02, (front + back) / 2], O, GREY, 0.85, 0);
    k.add(new THREE.BoxGeometry(0.012, 0.05, 0.85), [m * (bx - 0.09), by - 0.13, 0.25], O, c, 0.5, 0.1);
    k.add(new THREE.BoxGeometry(0.06, 0.045, 0.34), [m * (bx - 0.11), by - 0.25, 0.1], O, BLACK, 0.8, 0);
  }
  // Dashboard with a hood, screen and centre stack.
  k.add(new THREE.CapsuleGeometry(0.085, bx * 2 - 0.36, 6, 14).rotateZ(Math.PI / 2).scale(1, 0.9, 1.5), [0, d - 0.075, 0.7], O, CLOTH, 0.9, 0);
  k.add(new THREE.BoxGeometry(bx * 2 - 0.18, 0.05, 0.3), [0, d - 0.045, 0.86], [0.03, 0, 0], CLOTH, 0.92, 0);
  k.add(new THREE.BoxGeometry(bx * 2 - 0.26, 0.2, 0.2), [0, d - 0.21, 0.74], [0.12, 0, 0], GREY, 0.8, 0);
  k.add(new THREE.BoxGeometry(bx * 2 - 0.3, 0.014, 0.012), [0, d - 0.135, 0.592], O, c, 0.4, 0.2);
  k.add(new THREE.CapsuleGeometry(0.05, 0.2, 4, 12).rotateZ(Math.PI / 2), [ex, d + 0.02, 0.66], O, CLOTH, 0.9, 0);
  k.add(new THREE.BoxGeometry(0.21, 0.07, 0.012), [ex, d + 0.012, 0.61], [0.15, 0, 0], [0.05, 0.11, 0.17], 0.15, 0.2);
  k.add(new THREE.BoxGeometry(0.22, 0.17, 0.03), [0, d - 0.13, 0.6], [0.16, 0, 0], BLACK, 0.3, 0.3);
  k.add(new THREE.BoxGeometry(0.17, 0.34, 0.62), [0, floor + 0.13, 0.32], O, GREY, 0.75, 0);
  limb(k, [0, floor + 0.28, 0.24], [0.01, floor + 0.47, 0.2], 0.009, 0.009, METAL, 0.25, 1);
  blob(k, [0.01, floor + 0.49, 0.2], [0.026, 0.028, 0.026], BLACK, 0.3);
  // Steering wheel.
  const w: V3 = [ex, d - 0.17, ez + 0.45], tilt: V3 = [0.36, 0, 0];
  k.add(new THREE.TorusGeometry(0.172, 0.016, 10, 36), w, tilt, BLACK, 0.6, 0);
  for (const a of [0, Math.PI, -Math.PI / 2]) k.add(new THREE.BoxGeometry(0.16, 0.03, 0.012).translate(0.08, 0, 0).rotateZ(a), w, tilt, METAL, 0.35, 0.9);
  k.add(new THREE.CylinderGeometry(0.045, 0.05, 0.03, 20).rotateX(Math.PI / 2), w, tilt, BLACK, 0.6, 0);
  limb(k, w, [ex, d - 0.24, 0.72], 0.03, 0.035, BLACK);
  // Seats.
  const sy = ey - 0.72;
  seat(k, ex, sy, ez - 0.12, c);
  seat(k, -ex, sy, ez - 0.12, c);
  if (!s.twoSeats) {
    k.add(new THREE.BoxGeometry(1.24, 0.14, 0.46), [0, floor + 0.2, back + 0.42], [-0.08, 0, 0], CLOTH, 0.95, 0);
    k.add(new THREE.BoxGeometry(1.24, 0.5, 0.12), [0, floor + 0.47, back + 0.14], [-0.2, 0, 0], CLOTH, 0.95, 0);
  }
  // Roll cage.
  const pipe = (pts: V3[]) => k.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.18), 36, 0.021, 8), O, O, c, 0.45, 0.2);
  const top = s.roof - 0.075, hx = s.top[0] - 0.07;
  pipe([[bx - 0.12, floor, hz], [bx - 0.13, by - 0.02, hz], [hx, top - 0.03, hz], [hx - 0.1, top, hz], [-hx + 0.1, top, hz], [-hx, top - 0.03, hz], [-bx + 0.13, by - 0.02, hz], [-bx + 0.12, floor, hz]]);
  for (const m of [1, -1]) {
    if (!s.twoSeats) pipe([[m * (hx - 0.02), top - 0.01, hz], [m * (hx - 0.05), top - (s.tub ? 0.19 : 0.13), -0.9], [m * (hx - 0.05), by - 0.02, s.tub ? -1.2 : -1.32]]);
    pipe([[m * (hx - 0.03), top - 0.02, hz], [m * (hx - 0.03), top - 0.02, s.top[2] - 0.1], [m * (bx - 0.13), by + 0.0, s.pillar[2] - 0.12], [m * (bx - 0.12), floor, 0.72]]);
    limb(k, [m * (hx - 0.04), top - 0.03, hz - 0.01], [m * (-bx + 0.18), floor + 0.1, hz - 0.03], 0.018, 0.018, c, 0.45, 0.2);
  }
}
