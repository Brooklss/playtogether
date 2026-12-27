/**
 * What Greywater Docks is put together from: shipping containers with real
 * corrugation, stencilled lettering, bollards and lamp masts, the moored
 * coaster, the quay cranes and the lighthouse. Everything goes into a SetKit.
 */
import * as THREE from 'three';
import type { Paint, SetKit } from '../stagekit';
import { P, SIDES } from './base';

type V3 = [number, number, number];
/** How high the water stands against the quay we fight on. */
export const SEA = -1.35;
/** The ship: where its near side is, its middle and the height of its deck. */
export const SHIP = { z: -45, x: -13, deck: 2.6, bow: 13, stern: -33 } as const;

// ---------------------------------------------------------------- lettering

/** Stencil letters as strokes between the points of a 3 × 5 grid (column, row; rows go up). */
const GLYPH: Record<string, string> = {
  A: '00 03 14 23 20|02 22', B: '00 04 14 23 12 02|12 21 10 00', C: '24 04 00 20', D: '00 04 14 23 21 10 00', E: '24 04 00 20|02 12', F: '24 04 00|02 12', G: '24 04 00 20 22 12', H: '00 04|20 24|02 22', I: '10 14',
  K: '00 04|24 02 20', L: '04 00 20', M: '00 04 12 24 20', N: '00 04 20 24', O: '00 04 24 20 00', P: '00 04 24 22 02', Q: '00 04 24 20 00|11 20', R: '00 04 24 22 02|12 20', S: '24 04 02 22 20 00', T: '04 24|14 10', U: '04 00 20 24', V: '04 10 24', W: '04 00 12 20 24', Y: '04 12 24|12 10',
  '0': '00 04 24 20 00', '1': '10 14', '2': '04 24 22 02 00 20', '3': '04 24 20 00|02 22', '4': '04 02 22|24 20', '5': '24 04 02 22 20 00', '6': '24 04 00 20 22 02', '7': '04 24 10', '8': '00 04 24 20 00|02 22', '9': '22 02 04 24 20 00', '-': '02 22',
};
/** Painted letters on a plane that faces +z; (x, y) is the middle of the line, `h` its height. Four corners a stroke, no picture, no draw call. */
export function letters(k: SetKit, p: Paint, text: string, x: number, y: number, z: number, h: number) {
  const w = h * 0.54, step = h * 0.8, t = h * 0.17, was = k.sheer; k.sheer = true;
  let X = x - (text.length * step - (step - w)) / 2;
  for (const ch of text) {
    for (const line of (GLYPH[ch] ?? '').split('|')) {
      const q = line.split(' ').filter(Boolean).map((s) => [X + (+s[0] / 2) * w, y + (+s[1] / 4 - 0.5) * h]);
      for (let i = 1; i < q.length; i++) { const [ax, ay] = q[i - 1], [bx, by] = q[i]; k.add(new THREE.PlaneGeometry(Math.hypot(bx - ax, by - ay) + t * 0.94, t), p, (ax + bx) / 2, (ay + by) / 2, z, 0, 0, Math.atan2(by - ay, bx - ax)); }
    }
    X += step;
  }
  k.sheer = was;
}

// ---------------------------------------------------------------- containers

/** Pressed steel sheet, w × h, facing +z, its foot at y = 0: real folds, so lamps rake across it. */
function sheet(w: number, h: number): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [], rows = Math.max(2, Math.ceil(h / 0.85)), n = Math.round(w / 0.28), s = w / n, D = 0.036;
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + i * s, f = [[0, -D], [0.18, 0], [0.5, 0], [0.68, -D], [1, -D]];
    for (let j = 1; j < 5; j++) {
      const [a, za] = f[j - 1], [b, zb] = f[j], o = pos.length / 3, dx = (b - a) * s, dz = zb - za, L = Math.hypot(dx, dz);
      for (let r = 0; r <= rows; r++) for (const [u, z] of [[a, za], [b, zb]]) { pos.push(x + u * s, h * r / rows, z); nor.push(-dz / L, 0, dx / L); }
      for (let r = 0; r < rows; r++) { const q = o + r * 2; idx.push(q, q + 1, q + 3, q, q + 3, q + 2); }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}

export const BOX_W = 2.44, BOX_H = 2.59;
export interface CanLook { len: number; c: string; name?: string; ink?: string; /** Number on the doors. */ no?: string; /** Sides with folds: front, back, left end, doors (right end). */ see: string }
/** A container lying along x, standing on y; its long front looks at +z, its doors at +x. */
export function can(k: SetKit, x: number, y: number, z: number, ry: number, o: CanLook, low: boolean) {
  const body: Paint = { ...P(o.c, 'steel'), rough: 0.55 }, dark: Paint = { ...P(o.c, 'rust'), rough: 0.7 }, galv = { ...P('#6f7375', 'metal'), rough: 0.55 }, ink = P(o.ink ?? '#b9b6aa', 'plain'), hl = o.len / 2, hw = BOX_W / 2;
  const wall = (w: number) => (low ? new THREE.PlaneGeometry(w, BOX_H - 0.3, Math.ceil(w), 2).translate(0, (BOX_H - 0.3) / 2, 0) : sheet(w, BOX_H - 0.3)), skin: Paint = low ? P(o.c, 'corr') : body;
  k.at(x, y, z, 0, ry, 0, () => {
    k.box(dark, 0, 0.05, 0, o.len - 0.2, 0.1, BOX_W - 0.12); k.box(body, 0, BOX_H - 0.08, 0, o.len - 0.2, 0.05, BOX_W - 0.16); k.add(new THREE.BoxGeometry(o.len - 0.3, BOX_H - 0.4, BOX_W - 0.3), dark, 0, BOX_H / 2, 0);
    for (const a of SIDES) for (const b of SIDES) { k.box(body, a * (hl - 0.075), 0.1, b * (hw - 0.07), 0.15, BOX_H - 0.2, 0.14); for (const e of [0, BOX_H - 0.12]) k.box(galv, a * (hl - 0.085), e, b * (hw - 0.075), 0.18, 0.12, 0.165); }
    for (const b of SIDES) { k.box(body, 0, 0.02, b * (hw - 0.05), o.len - 0.34, 0.15, 0.09); k.box(body, 0, BOX_H - 0.13, b * (hw - 0.05), o.len - 0.34, 0.1, 0.09); }
    for (const a of SIDES) { k.box(body, a * (hl - 0.05), 0.02, 0, 0.09, 0.15, BOX_W - 0.3); k.box(body, a * (hl - 0.05), BOX_H - 0.13, 0, 0.09, 0.11, BOX_W - 0.3); }
    if (o.see.includes('f')) { k.add(wall(o.len - 0.3), skin, 0, 0.16, hw - 0.03); if (o.name) letters(k, ink, o.name, 0, 1.45, hw - 0.022, Math.min(1.1, (o.len - 1) / (o.name.length * 0.8))); if (o.no) letters(k, ink, o.no, hl - 1.1, 2.26, hw - 0.022, 0.15); }
    if (o.see.includes('b')) { k.add(wall(o.len - 0.3), skin, 0, 0.16, -hw + 0.03, 0, Math.PI); if (o.name) k.at(0, 0, 0, 0, Math.PI, 0, () => letters(k, ink, o.name!, 0, 1.45, hw - 0.022, Math.min(1.1, (o.len - 1) / (o.name!.length * 0.8)))); }
    if (o.see.includes('l')) k.add(wall(BOX_W - 0.26), skin, -hl + 0.03, 0.16, 0, 0, -Math.PI / 2);
    if (o.see.includes('d')) k.at(hl - 0.04, 0, 0, 0, Math.PI / 2, 0, () => { // two leaves, four locking bars with their cams and handles, hinges
      for (const s of SIDES) {
        k.box(body, s * 0.545, 0.16, 0, 1.06, BOX_H - 0.3, 0.05); for (const e of [0.55, 1.25, 1.9]) k.box(body, s * 0.545, e, 0.03, 0.98, 0.07, 0.03);
        for (const e of [0.3, 0.78]) { k.bar(galv, [s * e, 0.12, 0.075], [s * e, BOX_H - 0.1, 0.075], 0.02, 6); for (const v of [0.2, 0.9, 1.7, 2.32]) k.box(galv, s * e, v, 0.06, 0.12, 0.07, 0.05); k.box(galv, s * e + s * 0.17, 1.02, 0.09, 0.36, 0.035, 0.02); }
        for (const v of [0.35, 0.95, 1.55, 2.1]) k.box(dark, s * 1.07, v, 0.03, 0.12, 0.13, 0.05);
      }
      k.box(P('#0c0c0c', 'rubber'), 0, 0.16, 0.02, 0.035, BOX_H - 0.3, 0.03);
      if (o.no) { letters(k, ink, o.no, 0.55, 2.22, 0.028, 0.13); letters(k, ink, '22G1', 0.55, 2.03, 0.028, 0.1); }
      if (o.name) letters(k, ink, o.name, -0.55, 1.62, 0.028, Math.min(0.2, 0.95 / (o.name.length * 0.8)));
    });
  });
}

// ---------------------------------------------------------------- things on the quay

export function bollard(k: SetKit, x: number, z: number) {
  const iron: Paint = { ...P('#33312e', 'rust'), rough: 0.55 };
  k.box(iron, x, 0, z, 0.72, 0.05, 0.6); k.cyl(iron, x, 0.05, z, 0.2, 0.16, 0.34, 16); k.cyl(iron, x, 0.37, z, 0.17, 0.27, 0.08, 16); k.add(new THREE.SphereGeometry(0.27, 16, 6, 0, 6.29, 0, 1.57), iron, x, 0.45, z, 0, 0, 0, 1, 0.45, 1);
  for (let i = 0; i < 4; i++) k.add(new THREE.TorusGeometry(0.205 + (i % 2) * 0.012, 0.03, 4, 14).rotateX(Math.PI / 2 + (i - 1.5) * 0.06), P('#8a8068', 'plain'), x, 0.13 + i * 0.056, z);
}
/** A steel mast with a ladder and `heads` floodlights that look at (tx, 0, tz). Returns where the lamps are. */
export function mast(k: SetKit, x: number, z: number, h: number, c: string, tx: number, tz: number, heads: number): V3 {
  const galv = { ...P('#747a7c', 'metal'), rough: 0.5 }, black = P('#1a1b1c', 'steel'), a = Math.atan2(tx - x, tz - z), d = Math.hypot(tx - x, tz - z), pitch = Math.atan2(h, d);
  k.box(P('#77736a', 'concrete'), x, 0, z, 0.8, 0.5, 0.8); k.cyl(galv, x, 0.5, z, 0.14, 0.085, h - 0.4, 12); k.box(black, x + 0.17, 1.2, z + 0.06, 0.3, 0.5, 0.2); k.bar(black, [x + 0.14, 0.4, z + 0.05], [x + 0.14, 1.2, z + 0.05], 0.025, 5);
  for (let i = 0; i < Math.floor(h * 2.6); i++) k.bar(galv, [x - 0.2, 1.4 + i * 0.34, z + 0.1], [x + 0.2, 1.4 + i * 0.34, z + 0.1], 0.012, 3);
  k.at(x, h, z, 0, a, 0, () => { k.bar(galv, [-0.62, 0, 0], [0.62, 0, 0], 0.04, 6); for (let i = 0; i < heads; i++) k.at((i - (heads - 1) / 2) * 0.52, 0.02, 0.16, pitch * 0.85, 0, 0, () => { k.box(black, 0, -0.17, -0.06, 0.44, 0.34, 0.16); k.box(P(c, 'plain', 5), 0, -0.14, 0.028, 0.38, 0.28, 0.01); }); });
  return [x + Math.sin(a) * 0.2, h, z + Math.cos(a) * 0.2];
}
/** A coil of mooring rope lying on the ground. */
export function coil(k: SetKit, x: number, z: number, r: number, turns: number) {
  const rope: Paint = P('#7d745c', 'plain');
  for (let i = 0; i < turns; i++) k.add(new THREE.TorusGeometry(r - (i % 3) * 0.075, 0.042, 4, 18).rotateX(Math.PI / 2 + Math.sin(i * 2.1) * 0.03), rope, x + Math.sin(i * 1.7) * 0.02, 0.045 + Math.floor(i / 3) * 0.075, z);
  k.cable(rope, [x + r, 0.05, z], [x + r + 0.9, 0.04, z + 0.35], 0, 0.04);
}

// ---------------------------------------------------------------- the ship

/** Half the hull's width at x (bow to the right) for a given height share 0 (keel) … 1 (deck). */
const beam = (x: number, v: number) => {
  const { bow, stern } = SHIP, B = 5.2, e = Math.max(0, 1 - (bow + v * 2.2 - x) / 15), s = Math.max(0, 1 - (x - stern + v * 1.2) / 8);
  return B * Math.pow(Math.max(0, 1 - Math.pow(e, 2.1 + v * 1.1)), 0.75) * (1 - 0.45 * s * s * (1.5 - v));
};
const sheer = (x: number) => SHIP.deck + 2.6 * Math.pow(Math.max(0, (x - 4) / 11), 1.6) + 0.5 * Math.pow(Math.max(0, (-22 - x) / 11), 2);

function hull(y0: number, y1: (x: number) => number, rows: number): THREE.BufferGeometry {
  const n = 46, pos: number[] = [], idx: number[] = [], { stern, bow, z } = SHIP;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= n; i++) {
    const u = 1 - Math.pow(1 - i / n, 1.5), top = y1(stern + (bow - stern) * u), y = y0 + (top - y0) * (j / rows), v = (y - SEA + 1) / (SHIP.deck - SEA + 1), x = stern + (bow + v * 2.2 - stern) * u;
    pos.push(x, y, z - 5.2 + beam(x, v));
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + n + 1; idx.push(a, a + 1, b + 1, a, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Where its lamps are: over the hatches, on the bridge front, at the bow. */
export const SHIP_LAMPS: V3[] = [[-17.4, 11.6, -45.2], [-9.4, 10.6, -44], [2.6, 10.6, -44], [7.8, 8.6, -46.5], [-26, 7.2, -45]];

/** A coaster of about fifty metres with two layers of containers, seen from the side. */
export function ship(k: SetKit, low: boolean, q: () => number) {
  const { deck, z } = SHIP, black: Paint = { ...P('#26363d', 'steel'), rough: 0.45 }, red: Paint = { ...P('#5c231c', 'rust'), rough: 0.6 }, white: Paint = { ...P('#a9aca6', 'steel'), rough: 0.5 }, grey = P('#50565a', 'steel'), buff = P('#8a5a2c', 'steel'), dark = P('#141516', 'steel');
  k.add(hull(SEA - 1.4, () => SEA + 0.75, 2), red); k.add(hull(SEA + 0.75, (x) => sheer(x), 5), black); k.add(hull(deck - 0.05, (x) => sheer(x) + 0.05, 1), { ...white, c: '#7f847f' }, 0, 0, 0.03);
  // draught marks, plates, rust from the hawse pipe, anchor, name
  const nameZ = z + 0.035; letters(k, P('#a8a89c', 'plain'), 'OSTREL', -9.5, 0.75, nameZ, 1.7); letters(k, P('#a8a89c', 'plain'), 'MARA DOON', 7.0, 3.1, z - 0.18, 0.44);
  k.box(red, 9.9, 0.7, z - 1.15, 0.5, 1.6, 0.14, 0, 0.5); k.at(9.7, 2.3, z - 0.95, 0, 0.5, 0, () => { k.box(dark, 0, -0.5, 0.1, 0.16, 1.2, 0.14); k.box(dark, 0, -0.6, 0.1, 0.9, 0.24, 0.2); });
  for (let x = -30; x < 8; x += 5.5) k.box(P('#121516', 'rubber'), x, SEA + 1.4, z + 0.05, 0.08, 3, 0.05);
  // deck plate, hatch coaming, lashing bridges and the boxes between them
  k.box(grey, -9, deck - 0.3, z - 5.2, 42, 0.25, 9); k.box(P('#5a4236', 'rust'), -6.6, deck, z - 4.6, 19.6, 0.9, 7.4);
  const cs = ['#6b2f24', '#2c4454', '#7a6a4c', '#3f5548', '#8a8c86', '#7c4a24', '#30363c', '#54302e'];
  let last = -1;
  for (let b = 0; b < 3; b++) { const x = -13.1 + b * 6.5, tall = [2, 3, 1][b]; for (let l = 0; l < tall; l++) { let c = Math.floor(q() * 8); if (c === last) c = (c + 3) % 8; last = c; k.box(P(cs[c], 'corr'), x, deck + 0.9 + l * 2.62, z - 1.7, 6.05, 2.56, 2.4); if (!low) k.box(P(cs[(c + 2) % 8], 'corr'), x, deck + 0.9 + l * 2.62, z - 4.3, 6.05, 2.56, 2.4); const nm = ['BRINMOOR', '', 'OSTREL', 'QUILLMERE', '', 'BRINMOOR'][b * 2 + (l % 2)]; if (nm && l < 2) letters(k, P('#9c9a90', 'plain'), nm, x, deck + 2.2 + l * 2.62, z - 0.48, 0.72); } }
  for (let b = 0; b < 4; b++) { const x = -16.35 + b * 6.5; for (const e of [-0.9, -4.6]) k.box(grey, x, deck, z + e, 0.2, 5.6, 0.2); k.box(grey, x, deck + 5.5, z - 2.8, 0.3, 0.12, 4.2); k.bar(grey, [x, deck + 0.4, z - 0.8], [x + 3, deck + 3.2, z - 0.45], 0.03, 3); k.bar(grey, [x, deck + 3.2, z - 0.8], [x + 3, deck + 0.8, z - 0.45], 0.03, 3); }
  // the house aft: five decks that step back, a bridge with wings, funnel, masts
  const win = (x: number, y: number, w: number, h: number, on: number, zz: number) => k.box(on ? P('#ffdca4', 'plain', on) : P('#0a0d0f', 'glass'), x, y, zz, w, h, 0.05);
  k.at(6.6, 0, 0, 0, 0, 0, () => {
  k.box(white, -30, deck, z - 5.1, 11.6, 2.9, 8.8); k.box(white, -29.6, deck + 2.9, z - 5.1, 9.8, 2.6, 8); k.box(white, -29.2, deck + 5.5, z - 5.1, 8.6, 2.5, 7.4); k.box(white, -28.4, deck + 8.0, z - 5.1, 6.6, 2.7, 7.8); k.box(white, -28.4, deck + 10.6, z - 5.0, 7.4, 0.2, 9.6);
  for (let l = 0; l < 3; l++) { const y = deck + [1.4, 4.2, 6.7][l], n = [8, 7, 6][l], zz = z - [0.68, 1.08, 1.38][l], x0 = [-34.9, -33.9, -33][l]; for (let i = 0; i < n; i++) win(x0 + i * 1.32, y, 0.5, 0.6, q() < 0.42 ? 0.9 + q() * 0.7 : 0, zz); k.box(grey, x0 + n * 0.62, y + 1.4, zz + 0.4, n * 1.45, 0.08, 0.9); for (const h of [0.5, 0.95]) k.bar(white, [x0 - 0.5, y + 1.4 + h, zz + 0.8], [x0 + n * 1.36, y + 1.4 + h, zz + 0.8], 0.025, 3); }
  for (let i = 0; i < 6; i++) win(-31.1 + i * 1.08, deck + 9.0, 0.96, 1.0, i > 2 ? 0.35 : 0.2, z - 1.17); k.box(P('#7ce0b0', 'plain', 0.5), -26.5, deck + 9.1, z - 1.13, 0.3, 0.12, 0.02);
  k.box(white, -28.4, deck + 7.9, z - 0.7, 6.8, 1.0, 1.2); // bridge wing
  k.at(-34.2, deck + 5.4, z - 5.2, 0, 0, 0.05, () => { k.box(buff, 0, 0, 0, 2.6, 5.2, 3); k.box(dark, 0, 5.2, 0, 2.7, 0.7, 3.1); k.box(P('#a8a89c', 'plain'), 0, 2.6, 1.52, 2.6, 0.8, 0.03); for (const e of [-0.6, 0.5]) k.cyl(dark, e, 5.7, 0, 0.2, 0.2, 1.1, 8); });
  k.bar(white, [-28.4, deck + 10.7, z - 5], [-28.4, deck + 15.4, z - 5], 0.13, 6); k.box(white, -28.4, deck + 12.9, z - 5, 2.6, 0.12, 0.2); k.box(white, -28.4, deck + 13.6, z - 4.8, 2.0, 0.2, 0.3); for (const e of [-1, 1]) k.bar(dark, [-28.4, deck + 15, z - 5], [-28.4 + e * 3, deck + 10.8, z - 4], 0.02, 3);
  // lifeboat on its davits, rails, mast on the forecastle, windlass
  k.at(-33.6, deck + 4.5, z + 0.1, 0, 0, 0, () => { k.add(new THREE.SphereGeometry(1, 14, 8), P('#b04a1c', 'plain'), 0, 0, 0, 0, 0, 0, 1.9, 0.62, 0.7); for (const e of [-1.3, 1.3]) k.bar(white, [e, 1.2, -0.6], [e, 0.4, 0.1], 0.07, 4); });
  });
  k.sheer = true; for (let x = -32; x < 13; x += 1.7) { const y = sheer(x), zz = z - 5.3 + beam(x, 1); k.bar(white, [x, y, zz], [x, y + 1, zz], 0.025, 3); if (x > -31) for (const h of [0.55, 1]) k.bar(white, [x - 1.7, sheer(x - 1.7) + h, z - 5.3 + beam(x - 1.7, 1)], [x, y + h, zz], 0.02, 3); } k.sheer = false;
  k.bar(white, [7.8, 3.4, z - 5], [7.8, 9.4, z - 5], 0.15, 7); k.box(white, 7.8, 8.4, z - 4.8, 1.6, 0.1, 0.9); k.box(grey, 9.8, 4.2, z - 4.6, 1.8, 0.9, 1.6);
  for (const [x, y, zz] of SHIP_LAMPS) { k.box(dark, x, y, zz, 0.5, 0.26, 0.24); k.box(P('#f0f4ff', 'plain', 5), x, y - 0.04, zz + 0.04, 0.44, 0.05, 0.24); if (y > 10 && y < 11) k.bar(grey, [x, deck, zz - 1], [x, y + 0.1, zz], 0.07, 5); }
}

// ---------------------------------------------------------------- cranes, far quay, lighthouse

export const BOOM = { y: 17.2, z: -82, x0: 25, x1: -24 } as const;
/** A ship-to-shore crane in profile: portal, a long lattice boom to the left (or raised), stays from its peak, a machine house. */
export function crane(k: SetKit, x: number, z: number, up: boolean, low: boolean, s = 1) {
  const c: Paint = { ...P('#54646c', 'steel'), rough: 0.6 }, g = P('#4a4f52', 'steel'), y = BOOM.y, D = 5;
  k.at(x, 0, z, 0, 0, 0, () => {
    for (const d of up ? [0] : [0, -D * 1.6]) {
      for (const [a, b] of [[-6, -5.4], [6, 5.2]] as const) { k.beam(c, [a, 0, d], [b, y, d], 0.95); k.box(g, a, -0.4, d, 2.4, 0.9, 1); }
      k.beam(c, [-5.8, 5.2, d], [5.7, 5.2, d], 0.8); k.beam(c, [-5.7, 5.4, d], [5.2, y - 0.5, d], 0.42);
      k.beam(c, [-5.4, y, d], [-1.6, y + 9, d], 0.6); k.beam(c, [5.2, y, d], [-1.6, y + 9, d], 0.5);
    }
    k.box(c, -5.6, 5, -D * 0.8, 0.7, 0.8, D * 1.6); k.box(c, 5.5, 5, -D * 0.8, 0.7, 0.8, D * 1.6); k.box(c, -1.6, y + 8.6, -D * 0.8, 0.6, 0.6, D * 1.6);
    // girder and boom: two chords with lacing
    const span = (x0: number, x1: number, tilt: number) => k.at(x0, y + 0.4, 0, 0, 0, tilt, () => { const L = x1 - x0, n = Math.round(Math.abs(L) / 2.6); for (const d of [0.7, -1.7]) { k.beam(c, [0, 0, d], [L, 0, d], 0.55); k.bar(c, [0, 1.7, d], [L, 1.7, d], 0.12, 4); if (!low || d > 0) for (let i = 0; i < n; i++) k.bar(c, [i / n * L, i % 2 ? 1.7 : 0.2, d], [(i + 1) / n * L, i % 2 ? 0.2 : 1.7, d], 0.075, 3); } for (let i = 0; i <= n; i += 2) k.bar(c, [i / n * L, 0, 0.7], [i / n * L, 0, -1.7], 0.09, 3); });
    span(-5, 11, 0); span(-5, up ? -34 : -36, up ? -1.25 : 0);
    if (!up) { k.bar(g, [-1.6, y + 9, 0], [-20, y + 2.1, 0], 0.09, 4); k.bar(g, [-1.6, y + 9, 0], [-33, y + 2.1, 0], 0.09, 4); } else k.bar(g, [-1.6, y + 9, 0], [-9, y + 13, 0], 0.09, 4);
    k.bar(g, [-1.6, y + 9, 0], [10.6, y + 2.1, 0], 0.09, 4);
    k.box(P('#8f8f88', 'corr'), 5.4, y + 1.4, -0.6, 6, 2.9, 3.2); for (let i = 0; i < 3; i++) k.box(P('#ffd9a0', 'plain', 0.9), 3.6 + i * 1.7, y + 2.6, 1.04, 0.6, 0.6, 0.04);
    for (let i = 0; i < 5; i++) { k.bar(g, [6.3, 1 + i * 3.1, 0.6], [7.6, 2.55 + i * 3.1, 0.6], 0.06, 3); k.bar(g, [7.6, 2.55 + i * 3.1, 0.6], [6.3, 4.1 + i * 3.1, 0.6], 0.06, 3); }
  }, s);
}
export const TOWER: V3 = [40, 18.2, -128];
/** The breakwater with its lighthouse, and the low dark coast to the left. */
export function coast(k: SetKit, q: () => number, low: boolean) {
  const white: Paint = P('#8f928c', 'paint'), band: Paint = P('#6a2019', 'paint'), rock = P('#3a3c3b', 'concrete'), dark = P('#17191a', 'steel'), [X, , Z] = TOWER;
  k.box(rock, X + 22, SEA - 1, Z - 1, 64, 3.6, 7); for (let i = 0; i < (low ? 24 : 60); i++) { const s = 1 + q() * 1.7; k.add(new THREE.IcosahedronGeometry(s, 0), rock, X - 11 + q() * 60, SEA + 0.4 + q() * 1.2, Z + 2.6 + q() * 2.4, q() * 3, q() * 3, q() * 3, 1.2, 0.8, 1); }
  k.cyl(rock, X, SEA, Z, 5.5, 4.6, 4.4, 14);
  for (let i = 0; i < 5; i++) { const r = (v: number) => 2.5 - v * 0.95; k.cyl(i % 2 ? band : white, X, 2.2 + i * 2.8, Z, r(i / 5), r((i + 1) / 5), 2.8, 18); }
  k.cyl(dark, X, 16.2, Z, 2.3, 2.3, 0.3, 18); for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; k.bar(dark, [X + Math.cos(a) * 2.2, 16.5, Z + Math.sin(a) * 2.2], [X + Math.cos(a) * 2.2, 17.4, Z + Math.sin(a) * 2.2], 0.05, 3); } k.add(new THREE.TorusGeometry(2.2, 0.06, 4, 20).rotateX(1.571), dark, X, 17.4, Z);
  k.cyl(P('#ffeec8', 'plain', 1.3), X, 16.9, Z, 1.05, 1.05, 2.3, 12); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283 + 0.3; k.bar(dark, [X + Math.cos(a) * 1.25, 16.5, Z + Math.sin(a) * 1.25], [X + Math.cos(a) * 1.25, 19.4, Z + Math.sin(a) * 1.25], 0.07, 3); } k.cyl(band, X, 19.3, Z, 1.6, 0.15, 1.5, 14);
  const land = (z: number, x0: number, x1: number, h: number, c: string) => { const sh = new THREE.Shape(); sh.moveTo(x0, -4); for (let i = 0; i <= 18; i++) { const u = i / 18; sh.lineTo(x0 + (x1 - x0) * u, (h * (0.55 + 0.3 * Math.sin(u * 7 + z) + 0.15 * Math.sin(u * 19))) * Math.min(1, (1 - u) * 5) - 0.5); } sh.lineTo(x1, -4); k.add(new THREE.ShapeGeometry(sh), P(c, 'plain'), 0, 0, z); };
  land(-205, -150, 26, 13, '#1a1e20');
}
