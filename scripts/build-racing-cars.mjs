/**
 * Turns the two downloaded car models (CC-BY 4.0, see CREDITS.md) into compact
 * game cars: public/racing/cars/{coupe,rally}.glb
 *
 *  - brand badges removed, car centred on its wheels, facing +Z
 *  - all parts merged into paint / glass / trim + one wheel, so a car needs
 *    only a handful of draw calls
 *  - three levels of detail (own car / nearby cars / far cars and shadows)
 *
 * Run: node scripts/build-racing-cars.mjs   (sources: npm run fetch:racing-assets)
 */
import { KIND, LODS, S, Soup, bakeAO, io, pieces, simplify, weld, writeCar } from './lib/carMesh.mjs';

const CARS = {
  coupe: {
    src: 'public/assets/racing/cars/ferrari.glb',
    flip: true,
    scale: 1.03,
    wheel: /^(wheel|tire|rim_..|brake|nuts)$/,
    drop: /^(centre|yellow_trim|steering_centre|blue)$/,
    // Small ornaments in the middle of nose and tail are badges.
    badge: (name, c, size) => name === 'chrome' && Math.abs(c[0]) < 0.13 && Math.max(...size) < 0.34 && (c[2] > 1.7 || (c[2] < -1.7 && c[1] > 0.6)),
    mats: {
      Body_Color: S('paint', [1, 1, 1], 0.3, 0.6),
      Glass_Gray: S('glass', [0.02, 0.024, 0.028], 0.02, 0),
      Projector_Glass: S('trim', [0.95, 0.97, 1], 0.08, 0.6, KIND.head),
      Taillight_Glass: S('trim', [0.42, 0.006, 0.01], 0.1, 0, KIND.tail),
      Turn_Signal_LED: S('trim', [0.7, 0.72, 0.75], 0.15, 0.5, KIND.head),
      plastic_gray: S('trim', [0.022, 0.023, 0.025], 0.5, 0),
      metal_gray: S('trim', [0.36, 0.37, 0.39], 0.3, 0.95),
      metal_chrome: S('trim', [0.62, 0.63, 0.65], 0.14, 1),
      Tires: S('trim', [0.012, 0.012, 0.013], 0.82, 0),
      Carbon_Fiber: S('trim', [0.03, 0.03, 0.033], 0.3, 0.2),
      Leather: S('trim', [0.03, 0.03, 0.033], 0.65, 0),
      Leather_red: S('trim', [0.16, 0.02, 0.02], 0.65, 0),
      Interior_dark: S('trim', [0.018, 0.018, 0.02], 0.7, 0),
      Interior_light: S('trim', [0.045, 0.046, 0.05], 0.6, 0),
      Carpet: S('trim', [0.02, 0.02, 0.02], 0.95, 0),
    },
    // Red "lights" further forward are markers and brake calipers.
    fix: (name, c, s) => (name === 'lights_red' && c[2] > -1.2 ? { ...s, color: [0.03, 0.03, 0.032], kind: 0 } : name === 'brakes' ? s : s),
  },
  rally: {
    src: 'public/assets/racing/cars/subaru-impreza.glb',
    flip: false,
    scale: 0.93,
    wheel: /^(Tire|Rim)/,
    drop: /^(Trunk Key|Aftermarket Horns)/,
    badge: (name, c, size) => /Grill_Car Paint|Trunk_/.test(name) && Math.abs(c[0]) < 0.12 && Math.max(...size) < 0.2,
    mats: {
      Car_Paint: S('paint', [1, 1, 1], 0.3, 0.6),
      Window: S('glass', [0.012, 0.014, 0.016], 0.02, 0),
      Clear: S('glass', [0.05, 0.05, 0.05], 0.03, 0),
      Clear_Side_Signal_Glass: S('trim', [0.6, 0.6, 0.6], 0.1, 0.3),
      material: S('trim', [0.4, 0.006, 0.01], 0.1, 0, KIND.tail),
      Reflector: S('trim', [0.9, 0.92, 1], 0.1, 0.6, KIND.head),
      Turn_Signals: S('trim', [0.6, 0.2, 0.01], 0.15, 0, KIND.turn),
      Matte_Shiny: S('trim', [0.016, 0.016, 0.017], 0.3, 0),
      Matte_Rough: S('trim', [0.018, 0.018, 0.019], 0.62, 0),
      Chrome: S('trim', [0.66, 0.67, 0.69], 0.12, 1),
      Chrome_Textured: S('trim', [0.8, 0.82, 0.86], 0.16, 0.9, KIND.head),
      Chrome_Rough: S('trim', [0.5, 0.5, 0.52], 0.42, 1),
      Dark_Chrome: S('trim', [0.05, 0.05, 0.055], 0.16, 0.8),
      Exhaust: S('trim', [0.5, 0.48, 0.46], 0.28, 1),
      Bottom: S('trim', [0.008, 0.008, 0.008], 0.95, 0),
      Tow_Hook: S('trim', [0.5, 0.03, 0.02], 0.4, 0.2),
      Horns: S('trim', [0.05, 0.05, 0.05], 0.6, 0.2),
      Cooler: S('trim', [0.14, 0.14, 0.15], 0.4, 0.9),
      Grill: S('trim', [0.008, 0.008, 0.008], 0.8, 0),
      Tire: S('trim', [0.012, 0.012, 0.013], 0.82, 0),
      material_20: S('trim', [0.5, 0.5, 0.52], 0.28, 0.95, KIND.rim),
    },
    fix: (_n, _c, s) => s,
  },
};
// ------------------------------------------------------------ build

const only = process.argv[2];
await Promise.all(Object.entries(CARS).filter(([n]) => !only || n === only).map(async ([name, car]) => {
  const src = await io.read(car.src);
  const body = { paint: new Soup(), glass: new Soup(), trim: new Soup() };
  const wheelsRaw = new Map();
  const centers = [];
  const badges = [];
  src.getRoot().listScenes()[0].traverse((node) => {
    const mesh = node.getMesh();
    const nm = node.getName();
    if (!mesh || car.drop.test(nm)) return;
    const M = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL');
      const count = P.getCount();
      const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3);
      const v = [], k = car.flip ? -1 : 1, sc = car.scale;
      const det = M[0] * (M[5] * M[10] - M[6] * M[9]) - M[4] * (M[1] * M[10] - M[2] * M[9]) + M[8] * (M[1] * M[6] - M[2] * M[5]);
      for (let i = 0; i < count; i++) {
        P.getElement(i, v);
        const x = M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12], y = M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13], z = M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14];
        pos.set([x * k * sc, y * sc, z * k * sc], i * 3);
        N.getElement(i, v);
        const a = M[0] * v[0] + M[4] * v[1] + M[8] * v[2], b = M[1] * v[0] + M[5] * v[1] + M[9] * v[2], c = M[2] * v[0] + M[6] * v[1] + M[10] * v[2];
        const l = Math.hypot(a, b, c) || 1;
        nor.set([(a / l) * k, b / l, (c / l) * k], i * 3);
      }
      let index = prim.getIndices() ? [...prim.getIndices().getArray()] : [...Array(count).keys()];
      if (det < 0) for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
      const surf0 = car.mats[prim.getMaterial()?.getName()] ?? S('trim', [0.03, 0.03, 0.03], 0.6, 0);
      const isWheel = car.wheel.test(nm);
      for (const piece of isWheel ? [index] : pieces(pos, index)) {
        const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
        for (const i of piece) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], pos[i * 3 + a]); hi[a] = Math.max(hi[a], pos[i * 3 + a]); }
        const c = lo.map((l, a) => (l + hi[a]) / 2), size = lo.map((l, a) => hi[a] - l);
        if (!isWheel && car.badge(nm, c, size)) { badges.push(`${nm}@${c.map((x) => x.toFixed(2))}`); continue; }
        const used = [...new Set(piece)];
        const map = new Map(used.map((u, i) => [u, i]));
        const pp = used.flatMap((u) => [...pos.slice(u * 3, u * 3 + 3)]), nn = used.flatMap((u) => [...nor.slice(u * 3, u * 3 + 3)]);
        let surf = car.fix(nm, c, surf0);
        if (isWheel) {
          const key = `${c[2] > 0 ? 'f' : 'r'}${c[0] > 0 ? 'l' : 'r'}`;
          if (/^(wheel|rim_)/.test(nm)) surf = { ...surf, kind: KIND.rim };
          if (/^tire/i.test(nm)) { surf = { ...surf, kind: KIND.rubber }; centers.push([key, c, size]); }
          if (!wheelsRaw.has(key)) wheelsRaw.set(key, new Soup());
          wheelsRaw.get(key).add(pp, nn, piece.map((i) => map.get(i)), surf);
        } else {
          body[surf.group].add(pp, nn, piece.map((i) => map.get(i)), surf);
        }
      }
    }
  });

  // Centre on the wheels, tyres touching y = 0.
  const hub = Object.fromEntries(centers.map(([k, c]) => [k, c]));
  const radius = Math.max(...centers.map(([, , s]) => s[1])) / 2;
  const cz = (hub.fl[2] + hub.rl[2]) / 2, cx = (hub.fl[0] + hub.fr[0]) / 2, dy = radius - hub.fl[1];
  const move = (m, o) => { for (let i = 0; i < m.p.length; i += 3) { m.p[i] -= o[0]; m.p[i + 1] -= o[1]; m.p[i + 2] -= o[2]; } };
  for (const m of Object.values(body)) move(m, [cx, -dy, cz]);
  const wheel = wheelsRaw.get('fl');
  move(wheel, hub.fl);
  const wheels = ['fl', 'fr', 'rl', 'rr'].map((k) => [hub[k][0] - cx, hub[k][1] + dy, hub[k][2] - cz]);

  const full = Object.values(body).map(weld);
  // Copies of the wheels take part in the occlusion of the body.
  const wheelIn = wheels.map((h, i) => { const w = new Soup(); w.idx = wheel.idx; w.n = wheel.n; w.s = [...wheel.s]; w.p = wheel.p.map((v, j) => (j % 3 === 0 ? (i % 2 ? -v : v) : v) + h[j % 3]); return w; });
  bakeAO([...full, ...wheelIn]);
  const wheelW = weld(wheel);

  const parts = { paint: full[0], glass: full[1], trim: full[2], wheel: wheelW };
  const levels = LODS.map((budget, lod) => Object.fromEntries(Object.entries(parts).map(([part, m], i) => [part, simplify(m, budget[i], [0.012, 0.05, 0.2][lod], true)])));
  console.log(await writeCar(name, levels, { wheels, radius }), '\n  removed:', badges.join('  '), '\n  wheels', JSON.stringify(wheels.map((w) => w.map((v) => +v.toFixed(2)))), 'r', radius.toFixed(3));
}));
