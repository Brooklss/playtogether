/**
 * Turns the downloaded "Universal Base Characters" bodies (Quaternius, CC0,
 * see CREDITS.md) into compact game files: public/duel/heroes/{male,female}.glb
 *
 *  - body, eyes and eyebrows keep their skeleton and skin weights
 *  - the hair pieces that fit each head are hung on the head bone, hidden by name
 *  - textures are shrunk to web sizes; the second skin tone is saved next to the model
 *  - unused vertex data is dropped and the mesh is Meshopt-compressed
 *
 * The sources are in assets-src/duel/pack: only the files this script reads,
 * taken from the pack's free Standard download. Run:
 *   node scripts/build-duel-heroes.mjs
 */
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, mergeDocuments, prune, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { Matrix4 } from 'three';
import sharp from 'sharp';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const PACK = 'assets-src/duel/pack/Universal Base Characters[Standard]';
const BODIES = `${PACK}/Base Characters/Godot - UE`;
const HAIR = `${PACK}/Hairstyles/Origin at 0/glTF (Godot)`;
const TEX = `${PACK}/Base Characters/Textures`;
const OUT = 'public/duel/heroes';

const HEROES = {
  male: { file: 'Superhero_Male_FullBody.gltf', hair: ['Hair_Buzzed', 'Hair_SimpleParted', 'Hair_Beard'], light: 'T_Superhero_Male_Ligh.png', dark: 'T_Superhero_Male_Dark.png' },
  female: { file: 'Superhero_Female_FullBody.gltf', hair: ['Hair_Long', 'Hair_Buns', 'Hair_BuzzedFemale'], light: 'T_Superhero_Female_Light_BaseColor.png', dark: 'T_Superhero_Female_Dark_BaseColor.png' },
};

/** The pack's files name a few textures that are not shipped: read the file by hand and leave those out. */
async function read(path) {
  const json = JSON.parse(readFileSync(path, 'utf8'));
  const dir = dirname(path), resources = {};
  for (const b of json.buffers ?? []) resources[b.uri] = new Uint8Array(readFileSync(join(dir, b.uri)));
  const missing = new Set();
  (json.images ?? []).forEach((img, i) => {
    const alt = img.uri.replace('_png.png', '.png');
    const file = [img.uri, alt].map((u) => join(dir, u)).find((f) => existsSync(f));
    if (file) resources[img.uri] = new Uint8Array(readFileSync(file));
    else missing.add(i);
  });
  // Drop every use of a missing picture.
  const gone = new Set((json.textures ?? []).map((t, i) => (missing.has(t.source) ? i : -1)).filter((i) => i >= 0));
  for (const m of json.materials ?? []) {
    if (m.normalTexture && gone.has(m.normalTexture.index)) delete m.normalTexture;
    for (const k of ['baseColorTexture', 'metallicRoughnessTexture']) if (m.pbrMetallicRoughness?.[k] && gone.has(m.pbrMetallicRoughness[k].index)) delete m.pbrMetallicRoughness[k];
  }
  // A picture that is not shipped stands in as a copy of one that is (nothing uses it any more).
  const spare = json.images?.find((_, k) => !missing.has(k));
  for (const i of missing) Object.assign(json.images[i], { uri: spare?.uri, name: spare?.name ?? spare?.uri.replace(/\.[a-z]+$/, '') });
  return io.readJSON({ json, resources });
}

const KEEP = new Set(['POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0']);
const size = (f) => `${(statSync(f).size / 1024).toFixed(0)} KB`;

mkdirSync(OUT, { recursive: true });
for (const [name, h] of Object.entries(HEROES)) {
  const doc = await read(`${BODIES}/${h.file}`);
  const root = doc.getRoot();
  const scene = root.listScenes()[0];
  const head = root.listNodes().find((n) => n.getName() === 'Head');
  const headInv = new Matrix4().fromArray(head.getWorldMatrix()).invert();

  // Names the game looks for.
  for (const n of root.listNodes()) {
    if (!n.getMesh()) continue;
    const mat = n.getMesh().listPrimitives()[0].getMaterial().getName();
    n.setName(mat.includes('Eyes') ? 'Eyes' : mat.includes('Hair') ? 'Eyebrows' : 'Body');
    n.getMesh().setName(n.getName());
  }

  // Hair: static pieces modelled around the head, re-parented to the head bone.
  for (const hair of h.hair) {
    const src = await read(`${HAIR}/${hair}.gltf`);
    const node = src.getRoot().listNodes().find((n) => n.getMesh());
    const world = node.getWorldMatrix();
    mergeDocuments(doc, src);
    const merged = root.listNodes().find((n) => n.getName() === node.getName() && n.getMesh() && n !== head);
    for (const s of root.listScenes().slice(1)) s.dispose();
    merged.setMatrix(headInv.clone().multiply(new Matrix4().fromArray(world)).toArray());
    merged.setName(hair.replace('Female', ''));
    head.addChild(merged);
  }

  for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
    for (const s of p.listSemantics()) if (!KEEP.has(s)) p.setAttribute(s, null);
  }
  // One hair material and one of each picture, whatever the pieces brought along.
  for (const m of root.listMaterials()) {
    const n = m.getName();
    if (n.includes('Hair')) { m.setName('Hair'); m.setNormalTexture(null); m.setDoubleSided(true); }
    else if (n.includes('Eyes')) { m.setName('Eyes'); m.setNormalTexture(null); }
    else m.setName('Body');
    m.setDoubleSided(n.includes('Hair'));
  }
  // The body ships in the light skin tone; the dark one is a separate picture.
  const body = root.listMaterials().find((m) => m.getName() === 'Body');
  body.getBaseColorTexture().setImage(new Uint8Array(readFileSync(`${TEX}/${h.light}`))).setMimeType('image/png');

  // Everything in one buffer, as a .glb needs.
  const [buffer, ...spare] = root.listBuffers();
  for (const acc of root.listAccessors()) acc.setBuffer(buffer);
  for (const b of spare) b.dispose();

  await doc.transform(
    dedup(),
    weld(),
    prune(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 82, resize: [1024, 1024], slots: /baseColor|normal/ }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 75, resize: [512, 512], slots: /metallicRoughness/ }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  // Hair and eye pictures can be much smaller.
  for (const t of root.listTextures()) {
    const uses = doc.getGraph().listParents(t).map((p) => p.getName?.()).join(',');
    if (/Hair|Eyes/.test(uses)) t.setImage(new Uint8Array(await sharp(t.getImage()).resize(512, 512, { fit: 'inside' }).webp({ quality: 78 }).toBuffer())).setMimeType('image/webp');
  }
  const file = `${OUT}/${name}.glb`;
  await io.write(file, doc);
  await sharp(`${TEX}/${h.dark}`).resize(1024, 1024).webp({ quality: 82 }).toFile(`${OUT}/${name}_dark.webp`);
  const tris = root.listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + p.getIndices().getCount() / 3, 0), 0);
  console.log(`${basename(file)}: ${size(file)}, ${tris} triangles, ${root.listSkins()[0].listJoints().length} bones, meshes: ${root.listNodes().filter((n) => n.getMesh()).map((n) => n.getName()).join(', ')}; dark skin ${size(`${OUT}/${name}_dark.webp`)}`);
}
