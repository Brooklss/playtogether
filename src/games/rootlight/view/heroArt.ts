/**
 * How the two heroes are drawn. A pose (where the joints are) goes in, ink and
 * paint come out. Both look to the right, feet at 0,0; heroes.ts moves them.
 *
 * Burr, the last Grower: small and sturdy, hair like a hedge with two leaves in
 * it, a collar of chestnut spikes, a cape of leaves and a bow that is still alive.
 * Filo, the last Lamplighter: long and thin, white hair, torn blue coat, a brass
 * shoulder, a lamp on the forehead and a sword with a burning wire in it.
 */
import { Pen, joint, mix, type Pt } from './ink';

export interface Pose {
  hip: Pt; lean: number; head: Pt; headA: number;
  foot: [Pt, Pt]; footA: [number, number]; hand: [Pt, Pt];
  /** Swing of coat and cape, minus = blown back. */
  tail: number;
  /** Scarf (Filo), from the neck outwards. */
  cloth: Pt[];
  /** Eyes: direction, open 0..1, fear 0..1. */
  ex: number; ey: number; open: number; fear: number;
  talk: number; angry: number;
  /** Filo: the spark is with him 0..1. Burr: sizes and angles of the two leaves, spread of the cape 0..1. */
  lit: number; leaf: [number, number, number, number]; used: [number, number]; spread: number;
  /** Sword or bow: angle, 1 = put away on the back. */
  arm: number; stow: number;
  /** Bow pulled back 0..1, or -1 without an arrow. */
  draw: number;
  /** Cut of the sword: angle from, to, strength (0 = none). */
  cut: [number, number, number];
  t: number;
}

const F = { skin: '#f2cda9', skinS: '#d8957c', hair: '#f4ecd6', hairS: '#c4b3a3', coat: '#56688c', coatS: '#3a4260', in: '#a84a3a', leg: '#443b52', legS: '#2f283b', boot: '#86705f', bootS: '#5b4a42', brass: '#d9a552', brassS: '#a56c37', scarf: '#dd6a44', scarfS: '#a54438', glove: '#94603f', gloveS: '#653d31', steel: '#dedbcd', steelS: '#9b98a2' };
const B = { skin: '#cd9570', skinS: '#a06148', hair: '#9a4c35', hairS: '#67322d', leaf: '#93b356', leafS: '#5f8048', tunic: '#eeddb0', tunicS: '#c0a27b', fur: '#ad6a3c', furS: '#733f2e', leg: '#757c4c', legS: '#50573b', boot: '#80503a', bootS: '#57342c', fluff: '#f3e8cb', belt: '#613a33', wood: '#9a6740', woodS: '#66402f' };

function eye(p: Pen, x: number, y: number, rx: number, ry: number, s: Pose, iris: string) {
  const o = s.open;
  if (o < 0.25) { p.stroke([[x - rx * 1.2, y], [x, y - ry * 0.25], [x + rx * 1.2, y]], 0.026); return; }
  const big = 1 + s.fear * 0.25;
  p.dot(x, y, rx * 1.28 * big, p.ink, ry * o * 1.2 * big);
  p.dot(x, y - ry * 0.08, rx * big, '#fffaf0', ry * o * 0.95 * big);
  const ix = x + s.ex * rx * 0.42, iy = y + s.ey * ry * 0.35, k = 1 - s.fear * 0.35;
  p.dot(ix, iy, rx * 0.72 * k, iris, Math.min(ry * 0.72, ry * o * 0.8) * k); p.dot(ix, iy, rx * 0.4 * k, p.ink, ry * 0.42 * o * k);
  p.dot(ix + rx * 0.22, iy + ry * 0.3, rx * 0.24, '#fff', ry * 0.2);
}

function leaf(p: Pen, x: number, y: number, len: number, wide: number, a: number, c: string, d: string, line = 0.8) {
  if (len < 0.05) return;
  p.at(x, y, a, () => {
    p.shape([[0, 0], [wide * 0.72, len * 0.28], [wide, len * 0.55], [wide * 0.62, len * 0.82], [0, len], [-wide * 0.62, len * 0.82], [-wide, len * 0.55], [-wide * 0.72, len * 0.28]], c, { shade: d, dx: wide * 0.55, dy: 0.02, line, round: 0.55 });
    p.stroke([[0, len * 0.02], [wide * 0.05, len * 0.5], [0, len * 0.9]], 0.022, mix(d, p.ink, 0.35));
    for (const k of [0.35, 0.58]) { p.stroke([[0, len * k], [wide * 0.55, len * (k + 0.16)]], 0.014, mix(d, p.ink, 0.25)); p.stroke([[0, len * k], [-wide * 0.55, len * (k + 0.16)]], 0.014, mix(d, p.ink, 0.25)); }
  });
}

// ---------------------------------------------------------------------- Filo

export function paintFilo(p: Pen, s: Pose) {
  const [hx, hy] = s.hip, sh: Pt = [hx + Math.sin(s.lean) * 0.47, hy + Math.cos(s.lean) * 0.47], sw = s.tail;
  const steel = () => sword(p, s);
  if (s.stow > 0.5) p.at(sh[0] - 0.1, sh[1] + 0.12, -1.95 - s.lean, () => blade(p, s, -0.2));

  // Scarf, blown back.
  if (s.cloth.length > 2) {
    const c = s.cloth, n = c.length;
    for (const k of [1, 0]) {
      const w = (i: number) => (0.05 + 0.05 * Math.sin((i / (n - 1)) * 2.6)) * (k ? 0.85 : 1), up: Pt[] = [], dn: Pt[] = [], off = k * -0.09;
      for (let i = 0; i < n - k * 2; i++) { const a = c[Math.max(0, i - 1)], b = c[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; up.push([c[i][0] - (dy / l) * w(i), c[i][1] + off * (i / n) + (dx / l) * w(i)]); dn.unshift([c[i][0] + (dy / l) * w(i), c[i][1] + off * (i / n) - (dx / l) * w(i)]); }
      const e = c[n - 1 - k * 2], q = c[n - 2 - k * 2];
      p.shape([...up, [e[0] + (e[0] - q[0]) * 0.7, e[1] + off + 0.05], [e[0], e[1] + off], [e[0] + (e[0] - q[0]) * 0.6, e[1] + off - 0.07], ...dn], k ? F.scarfS : F.scarf, { shade: k ? undefined : F.scarfS, dx: 0.01, dy: 0.045, round: 0.6, line: 0.9 });
    }
  }
  // Far arm and leg.
  arm(p, [sh[0] + 0.07, sh[1] - 0.04], s.hand[1], 0.27, 0.27, F.coatS, F.gloveS, -1, 0.062);
  legF(p, [hx + 0.05, hy], s.foot[1], s.footA[1], true);
  // Back of the coat.
  p.at(hx, hy, -s.lean * 0.6, () => p.shape([[-0.13, 0.12], [-0.02, 0.1], [0.02 + sw * 0.25, -0.22], [-0.06 + sw * 0.55, -0.4], [-0.1 + sw * 0.8, -0.33], [-0.17 + sw * 1.05, -0.52 + Math.abs(sw) * 0.35], [-0.21 + sw * 1.1, -0.4 + Math.abs(sw) * 0.3], [-0.3 + sw * 1.25, -0.47 + Math.abs(sw) * 0.42], [-0.22 + sw * 0.6, -0.12]], F.in, { shade: '#79352f', dx: 0.05, dy: 0.03, round: 0.2 }));
  legF(p, [hx - 0.04, hy], s.foot[0], s.footA[0], false);

  // Coat.
  p.at(hx, hy, -s.lean, () => {
    p.shape([[-0.17, 0.05], [0.1, 0.05], [0.13 + sw * 0.1, -0.1], [0.07 + sw * 0.3, -0.27], [0.03 + sw * 0.4, -0.2], [-0.03 + sw * 0.55, -0.36], [-0.09 + sw * 0.7, -0.29], [-0.17 + sw * 0.9, -0.43 + Math.abs(sw) * 0.2], [-0.24 + sw * 0.75, -0.2]], F.coat, { shade: F.coatS, dx: 0.06, dy: 0.05, round: 0.2, specks: 4, hatch: 3 });
    p.shape([[-0.15, -0.02], [-0.17, 0.2], [-0.21, 0.4], [-0.14, 0.53], [0.02, 0.57], [0.15, 0.5], [0.2, 0.36], [0.16, 0.14], [0.14, -0.02]], F.coat, { shade: F.coatS, dx: 0.08, dy: 0.04, round: 0.45, specks: 5, hatch: 3 });
    // open collar, shirt, buttons
    p.flat([[0.05, 0.5], [0.15, 0.47], [0.1, 0.3]], '#efe2c4');
    p.stroke([[0.1, 0.32], [0.085, 0.14], [0.09, -0.02]], 0.03);
    for (const y of [0.24, 0.13]) p.oval(0.135, y, 0.018, 0.018, F.brass, { line: 0.3 });
    p.shape([[-0.18, -0.035], [0.17, -0.035], [0.175, 0.055], [-0.18, 0.055]], '#6d4035', { shade: '#4b2b2b', dx: 0, dy: 0.03, line: 0.7, round: 0.1 });
    p.shape([[0.05, -0.05], [0.14, -0.05], [0.14, 0.07], [0.05, 0.07]], F.brass, { shade: F.brassS, dx: 0.02, dy: 0.03, line: 0.6, round: 0.2 });
    // small lamp on the belt
    p.at(-0.13, -0.03, -sw * 0.5, () => { p.stroke([[0, 0], [0, -0.06]], 0.03); p.shape([[-0.05, -0.07], [0.05, -0.07], [0.06, -0.19], [-0.06, -0.19]], mix('#5f6474', '#ffd768', s.lit), { line: 0.7, round: 0.2 }); p.shape([[-0.065, -0.05], [0.065, -0.05], [0.05, -0.085], [-0.05, -0.085]], F.brass, { line: 0.5, round: 0.1 }); p.flat([[-0.06, -0.185], [0.06, -0.185], [0.05, -0.215], [-0.05, -0.215]], F.brassS); });
    // scarf around the neck
    p.shape([[-0.19, 0.46], [-0.21, 0.58], [-0.08, 0.66], [0.09, 0.64], [0.18, 0.55], [0.15, 0.46], [0.02, 0.41]], F.scarf, { shade: F.scarfS, dx: 0.02, dy: 0.06, round: 0.55, specks: 2 });
    p.stroke([[-0.15, 0.56], [0, 0.5], [0.14, 0.55]], 0.022);
  });

  headF(p, s);
  if (s.stow <= 0.5) steel();
  // Near arm with the brass shoulder.
  arm(p, [sh[0] - 0.06, sh[1] - 0.05], s.hand[0], 0.27, 0.27, F.coat, F.glove, -1, 0.07, F.coatS);
  p.at(sh[0] - 0.07, sh[1] - 0.01, -s.lean * 0.7 + (s.hand[0][1] > sh[1] ? 0.5 : 0) * (s.hand[0][0] > sh[0] ? 1 : -1), () => {
    p.shape([[-0.16, -0.13], [-0.17, 0.02], [-0.09, 0.12], [0.05, 0.12], [0.13, 0.03], [0.12, -0.12], [0, -0.08]], F.brass, { shade: F.brassS, dx: 0.04, dy: 0.05, round: 0.4, specks: 5, hatch: 2 });
    p.stroke([[-0.12, -0.03], [-0.01, 0.03], [0.09, -0.03]], 0.02);
    for (let i = 0; i < 5; i++) { const a = 0.4 + i * 0.58; p.stroke([[-0.02 + Math.cos(a) * 0.035, 0.045 + Math.sin(a) * 0.02], [-0.02 + Math.cos(a) * 0.07, 0.045 + Math.sin(a) * 0.045]], 0.016); }
  });
}

function legF(p: Pen, hip: Pt, f: Pt, a: number, far: boolean) {
  const k = joint(hip, [f[0], f[1] + 0.08], 0.36, 0.36, 1), an: Pt = [f[0], f[1] + 0.08], m: Pt = [k[0] + (an[0] - k[0]) * 0.18, k[1] + (an[1] - k[1]) * 0.18];
  p.limb([hip, k, an], 0.1, 0.06, far ? F.legS : F.leg, { shade: far ? undefined : F.legS, dx: 0.04, dy: 0 });
  p.limb([m, an], 0.088, 0.072, far ? F.bootS : F.boot, { shade: far ? mix(F.bootS, p.ink, 0.35) : F.bootS, dx: 0.045, dy: 0, specks: 3 });
  p.at(an[0], an[1], a, () => p.shape([[-0.085, -0.075], [0.17, -0.078], [0.19, -0.03], [0.09, 0.03], [0.06, 0.06], [-0.075, 0.05]], far ? F.bootS : F.boot, { shade: far ? mix(F.bootS, p.ink, 0.35) : F.bootS, dx: 0.0, dy: 0.05, round: 0.35 }));
  if (!far) p.oval(k[0] + 0.02, k[1] - 0.01, 0.07, 0.075, F.brass, { shade: F.brassS, dx: 0.02, dy: 0.03, line: 0.8 });
}

function arm(p: Pen, a: Pt, b: Pt, l1: number, l2: number, sleeve: string, glove: string, side: number, r: number, shade?: string) {
  const e = joint(a, b, l1, l2, side), m: Pt = [e[0] + (b[0] - e[0]) * 0.35, e[1] + (b[1] - e[1]) * 0.35], d = Math.hypot(b[0] - e[0], b[1] - e[1]) || 1, ux = (b[0] - e[0]) / d, uy = (b[1] - e[1]) / d;
  p.limb([a, e, b], r * 1.15, r * 0.8, sleeve, { shade, dx: 0.02, dy: 0.04, hatch: shade ? 2 : 0 });
  p.limb([m, b], r * 1.02, r * 0.86, glove, { shade: mix(glove, p.ink, 0.35), dx: 0.01, dy: 0.035, line: 0.9 });
  p.oval(b[0] + ux * 0.03, b[1] + uy * 0.03, r * 1.02, r * 0.96, glove, { shade: mix(glove, p.ink, 0.35), dx: 0.01, dy: 0.03, line: 0.85 });
}

function headF(p: Pen, s: Pose) {
  p.at(s.head[0], s.head[1], -s.headA, () => {
    const w = Math.sin(s.t * 2.2) * 0.012 + s.tail * 0.06;
    // hair behind
    p.shape([[0.1, 0.2], [0.02, 0.3], [-0.08, 0.42 + w], [-0.12, 0.31], [-0.25, 0.4 + w], [-0.24, 0.26], [-0.42 + w, 0.27], [-0.3, 0.14], [-0.44 + w, 0.05], [-0.28, 0.0], [-0.33 + w, -0.14], [-0.18, -0.12], [-0.08, 0]], F.hair, { shade: F.hairS, dx: 0.05, dy: 0.07, round: 0.12, hatch: 2 });
    // face
    p.shape([[-0.15, 0.12], [-0.16, -0.06], [-0.09, -0.18], [0.04, -0.245], [0.13, -0.21], [0.19, -0.09], [0.2, 0.05], [0.16, 0.17], [0, 0.2]], F.skin, { shade: F.skinS, dx: 0.06, dy: 0.02, round: 0.55, line: 0.95 });
    p.oval(-0.09, -0.03, 0.035, 0.05, F.skin, { line: 0.5 }); p.stroke([[-0.1, -0.05], [-0.08, -0.02]], 0.014, F.skinS);
    p.g.globalAlpha = 0.45; p.dot(0.045, -0.085, 0.045, '#e4705c', 0.026); p.dot(0.165, -0.085, 0.024, '#e4705c', 0.02); p.g.globalAlpha = 1;
    eye(p, 0.055, -0.005, 0.03, 0.05, s, '#d98b2f'); eye(p, 0.155, -0.005, 0.022, 0.046, s, '#d98b2f');
    const br = s.angry * 0.03 - s.fear * 0.03;
    p.stroke([[0.01, 0.075 + br * 0.4], [0.06, 0.082 - br * 0.3], [0.1, 0.07 - br]], 0.028, F.hairS); p.stroke([[0.13, 0.072 - br], [0.18, 0.08 + br * 0.2]], 0.024, F.hairS);
    p.stroke([[0.2, -0.03], [0.222, -0.065], [0.195, -0.08]], 0.02);
    if (s.talk > 0.15) p.oval(0.115, -0.145, 0.034, 0.012 + s.talk * 0.03, '#7a2630', { line: 0.35 }); else p.stroke([[0.075, -0.14 - s.fear * 0.01], [0.12, -0.15 + s.fear * 0.02], [0.16, -0.135]], 0.018);
    // fringe
    p.shape([[-0.19, 0.12], [-0.13, 0.04], [-0.08, 0.13], [-0.01, 0.07], [0.02, 0.15], [0.09, 0.1], [0.13, 0.17], [0.22, 0.14], [0.2, 0.25], [0.29, 0.34 + w], [0.12, 0.33], [0.13, 0.45 + w], [-0.03, 0.35], [-0.16, 0.3]], F.hair, { shade: F.hairS, dx: 0.02, dy: 0.06, round: 0.14, hatch: 2 });
    // lamp on the forehead
    p.stroke([[-0.23, 0.16], [0, 0.175], [0.2, 0.15]], 0.045, '#5b352f');
    p.oval(0.13, 0.17, 0.075, 0.08, F.brass, { shade: F.brassS, dx: 0.015, dy: 0.02, line: 0.85 }); p.dot(0.14, 0.17, 0.05, p.ink, 0.056); p.dot(0.14, 0.17, 0.04, mix('#69708a', '#ffe48c', s.lit), 0.046); p.dot(0.152, 0.186, 0.012, '#fff');
  });
}

function blade(p: Pen, s: Pose, shift = 0) {
  p.at(shift, 0, 0, () => {
    p.limb([[-0.17, 0], [0.12, 0]], 0.032, 0.032, '#6d4035', { line: 0.8 });
    for (const x of [-0.1, -0.04, 0.02]) p.stroke([[x, -0.035], [x + 0.03, 0.035]], 0.018);
    p.oval(-0.2, 0, 0.045, 0.045, F.brass, { shade: F.brassS, dx: 0.01, dy: 0.02, line: 0.7 });
    p.shape([[0.16, -0.1], [0.5, -0.095], [0.56, -0.075], [0.6, -0.105], [1.02, -0.125], [1.32, 0.02], [1.08, 0.1], [0.72, 0.085], [0.16, 0.1]], F.steel, { shade: F.steelS, dx: 0.01, dy: 0.075, round: 0.08, specks: 7, hatch: 5 });
    p.shape([[0.2, -0.02], [0.98, -0.022], [1.06, 0.004], [0.98, 0.024], [0.2, 0.024]], mix('#5d5a6b', '#ffcf55', s.lit), { line: 0.35, round: 0.1 });
    if (s.lit > 0.5) p.stroke([[0.22, 0.002], [0.4, 0.01 * Math.sin(s.t * 20)], [0.62, 0.01 * Math.sin(s.t * 27 + 1)], [0.84, 0.01 * Math.sin(s.t * 23 + 2)], [1.02, 0.003]], 0.026, '#fff6cf');
    p.shape([[0.1, -0.17], [0.17, -0.19], [0.185, -0.05], [0.2, 0.05], [0.17, 0.19], [0.1, 0.17], [0.12, 0]], F.brass, { shade: F.brassS, dx: 0.02, dy: 0.05, line: 0.85, round: 0.2 });
  });
}

function sword(p: Pen, s: Pose) {
  const [x, y] = s.hand[0], [a0, a1, k] = s.cut;
  if (k > 0.02) {
    // The cut as one sweep of the brush.
    const cx = s.hip[0], cy = s.hip[1] + 0.35, R = 1.62, n = 14, out: Pt[] = [], inn: Pt[] = [];
    for (let i = 0; i <= n; i++) { const f = i / n, a = a0 + (a1 - a0) * f, w = Math.sin(Math.min(1, f * 1.15) * Math.PI * 0.92) * 0.62 * k * (0.35 + 0.65 * f); out.push([cx + Math.cos(a) * R, cy + Math.sin(a) * R]); inn.unshift([cx + Math.cos(a) * (R - w - 0.02), cy + Math.sin(a) * (R - w - 0.02)]); }
    p.g.globalAlpha = Math.min(1, k * 1.6);
    p.shape([...out, ...inn], mix('#efe8d4', '#ffd35f', s.lit), { shade: mix('#c5bdb0', '#ff9a3d', s.lit), dx: (cx - out[7][0]) * -0.09, dy: (cy - out[7][1]) * -0.09, round: 0.5, line: 0.7, rough: 0.012 });
    p.g.globalAlpha = 1;
  }
  p.at(x, y, s.arm, () => blade(p, s));
}

// ---------------------------------------------------------------------- Burr

export function paintBurr(p: Pen, s: Pose) {
  const [hx, hy] = s.hip, sh: Pt = [hx + Math.sin(s.lean) * 0.36, hy + Math.cos(s.lean) * 0.36], sw = s.tail, o = s.spread;
  // Cape of leaves; when gliding it opens to two wings.
  p.at(sh[0], sh[1], -s.lean * 0.5, () => {
    const L = 0.62 + o * 0.55, W = 0.15 + o * 0.12, f = Math.sin(s.t * 15) * 0.07 * o;
    leaf(p, 0.05, 0.02, L * 0.95, W, Math.PI + (0.42 + sw * 0.8) * (1 - o) + o * 1.75 + f, B.leafS, mix(B.leafS, p.ink, 0.3));
    leaf(p, -0.02, 0.02, L * 0.9, W * 1.1, Math.PI - (0.1 - sw * 1.1) * (1 - o) - o * 1.05, mix(B.leaf, B.leafS, 0.6), B.leafS);
    leaf(p, -0.08, 0.0, L, W * 1.05, Math.PI - (0.38 - sw * 1.3) * (1 - o) - o * 1.72 - f, B.leaf, B.leafS);
  });
  // Quiver.
  p.at(sh[0] - 0.17, sh[1] - 0.12, 0.5 - s.lean, () => {
    for (const x of [-0.05, 0.01, 0.06]) { p.stroke([[x, 0.1], [x * 1.3, 0.36]], 0.03, '#e8d5a8'); p.shape([[x * 1.3 - 0.035, 0.27], [x * 1.3 + 0.035, 0.29], [x * 1.3 + 0.04, 0.4], [x * 1.3, 0.37], [x * 1.3 - 0.04, 0.39]], '#d8573a', { line: 0.5, round: 0.1 }); }
    p.shape([[-0.095, 0.17], [0.1, 0.17], [0.07, -0.25], [-0.06, -0.25]], '#8a5337', { shade: '#5d352c', dx: 0.03, dy: 0.02, specks: 3, round: 0.2 });
    p.shape([[-0.105, 0.19], [0.11, 0.19], [0.105, 0.11], [-0.1, 0.11]], B.fluff, { line: 0.6, round: 0.2 });
  });
  if (s.stow > 0.5) p.at(sh[0] - 0.12, sh[1] - 0.05, 0.62 - s.lean, () => bow(p, s, -1));
  // Far arm and leg.
  const bowOut = s.stow <= 0.5;
  arm(p, [sh[0] + 0.08, sh[1] - 0.04], s.hand[1], 0.215, 0.215, B.tunicS, B.belt, -1, 0.07);
  legB(p, [hx + 0.07, hy], s.foot[1], s.footA[1], true);
  legB(p, [hx - 0.06, hy], s.foot[0], s.footA[0], false);
  p.at(hx, hy, -s.lean, () => {
    // tunic
    p.shape([[-0.22, -0.03], [-0.2, 0.18], [-0.17, 0.36], [0.13, 0.38], [0.2, 0.2], [0.21, -0.02], [0.17 + sw * 0.1, -0.15], [0.09 + sw * 0.15, -0.09], [0.02 + sw * 0.2, -0.18], [-0.07 + sw * 0.25, -0.1], [-0.15 + sw * 0.35, -0.19], [-0.25 + sw * 0.3, -0.12]], B.tunic, { shade: B.tunicS, dx: 0.09, dy: 0.05, round: 0.25, specks: 6, hatch: 4 });
    p.stroke([[-0.16, 0.34], [0.02, 0.14], [0.19, 0.02]], 0.06, '#7c4a35');
    p.shape([[-0.23, -0.03], [0.21, -0.03], [0.21, 0.06], [-0.22, 0.06]], B.belt, { shade: mix(B.belt, p.ink, 0.4), dx: 0, dy: 0.03, line: 0.75, round: 0.1 });
    p.oval(0.09, 0.015, 0.055, 0.055, '#dca24e', { shade: '#a06a35', dx: 0.01, dy: 0.02, line: 0.7 });
    p.shape([[-0.2, 0.0], [-0.07, 0.0], [-0.06, -0.13], [-0.13, -0.17], [-0.21, -0.12]], '#8a5337', { shade: '#5d352c', dx: 0.02, dy: 0.04, line: 0.8, round: 0.4 }); p.stroke([[-0.2, -0.045], [-0.135, -0.08], [-0.065, -0.045]], 0.022);
  });
  // Collar like a chestnut.
  p.at(sh[0], sh[1], -s.lean * 0.8, () => {
    const q: Pt[] = [];
    for (let i = 0; i < 30; i++) { const a = (i / 30) * Math.PI * 2, k = i % 2 ? 1.36 : 0.98, v = i % 4 === 1 ? 1.12 : 1; q.push([Math.cos(a) * 0.27 * k * v, 0.02 + Math.sin(a) * 0.145 * (i % 2 ? 1.5 : 1) * v + (Math.cos(a) < 0 ? 0 : -0.02)]); }
    p.shape(q, B.fur, { shade: B.furS, dx: 0.05, dy: 0.07, round: 0.06, hatch: 9, specks: 5 });
  });
  headB(p, s);
  if (bowOut) p.at(s.hand[1][0], s.hand[1][1], s.arm, () => bow(p, s, s.draw));
  arm(p, [sh[0] - 0.12, sh[1] - 0.05], s.hand[0], 0.215, 0.215, B.tunic, B.belt, -1, 0.08, B.tunicS);
  // vine around the wrist
  const h = s.hand[0]; p.stroke([[h[0] - 0.07, h[1] + 0.05], [h[0], h[1] + 0.09], [h[0] + 0.05, h[1] + 0.05]], 0.03, B.leaf);
}

function legB(p: Pen, hip: Pt, f: Pt, a: number, far: boolean) {
  const an: Pt = [f[0], f[1] + 0.1], k = joint(hip, an, 0.2, 0.2, 1), c = (x: string) => (far ? mix(x, p.ink, 0.35) : x);
  p.limb([hip, k, an], 0.13, 0.09, c(B.leg), { shade: c(B.legS), dx: 0.05, dy: 0.01, hatch: far ? 0 : 2 });
  p.at(an[0], an[1], a, () => {
    p.shape([[-0.12, -0.095], [0.17, -0.1], [0.21, -0.03], [0.13, 0.04], [0.09, 0.09], [-0.11, 0.09]], c(B.boot), { shade: c(B.bootS), dx: 0.02, dy: 0.06, round: 0.4, specks: 3 });
    p.shape([[-0.14, 0.05], [-0.09, 0.03], [-0.04, 0.06], [0.03, 0.025], [0.08, 0.06], [0.13, 0.05], [0.125, 0.14], [-0.13, 0.14]], c(B.fluff), { shade: c('#cdb795'), dx: 0.02, dy: 0.04, line: 0.75, round: 0.2 });
  });
}

function headB(p: Pen, s: Pose) {
  p.at(s.head[0], s.head[1], -s.headA, () => {
    const w = Math.sin(s.t * 2) * 0.012 + s.tail * 0.05, [l0, l1, a0, a1] = s.leaf;
    // hedge of hair
    p.shape([[0.2, 0.2], [0.18, 0.37], [0.04, 0.35], [-0.04, 0.45 + w], [-0.14, 0.36], [-0.28, 0.42 + w], [-0.28, 0.27], [-0.44 + w, 0.26], [-0.36, 0.11], [-0.49 + w, 0.0], [-0.36, -0.07], [-0.43 + w, -0.22], [-0.27, -0.2], [-0.24, -0.33], [-0.12, -0.22], [0, 0]], B.hair, { shade: B.hairS, dx: 0.06, dy: 0.08, round: 0.16, hatch: 5 });
    // the two leaves; one gets brighter for every plant that is awake
    const g = (u: number) => mix(B.leaf, '#e6f56a', u * 0.75);
    leaf(p, -0.05, 0.33, 0.46 * l0, 0.115 * l0, a0, g(s.used[0]), B.leafS); leaf(p, 0.01, 0.34, 0.42 * l1, 0.105 * l1, a1, g(s.used[1]), B.leafS);
    p.shape([[-0.17, 0.12], [-0.2, -0.05], [-0.13, -0.21], [0.04, -0.275], [0.17, -0.22], [0.245, -0.07], [0.235, 0.08], [0.16, 0.18], [0, 0.2]], B.skin, { shade: B.skinS, dx: 0.07, dy: 0.02, round: 0.65, line: 0.95 });
    p.oval(-0.12, -0.05, 0.045, 0.055, B.skin, { line: 0.5 }); p.stroke([[-0.135, -0.07], [-0.11, -0.04]], 0.016, B.skinS); p.oval(-0.13, -0.13, 0.022, 0.028, '#dca24e', { line: 0.4 });
    p.g.globalAlpha = 0.5; p.dot(0.05, -0.115, 0.06, '#e2604a', 0.034); p.dot(0.205, -0.115, 0.028, '#e2604a', 0.026); p.g.globalAlpha = 1;
    for (const [x, y] of [[0.02, -0.09], [0.055, -0.075], [0.085, -0.095], [0.195, -0.085]] as Pt[]) p.dot(x, y, 0.009, B.skinS);
    eye(p, 0.06, -0.015, 0.038, 0.058, s, '#5f9a3c'); eye(p, 0.18, -0.015, 0.028, 0.054, s, '#5f9a3c');
    const br = s.angry * 0.035 - s.fear * 0.03;
    p.stroke([[0.0, 0.078 + br * 0.4], [0.06, 0.09 - br * 0.3], [0.115, 0.075 - br]], 0.036, B.hairS); p.stroke([[0.155, 0.077 - br], [0.215, 0.085 + br * 0.2]], 0.03, B.hairS);
    p.stroke([[0.222, -0.05], [0.262, -0.085], [0.225, -0.1]], 0.024);
    if (s.talk > 0.15) p.oval(0.13, -0.175, 0.045, 0.014 + s.talk * 0.036, '#7a2630', { line: 0.4 }); else { p.stroke([[0.07, -0.16], [0.13, -0.19 + s.fear * 0.05], [0.195, -0.155]], 0.021); }
    p.shape([[-0.24, 0.08], [-0.15, -0.0], [-0.1, 0.1], [-0.02, 0.055], [0.03, 0.14], [0.1, 0.085], [0.15, 0.16], [0.255, 0.1], [0.25, 0.24], [0.29, 0.33], [0.13, 0.33], [-0.04, 0.38], [-0.2, 0.3]], B.hair, { shade: B.hairS, dx: 0.02, dy: 0.07, round: 0.16, hatch: 4 });
  });
}

/** The bow stands across the direction it points to (+x). */
function bow(p: Pen, _s: Pose, draw: number) {
  const pull = Math.max(0, draw), b = 0.13 + pull * 0.09, tip = 0.6 - pull * 0.07, sx = -b - 0.02;
  const nock: Pt = [draw > 0 ? sx - pull * 0.36 : sx, 0];
  p.stroke([[sx, tip], [(sx + nock[0]) / 2, tip / 2], nock], 0.018, '#f3e8cb'); p.stroke([nock, [(sx + nock[0]) / 2, -tip / 2], [sx, -tip]], 0.018, '#f3e8cb');
  p.limb([[sx - 0.05, tip + 0.04], [-0.02 - b * 0.3, tip * 0.72], [0.045, 0.2], [0.02, 0], [0.045, -0.2], [-0.02 - b * 0.3, -tip * 0.72], [sx - 0.05, -tip - 0.04]], 0.026, 0.026, B.wood, { shade: B.woodS, dx: 0.02, dy: 0.0, line: 0.85 });
  p.limb([[0.03, 0.12], [0.02, 0], [0.03, -0.12]], 0.045, 0.045, B.belt, { line: 0.6 });
  leaf(p, 0.05, 0.3, 0.17, 0.05, -0.9, B.leaf, B.leafS, 0.6); leaf(p, 0.04, -0.34, 0.14, 0.042, -2.2, B.leaf, B.leafS, 0.6); leaf(p, -0.02, 0.45, 0.11, 0.036, 0.7, B.leaf, B.leafS, 0.6);
  if (draw >= 0) arrow(p, nock[0], 1);
}

/** An arrow whose end is at x, pointing to +x. */
export function arrow(p: Pen, x: number, k = 1, fire = false) {
  p.stroke([[x, 0], [x + 0.35 * k, 0], [x + 0.72 * k, 0]], 0.05, p.ink); p.stroke([[x, 0], [x + 0.35 * k, 0], [x + 0.72 * k, 0]], 0.024, '#ecd9ab');
  p.shape([[x - 0.03, 0.055], [x + 0.1, 0.05], [x + 0.14, 0.01], [x + 0.14, -0.01], [x + 0.1, -0.05], [x - 0.03, -0.055], [x + 0.01, 0]], '#d8573a', { line: 0.45, round: 0.1 });
  p.shape([[x + 0.66 * k, 0.05], [x + 0.84 * k, 0], [x + 0.66 * k, -0.05], [x + 0.69 * k, 0]], fire ? '#ffcf55' : B.leaf, { line: 0.6, round: 0.05 });
}

/** Someone simply standing there, for portraits. */
export function restPose(id: number): Pose {
  const b = id === 0;
  return { hip: [0, b ? 0.42 : 0.73], lean: 0, head: [0.03, b ? 1.13 : 1.52], headA: 0, foot: b ? [[-0.13, 0], [0.14, 0]] : [[-0.12, 0], [0.13, 0]], footA: [0, 0], hand: b ? [[-0.24, 0.42], [0.3, 0.45]] : [[-0.2, 0.72], [0.22, 0.75]], tail: -0.05, cloth: b ? [] : Array.from({ length: 9 }, (_, i) => [-0.08 - i * 0.12, 1.28 + Math.sin(i * 0.8) * 0.05 + i * 0.012] as Pt), ex: 0.4, ey: 0, open: 1, fear: 0, talk: 0, angry: 0, lit: 1, leaf: [1, 1, 0.45, -0.5], used: [0, 0], spread: 0, arm: b ? 0 : -2.3, stow: b ? 1 : 0, draw: -1, cut: [0, 0, 0], t: 0 };
}
export const paint = (id: number) => (id === 0 ? paintBurr : paintFilo);
