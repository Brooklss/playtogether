/**
 * How the two heroes are drawn. A pose (where the joints are) goes in, ink and
 * paint come out. Both look to the right, feet at 0,0; heroMoves.ts and
 * heroes.ts move them.
 *
 * Burr, the last Grower: small and quick, a hedge of red hair with two leaves in
 * it, pointed ears, a cowl and a cape of leaves and a bow that is still alive.
 * Filo, the last Lamplighter: long and thin, white hair, torn blue coat, a brass
 * shoulder, a lamp on the forehead and a sword with a burning wire in it.
 */
import { Pen, joint, mix, type Pt } from './ink';

export interface Pose {
  hip: Pt; lean: number; head: Pt; headA: number;
  /** Shoulders and hips turning against each other. */
  twist: number;
  foot: [Pt, Pt]; footA: [number, number]; hand: [Pt, Pt];
  /** Swing of coat and tunic, minus = blown back. */
  tail: number;
  /** How far the hair lags behind: at the back, at the front. */
  hair: [number, number];
  /** Scarf (Filo) or cape (Burr), from the neck outwards. */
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

const F = { skin: '#f5d0ab', skinS: '#dc987c', hair: '#fbf4e0', hairS: '#cdbcae', coat: '#4f6aa3', coatS: '#33426f', in: '#b04c3a', leg: '#4a4160', legS: '#312a45', boot: '#8d6f58', bootS: '#5e4a42', cuff: '#c9a67c', brass: '#e2ac52', brassS: '#a86c35', scarf: '#ea6a3f', scarfS: '#ad4338', glove: '#9b6240', gloveS: '#653d31', steel: '#e6e3d6', steelS: '#9b98a2' };
const B = { skin: '#dca077', skinS: '#ab684b', hair: '#c4502f', hairS: '#85332d', leaf: '#9cc452', leafS: '#648a45', tunic: '#f3e4b8', tunicS: '#c7a77e', leg: '#7a6448', legS: '#523f33', boot: '#94573a', bootS: '#5f362c', fluff: '#f7eed4', belt: '#613a33', nut: '#8a4a2a', wood: '#a36e43', woodS: '#66402f' };

function eye(p: Pen, x: number, y: number, rx: number, ry: number, s: Pose, iris: string) {
  const o = s.open;
  if (o < 0.25) { p.stroke([[x - rx * 1.35, y + ry * 0.1], [x, y - ry * 0.3], [x + rx * 1.35, y + ry * 0.1]], 0.032); return; }
  const big = 1 + s.fear * 0.2, h = ry * o * big;
  p.dot(x, y, rx * 1.26 * big, p.ink, h * 1.15);
  p.dot(x, y - ry * 0.06, rx * big, '#fffaf0', h * 0.94);
  const ix = x + s.ex * rx * 0.36, iy = y + s.ey * ry * 0.3, k = 1 - s.fear * 0.4;
  p.dot(ix, iy, rx * 0.78 * k, iris, Math.min(ry * 0.74, h * 0.86) * k); p.dot(ix, iy - ry * 0.05, rx * 0.46 * k, p.ink, h * 0.5 * k);
  p.dot(ix - rx * 0.24, iy + ry * 0.32 * o, rx * 0.3, '#fff', ry * 0.2 * o); p.dot(ix + rx * 0.26, iy - ry * 0.34 * o, rx * 0.15, '#fff', ry * 0.09);
  // Heavy upper lid.
  p.stroke([[x - rx * 1.5, y + h * 0.62], [x - rx * 0.2, y + h * 1.18], [x + rx * 1.35, y + h * 0.72]], 0.038);
}

function leaf(p: Pen, x: number, y: number, len: number, wide: number, a: number, c: string, d: string, line = 0.8) {
  if (len < 0.05) return;
  p.at(x, y, a, () => {
    p.shape([[0, 0], [wide * 0.72, len * 0.28], [wide, len * 0.55], [wide * 0.62, len * 0.82], [0, len], [-wide * 0.62, len * 0.82], [-wide, len * 0.55], [-wide * 0.72, len * 0.28]], c, { shade: d, dx: wide * 0.55, dy: 0.02, line, round: 0.55 });
    p.stroke([[0, len * 0.02], [wide * 0.05, len * 0.5], [0, len * 0.9]], 0.022, mix(d, p.ink, 0.35));
    for (const k of [0.35, 0.58]) { p.stroke([[0, len * k], [wide * 0.55, len * (k + 0.16)]], 0.014, mix(d, p.ink, 0.25)); p.stroke([[0, len * k], [-wide * 0.55, len * (k + 0.16)]], 0.014, mix(d, p.ink, 0.25)); }
  });
}

/** In a few steps, so that finished pieces can be used again. */
const st = (v: number, n: number) => Math.round(v * n) / n;
const mood = (s: Pose): Pose => ({ ...s, ex: st(s.ex, 2), ey: st(s.ey, 2), open: s.open < 0.25 ? 0 : st(s.open, 4), fear: st(s.fear, 3), talk: s.talk > 0.15 ? st(s.talk, 3) : 0, angry: st(s.angry, 2) });
const face = (s: Pose) => [s.ex, s.ey, s.open, s.fear, s.talk, s.angry].join();

// ---------------------------------------------------------------------- Filo

export function paintFilo(p: Pen, s: Pose) {
  const [hx, hy] = s.hip, sh: Pt = [hx + Math.sin(s.lean) * 0.47, hy + Math.cos(s.lean) * 0.47], sw = s.tail, tw = s.twist;
  if (s.stow > 0.5) p.at(sh[0] - 0.1, sh[1] + 0.12, -1.95 - s.lean, () => blade(p, s, -0.2));

  // Scarf, blown back.
  if (s.cloth.length > 2) {
    const c = s.cloth, n = c.length;
    for (const k of [1, 0]) {
      const w = (i: number) => (0.055 + 0.06 * Math.sin((i / (n - 1)) * 2.6)) * (k ? 0.85 : 1), up: Pt[] = [], dn: Pt[] = [], off = k * -0.1;
      for (let i = 0; i < n - k * 2; i++) { const a = c[Math.max(0, i - 1)], b = c[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; up.push([c[i][0] - (dy / l) * w(i), c[i][1] + off * (i / n) + (dx / l) * w(i)]); dn.unshift([c[i][0] + (dy / l) * w(i), c[i][1] + off * (i / n) - (dx / l) * w(i)]); }
      const e = c[n - 1 - k * 2], q = c[n - 2 - k * 2];
      p.shape([...up, [e[0] + (e[0] - q[0]) * 0.7, e[1] + off + 0.05], [e[0], e[1] + off], [e[0] + (e[0] - q[0]) * 0.6, e[1] + off - 0.07], ...dn], k ? F.scarfS : F.scarf, { shade: k ? undefined : F.scarfS, dx: 0.01, dy: 0.05, round: 0.6, line: 0.9 });
    }
  }
  // Far arm and leg.
  arm(p, [sh[0] + 0.07 - tw, sh[1] - 0.04], s.hand[1], 0.27, 0.27, F.coatS, F.gloveS, -1, 0.064);
  legF(p, [hx + 0.05 + tw * 0.6, hy], s.foot[1], s.footA[1], true);
  // Back of the coat.
  p.at(hx, hy, -s.lean * 0.6, () => p.shape([[-0.13, 0.12], [-0.02, 0.1], [0.02 + sw * 0.25, -0.22], [-0.06 + sw * 0.55, -0.4], [-0.1 + sw * 0.8, -0.33], [-0.17 + sw * 1.05, -0.52 + Math.abs(sw) * 0.35], [-0.21 + sw * 1.1, -0.4 + Math.abs(sw) * 0.3], [-0.3 + sw * 1.25, -0.47 + Math.abs(sw) * 0.42], [-0.22 + sw * 0.6, -0.12]], F.in, { shade: '#79352f', dx: 0.05, dy: 0.03, round: 0.2 }));
  legF(p, [hx - 0.04 - tw * 0.6, hy], s.foot[0], s.footA[0], false);

  // Coat.
  p.at(hx, hy, -s.lean, () => {
    p.shape([[-0.17, 0.05], [0.1, 0.05], [0.13 + sw * 0.1, -0.1], [0.07 + sw * 0.3, -0.27], [0.03 + sw * 0.4, -0.2], [-0.03 + sw * 0.55, -0.36], [-0.09 + sw * 0.7, -0.29], [-0.17 + sw * 0.9, -0.43 + Math.abs(sw) * 0.2], [-0.24 + sw * 0.75, -0.2]], F.coat, { shade: F.coatS, dx: 0.06, dy: 0.05, round: 0.2, specks: 2, hatch: 2 });
  });
  const w0 = tw; p.piece('coat', String(st(w0, 40)), hx, hy, -s.lean, [-0.42, -0.14, 0.4, 0.78], () => {
    const tw = st(w0, 40);
    p.shape([[-0.14, -0.02], [-0.16, 0.18], [-0.22 - tw, 0.4], [-0.15 - tw, 0.53], [0.02, 0.57], [0.16 - tw, 0.5], [0.2 - tw, 0.36], [0.15, 0.14], [0.13, -0.02]], F.coat, { shade: F.coatS, dx: 0.09, dy: 0.04, round: 0.45, specks: 3, hatch: 2 });
    // open collar, shirt, buttons
    p.flat([[0.05 - tw, 0.5], [0.16 - tw, 0.47], [0.1, 0.27]], '#f3e6c8');
    p.stroke([[0.1, 0.3], [0.085, 0.14], [0.085, -0.02]], 0.032);
    for (const y of [0.23, 0.12]) p.oval(0.13, y, 0.022, 0.022, F.brass, { line: 0.35 });
    p.shape([[-0.17, -0.04], [0.16, -0.04], [0.165, 0.055], [-0.17, 0.055]], '#6d4035', { shade: '#4b2b2b', dx: 0, dy: 0.03, line: 0.75, round: 0.1 });
    p.shape([[0.04, -0.055], [0.135, -0.055], [0.135, 0.07], [0.04, 0.07]], F.brass, { shade: F.brassS, dx: 0.02, dy: 0.03, line: 0.65, round: 0.2 });
    // scarf around the neck
    p.shape([[-0.2, 0.45], [-0.23, 0.58], [-0.09, 0.68], [0.1, 0.66], [0.2, 0.55], [0.16, 0.45], [0.02, 0.39]], F.scarf, { shade: F.scarfS, dx: 0.02, dy: 0.07, round: 0.55 });
    p.stroke([[-0.16, 0.56], [0, 0.49], [0.15, 0.55]], 0.024);
  });
  // small lamp on the belt
  p.at(hx, hy, -s.lean, () => {
    const lit = st(s.lit, 3);
    p.piece('lamp', String(lit), -0.13, -0.03, -sw * 0.5, [-0.13, -0.28, 0.13, 0.05], () => { p.stroke([[0, 0], [0, -0.06]], 0.03); p.shape([[-0.05, -0.07], [0.05, -0.07], [0.06, -0.19], [-0.06, -0.19]], mix('#5f6474', '#ffd768', lit), { line: 0.7, round: 0.2 }); p.shape([[-0.065, -0.05], [0.065, -0.05], [0.05, -0.085], [-0.05, -0.085]], F.brass, { line: 0.5, round: 0.1 }); p.flat([[-0.06, -0.185], [0.06, -0.185], [0.05, -0.215], [-0.05, -0.215]], F.brassS); });
  });

  headF(p, mood(s));
  if (s.stow <= 0.5) sword(p, s);
  // Near arm with the brass shoulder.
  const near: Pt = [sh[0] - 0.06 + tw, sh[1] - 0.05];
  arm(p, near, s.hand[0], 0.27, 0.27, F.coat, F.glove, -1, 0.072, F.coatS);
  p.piece('plate', '', near[0] - 0.01, near[1] + 0.04, -s.lean * 0.7 + (s.hand[0][1] > sh[1] ? 0.5 : 0) * (s.hand[0][0] > sh[0] ? 1 : -1), [-0.27, -0.24, 0.24, 0.22], () => {
    p.shape([[-0.17, -0.13], [-0.18, 0.02], [-0.1, 0.13], [0.05, 0.13], [0.14, 0.03], [0.13, -0.12], [0, -0.075]], F.brass, { shade: F.brassS, dx: 0.045, dy: 0.055, round: 0.4, specks: 3, hatch: 1 });
    p.stroke([[-0.12, -0.03], [-0.01, 0.03], [0.09, -0.03]], 0.022);
    for (let i = 0; i < 5; i++) { const a = 0.4 + i * 0.58; p.stroke([[-0.02 + Math.cos(a) * 0.035, 0.045 + Math.sin(a) * 0.02], [-0.02 + Math.cos(a) * 0.075, 0.045 + Math.sin(a) * 0.05]], 0.018); }
  });
}

function legF(p: Pen, hip: Pt, f: Pt, a: number, far: boolean) {
  const an: Pt = [f[0], f[1] + 0.09], k = joint(hip, an, 0.36, 0.36, 1), m: Pt = [k[0] + (an[0] - k[0]) * 0.2, k[1] + (an[1] - k[1]) * 0.2], c = (x: string) => (far ? mix(x, p.ink, 0.32) : x), dx = an[0] - k[0], dy = an[1] - k[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
  p.limb([hip, k, an], 0.112, 0.062, c(F.leg), { shade: c(F.legS), dx: 0.045, dy: 0 });
  p.limb([m, an], 0.092, 0.078, c(F.boot), { shade: c(F.bootS), dx: 0.045, dy: 0 });
  // Turned-down top of the boot.
  p.shape([[m[0] + nx * 0.12, m[1] + ny * 0.12], [m[0] - nx * 0.12, m[1] - ny * 0.12], [m[0] - nx * 0.105 + (dx / l) * 0.09, m[1] - ny * 0.105 + (dy / l) * 0.09], [m[0] + nx * 0.105 + (dx / l) * 0.09, m[1] + ny * 0.105 + (dy / l) * 0.09]], c(F.cuff), { shade: c('#97724f'), dx: 0.03, dy: 0.02, line: 0.8, round: 0.25 });
  p.piece('boot', String(far), an[0], an[1], a, [-0.2, -0.2, 0.32, 0.18], () => p.shape([[-0.095, -0.085], [0.18, -0.088], [0.205, -0.03], [0.1, 0.04], [0.07, 0.07], [-0.085, 0.06]], c(F.boot), { shade: c(F.bootS), dx: 0.0, dy: 0.055, round: 0.35 }));
  if (!far) p.piece('knee', '', k[0] + 0.025, k[1] - 0.005, 0, [-0.15, -0.16, 0.15, 0.15], () => p.oval(0, 0, 0.072, 0.078, F.brass, { shade: F.brassS, dx: 0.02, dy: 0.03, line: 0.8 }));
}

function arm(p: Pen, a: Pt, b: Pt, l1: number, l2: number, sleeve: string, glove: string, side: number, r: number, shade?: string) {
  const e = joint(a, b, l1, l2, side), m: Pt = [e[0] + (b[0] - e[0]) * 0.35, e[1] + (b[1] - e[1]) * 0.35], d = Math.hypot(b[0] - e[0], b[1] - e[1]) || 1, ux = (b[0] - e[0]) / d, uy = (b[1] - e[1]) / d;
  p.limb([a, e, b], r * 1.15, r * 0.8, sleeve, { shade, dx: 0.02, dy: 0.04, hatch: shade ? 1 : 0 });
  p.limb([m, b], r * 1.04, r * 0.9, glove, { shade: mix(glove, p.ink, 0.35), dx: 0.01, dy: 0.035, line: 0.9 });
  p.oval(b[0] + ux * 0.03, b[1] + uy * 0.03, r * 1.1, r * 1.04, glove, { shade: mix(glove, p.ink, 0.35), dx: 0.01, dy: 0.03, line: 0.85 });
}

function headF(p: Pen, s: Pose) {
  p.at(s.head[0], s.head[1], -s.headA, () => {
    const w = 0;
    p.piece('hair', '', 0, 0.05, s.hair[0], [-0.64, -0.32, 0.26, 0.56], () => p.shape([[0.12, 0.15], [0.05, 0.29], [-0.07, 0.42 + w], [-0.12, 0.28], [-0.3, 0.4 + w], [-0.26, 0.23], [-0.5 + w, 0.25], [-0.33, 0.1], [-0.52 + w, 0.0], [-0.3, -0.04], [-0.38 + w, -0.2], [-0.19, -0.17], [-0.08, -0.05]], F.hair, { shade: F.hairS, dx: 0.05, dy: 0.08, round: 0.12, hatch: 2 }));
    p.piece('face', face(s), 0, 0, 0, [-0.26, -0.36, 0.34, 0.32], () => {
    p.shape([[-0.15, 0.12], [-0.165, -0.05], [-0.1, -0.17], [0.03, -0.245], [0.125, -0.215], [0.2, -0.1], [0.21, 0.05], [0.16, 0.17], [0, 0.2]], F.skin, { shade: F.skinS, dx: 0.06, dy: 0.025, round: 0.55, line: 0.95 });
    p.oval(-0.1, -0.03, 0.038, 0.052, F.skin, { line: 0.55 }); p.stroke([[-0.112, -0.05], [-0.09, -0.02]], 0.016, F.skinS);
    p.g.globalAlpha = 0.5; p.dot(0.02, -0.11, 0.045, '#e9705a', 0.024); p.dot(0.178, -0.108, 0.022, '#e9705a', 0.02); p.g.globalAlpha = 1;
    eye(p, 0.045, -0.018, 0.044, 0.072, s, '#e08f2a'); eye(p, 0.162, -0.018, 0.031, 0.066, s, '#e08f2a');
    const br = s.angry * 0.035 - s.fear * 0.03;
    p.stroke([[-0.02, 0.088 + br * 0.5], [0.045, 0.098 - br * 0.3], [0.1, 0.082 - br]], 0.036, F.hairS); p.stroke([[0.128, 0.084 - br], [0.198, 0.094 + br * 0.3]], 0.03, F.hairS);
    p.stroke([[0.208, -0.055], [0.232, -0.09], [0.205, -0.1]], 0.02);
    if (s.talk > 0.15) p.oval(0.115, -0.165, 0.036, 0.012 + s.talk * 0.032, '#7a2630', { line: 0.4 }); else p.stroke([[0.07, -0.158 - s.fear * 0.01], [0.12, -0.172 + s.fear * 0.02], [0.17, -0.152 + s.angry * -0.008]], 0.022);
    });
    p.piece('fringe', '', 0, 0.2, s.hair[1], [-0.32, -0.3, 0.48, 0.42], () => p.shape([[-0.2, -0.07], [-0.16, -0.18], [-0.1, -0.08], [-0.03, -0.12], [0.02, -0.04], [0.09, -0.09], [0.13, -0.02], [0.24, -0.06], [0.21, 0.06], [0.35, 0.15 + w], [0.15, 0.14], [0.19, 0.28 + w], [0, 0.18], [-0.15, 0.14]], F.hair, { shade: F.hairS, dx: 0.02, dy: 0.06, round: 0.14, hatch: 1 }));
    // lamp on the forehead
    const lit = st(s.lit, 3);
    p.piece('light', String(lit), 0, 0, 0, [-0.32, 0.04, 0.32, 0.31], () => {
    p.stroke([[-0.24, 0.16], [0, 0.178], [0.21, 0.152]], 0.05, '#5b352f');
    p.oval(0.13, 0.172, 0.08, 0.085, F.brass, { shade: F.brassS, dx: 0.015, dy: 0.02, line: 0.9 }); p.dot(0.14, 0.172, 0.054, p.ink, 0.06); p.dot(0.14, 0.172, 0.043, mix('#69708a', '#ffe48c', lit), 0.049); p.dot(0.153, 0.19, 0.013, '#fff');
    });
  });
}

function blade(p: Pen, s: Pose, shift = 0) {
  const lit = st(s.lit, 3), f = lit > 0.5 ? Math.floor(s.t * 14) % 5 : 0;
  p.piece('blade', `${lit} ${f}`, shift, 0, 0, [-0.32, -0.28, 1.42, 0.28], () => {
    p.limb([[-0.17, 0], [0.12, 0]], 0.032, 0.032, '#6d4035', { line: 0.8 });
    for (const x of [-0.1, -0.04, 0.02]) p.stroke([[x, -0.035], [x + 0.03, 0.035]], 0.018);
    p.oval(-0.2, 0, 0.045, 0.045, F.brass, { shade: F.brassS, dx: 0.01, dy: 0.02, line: 0.7 });
    p.shape([[0.16, -0.1], [0.5, -0.095], [0.56, -0.075], [0.6, -0.105], [1.02, -0.125], [1.32, 0.02], [1.08, 0.1], [0.72, 0.085], [0.16, 0.1]], F.steel, { shade: F.steelS, dx: 0.01, dy: 0.075, round: 0.08, specks: 7, hatch: 5 });
    p.shape([[0.2, -0.02], [0.98, -0.022], [1.06, 0.004], [0.98, 0.024], [0.2, 0.024]], mix('#5d5a6b', '#ffcf55', lit), { line: 0.35, round: 0.1 });
    if (lit > 0.5) p.stroke([[0.22, 0.002], [0.4, 0.012 * Math.sin(f * 2.1)], [0.62, 0.012 * Math.sin(f * 2.9 + 1)], [0.84, 0.012 * Math.sin(f * 4.1 + 2)], [1.02, 0.003]], 0.026, '#fff6cf');
    p.shape([[0.1, -0.17], [0.17, -0.19], [0.185, -0.05], [0.2, 0.05], [0.17, 0.19], [0.1, 0.17], [0.12, 0]], F.brass, { shade: F.brassS, dx: 0.02, dy: 0.05, line: 0.85, round: 0.2 });
  });
}

function sword(p: Pen, s: Pose) {
  const [x, y] = s.hand[0], [a0, a1, k] = s.cut;
  if (k > 0.02) {
    // The cut as one sweep of the brush.
    const cx = s.hip[0] + Math.sin(s.lean) * 0.4, cy = s.hip[1] + 0.38, R = 1.74, n = 16, out: Pt[] = [], inn: Pt[] = [], mid: Pt[] = [];
    for (let i = 0; i <= n; i++) { const f = i / n, a = a0 + (a1 - a0) * f, w = Math.sin(Math.min(1, f * 1.12) * Math.PI * 0.93) * 0.72 * k * (0.3 + 0.7 * f), c = Math.cos(a), v = Math.sin(a); out.push([cx + c * R, cy + v * R]); inn.unshift([cx + c * (R - w - 0.02), cy + v * (R - w - 0.02)]); if (i > 3 && i < n) mid.push([cx + c * (R - w * 0.45), cy + v * (R - w * 0.45)]); }
    p.g.globalAlpha = Math.min(1, k * 1.8);
    p.shape([...out, ...inn], mix('#f3ecd8', '#ffdc6e', s.lit), { shade: mix('#c5bdb0', '#ff9a3d', s.lit), dx: (cx - out[8][0]) * -0.09, dy: (cy - out[8][1]) * -0.09, round: 0.5, line: 0.7, rough: 0.012 });
    p.stroke(mid, 0.06 * k, '#fffbe8');
    p.g.globalAlpha = 1;
  }
  p.at(x, y, s.arm, () => blade(p, s));
}

// ---------------------------------------------------------------------- Burr

/** Cape: a big leaf that hangs from the neck and flies behind. */
function cape(p: Pen, s: Pose) {
  const n = s.cloth.length, o = s.spread, sh = shoulderB(s);
  if (o < 0.75 && n > 3) {
    const c = s.cloth.slice(0, Math.max(3, Math.round(n * (1 - o * 0.6)))), m = c.length, up: Pt[] = [], dn: Pt[] = [], rib: Pt[][] = [];
    const nor = (i: number): Pt => { const a = c[Math.max(0, i - 1)], b = c[Math.min(m - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; };
    for (let i = 0; i < m; i++) { const [nx, ny] = nor(i), k = i / (m - 1), w = 0.1 + 0.17 * Math.sin(Math.min(1, k * 1.25) * Math.PI * 0.62); up.push([c[i][0] + nx * w, c[i][1] + ny * w]); dn.unshift([c[i][0] - nx * w, c[i][1] - ny * w]); if (i > 0 && i < m - 1) { const e = c[Math.min(m - 1, i + 1)]; rib.push([c[i], [e[0] + nx * w * 0.8, e[1] + ny * w * 0.8]], [c[i], [e[0] - nx * w * 0.8, e[1] - ny * w * 0.8]]); } }
    const e = c[m - 1], q = c[m - 2], dx = e[0] - q[0], dy = e[1] - q[1], [nx, ny] = nor(m - 1);
    p.shape([...up, [e[0] + dx * 0.6 + nx * 0.12, e[1] + dy * 0.6 + ny * 0.12], [e[0] + dx * 0.25 + nx * 0.07, e[1] + dy * 0.25 + ny * 0.07], [e[0] + dx * 1.6, e[1] + dy * 1.6], [e[0] + dx * 0.25 - nx * 0.07, e[1] + dy * 0.25 - ny * 0.07], [e[0] + dx * 0.7 - nx * 0.13, e[1] + dy * 0.7 - ny * 0.13], ...dn], B.leaf, { shade: B.leafS, dx: 0.05, dy: 0.05, round: 0.45, specks: 3 });
    p.stroke(c, 0.036, mix(B.leafS, p.ink, 0.3)); for (const r of rib) p.stroke(r, 0.022, mix(B.leafS, p.ink, 0.15));
  }
  // Gliding: two wings.
  if (o > 0.05) p.at(sh[0], sh[1], -s.lean * 0.5, () => {
    const L = 0.35 + o * 0.9, W = 0.12 + o * 0.17, f = Math.sin(s.t * 15) * 0.07 * o;
    leaf(p, 0.05, 0.02, L * 0.95, W, Math.PI + o * 1.78 + f, B.leafS, mix(B.leafS, p.ink, 0.3)); leaf(p, -0.02, 0.0, L * 0.78, W * 0.9, Math.PI - o * 1.12, mix(B.leaf, B.leafS, 0.6), B.leafS); leaf(p, -0.06, 0.0, L, W * 1.05, Math.PI - o * 1.74 - f, B.leaf, B.leafS);
  });
}
const shoulderB = (s: Pose): Pt => [s.hip[0] + Math.sin(s.lean) * 0.37, s.hip[1] + Math.cos(s.lean) * 0.37];

export function paintBurr(p: Pen, s: Pose) {
  const [hx, hy] = s.hip, sh = shoulderB(s), sw = s.tail, tw = s.twist;
  // Quiver on the back, then the cape over it.
  p.piece('quiver', '', sh[0] - 0.14, sh[1] - 0.06, 0.62 - s.lean, [-0.2, -0.34, 0.24, 0.52], () => {
    for (const x of [-0.05, 0.02, 0.08]) { p.stroke([[x, 0.1], [x * 1.3, 0.36]], 0.032, '#ecd9ab'); p.shape([[x * 1.3 - 0.04, 0.27], [x * 1.3 + 0.04, 0.29], [x * 1.3 + 0.045, 0.42], [x * 1.3, 0.38], [x * 1.3 - 0.045, 0.41]], '#e2603f', { line: 0.55, round: 0.1 }); }
    p.shape([[-0.095, 0.17], [0.11, 0.17], [0.075, -0.25], [-0.065, -0.25]], '#8a5337', { shade: '#5d352c', dx: 0.03, dy: 0.02, round: 0.2 });
  });
  cape(p, s);
  if (s.stow > 0.5) bowAt(p, s, sh[0] - 0.2, sh[1] + 0.1, 0.82 - s.lean, -1);
  // Far arm and leg.
  arm(p, [sh[0] + 0.08 - tw, sh[1] - 0.06], s.hand[1], 0.215, 0.215, B.tunicS, mix(B.belt, p.ink, 0.2), -1, 0.066);
  legB(p, [hx + 0.065 + tw * 0.6, hy], s.foot[1], s.footA[1], true);
  legB(p, [hx - 0.055 - tw * 0.6, hy], s.foot[0], s.footA[0], false);
  p.at(hx, hy, -s.lean, () => {
    // tunic
    p.shape([[-0.18, -0.03], [-0.165, 0.14], [-0.18 - tw, 0.32], [-0.04, 0.39], [0.14 - tw, 0.34], [0.165, 0.16], [0.175, -0.02], [0.2 + sw * 0.1, -0.15], [0.1 + sw * 0.15, -0.1], [0.02 + sw * 0.2, -0.2], [-0.07 + sw * 0.2, -0.11], [-0.16 + sw * 0.28, -0.19 + Math.abs(sw) * 0.08], [-0.19 + sw * 0.08, -0.1]], B.tunic, { shade: B.tunicS, dx: 0.08, dy: 0.05, round: 0.25, specks: 3, hatch: 2 });
  });
  p.piece('belt', '', hx, hy, -s.lean, [-0.3, -0.28, 0.28, 0.16], () => {
    p.shape([[-0.195, -0.035], [0.18, -0.035], [0.18, 0.055], [-0.185, 0.055]], B.belt, { shade: mix(B.belt, p.ink, 0.4), dx: 0, dy: 0.03, line: 0.75, round: 0.1 });
    p.oval(0.07, 0.01, 0.055, 0.055, '#e6ac50', { shade: '#a06a35', dx: 0.01, dy: 0.02, line: 0.7 });
    p.shape([[-0.18, 0.0], [-0.05, 0.0], [-0.04, -0.13], [-0.11, -0.17], [-0.19, -0.12]], '#9b5f3d', { shade: '#5d352c', dx: 0.02, dy: 0.04, line: 0.8, round: 0.4 }); p.stroke([[-0.18, -0.045], [-0.115, -0.08], [-0.045, -0.045]], 0.022);
  });
  // Cowl of leaves, held by a chestnut.
  p.piece('cowl', '', sh[0], sh[1], -s.lean * 0.8, [-0.35, -0.27, 0.33, 0.28], () => {
    p.shape([[-0.24, 0.0], [-0.25, 0.1], [-0.11, 0.19], [0.1, 0.18], [0.21, 0.09], [0.225, -0.02], [0.13, -0.13], [0.08, -0.04], [-0.01, -0.17], [-0.07, -0.05], [-0.18, -0.13]], B.leaf, { shade: B.leafS, dx: 0.04, dy: 0.06, round: 0.22, specks: 2 });
    p.stroke([[-0.16, 0.07], [-0.17, -0.02], [-0.175, -0.1]], 0.022, B.leafS); p.stroke([[0.0, 0.06], [0.0, -0.04], [-0.008, -0.13]], 0.024, B.leafS); p.stroke([[0.12, 0.04], [0.13, -0.03], [0.128, -0.1]], 0.022, B.leafS);
    const q: Pt[] = []; for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, r = i % 2 ? 0.085 : 0.056; q.push([0.075 + Math.cos(a) * r, 0.05 + Math.sin(a) * r]); }
    p.shape(q, B.nut, { shade: mix(B.nut, p.ink, 0.4), dx: 0.015, dy: 0.02, line: 0.6, round: 0.05 }); p.dot(0.065, 0.068, 0.014, '#e9b27c');
  });
  headB(p, mood(s));
  if (s.stow <= 0.5) bowAt(p, s, s.hand[1][0], s.hand[1][1], s.arm, s.draw < 0 ? -1 : st(s.draw, 14));
  arm(p, [sh[0] - 0.1 + tw, sh[1] - 0.06], s.hand[0], 0.215, 0.215, B.tunic, '#7a4736', -1, 0.076, B.tunicS);
  // vine around the wrist
  const h = s.hand[0]; p.stroke([[h[0] - 0.07, h[1] + 0.05], [h[0], h[1] + 0.09], [h[0] + 0.05, h[1] + 0.05]], 0.034, B.leaf);
}

function legB(p: Pen, hip: Pt, f: Pt, a: number, far: boolean) {
  const an: Pt = [f[0], f[1] + 0.1], k = joint(hip, an, 0.215, 0.215, 1), c = (x: string) => (far ? mix(x, p.ink, 0.32) : x);
  p.limb([hip, k, an], 0.115, 0.08, c(B.leg), { shade: c(B.legS), dx: 0.045, dy: 0.01 });
  p.piece('boot', String(far), an[0], an[1], a, [-0.24, -0.21, 0.33, 0.26], () => {
    p.shape([[-0.12, -0.095], [0.18, -0.1], [0.22, -0.03], [0.13, 0.045], [0.09, 0.1], [-0.11, 0.1]], c(B.boot), { shade: c(B.bootS), dx: 0.02, dy: 0.06, round: 0.4 });
    p.shape([[-0.14, 0.06], [-0.09, 0.035], [-0.04, 0.065], [0.03, 0.03], [0.08, 0.065], [0.13, 0.05], [0.125, 0.15], [-0.13, 0.15]], c(B.fluff), { shade: c('#d2bc98'), dx: 0.02, dy: 0.04, line: 0.75, round: 0.2 });
  });
}

function headB(p: Pen, s: Pose) {
  p.at(s.head[0], s.head[1], -s.headA, () => {
    const w = 0, [l0, l1, a0, a1] = s.leaf, u0 = st(s.used[0], 4), u1 = st(s.used[1], 4);
    // hedge of hair
    p.piece('hair', '', 0, 0.05, s.hair[0], [-0.7, -0.52, 0.33, 0.58], () => p.shape([[0.21, 0.13], [0.22, 0.31], [0.08, 0.34], [0.0, 0.45 + w], [-0.11, 0.34], [-0.27, 0.43 + w], [-0.29, 0.25], [-0.48 + w, 0.27], [-0.4, 0.09], [-0.57 + w, -0.03], [-0.4, -0.1], [-0.49 + w, -0.28], [-0.3, -0.24], [-0.28, -0.4], [-0.13, -0.28], [0, -0.05]], B.hair, { shade: B.hairS, dx: 0.06, dy: 0.09, round: 0.16, hatch: 3 }));
    // the two leaves; one gets brighter for every plant that is awake
    const g = (u: number) => mix(B.leaf, '#eefb74', u * 0.75);
    p.piece('leaf', String(u0), -0.05, 0.37, a0, [-0.24, -0.1, 0.24, 0.62], () => leaf(p, 0, 0, 0.5, 0.13, 0, g(u0), B.leafS), l0); p.piece('leaf2', String(u1), 0.02, 0.38, a1, [-0.22, -0.1, 0.22, 0.56], () => leaf(p, 0, 0, 0.44, 0.115, 0, g(u1), B.leafS), l1);
    p.piece('face', face(s), 0, 0, 0, [-0.3, -0.38, 0.38, 0.32], () => {
    p.shape([[-0.17, 0.12], [-0.2, -0.04], [-0.14, -0.19], [0.02, -0.275], [0.15, -0.24], [0.245, -0.1], [0.25, 0.06], [0.17, 0.18], [0, 0.2]], B.skin, { shade: B.skinS, dx: 0.07, dy: 0.025, round: 0.62, line: 0.95 });
    });
    // pointed ear
    p.piece('ear', '', -0.12, -0.03, s.hair[0] * 0.5 + (s.fear * 0.3), [-0.3, -0.16, 0.15, 0.2], () => { p.shape([[0.05, 0.055], [-0.05, 0.075], [-0.2, 0.1], [-0.1, -0.02], [0.02, -0.06]], B.skin, { shade: B.skinS, dx: 0.02, dy: 0.025, line: 0.75, round: 0.35 }); p.stroke([[0.0, 0.02], [-0.06, 0.04], [-0.12, 0.062]], 0.02, B.skinS); });
    p.piece('ring', '', -0.115, -0.11, 0, [-0.07, -0.08, 0.07, 0.08], () => p.oval(0, 0, 0.024, 0.03, '#e6ac50', { line: 0.45 }));
    p.piece('eyes', face(s), 0, 0, 0, [-0.3, -0.38, 0.38, 0.32], () => {
    p.g.globalAlpha = 0.55; p.dot(0.02, -0.145, 0.055, '#e75f45', 0.03); p.dot(0.212, -0.14, 0.026, '#e75f45', 0.024); p.g.globalAlpha = 1;
    for (const [x, y] of [[-0.01, -0.125], [0.03, -0.115], [0.055, -0.14], [0.205, -0.115]] as Pt[]) p.dot(x, y, 0.01, B.skinS);
    eye(p, 0.05, -0.028, 0.052, 0.082, s, '#5aa83a'); eye(p, 0.186, -0.028, 0.037, 0.075, s, '#5aa83a');
    const br = s.angry * 0.04 - s.fear * 0.03;
    p.stroke([[-0.03, 0.092 + br * 0.5], [0.045, 0.105 - br * 0.3], [0.112, 0.086 - br]], 0.044, B.hairS); p.stroke([[0.15, 0.088 - br], [0.232, 0.1 + br * 0.3]], 0.036, B.hairS);
    p.stroke([[0.245, -0.075], [0.275, -0.11], [0.24, -0.12]], 0.024);
    if (s.talk > 0.15) p.oval(0.125, -0.195, 0.046, 0.014 + s.talk * 0.036, '#7a2630', { line: 0.4 }); else p.stroke([[0.065, -0.185], [0.13, -0.212 + s.fear * 0.05], [0.2, -0.178]], 0.024);
    });
    p.piece('fringe', '', 0, 0.2, s.hair[1], [-0.38, -0.34, 0.49, 0.36], () => p.shape([[-0.26, -0.08], [-0.2, -0.22], [-0.13, -0.1], [-0.05, -0.17], [0.01, -0.06], [0.1, -0.13], [0.15, -0.03], [0.28, -0.12], [0.28, 0.03], [0.37, 0.13 + w], [0.2, 0.14], [0.14, 0.24], [-0.02, 0.19], [-0.2, 0.14]], B.hair, { shade: B.hairS, dx: 0.02, dy: 0.08, round: 0.16, hatch: 2 }));
  });
}

const bowAt = (p: Pen, s: Pose, x: number, y: number, a: number, draw: number) => p.piece('bow', String(draw), x, y, a, [-0.72, -0.78, 0.72, 0.78], () => bow(p, s, draw));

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

export const paint = (id: number) => (id === 0 ? paintBurr : paintFilo);
