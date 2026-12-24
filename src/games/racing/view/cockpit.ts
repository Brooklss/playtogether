/**
 * The inside of your own car, built in code so it fits both bodies: dashboard,
 * a steering wheel that turns, a live instrument display and a mirror that
 * shows what is behind you. Only visible in the cockpit view.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RenderCore } from '../../../platform/render/renderCore';
import { extend, useLiveReflections, type Look } from './shading';

type V3 = [number, number, number];

/** Where things are on a body, in metres (x left, y up, z forward). */
export interface CockpitShape {
  /** The driver's eyes. */
  eye: V3;
  /** Left corners of the windscreen: at the dashboard and at the roof. */
  base: V3;
  /** Bottom end of the pillar beside the windscreen. */
  pillar: V3;
  top: V3;
  /** Left door mirror. */
  wing: V3;
  /** Top of the dashboard. */
  dash: number;
  /** Roof lining height, and height / half width of the bottom edge of the side windows. */
  roof: number;
  belt: [number, number];
  /** Inside of the shell: height of the floor, front and back wall. */
  tub?: [number, number, number];
  /** No back seats. */
  twoSeats?: boolean;
  /** Single-seater: no doors, dashboard or roof; the display sits in the steering wheel. */
  open?: boolean;
}

export interface CockpitFrame {
  /** Angle of the front wheels, + = left. */
  steer: number;
  kmh: number;
  rpm: number;
  /** Where this engine's red zone starts. */
  redline: number;
  gear: number;
  reverse: boolean;
  boost: boolean;
  /** Drift charge 0..1 and the level reached (0..3). */
  drift: number;
  driftLevel: number;
}

const SOFT = '#3b3d42', HARD = '#232529', LINING = '#66676b', METAL = '#8d9096', STITCH = '#7a7d84';

/** Collects simple shapes into one mesh with a colour, roughness and metalness each. */
class Parts {
  private list: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, rough = 0.8, metal = 0, at: V3 = [0, 0, 0], rot: V3 = [0, 0, 0]) {
    const q = g.index ? g.toNonIndexed() : g;
    q.deleteAttribute('uv');
    q.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1)));
    const n = q.attributes.position.count, c = new THREE.Color(color);
    const col = new Float32Array(n * 3), surf = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { c.toArray(col, i * 3); surf[i * 2] = rough; surf[i * 2 + 1] = metal; }
    q.setAttribute('color', new THREE.BufferAttribute(col, 3));
    q.setAttribute('rm', new THREE.BufferAttribute(surf, 2));
    this.list.push(q);
    return this;
  }
  build() { return mergeGeometries(this.list)!; }
}

/** A surface pulled through rows of points (each row the same length). */
function loft(rows: V3[][], smooth = true) {
  const g = new THREE.BufferGeometry();
  const m = rows[0].length, idx: number[] = [];
  g.setAttribute('position', new THREE.Float32BufferAttribute(rows.flat(2), 3));
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < m - 1; j++) {
    const a = i * m + j, b = a + 1, c = a + m, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  g.setIndex(idx);
  if (smooth) { g.computeVertexNormals(); return g; }
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

function tube(points: V3[], r: number, closed = false, seg = 40) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed), seg, r, 10, closed);
}

export class Cockpit {
  readonly root = new THREE.Group();
  private wheel = new THREE.Group();
  private owned: { dispose(): void }[] = [];
  private g: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private lastDraw = '';
  private wait = 0;

  constructor(core: RenderCore, look: Look, s: CockpitShape, accent: THREE.Color, env: THREE.Texture | null, night: boolean) {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, envMap: env, envMapIntensity: night ? 1.2 : 2, side: THREE.DoubleSide });
    extend(core, mat, 'car-cockpit', (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 rm; varying vec2 vRm;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vRm = rm;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vRm;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRm.x;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vRm.y;');
    });
    this.owned.push(mat);
    const mesh = (p: Parts, parent: THREE.Object3D) => {
      const geo = p.build();
      this.owned.push(geo);
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = core.preset.shadows !== 'none';
      m.frustumCulled = false;
      parent.add(m);
    };

    if (s.open) this.openShell(s, (p) => mesh(p, this.root));
    else this.shell(s, accent, (p) => mesh(p, this.root));

    // Steering wheel: tilted towards the driver, slightly flat at the bottom.
    const hub: V3 = [s.eye[0], s.dash - 0.17, s.eye[2] + 0.45];
    const column = new THREE.Group();
    column.position.set(...hub);
    column.rotation.x = 0.36;
    column.add(this.wheel);
    this.root.add(column);
    const w = new Parts(), R = 0.172;
    const rim: V3[] = Array.from({ length: 40 }, (_, i) => {
      const a = (i / 40) * Math.PI * 2;
      return [Math.cos(a) * R, Math.max(Math.sin(a) * R, -R * 0.84), 0];
    });
    w.add(tube(rim, 0.0155, true, 72), '#111214', 0.62);
    w.add(tube([-0.09, -0.045, 0, 0.045, 0.09].map((a): V3 => [Math.sin(a) * R, Math.cos(a) * R, 0]), 0.0168, false, 8), accent, 0.6);
    for (const x of [1, -1]) {
      w.add(new THREE.BoxGeometry(0.125, 0.03, 0.012), METAL, 0.35, 0.9, [x * 0.1, 0.004, 0.012], [0, x * 0.12, x * -0.08]);
      w.add(new THREE.BoxGeometry(0.04, 0.052, 0.006), HARD, 0.4, 0, [x * 0.09, 0.03, 0.045], [0, x * 0.2, 0]); // shift paddles
      for (const y of [0.012, -0.008]) w.add(new THREE.BoxGeometry(0.018, 0.011, 0.006), HARD, 0.35, 0, [x * 0.074, y, 0.001]);
    }
    w.add(new THREE.BoxGeometry(0.03, 0.12, 0.012), METAL, 0.35, 0.9, [0, -0.083, 0.012]);
    w.add(new THREE.CylinderGeometry(0.052, 0.058, 0.03, 32), SOFT, 0.7, 0, [0, 0, 0.005], [Math.PI / 2, 0, 0]);
    w.add(new THREE.TorusGeometry(0.034, 0.0022, 8, 32), METAL, 0.25, 1, [0, 0, -0.011]);
    mesh(w, this.wheel);
    const col = new Parts();
    col.add(new THREE.CylinderGeometry(0.034, 0.045, 0.2, 20), HARD, 0.6, 0, [0, 0, 0.12], [Math.PI / 2, 0, 0]);
    mesh(col, column);

    // Instrument display behind the wheel; lit by itself, so readable at night.
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 208;
    this.g = canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    const screenMat = new THREE.MeshBasicMaterial({ map: this.tex, color: new THREE.Color().setScalar(night ? 0.55 : 0.95) });
    const screenGeo = new THREE.PlaneGeometry(0.235, 0.0955);
    const screen = new THREE.Mesh(screenGeo, screenMat);
    if (s.open) {
      // On the steering wheel itself, as in every single-seater.
      screen.position.set(0, 0.012, -0.034);
      screen.rotation.y = Math.PI;
      screen.scale.setScalar(0.82);
      column.add(screen);
    } else {
      screen.position.set(s.eye[0], s.dash + 0.047, s.eye[2] + 0.645);
      screen.rotation.set(0.2, Math.PI, 0, 'YXZ');
      this.root.add(screen);
    }
    this.owned.push(this.tex, screenMat, screenGeo);

    // Mirror: bent a little so it shows a wide strip of the live surroundings.
    const eye = new THREE.Vector3(...s.eye);
    const at = new THREE.Vector3(0.0, s.roof - 0.115, s.top[2] + 0.08);
    const n = eye.clone().sub(at).normalize().add(new THREE.Vector3(0, -0.04, -1)).normalize();
    const mirror = new THREE.Group();
    mirror.position.copy(at);
    mirror.lookAt(at.clone().add(n));
    const W = 0.115, H = 0.031, bend = 0.4;
    const oval = (x: number, y: number) => { // square → rounded rectangle
      const k = Math.max(Math.abs(x), Math.abs(y)) / (Math.pow(Math.abs(x) ** 6 + Math.abs(y) ** 6, 1 / 6) || 1);
      return [x * k * W, y * k * H];
    };
    const glassGeo = new THREE.PlaneGeometry(2, 2, 24, 8);
    const gp = glassGeo.attributes.position, gn = glassGeo.attributes.normal;
    for (let i = 0; i < gp.count; i++) {
      const [x, y] = oval(gp.getX(i), gp.getY(i));
      gp.setXYZ(i, x, y, 0.0135);
      gn.setXYZ(i, ...new THREE.Vector3((x / W) * bend * 0.5, (y / H) * 0.05, 1).normalize().toArray());
    }
    const glassMat = extend(core, new THREE.MeshStandardMaterial({ color: 0xc9ced6, metalness: 1, roughness: 0, envMap: env }), 'car-mirror', (sh) => useLiveReflections(sh, look));
    const glass = new THREE.Mesh(glassGeo, glassMat);
    mirror.add(glass);
    mirror.visible = !s.open;
    this.owned.push(glassGeo, glassMat);
    const wingGeo = new THREE.SphereGeometry(1, 24, 8, 0, Math.PI * 2, 0, 0.5).rotateX(-Math.PI / 2).scale(s.open ? 0.125 : 0.235, s.open ? 0.062 : 0.14, s.open ? 0.2 : 0.35);
    this.owned.push(wingGeo);
    for (const k of [1, -1]) {
      const at = new THREE.Vector3(k * s.wing[0], s.wing[1], s.wing[2] + (s.open ? 0.124 : 0.232));
      const m = new THREE.Mesh(wingGeo, glassMat);
      m.position.copy(at);
      m.rotation.y = k * 0.1;
      this.root.add(m);
    }
    const frame = new Parts();
    const back = new THREE.SphereGeometry(1, 28, 16);
    const bp = back.attributes.position;
    for (let i = 0; i < bp.count; i++) {
      const [x, y] = oval(bp.getX(i), bp.getY(i));
      bp.setXYZ(i, x * 1.07, y * 1.22, bp.getZ(i) > 0 ? 0.012 : bp.getZ(i) * 0.03);
    }
    back.computeVertexNormals();
    frame.add(back, HARD, 0.5);
    mesh(frame, mirror);
    this.root.add(mirror);
    this.update({ steer: 0, kmh: 0, rpm: 900, redline: 7000, gear: 1, reverse: false, boost: false, drift: 0, driftLevel: 0 }, 1);
  }

  /** The rim of a single-seater's cockpit: padding, side switches and the tub around your legs. */
  private openShell(s: CockpitShape, done: (p: Parts) => void) {
    const p = new Parts(), [by, bx] = s.belt, [, , ez] = s.eye;
    for (const k of [1, -1]) {
      p.add(tube([[k * (bx - 0.1), by + 0.03, ez + 0.66], [k * (bx - 0.02), by + 0.03, ez + 0.42], [k * bx, by + 0.02, ez + 0.1], [k * bx, by, ez - 0.3]], 0.026), SOFT, 0.92);
      p.add(loft([[k * (bx - 0.015), by + 0.02], [k * (bx - 0.02), by - 0.12], [k * (bx - 0.03), by - 0.4]].map(([x, y]): V3[] => [[x - k * 0.08, y, ez + 0.66], [x, y, ez + 0.35], [x, y, ez - 0.35]])), HARD, 0.8);
      for (let i = 0; i < 3; i++) p.add(new THREE.CylinderGeometry(0.008, 0.008, 0.012, 12), ['#c8141e', '#d9a520', '#2f7be0'][i], 0.4, 0, [k * (bx - 0.032), by - 0.05, ez + 0.34 - i * 0.045], [0, 0, Math.PI / 2]);
    }
    p.add(new THREE.PlaneGeometry(bx * 2, 0.5), '#08080a', 1, 0, [0, by - 0.22, ez + 0.68], [0, Math.PI, 0]);
    p.add(new THREE.PlaneGeometry(bx * 2, 1.2), '#08080a', 1, 0, [0, by - 0.4, ez + 0.1], [-Math.PI / 2, 0, 0]);
    // Grips and body of the wheel, behind the display.
    const hub: V3 = [s.eye[0], s.dash - 0.17, ez + 0.45];
    p.add(new THREE.BoxGeometry(0.2, 0.1, 0.03), HARD, 0.45, 0.1, [hub[0], hub[1] + 0.012, hub[2] + 0.004], [0.36, 0, 0]);
    done(p);
  }

  /** Everything that doesn't move. */
  private shell(s: CockpitShape, accent: THREE.Color, done: (p: Parts) => void) {
    const p = new Parts();
    const [bx, by, bz] = s.base, [tx, ty, tz] = s.top, [ex, , ez] = s.eye, d = s.dash;
    const [beltY, beltX] = s.belt;
    const near = ez + 0.6; // edge of the dashboard on the driver's side
    // Dashboard: rows from door to door, following a side profile.
    const profile: [number, number][] = [[bz + 0.17, by - 0.02], [bz - 0.02, d + 0.004], [near + 0.12, d + 0.006], [near + 0.03, d - 0.006], [near, d - 0.032], [near + 0.012, d - 0.065], [near + 0.055, d - 0.085]];
    const xs = Array.from({ length: 17 }, (_, i) => (i / 8 - 1));
    const across = (z: number, y: number): V3[] => xs.map((u) => {
      const wide = THREE.MathUtils.lerp(beltX, bx, THREE.MathUtils.clamp((z - near) / (bz - near), 0, 1));
      // The front edge of the windscreen is curved.
      return [u * wide, y - u ** 4 * 0.012, z - u * u * 0.16 * THREE.MathUtils.smoothstep(z, near + 0.1, bz + 0.17)];
    });
    p.add(loft(profile.map(([z, y]) => across(z, y))), SOFT, 0.9);
    // Strip in the car's colour, then the lower half.
    p.add(loft([across(near + 0.05, d - 0.085), across(near + 0.042, d - 0.112)]), accent, 0.35, 0.3);
    p.add(loft([across(near + 0.055, d - 0.112), across(near + 0.03, d - 0.17), across(near + 0.09, d - 0.3), across(near + 0.25, d - 0.62)]), HARD, 0.75);
    // Air vents.
    for (const x of [ex + 0.27, 0.07, -0.07, -(ex + 0.27)]) {
      p.add(new THREE.TorusGeometry(0.036, 0.005, 10, 28), METAL, 0.3, 0.9, [x, d - 0.155, near + 0.018], [0.2, 0, 0]);
      p.add(new THREE.CircleGeometry(0.034, 24), '#050506', 0.9, 0, [x, d - 0.155, near + 0.022], [0.2, Math.PI, 0]);
      for (const y of [-0.014, 0, 0.014]) p.add(new THREE.BoxGeometry(0.062, 0.003, 0.008), STITCH, 0.5, 0.2, [x, d - 0.155 + y, near + 0.018]);
    }
    // Hood over the instruments.
    const hood = (z: number, grow: number): V3[] => Array.from({ length: 15 }, (_, i) => {
      const a = (i / 14) * Math.PI, c = Math.cos(a), q = Math.sin(a);
      return [ex + Math.sign(c) * Math.abs(c) ** 0.55 * (0.165 + grow), d - 0.05 + q ** 0.55 * (0.152 + grow), z];
    });
    p.add(loft([hood(near + 0.17, -0.004), hood(near + 0.02, 0.0), hood(near + 0.012, 0.006), hood(near + 0.02, 0.014), hood(near + 0.2, 0.004)]), SOFT, 0.88);
    p.add(new THREE.PlaneGeometry(0.31, 0.15), '#060607', 0.9, 0, [ex, d + 0.02, ez + 0.66], [0, Math.PI, 0]);

    // Centre console with a gear lever.
    p.add(loft([-0.11, -0.095, 0.095, 0.11].map((x): V3[] => [[x, Math.abs(x) > 0.1 ? d - 0.7 : d - 0.17, near + 0.08], [x, Math.abs(x) > 0.1 ? d - 0.7 : d - 0.34, near - 0.12], [x, Math.abs(x) > 0.1 ? d - 0.7 : d - 0.4, near - 0.7]])), HARD, 0.5, 0.1);
    p.add(new THREE.CylinderGeometry(0.007, 0.009, 0.13, 12), METAL, 0.25, 1, [0, d - 0.31, near - 0.2], [0.15, 0, 0]);
    p.add(new THREE.SphereGeometry(0.025, 20, 14), HARD, 0.3, 0, [0, d - 0.24, near - 0.19]);

    for (const k of [1, -1]) {
      // Door: rolled top edge, panel, armrest and a line in the car's colour.
      const door = (y: number, inset: number, z0 = bz - 0.12): V3[] => [z0, near, ez + 0.2, ez - 0.3, ez - 1].map((z) => [k * (beltX - inset), y, z]);
      p.add(loft([door(beltY + 0.012, -0.03), door(beltY + 0.02, 0.0), door(beltY + 0.006, 0.03), door(beltY - 0.1, 0.045), door(beltY - 0.24, 0.05), door(beltY - 0.27, 0.11), door(beltY - 0.32, 0.11), door(beltY - 0.36, 0.05), door(beltY - 0.75, 0.06)]), SOFT, 0.85);
      p.add(loft([door(beltY - 0.12, 0.05), door(beltY - 0.132, 0.05)]), accent, 0.35, 0.3);
      p.add(tube([[k * (beltX - 0.05), beltY - 0.17, ez + 0.36], [k * (beltX - 0.085), beltY - 0.165, ez + 0.32], [k * (beltX - 0.085), beltY - 0.165, ez + 0.22], [k * (beltX - 0.05), beltY - 0.17, ez + 0.18]], 0.008), METAL, 0.25, 1);
      // Windscreen pillar, roof rail and the pillar behind the driver.
      const strip = (a: V3, b: V3, wide: number, deep: number, sag = 0): V3[][] => {
        const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), dir = B.clone().sub(A).normalize();
        const side = new THREE.Vector3(0, 0, 1).cross(dir);
        if (side.lengthSq() < 0.05) side.set(1, 0, 0).cross(dir);
        side.normalize();
        const out = side.clone().cross(dir).normalize();
        return Array.from({ length: 9 }, (_, i) => {
          const t = i / 8, c = A.clone().lerp(B, t);
          c.y += Math.sin(t * Math.PI) * sag;
          return Array.from({ length: 13 }, (_, j): V3 => {
            const f = (j / 12) * Math.PI * 2;
            return c.clone().addScaledVector(side, Math.cos(f) * wide).addScaledVector(out, Math.sin(f) * deep).toArray() as V3;
          });
        });
      };
      p.add(loft(strip([k * s.pillar[0], s.pillar[1] - 0.05, s.pillar[2] + 0.06], [k * tx, ty + 0.01, tz], 0.042, 0.05, 0.025)), LINING, 0.95);
      p.add(loft(strip([k * tx, ty + 0.012, tz + 0.02], [k * (tx + 0.02), ty - 0.01, ez - 1], 0.04, 0.03, 0.03)), LINING, 0.95);
      p.add(loft(strip([k * (beltX - 0.02), beltY - 0.05, ez - 0.42], [k * tx, ty, ez - 0.5], 0.03, 0.09)), LINING, 0.95);
      // Sun visor.
      p.add(new THREE.BoxGeometry(0.3, 0.012, 0.12), '#36373a', 0.95, 0, [k * ex * 0.95, s.roof - 0.022, tz - 0.06], [-0.12, 0, 0]);
    }
    // Roof lining and the edge above the windscreen.
    const ceiling = (z: number, y: number): V3[] => xs.map((u) => [u * tx * 1.03, y - u ** 4 * (s.roof - ty + 0.01), z - u * u * 0.05]);
    p.add(loft([ceiling(tz + 0.1, s.roof - 0.03), ceiling(tz + 0.06, s.roof - 0.025), ceiling(tz + 0.02, s.roof - 0.008), ceiling(tz - 0.2, s.roof), ceiling(ez - 1, s.roof)]), LINING, 0.97);
    p.add(new THREE.CylinderGeometry(0.007, 0.009, 0.06, 10), HARD, 0.5, 0, [0, s.roof - 0.055, tz + 0.09], [0.5, 0, 0]);
    // Floor and rear wall: hide that the body is an empty shell.
    p.add(new THREE.PlaneGeometry(beltX * 2, 2.6), '#0a0a0b', 1, 0, [0, d - 0.7, ez], [-Math.PI / 2, 0, 0]);
    p.add(new THREE.PlaneGeometry(beltX * 2, 1.4), '#0a0a0b', 1, 0, [0, d - 0.74, bz], [0, 0, 0]);
    // Door mirrors: the housing here, the glass below.
    for (const k of [1, -1]) {
      const g = new THREE.SphereGeometry(1, 24, 16).scale(0.135, 0.085, 0.09);
      p.add(g, accent, 0.25, 0.3, [k * s.wing[0], s.wing[1], s.wing[2]]);
    }
    done(p);
  }

  update(f: CockpitFrame, dt: number) {
    this.wheel.rotation.z = -f.steer * 3.1;
    // Redrawing the display is cheap but not free: 25 times a second is plenty.
    if ((this.wait -= dt) > 0) return;
    this.wait = 0.04;
    // The scale ends a little above where this engine's red zone starts.
    const top = Math.ceil(f.redline / 1000 + 0.4), max = top * 1000;
    const kmh = Math.round(f.kmh), rev = Math.round((Math.min(f.rpm, max) / max) * 120) / 120;
    const key = `${top}|${kmh}|${rev}|${f.gear}|${f.reverse}|${f.boost}|${f.driftLevel}|${Math.round(f.drift * 40)}`;
    if (key === this.lastDraw) return;
    this.lastDraw = key;
    const g = this.g, W = 512, red = f.redline / max;
    g.fillStyle = '#04060a';
    g.fillRect(0, 0, W, 208);
    // Rev bar.
    const n = 40;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      g.fillStyle = t < rev ? (t > red ? '#ff3b3b' : f.boost ? '#ffb347' : '#e9f2ff') : t > red ? '#4a1418' : '#1c2430';
      g.fillRect(24 + i * 11.65, 22, 8, 34 + t * 10);
    }
    g.textBaseline = 'alphabetic';
    g.textAlign = 'center';
    g.font = '600 15px system-ui, sans-serif';
    for (let i = 0; i <= top; i += top > 10 ? 2 : 1) {
      g.fillStyle = i >= f.redline / 1000 ? '#ff6b6b' : '#8fa0b8';
      g.fillText(String(i), 26 + (i / top) * 460, 86);
    }
    g.fillStyle = rev > red ? '#ff5050' : '#ffffff';
    g.font = '800 92px system-ui, sans-serif';
    g.fillText(f.reverse ? 'R' : kmh < 1 ? 'N' : String(f.gear), 96, 180);
    g.fillStyle = '#ffffff';
    g.textAlign = 'right';
    g.fillText(String(kmh), 400, 180);
    g.textAlign = 'left';
    g.font = '600 24px system-ui, sans-serif';
    g.fillStyle = '#8fa0b8';
    g.fillText('km/h', 412, 180);
    if (f.drift > 0) {
      g.fillStyle = ['#ffffff', '#4fc3ff', '#ff9f1c', '#c86bff'][f.driftLevel];
      g.fillRect(24, 195, 464 * Math.min(1, f.drift), 7);
    }
    this.tex.needsUpdate = true;
  }

  dispose() {
    this.root.removeFromParent();
    for (const o of this.owned) o.dispose();
  }
}
