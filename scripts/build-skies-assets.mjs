/**
 * Generates bespoke 3D .glb asset files for Kindred Skies into public/assets/skies/.
 * Run with: node scripts/build-skies-assets.mjs
 *
 * Uses Three.js sculpting (LatheGeometry, ExtrudeGeometry, TubeGeometry,
 * creased normals, multi-part hierarchies) and merges static sub-parts per
 * material inside each articulated group so draw calls and file sizes stay tiny.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then((buf) => {
        this.result = buf;
        this.onloadend?.({ target: this });
        this.onload?.({ target: this });
      });
    }
    readAsDataURL(blob) {
      blob.arrayBuffer().then((buf) => {
        const mime = blob.type || 'application/octet-stream';
        this.result = `data:${mime};base64,${Buffer.from(buf).toString('base64')}`;
        this.onloadend?.({ target: this });
        this.onload?.({ target: this });
      });
    }
  };
}

const OUT_DIR = 'public/assets/skies';
mkdirSync(OUT_DIR, { recursive: true });
const exporter = new GLTFExporter();

function mat(name, color, o = {}) {
  return new THREE.MeshStandardMaterial({
    name,
    color,
    roughness: o.rough ?? 0.55,
    metalness: o.metal ?? 0.05,
    emissive: o.emissive ?? 0x000000,
    emissiveIntensity: o.emissive ? (o.emissiveIntensity ?? 1.2) : 0,
    side: o.side ?? THREE.FrontSide,
    transparent: !!o.transparent,
    opacity: o.opacity ?? 1,
  });
}

function add(parent, geo, material, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1], name = '') {
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(...pos);
  mesh.rotation.set(...rot);
  mesh.scale.set(...scale);
  if (name) mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function prep(geo, creaseDeg = 38) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  return creaseDeg > 0 ? toCreasedNormals(g, (creaseDeg * Math.PI) / 180) : g;
}

function roundedBox(w, h, d, r = 0.06, seg = 1) {
  const shape = new THREE.Shape();
  const hw = Math.max(0.005, w / 2 - r), hh = Math.max(0.005, d / 2 - r);
  shape.moveTo(-hw, -d / 2);
  shape.lineTo(hw, -d / 2);
  shape.quadraticCurveTo(w / 2, -d / 2, w / 2, -hh);
  shape.lineTo(w / 2, hh);
  shape.quadraticCurveTo(w / 2, d / 2, hw, d / 2);
  shape.lineTo(-hw, d / 2);
  shape.quadraticCurveTo(-w / 2, d / 2, -w / 2, hh);
  shape.lineTo(-w / 2, -hh);
  shape.quadraticCurveTo(-w / 2, -d / 2, -hw, -d / 2);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, h - r * 2),
    bevelEnabled: true,
    bevelThickness: r,
    bevelSize: r,
    bevelSegments: seg,
    curveSegments: 3,
  });
  g.center();
  g.rotateX(Math.PI / 2);
  return prep(g, 42);
}

/** Merge unnamed sibling meshes with the same material inside a group to cut draw calls & file size. */
function compactGroup(group) {
  for (const child of [...group.children]) {
    if (child instanceof THREE.Group) compactGroup(child);
  }
  const buckets = new Map();
  const keep = [];
  for (const child of [...group.children]) {
    if (child instanceof THREE.Mesh && !child.name) {
      let arr = buckets.get(child.material);
      if (!arr) buckets.set(child.material, (arr = []));
      child.updateMatrix();
      const g = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
      g.applyMatrix4(child.matrix);
      g.deleteAttribute('uv');
      arr.push(g);
    } else {
      keep.push(child);
    }
  }
  group.clear();
  for (const k of keep) group.add(k);
  for (const [material, geos] of buckets) {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (merged) group.add(new THREE.Mesh(merged, material));
  }
}

// ============================================================================
// 1. ROOK (Clockwork Guardian)
// ============================================================================
function buildRook() {
  const root = new THREE.Group();
  root.name = 'RookRoot';
  const body = new THREE.Group();
  body.name = 'body';
  root.add(body);

  const orange = mat('rook_paint', '#ff8738', { rough: 0.42, metal: 0.15 });
  const cream = mat('rook_trim', '#ffe4b5', { rough: 0.45, metal: 0.1 });
  const brass = mat('rook_brass', '#e2ac42', { rough: 0.3, metal: 0.72 });
  const iron = mat('rook_iron', '#3f3547', { rough: 0.52, metal: 0.45 });
  const leather = mat('rook_leather', '#5e3828', { rough: 0.7, metal: 0.05 });
  const glow = mat('rook_glow', '#fff4c8', { emissive: '#ffb838', emissiveIntensity: 1.6, rough: 0.2 });

  const torsoPts = [
    new THREE.Vector2(0.01, 0.44),
    new THREE.Vector2(0.36, 0.46),
    new THREE.Vector2(0.49, 0.68),
    new THREE.Vector2(0.52, 0.98),
    new THREE.Vector2(0.44, 1.24),
    new THREE.Vector2(0.28, 1.35),
    new THREE.Vector2(0.01, 1.37),
  ];
  add(body, prep(new THREE.LatheGeometry(torsoPts, 14), 45), orange, [0, 0, 0], [0, 0, 0], [1.04, 1, 0.9]);
  add(body, new THREE.CylinderGeometry(0.46, 0.48, 0.14, 14), leather, [0, 0.58, 0], [0, 0, 0], [1.05, 1, 0.92]);
  add(body, roundedBox(0.22, 0.16, 0.08, 0.02), brass, [0, 0.58, -0.44]);
  add(body, prep(new THREE.CylinderGeometry(0.29, 0.33, 0.14, 14).rotateX(Math.PI / 2), 35), brass, [0, 0.95, -0.4]);
  add(body, new THREE.TorusGeometry(0.24, 0.035, 6, 16), iron, [0, 0.95, -0.47]);
  add(body, new THREE.CylinderGeometry(0.14, 0.14, 0.06, 12).rotateX(Math.PI / 2), glow, [0, 0.95, -0.47], [0, 0, 0], [1, 1, 1], 'chestCore');

  add(body, roundedBox(0.44, 0.5, 0.28, 0.05), iron, [0, 0.94, 0.4]);
  add(body, new THREE.CylinderGeometry(0.12, 0.14, 0.36, 10), brass, [0, 0.95, 0.54]);
  add(body, new THREE.SphereGeometry(0.08, 8, 6), glow, [0, 0.95, 0.58], [0, 0, 0], [1, 1, 0.6], 'boilerGlow');
  for (const s of [-1, 1]) {
    add(body, new THREE.CylinderGeometry(0.055, 0.075, 0.3, 8), brass, [s * 0.14, 1.28, 0.42]);
    add(body, new THREE.TorusGeometry(0.06, 0.02, 5, 10).rotateX(Math.PI / 2), iron, [s * 0.14, 1.43, 0.42]);
  }
  add(body, new THREE.TorusGeometry(0.3, 0.06, 6, 16).rotateX(Math.PI / 2), brass, [0, 1.34, 0]);

  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 1.48, 0);
  body.add(head);

  const helmPts = [
    new THREE.Vector2(0.01, -0.14),
    new THREE.Vector2(0.33, -0.12),
    new THREE.Vector2(0.39, 0.06),
    new THREE.Vector2(0.36, 0.26),
    new THREE.Vector2(0.22, 0.38),
    new THREE.Vector2(0.01, 0.42),
  ];
  add(head, prep(new THREE.LatheGeometry(helmPts, 14), 45), orange, [0, 0, 0], [0, 0, 0], [1.02, 1, 0.96]);
  add(head, roundedBox(0.56, 0.2, 0.22, 0.04), iron, [0, 0.06, -0.28]);
  add(head, roundedBox(0.6, 0.07, 0.16, 0.02), brass, [0, 0.18, -0.3]);
  for (const s of [-1, 1]) {
    add(head, new THREE.SphereGeometry(0.065, 8, 6), glow, [s * 0.13, 0.06, -0.38], [0, 0, 0], [1.1, 0.9, 0.5]);
    add(head, new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10).rotateZ(Math.PI / 2), brass, [s * 0.39, 0.07, 0]);
    add(head, new THREE.CylinderGeometry(0.05, 0.05, 0.1, 8).rotateZ(Math.PI / 2), cream, [s * 0.41, 0.07, 0]);
  }
  add(head, new THREE.CylinderGeometry(0.05, 0.1, 0.12, 8), brass, [0, 0.43, 0]);
  add(head, new THREE.CylinderGeometry(0.022, 0.04, 0.24, 6), brass, [0, 0.56, 0]);
  add(head, new THREE.SphereGeometry(0.065, 8, 6), glow, [0, 0.7, 0]);

  for (const [name, s] of [['armL', -1], ['armR', 1]]) {
    const arm = new THREE.Group();
    arm.name = name;
    arm.position.set(s * 0.58, 1.22, 0);
    body.add(arm);
    add(arm, new THREE.SphereGeometry(0.22, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6), brass, [s * 0.02, 0.04, 0], [0, 0, -s * 0.3]);
    add(arm, new THREE.CapsuleGeometry(0.11, 0.22, 4, 8), iron, [0, -0.18, 0]);
    add(arm, new THREE.CylinderGeometry(0.17, 0.14, 0.14, 10), leather, [0, -0.34, 0]);
    add(arm, roundedBox(0.32, 0.3, 0.34, 0.06), brass, [0, -0.52, -0.02]);
    add(arm, roundedBox(0.26, 0.1, 0.14, 0.03), iron, [0, -0.58, -0.16]);
    add(arm, roundedBox(0.1, 0.14, 0.12, 0.03), cream, [-s * 0.16, -0.53, -0.12]);
  }

  for (const [name, s] of [['legL', -1], ['legR', 1]]) {
    const leg = new THREE.Group();
    leg.name = name;
    leg.position.set(s * 0.22, 0.48, 0);
    body.add(leg);
    add(leg, new THREE.CapsuleGeometry(0.13, 0.18, 4, 8), iron, [0, -0.16, 0]);
    add(leg, roundedBox(0.18, 0.12, 0.1, 0.03), brass, [0, -0.22, -0.12]);
    add(leg, roundedBox(0.28, 0.16, 0.4, 0.04), brass, [0, -0.4, -0.06]);
    add(leg, roundedBox(0.3, 0.06, 0.42, 0.02), iron, [0, -0.46, -0.06]);
  }

  compactGroup(root);
  return root;
}

// ============================================================================
// 2. WREN (Sky Scout)
// ============================================================================
function buildWren() {
  const root = new THREE.Group();
  root.name = 'WrenRoot';
  const body = new THREE.Group();
  body.name = 'body';
  root.add(body);

  const teal = mat('wren_tunic', '#24d8be', { rough: 0.48, metal: 0.08 });
  const tealDark = mat('wren_trim', '#178f85', { rough: 0.55 });
  const navy = mat('wren_pants', '#213456', { rough: 0.65 });
  const coral = mat('wren_scarf', '#ff579a', { rough: 0.62 });
  const gold = mat('wren_brass', '#ecc054', { rough: 0.3, metal: 0.7 });
  const skin = mat('wren_skin', '#ffe0be', { rough: 0.55 });
  const hair = mat('wren_hair', '#432d4f', { rough: 0.7 });
  const eye = mat('wren_eye', '#19192c', { rough: 0.25 });
  const eyeShine = mat('wren_shine', '#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.8 });
  const lens = mat('wren_lens', '#8ff6ff', { emissive: '#38d9ff', emissiveIntensity: 0.7, rough: 0.15, metal: 0.2 });
  const leather = mat('wren_leather', '#6a4130', { rough: 0.65 });

  const tunicPts = [
    new THREE.Vector2(0.01, 0.36),
    new THREE.Vector2(0.38, 0.38),
    new THREE.Vector2(0.34, 0.58),
    new THREE.Vector2(0.24, 0.84),
    new THREE.Vector2(0.26, 1.06),
    new THREE.Vector2(0.18, 1.18),
    new THREE.Vector2(0.01, 1.2),
  ];
  add(body, prep(new THREE.LatheGeometry(tunicPts, 14), 45), teal);
  add(body, new THREE.TorusGeometry(0.365, 0.025, 5, 16).rotateX(Math.PI / 2), gold, [0, 0.4, 0]);
  add(body, new THREE.CylinderGeometry(0.245, 0.26, 0.1, 12), leather, [0, 0.78, 0]);
  add(body, roundedBox(0.12, 0.11, 0.06, 0.02), gold, [0, 0.78, -0.25]);
  add(body, roundedBox(0.14, 0.16, 0.1, 0.03), leather, [0.24, 0.74, 0.08]);

  add(body, new THREE.TorusGeometry(0.22, 0.085, 8, 16).rotateX(Math.PI / 2), coral, [0, 1.16, 0.02]);
  const scarfTail = new THREE.Group();
  scarfTail.name = 'scarfTail';
  scarfTail.position.set(0, 1.12, 0.2);
  add(scarfTail, roundedBox(0.14, 0.46, 0.05, 0.02), coral, [-0.06, -0.2, 0.08], [0.35, 0, -0.15]);
  add(scarfTail, roundedBox(0.11, 0.36, 0.04, 0.02), coral, [0.07, -0.16, 0.1], [0.45, 0, 0.18]);
  body.add(scarfTail);

  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 1.34, 0);
  body.add(head);

  add(head, new THREE.SphereGeometry(0.26, 14, 10), skin);
  for (const s of [-1, 1]) {
    add(head, new THREE.SphereGeometry(0.048, 8, 6), eye, [s * 0.095, 0.01, -0.23], [0, 0, 0], [0.9, 1.15, 0.6]);
    add(head, new THREE.SphereGeometry(0.018, 6, 5), eyeShine, [s * 0.082, 0.03, -0.255]);
    add(head, new THREE.SphereGeometry(0.036, 6, 5), coral, [s * 0.15, -0.04, -0.2], [0, 0, 0], [1.1, 0.7, 0.4]);
  }
  add(head, new THREE.ConeGeometry(0.07, 0.16, 6), hair, [-0.04, 0.13, -0.22], [-0.9, 0, 0.25]);
  add(head, new THREE.ConeGeometry(0.06, 0.14, 6), hair, [0.06, 0.12, -0.22], [-0.95, 0, -0.2]);

  add(head, new THREE.SphereGeometry(0.29, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), teal, [0, 0.02, 0.03], [-0.15, 0, 0]);
  add(head, new THREE.ConeGeometry(0.14, 0.46, 10), teal, [0, 0.34, 0.14], [0.55, 0, 0]);
  add(head, new THREE.SphereGeometry(0.055, 8, 6), gold, [0, 0.49, 0.31]);
  add(head, new THREE.TorusGeometry(0.29, 0.022, 5, 16).rotateX(Math.PI / 2), leather, [0, 0.14, 0.01], [-0.25, 0, 0]);
  for (const s of [-1, 1]) {
    add(head, new THREE.CylinderGeometry(0.075, 0.075, 0.07, 10).rotateX(Math.PI / 2), gold, [s * 0.105, 0.15, -0.26], [-0.25, s * 0.2, 0]);
    add(head, new THREE.SphereGeometry(0.058, 8, 6), lens, [s * 0.105, 0.155, -0.285], [0, 0, 0], [1, 1, 0.45]);
  }

  for (const [name, s] of [['armL', -1], ['armR', 1]]) {
    const arm = new THREE.Group();
    arm.name = name;
    arm.position.set(s * 0.28, 1.07, 0);
    body.add(arm);
    add(arm, new THREE.CapsuleGeometry(0.068, 0.24, 4, 8), teal, [0, -0.16, 0]);
    add(arm, new THREE.CylinderGeometry(0.085, 0.075, 0.08, 8), leather, [0, -0.32, 0]);
    add(arm, new THREE.SphereGeometry(0.075, 8, 6), skin, [0, -0.4, 0]);
  }

  for (const [name, s] of [['legL', -1], ['legR', 1]]) {
    const leg = new THREE.Group();
    leg.name = name;
    leg.position.set(s * 0.13, 0.43, 0);
    body.add(leg);
    add(leg, new THREE.CapsuleGeometry(0.072, 0.18, 4, 8), navy, [0, -0.14, 0]);
    add(leg, new THREE.CylinderGeometry(0.095, 0.085, 0.08, 8), leather, [0, -0.25, 0]);
    add(leg, roundedBox(0.16, 0.12, 0.26, 0.03), leather, [0, -0.37, -0.04]);
  }

  const cape = new THREE.Group();
  cape.name = 'cape';
  cape.position.set(0, 1.1, 0.2);
  const capeShape = new THREE.Shape();
  capeShape.moveTo(-0.26, 0);
  capeShape.lineTo(0.26, 0);
  capeShape.lineTo(0.42, -0.82);
  capeShape.quadraticCurveTo(0, -0.92, -0.42, -0.82);
  capeShape.closePath();
  const capeGeo = prep(new THREE.ExtrudeGeometry(capeShape, { depth: 0.03, bevelEnabled: false, curveSegments: 4 }), 30);
  add(cape, capeGeo, coral, [0, 0, 0], [0.14, 0, 0]);
  body.add(cape);

  const wings = new THREE.Group();
  wings.name = 'wings';
  wings.position.set(0, 1.12, 0.14);
  body.add(wings);

  const sailMat = mat('wren_wings', '#ff64a6', { rough: 0.55, side: THREE.DoubleSide });
  const sailTrim = mat('wren_wingtrim', '#ffe478', { rough: 0.35, metal: 0.5 });

  for (const [wname, s] of [['wingL', -1], ['wingR', 1]]) {
    const wg = new THREE.Group();
    wg.name = wname;
    const ws = new THREE.Shape();
    ws.moveTo(0, 0.08);
    ws.lineTo(1.65, 0.36);
    ws.lineTo(1.5, -0.08);
    ws.lineTo(1.08, -0.1);
    ws.lineTo(0.85, -0.34);
    ws.lineTo(0.42, -0.26);
    ws.lineTo(0.18, -0.46);
    ws.lineTo(0, -0.32);
    ws.closePath();
    const wgeo = new THREE.ShapeGeometry(ws);
    wgeo.rotateX(-Math.PI / 2);
    const sail = new THREE.Mesh(wgeo, sailMat);
    sail.scale.x = s;
    sail.rotation.z = s * 0.08;
    wg.add(sail);
    add(wg, new THREE.CylinderGeometry(0.025, 0.035, 1.65, 6).rotateZ(Math.PI / 2), gold, [s * 0.82, 0.03, -0.18], [0, -s * 0.16, s * 0.08]);
    add(wg, new THREE.CylinderGeometry(0.018, 0.022, 1.1, 6).rotateZ(Math.PI / 2), sailTrim, [s * 0.56, 0.02, 0.02], [0, s * 0.12, s * 0.06]);
    wings.add(wg);
  }

  add(body, roundedBox(0.24, 0.22, 0.12, 0.03), tealDark, [0, 1.04, 0.19]);
  add(body, new THREE.CylinderGeometry(0.06, 0.06, 0.08, 8).rotateX(Math.PI / 2), gold, [0, 1.08, 0.24]);

  compactGroup(root);
  return root;
}

// ============================================================================
// 3. THE RUSTBACK (Boss)
// ============================================================================
function buildRustback() {
  const BOSS_R = 3.2;
  const BOSS_H = 3.3;
  const BOSS_ARM = 15;

  const root = new THREE.Group();
  root.name = 'RustbackRoot';
  const shell = new THREE.Group();
  shell.name = 'shell';
  const arm = new THREE.Group();
  arm.name = 'arm';
  root.add(shell, arm);

  const rust = mat('boss_rust', '#b55f38', { rough: 0.65, metal: 0.35 });
  const armor = mat('boss_armor', '#7e402c', { rough: 0.55, metal: 0.45 });
  const brass = mat('boss_brass', '#e2aa42', { rough: 0.32, metal: 0.72 });
  const dark = mat('boss_dark', '#362b38', { rough: 0.55, metal: 0.4 });
  const eyeMat = mat('boss_eye', '#ff3838', { emissive: '#ff1e1e', emissiveIntensity: 1.8 });
  const coreMat = mat('boss_core', '#ff4d4d', { emissive: '#ff2828', emissiveIntensity: 1.6, rough: 0.18, metal: 0.1 });

  const drumPts = [
    new THREE.Vector2(0.01, 0.35),
    new THREE.Vector2(BOSS_R * 1.04, 0.45),
    new THREE.Vector2(BOSS_R * 1.08, 1.15),
    new THREE.Vector2(BOSS_R * 1.02, 1.85),
    new THREE.Vector2(BOSS_R * 0.94, 2.3),
    new THREE.Vector2(BOSS_R * 0.7, 2.95),
    new THREE.Vector2(BOSS_R * 0.38, BOSS_H - 0.05),
    new THREE.Vector2(0.01, BOSS_H),
  ];
  add(shell, prep(new THREE.LatheGeometry(drumPts, 18), 40), rust);
  add(shell, new THREE.TorusGeometry(BOSS_R * 1.05, 0.2, 6, 22).rotateX(Math.PI / 2), brass, [0, 1.85, 0]);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    add(shell, new THREE.SphereGeometry(0.15, 6, 5), brass, [Math.sin(a) * BOSS_R * 1.06, 1.15, Math.cos(a) * BOSS_R * 1.06]);
    if (i % 2 === 0) {
      add(shell, roundedBox(0.35, 1.1, 0.2, 0.04), armor, [Math.sin(a) * BOSS_R * 0.88, 2.45, Math.cos(a) * BOSS_R * 0.88], [-0.48, a, 0]);
    }
  }

  for (const s of [-1, 1]) {
    add(shell, new THREE.CylinderGeometry(0.24, 0.3, 1.5, 8), dark, [s * 1.1, 2.75, -BOSS_R * 0.65], [-0.35, 0, s * 0.15]);
    add(shell, new THREE.TorusGeometry(0.25, 0.06, 5, 12).rotateX(Math.PI / 2), brass, [s * 1.2, 3.45, -BOSS_R * 0.78]);
  }

  add(shell, new THREE.TorusGeometry(1.12, 0.2, 8, 20).rotateX(Math.PI / 2), brass, [0, BOSS_H - 0.05, 0]);
  add(shell, new THREE.IcosahedronGeometry(0.92, 1), coreMat, [0, BOSS_H + 0.12, 0], [0, 0, 0], [1, 1, 1], 'core');

  for (const s of [-1, 1]) {
    add(shell, new THREE.CylinderGeometry(0.14, 0.18, 1.3, 8), dark, [s * 1.1, BOSS_H * 0.68, BOSS_R * 0.72], [0.25, 0, s * 0.15]);
    add(shell, new THREE.CylinderGeometry(0.34, 0.3, 0.35, 10).rotateX(Math.PI / 2), brass, [s * 1.22, BOSS_H * 0.68 + 0.72, BOSS_R * 0.84]);
    add(shell, new THREE.SphereGeometry(0.26, 10, 8), eyeMat, [s * 1.22, BOSS_H * 0.68 + 0.72, BOSS_R * 0.96], [0, 0, 0], [1, 1, 0.8], s < 0 ? 'eyeL' : 'eyeR');
  }

  for (const [cname, s] of [['clawL', -1], ['clawR', 1]]) {
    const claw = new THREE.Group();
    claw.name = cname;
    claw.position.set(s * 2.25, 1.05, BOSS_R * 0.95);
    add(claw, roundedBox(0.95, 0.72, 1.65, 0.08), rust, [0, 0, 0.45]);
    add(claw, new THREE.SphereGeometry(0.42, 8, 6), brass, [0, 0, -0.2]);
    add(claw, prep(new THREE.ConeGeometry(0.4, 1.4, 7).rotateX(Math.PI / 2), 35), brass, [-0.18 * s, 0.18, 1.65], [-0.12, 0, 0]);
    add(claw, prep(new THREE.ConeGeometry(0.34, 1.15, 7).rotateX(Math.PI / 2), 35), brass, [0.16 * s, -0.18, 1.55], [0.16, 0, 0]);
    shell.add(claw);
  }

  for (let i = 0; i < 6; i++) {
    const side = i < 3 ? -1 : 1;
    const k = (i % 3) - 1;
    const leg = new THREE.Group();
    leg.name = `leg${i}`;
    leg.position.set(side * BOSS_R * 0.88, 1.05, k * 1.55);
    add(leg, new THREE.SphereGeometry(0.28, 8, 6), brass);
    add(leg, new THREE.CylinderGeometry(0.2, 0.16, 2.0, 8).rotateZ(Math.PI / 2 - 0.55 * side), dark, [side * 0.85, 0.42, 0]);
    add(leg, new THREE.SphereGeometry(0.25, 8, 6), brass, [side * 1.68, 0.85, 0]);
    add(leg, new THREE.ConeGeometry(0.22, 1.75, 7).rotateX(Math.PI), armor, [side * 1.95, 0.0, 0], [0, 0, side * 0.18]);
    shell.add(leg);
  }

  const len = BOSS_ARM - BOSS_R;
  const midZ = (BOSS_ARM + BOSS_R) / 2;
  add(arm, roundedBox(1.15, 0.95, len, 0.06), brass, [0, 0.72, midZ]);
  add(arm, roundedBox(1.3, 0.24, len + 0.1, 0.03), dark, [0, 1.24, midZ]);
  for (let s = 1; s < 6; s++) {
    const rz = BOSS_R + (s / 6) * len;
    add(arm, new THREE.TorusGeometry(0.65, 0.08, 5, 10), dark, [0, 0.72, rz]);
  }
  const wheel = new THREE.Group();
  wheel.name = 'wheel';
  wheel.position.set(0, 0.92, BOSS_ARM);
  add(wheel, new THREE.CylinderGeometry(1.05, 1.05, 0.52, 12).rotateZ(Math.PI / 2), dark);
  add(wheel, new THREE.TorusGeometry(0.95, 0.12, 5, 12).rotateY(Math.PI / 2), brass);
  for (let t = 0; t < 8; t++) {
    const a = (t / 8) * Math.PI * 2;
    add(wheel, new THREE.ConeGeometry(0.18, 0.5, 5), brass, [0, Math.cos(a) * 1.2, Math.sin(a) * 1.2], [a, 0, 0]);
  }
  arm.add(wheel);

  compactGroup(root);
  return root;
}

// ============================================================================
// 4. PROPS KIT
// ============================================================================
function buildProps() {
  const root = new THREE.Group();
  root.name = 'PropsPack';

  const bark = mat('prop_bark', '#784c32', { rough: 0.85 });
  const leafA = mat('prop_leafA', '#49b865', { rough: 0.75 });
  const leafB = mat('prop_leafB', '#7de072', { rough: 0.75 });
  const pineA = mat('prop_pineA', '#2f8252', { rough: 0.78 });
  const pineB = mat('prop_pineB', '#48a868', { rough: 0.78 });
  const blossomA = mat('prop_blossomA', '#ff7fb3', { rough: 0.7 });
  const blossomB = mat('prop_blossomB', '#ffb2d1', { rough: 0.7 });
  const stone = mat('prop_stone', '#aeb8cd', { rough: 0.82 });
  const stoneDark = mat('prop_stoneDark', '#7c869f', { rough: 0.85 });
  const moss = mat('prop_moss', '#66c25b', { rough: 0.8 });
  const brass = mat('prop_brass', '#e2aa42', { rough: 0.32, metal: 0.7 });
  const iron = mat('prop_iron', '#3a4154', { rough: 0.48, metal: 0.5 });
  const wood = mat('prop_wood', '#c4844a', { rough: 0.72 });
  const woodDark = mat('prop_woodDark', '#8c5a32', { rough: 0.78 });
  const lanternGlow = mat('prop_lanternGlow', '#fff0b3', { emissive: '#ffbf48', emissiveIntensity: 1.5, rough: 0.2 });
  const crystalMat = mat('prop_crystal', '#ffe066', { emissive: '#ffaa22', emissiveIntensity: 1.1, rough: 0.18, metal: 0.35 });
  const padGlow = mat('prop_padGlow', '#ff5fa2', { emissive: '#ff3d8b', emissiveIntensity: 0.8, rough: 0.35 });
  const balloon = mat('prop_balloon', '#ff7c66', { rough: 0.55 });
  const balloonStripe = mat('prop_balloonStripe', '#ffe5a8', { rough: 0.55 });

  const oak = new THREE.Group();
  oak.name = 'TreeOak';
  const oakCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.08, 0.7, 0.04),
    new THREE.Vector3(-0.06, 1.4, -0.05),
    new THREE.Vector3(0.04, 2.0, 0),
  ]);
  add(oak, prep(new THREE.TubeGeometry(oakCurve, 6, 0.22, 6, false), 45), bark);
  add(oak, new THREE.CylinderGeometry(0.18, 0.36, 0.5, 6), bark, [0, 0.24, 0]);
  add(oak, new THREE.IcosahedronGeometry(0.95, 1), leafA, [0, 2.35, 0], [0, 0, 0], [1.1, 0.85, 1.1]);
  add(oak, new THREE.IcosahedronGeometry(0.7, 1), leafB, [0.48, 2.75, -0.25], [0, 0, 0], [1.05, 0.85, 1]);
  add(oak, new THREE.IcosahedronGeometry(0.62, 1), leafA, [-0.52, 2.15, 0.35]);
  root.add(oak);

  const blos = new THREE.Group();
  blos.name = 'TreeBlossom';
  const bCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.2, 0.8, 0.1),
    new THREE.Vector3(-0.15, 1.7, -0.08),
    new THREE.Vector3(0.35, 2.35, 0.1),
  ]);
  add(blos, prep(new THREE.TubeGeometry(bCurve, 6, 0.19, 6, false), 45), bark);
  add(blos, new THREE.IcosahedronGeometry(0.88, 1), blossomA, [0.28, 2.55, 0.08], [0, 0, 0], [1.25, 0.7, 1.15]);
  add(blos, new THREE.IcosahedronGeometry(0.65, 1), blossomB, [-0.35, 2.2, -0.18], [0, 0, 0], [1.1, 0.68, 1.05]);
  add(blos, new THREE.CylinderGeometry(0.015, 0.015, 0.45, 5), iron, [0.85, 2.05, 0.1]);
  add(blos, new THREE.CylinderGeometry(0.11, 0.08, 0.22, 6), lanternGlow, [0.85, 1.78, 0.1]);
  root.add(blos);

  const pine = new THREE.Group();
  pine.name = 'TreePine';
  add(pine, new THREE.CylinderGeometry(0.15, 0.28, 1.2, 6), bark, [0, 0.6, 0]);
  add(pine, prep(new THREE.ConeGeometry(1.15, 1.45, 7), 35), pineA, [0, 1.5, 0]);
  add(pine, prep(new THREE.ConeGeometry(0.92, 1.3, 7), 35), pineB, [0, 2.25, 0]);
  add(pine, prep(new THREE.ConeGeometry(0.64, 1.1, 7), 35), pineA, [0, 2.95, 0]);
  root.add(pine);

  const arch = new THREE.Group();
  arch.name = 'RuinedArch';
  for (const s of [-1, 1]) {
    add(arch, roundedBox(1.15, 0.45, 1.15, 0.05), stoneDark, [s * 2.2, 0.22, 0]);
    add(arch, new THREE.CylinderGeometry(0.38, 0.44, 3.1, 8), stone, [s * 2.2, 1.95, 0]);
    add(arch, roundedBox(1.05, 0.35, 1.05, 0.04), stoneDark, [s * 2.2, 3.65, 0]);
  }
  for (let i = 0; i < 7; i++) {
    const a = -Math.PI * 0.42 + (i / 6) * Math.PI * 0.84;
    add(arch, roundedBox(0.95, 0.68, 0.95, 0.04), i === 3 ? moss : stone, [Math.sin(a) * 2.2, 3.8 + Math.cos(a) * 2.15, 0], [0, 0, -a]);
  }
  root.add(arch);

  const pillar = new THREE.Group();
  pillar.name = 'StonePillar';
  add(pillar, roundedBox(1.05, 0.38, 1.05, 0.04), stoneDark, [0, 0.19, 0]);
  add(pillar, new THREE.CylinderGeometry(0.34, 0.4, 2.6, 8), stone, [0, 1.68, 0]);
  add(pillar, roundedBox(0.95, 0.32, 0.95, 0.04), stoneDark, [0, 3.14, 0]);
  add(pillar, roundedBox(0.6, 0.15, 0.6, 0.03), moss, [0.1, 3.36, -0.08]);
  root.add(pillar);

  const gear = new THREE.Group();
  gear.name = 'GearWheel';
  add(gear, new THREE.TorusGeometry(0.84, 0.13, 6, 18).rotateX(Math.PI / 2), brass);
  add(gear, new THREE.CylinderGeometry(0.28, 0.28, 0.32, 10), brass);
  add(gear, new THREE.CylinderGeometry(0.14, 0.14, 0.4, 8), iron);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    add(gear, new THREE.BoxGeometry(0.14, 0.18, 0.68), brass, [Math.sin(a) * 0.52, 0, Math.cos(a) * 0.52], [0, a, 0]);
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    add(gear, new THREE.BoxGeometry(0.16, 0.24, 0.2), brass, [Math.sin(a) * 1.0, 0, Math.cos(a) * 1.0], [0, a, 0]);
  }
  root.add(gear);

  const lamp = new THREE.Group();
  lamp.name = 'LanternPost';
  add(lamp, new THREE.CylinderGeometry(0.12, 0.2, 0.35, 6), iron, [0, 0.17, 0]);
  add(lamp, new THREE.CylinderGeometry(0.06, 0.09, 2.35, 6), iron, [0, 1.35, 0]);
  const armCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 2.35, 0),
    new THREE.Vector3(0.22, 2.7, 0),
    new THREE.Vector3(0.55, 2.6, 0),
  ]);
  add(lamp, prep(new THREE.TubeGeometry(armCurve, 6, 0.035, 5, false), 45), iron);
  add(lamp, new THREE.CylinderGeometry(0.18, 0.12, 0.28, 6), lanternGlow, [0.55, 2.32, 0], [0, 0, 0], [1, 1, 1], 'lanternGlass');
  add(lamp, new THREE.ConeGeometry(0.24, 0.16, 6), brass, [0.55, 2.52, 0]);
  root.add(lamp);

  const crys = new THREE.Group();
  crys.name = 'SkyCrystal';
  add(crys, new THREE.OctahedronGeometry(0.36, 0), crystalMat, [0, 0, 0], [0, 0, 0], [0.75, 1.45, 0.75]);
  add(crys, new THREE.OctahedronGeometry(0.22, 0), crystalMat, [0.22, -0.1, 0.08], [0.2, 0.5, -0.45], [0.7, 1.3, 0.7]);
  add(crys, new THREE.OctahedronGeometry(0.2, 0), crystalMat, [-0.2, -0.12, -0.1], [-0.25, 0.2, 0.42], [0.7, 1.25, 0.7]);
  add(crys, new THREE.TorusGeometry(0.45, 0.025, 5, 14).rotateX(Math.PI / 2), brass, [0, 0, 0], [0.3, 0, 0.2]);
  root.add(crys);

  const ship = new THREE.Group();
  ship.name = 'Airship';
  const envPts = [
    new THREE.Vector2(0.01, -3.2),
    new THREE.Vector2(1.1, -2.5),
    new THREE.Vector2(1.7, -1.0),
    new THREE.Vector2(1.75, 0.6),
    new THREE.Vector2(1.2, 2.2),
    new THREE.Vector2(0.01, 3.0),
  ];
  add(ship, prep(new THREE.LatheGeometry(envPts, 12).rotateX(Math.PI / 2), 40), balloon, [0, 2.8, 0]);
  add(ship, new THREE.TorusGeometry(1.73, 0.08, 5, 16), balloonStripe, [0, 2.8, 0.2]);
  add(ship, new THREE.TorusGeometry(1.52, 0.08, 5, 16), balloonStripe, [0, 2.8, -1.4]);
  add(ship, roundedBox(2.2, 0.08, 1.1, 0.02), balloonStripe, [0, 2.8, -2.5]);
  add(ship, roundedBox(0.08, 1.8, 1.1, 0.02), balloonStripe, [0, 3.2, -2.5]);
  add(ship, roundedBox(1.1, 0.7, 2.6, 0.08), wood, [0, 0.4, 0.1]);
  add(ship, roundedBox(1.2, 0.16, 2.7, 0.03), brass, [0, 0.72, 0.1]);
  for (const sx of [-0.5, 0.5]) for (const sz of [-0.8, 0.8]) {
    add(ship, new THREE.CylinderGeometry(0.025, 0.025, 1.5, 5), woodDark, [sx, 1.3, sz], [0, 0, -sx * 0.25]);
  }
  add(ship, new THREE.SphereGeometry(0.22, 6, 5), lanternGlow, [0, 0.55, 1.52]);
  add(ship, new THREE.BoxGeometry(1.2, 0.15, 0.12), brass, [0, 0.45, -1.3], [0, 0, 0.4], [1, 1, 1], 'propeller');
  root.add(ship);

  const spring = new THREE.Group();
  spring.name = 'SpringPad';
  add(spring, new THREE.CylinderGeometry(1.05, 1.2, 0.2, 14), iron, [0, 0.1, 0]);
  const helixPts = [];
  for (let i = 0; i <= 18; i++) {
    const t = i / 18;
    const a = t * Math.PI * 2 * 3.0;
    helixPts.push(new THREE.Vector3(Math.cos(a) * 0.55, 0.16 + t * 0.42, Math.sin(a) * 0.55));
  }
  add(spring, prep(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helixPts), 18, 0.075, 5, false), 45), brass);
  add(spring, new THREE.CylinderGeometry(0.95, 0.88, 0.22, 14), padGlow, [0, 0.62, 0], [0, 0, 0], [1, 1, 1], 'springCap');
  add(spring, new THREE.TorusGeometry(0.92, 0.06, 5, 16).rotateX(Math.PI / 2), brass, [0, 0.6, 0]);
  root.add(spring);

  const leverBase = new THREE.Group();
  leverBase.name = 'LeverBase';
  add(leverBase, roundedBox(1.05, 0.36, 0.72, 0.05), iron, [0, 0.18, 0]);
  add(leverBase, new THREE.CylinderGeometry(0.24, 0.24, 0.42, 10).rotateZ(Math.PI / 2), brass, [0, 0.38, 0]);
  root.add(leverBase);

  const leverArm = new THREE.Group();
  leverArm.name = 'LeverArm';
  add(leverArm, new THREE.CylinderGeometry(0.06, 0.07, 1.15, 8), brass, [0, 0.58, 0]);
  add(leverArm, new THREE.OctahedronGeometry(0.2, 0), padGlow, [0, 1.2, 0]);
  add(leverArm, new THREE.TorusGeometry(0.22, 0.03, 5, 12), brass, [0, 1.2, 0]);
  root.add(leverArm);

  const crate = new THREE.Group();
  crate.name = 'Crate';
  add(crate, roundedBox(1, 1, 1, 0.04), wood, [0, 0.5, 0]);
  add(crate, new THREE.BoxGeometry(1.04, 0.14, 1.04), woodDark, [0, 0.92, 0]);
  add(crate, new THREE.BoxGeometry(1.04, 0.14, 1.04), woodDark, [0, 0.08, 0]);
  root.add(crate);

  const barrel = new THREE.Group();
  barrel.name = 'Barrel';
  const barPts = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.36, 0.02),
    new THREE.Vector2(0.45, 0.45),
    new THREE.Vector2(0.36, 0.98),
    new THREE.Vector2(0.01, 1.0),
  ];
  add(barrel, prep(new THREE.LatheGeometry(barPts, 10), 35), wood);
  add(barrel, new THREE.TorusGeometry(0.41, 0.028, 5, 14).rotateX(Math.PI / 2), iron, [0, 0.22, 0]);
  add(barrel, new THREE.TorusGeometry(0.41, 0.028, 5, 14).rotateX(Math.PI / 2), iron, [0, 0.78, 0]);
  root.add(barrel);

  const clockMon = new THREE.Group();
  clockMon.name = 'ClockMonument';
  add(clockMon, new THREE.TorusGeometry(8.1, 0.55, 8, 28), brass);
  add(clockMon, new THREE.TorusGeometry(9.0, 0.25, 6, 28), iron);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    add(clockMon, new THREE.BoxGeometry(i % 3 === 0 ? 0.45 : 0.25, 1.1, 0.35), brass, [Math.sin(a) * 8.5, Math.cos(a) * 8.5, 0], [0, 0, -a]);
  }
  root.add(clockMon);

  compactGroup(root);
  return root;
}

async function exportGlb(obj, fileName) {
  const buf = await exporter.parseAsync(obj, { binary: true });
  const bytes = new Uint8Array(buf);
  const path = join(OUT_DIR, fileName);
  writeFileSync(path, bytes);
  console.log(`wrote ${path} (${(bytes.length / 1024).toFixed(1)} KB)`);
}

await exportGlb(buildRook(), 'rook.glb');
await exportGlb(buildWren(), 'wren.glb');
await exportGlb(buildRustback(), 'rustback.glb');
await exportGlb(buildProps(), 'props.glb');
