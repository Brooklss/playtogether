/**
 * Does Crownbreakers' slow work ahead of time and writes the results to
 * public/duel/ahead, for src/games/duel/view/ahead.ts:
 *
 *   wear    every hero's costume, cut to fit their body (all heroes that are in
 *           config/fighters.ts, so a new one needs nothing here)
 *   poses   the animation clips as poses for both bodies
 *   light   the light on every stage, per quality
 *
 * It runs the game's own code, so the results are the same. The files name what
 * is in them, and index.json what they were made from: the page (see
 * scripts/duelAhead.ts) leaves out whatever is out of date.
 *
 *   node scripts/build-duel-ahead.mjs           only what is out of date (a minute if everything is)
 *   node scripts/build-duel-ahead.mjs --force   everything
 *
 * `npm run dev` and `npm run build` run it first.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';

const OUT = 'public/duel/ahead', t0 = performance.now(), force = process.argv.includes('--force');
mkdirSync(OUT, { recursive: true });
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);

// The game's own code, bundled for Node.
const CACHE = resolve('node_modules/.cache/duel-ahead');
await build({ configFile: false, logLevel: 'error', build: { ssr: 'scripts/duelAheadKit.ts', outDir: CACHE, emptyOutDir: true, copyPublicDir: false, minify: false, target: 'node20' } });
const kit = await import(pathToFileURL(`${CACHE}/${readdirSync(CACHE).find((f) => /^duelAheadKit\.m?js$/.test(f))}`).href);
{
  const { readIndex, stamp, FIGHTERS, STAGE_LIST, ahead } = kit;
  const old = readIndex(), have = (f) => !!f && existsSync(`${OUT}/${f}`);
  const stamps = { wear: stamp('wear'), poses: stamp('poses'), light: stamp('light') }, built = stamp('stages');
  const index = { stamps, built, wear: old.wear ?? {}, poses: old.poses ?? null, light: old.light ?? {} };
  const kept = (p) => !force && old.stamps?.[p] === stamps[p];

  // ------------------------------------------------------------ writing

  const block = (how, bytes, n, size) => ({ how, n, size, data: how === 'v' ? MeshoptEncoder.encodeVertexBuffer(bytes, n, size) : how === 'i' ? MeshoptEncoder.encodeIndexBuffer(bytes, n, size) : bytes });
  const write = (name, head, blocks) => {
    let json = JSON.stringify({ head, blocks: blocks.map((b) => ({ how: b.how, n: b.n, size: b.size, bytes: b.data.length })) });
    json += ' '.repeat((4 - (Buffer.byteLength(json) % 4)) % 4);
    const len = Buffer.alloc(4); len.writeUInt32LE(Buffer.byteLength(json));
    const all = gzipSync(Buffer.concat([len, Buffer.from(json), ...blocks.map((b) => Buffer.from(b.data))]), { level: 9 });
    all[9] = 255; // (the system it was made on)
    const file = `${name}-${createHash('sha256').update(all).digest('hex').slice(0, 8)}.bin`;
    writeFileSync(`${OUT}/${file}`, all);
    console.log(`  ${file}: ${(all.length / 1024).toFixed(0)} KB`);
    return file;
  };

  // ------------------------------------------------------------ the bodies

  /** A hero body without its pictures, through the loader the game uses. */
  async function body(kind) {
    const { prepare, GLTFLoader } = kit;
    const src = readFileSync(`public/duel/heroes/${kind}.glb`), len = src.readUInt32LE(12), json = JSON.parse(src.subarray(20, 20 + len).toString());
    delete json.images; delete json.textures; delete json.samplers;
    for (const m of json.materials ?? []) for (const o of [m, m.pbrMetallicRoughness ?? {}]) for (const k of Object.keys(o)) if (/Texture$/.test(k)) delete o[k];
    json.extensionsUsed = json.extensionsUsed?.filter((e) => !/texture/.test(e)); json.extensionsRequired = json.extensionsRequired?.filter((e) => !/texture/.test(e));
    let text = JSON.stringify(json); text += ' '.repeat((4 - (Buffer.byteLength(text) % 4)) % 4);
    const rest = src.subarray(20 + len), all = Buffer.alloc(20 + Buffer.byteLength(text) + rest.length);
    src.copy(all, 0, 0, 20); all.writeUInt32LE(all.length, 8); all.writeUInt32LE(Buffer.byteLength(text), 12); all.write(text, 20); rest.copy(all, 20 + Buffer.byteLength(text));
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.parseAsync(all.buffer.slice(all.byteOffset, all.byteOffset + all.length), '');
    return prepare(kind, gltf, null);
  }
  const bodies = {};
  const bodyOf = async (kind) => (bodies[kind] ??= await body(kind));

  // ------------------------------------------------------------ costumes

  if (!kept('wear') || FIGHTERS.some((f) => !have(index.wear[f.variant ?? f.id]))) {
    console.log('costumes');
    index.wear = {};
    for (const f of FIGHTERS) {
      const b = await bodyOf(f.costume.body), { geometry: g, cover } = kit.cut(f.variant ?? f.id, b.scan, b.marks, b.head), at = (n) => g.getAttribute(n).array;
      const pos = at('position'), nor = at('normal'), mat = at('aMat'), fx = at('aFx'), si = at('skinIndex'), sw = at('skinWeight'), n0 = pos.length / 3;
      if (!n0) { console.log(`  ${f.id}: nothing to wear`); }
      const lo = [9, 9, 9], hi = [-9, -9, -9]; for (let i = 0; i < pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], pos[i]); hi[i % 3] = Math.max(hi[i % 3], pos[i]); }
      const step = lo.map((v, c) => (hi[c] - v) / 65535 || 1e-6), mats = [], seen = new Map();
      const { WEAR_SIZE: S, WHOLE, FINE } = ahead, V0 = Buffer.alloc(n0 * S);
      for (let i = 0; i < n0; i++) {
        const o = i * S, m = [mat[i * 4], mat[i * 4 + 1], mat[i * 4 + 2], mat[i * 4 + 3], fx[i * 4]].map((v) => +v.toPrecision(7)), key = m.join();
        if (!seen.has(key)) { seen.set(key, mats.length); mats.push(m); }
        for (let c = 0; c < 3; c++) { V0.writeUInt16LE(Math.round((pos[i * 3 + c] - lo[c]) / step[c]), o + c * 2); V0.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(nor[i * 3 + c] / 8) * 8)), o + 6 + c * 2); }
        const w = [0, 1, 2, 3].map((c) => Math.round(sw[i * 4 + c] * WHOLE)); w[w.indexOf(Math.max(...w))] += WHOLE - (w[0] + w[1] + w[2] + w[3]);
        for (let c = 0; c < 4; c++) { V0[o + 12 + c] = w[c] ? si[i * 4 + c] : 0; V0.writeUInt16LE(w[c], o + 16 + c * 2); }
        // (the distance to the edge matters only right beside it)
        for (let c = 0; c < 3; c++) V0.writeUInt16LE(Math.round(Math.max(0, Math.min(65535 / FINE, fx[i * 4 + 1 + c])) * FINE), o + 24 + c * 2);
        V0[o + 30] = seen.get(key);
      }
      if (mats.length > 255) throw new Error(`${f.id}: too many materials`);
      // Triangles and vertices in the order the graphics chip likes best; it packs best that way, too.
      const idx = new Uint32Array(g.index.array), [remap, n] = MeshoptEncoder.reorderMesh(idx, true, true);
      const V = Buffer.alloc(n * S); for (let i = 0; i < n0; i++) if (remap[i] !== 0xffffffff) V0.copy(V, remap[i] * S, i * S, (i + 1) * S);
      index.wear[f.variant ?? f.id] = write(f.variant ?? f.id, { box: [...lo, ...step], mats, cover }, [block('v', new Uint8Array(V), n, S), block('i', new Uint8Array(idx.buffer), idx.length, 4)]);
    }
  }

  // ------------------------------------------------------------ clips

  if (!kept('poses') || !have(index.poses)) {
    console.log('clips');
    const { useClips, clipsFor, bodyKey } = kit, raw = readFileSync('public/duel/clips/clips.bin');
    useClips(JSON.parse(readFileSync('public/duel/clips/clips.json', 'utf8')), new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)));
    const head = { bodies: [], clips: [] }, blocks = [];
    for (const kind of ['male', 'female']) {
      const { dims } = await bodyOf(kind), set = [...clipsFor(dims).values()], N = set[0].data.length / set[0].frames, frames = set.reduce((n, c) => n + c.frames, 0);
      const lo = Array(N).fill(1e9), hi = Array(N).fill(-1e9);
      for (const c of set) c.data.forEach((v, i) => { lo[i % N] = Math.min(lo[i % N], v); hi[i % N] = Math.max(hi[i % N], v); });
      const step = lo.map((v, k) => (hi[k] - v) / 65535 || 1), data = new Uint16Array(frames * N);
      let at = 0; for (const c of set) c.data.forEach((v, i) => { data[at++] = Math.round((v - lo[i % N]) / step[i % N]); });
      head.bodies.push({ kind, key: bodyKey(dims), lo, step });
      head.clips = set.map((c) => ({ name: c.name, frames: c.frames, loop: c.loop }));
      blocks.push(block('v', new Uint8Array(data.buffer), frames, N * 2));
    }
    index.poses = write('poses', head, blocks);
  }

  // ------------------------------------------------------------ stage light

  // Low, and all the others: they have the same sets.
  const TIERS = ['low', 'full'];
  if (!kept('light') || old.built !== built || STAGE_LIST.some((_, s) => TIERS.some((q) => !have(index.light[`${s}/${q}`])))) {
    console.log('stage light');
    // The stages paint signs and screens on canvases. Nothing of that matters to the light: let them paint on nothing.
    const pen = (w, h) => new Proxy({}, { get: (t, k) => k in t ? t[k] : k === 'measureText' ? (s) => ({ width: s.length * 10 }) : k === 'getImageData' ? (_x, _y, a, b) => ({ data: new Uint8ClampedArray(a * b * 4), width: a, height: b }) : k === 'createImageData' ? (a, b) => ({ data: new Uint8ClampedArray(a * b * 4), width: a, height: b }) : k === 'canvas' ? { width: w, height: h } : /^create/.test(String(k)) ? () => ({ addColorStop() {}, setTransform() {} }) : () => undefined, set: (t, k, v) => { t[k] = v; return true; } });
    const canvas = () => { const c = { width: 1, height: 1, style: {}, getContext: () => pen(c.width, c.height), addEventListener() {} }; return c; };
    globalThis.document ??= { createElement: canvas, createElementNS: canvas, fonts: { load: async () => [], check: () => true, ready: Promise.resolve() }, addEventListener() {}, baseURI: 'http://localhost/' };
    globalThis.window ??= globalThis; globalThis.innerWidth ??= 1600; globalThis.innerHeight ??= 900; globalThis.devicePixelRatio ??= 1;
    const { THREE, HDRLoader, loadStages, loadFirst, recordLight, buildArena } = kit;
    const openLight = (file) => { const b = gunzipSync(readFileSync(`${OUT}/${file}`)); return ahead.openLight(ahead.unpack(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), MeshoptDecoder)); };
    const hdr = async (url) => {
      const b = readFileSync(`public/${url}`), d = new HDRLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
      return new THREE.DataTexture(d.data, d.width, d.height, THREE.RGBAFormat, d.type);
    };
    await Promise.all([loadFirst({ hdr }), loadStages({ hdr })]);
    const cast = { marks: [FIGHTERS[0].costume.emblem, FIGHTERS[1].costume.emblem], colours: [new THREE.Color('#fff'), new THREE.Color('#fff')], names: [FIGHTERS[0].name, FIGHTERS[1].name] };
    const { toHalfFloat } = THREE.DataUtils;
    index.light = {};
    for (let s = 0; s < STAGE_LIST.length; s++) for (const tier of TIERS) {
      const core = { preset: { name: tier === 'low' ? 'low' : 'medium', envReflections: false, shadows: 'none' }, pixelHeight: 900, renderer: { capabilities: { getMaxAnisotropy: () => 1 } } };
      // What has not changed since the last time is taken from there.
      const was = kept('light') ? old.light?.[`${s}/${tier}`] : null, tape = [];
      kit.arenaLight.set(s, have(was) ? openLight(was).pieces : null);
      recordLight(tape);
      const arena = buildArena(core, s, cast), { place, grade } = arena.look; arena.dispose();
      recordLight(null);
      const blocks = tape.map((p) => {
        if (p.floor) return block('v', new Uint8Array(p.floor.buffer), p.floor.length / 4, 8);
        const { lit, dom, air } = p.set, n = lit.length / 4, V = Buffer.alloc(n * ahead.LIGHT_SIZE);
        for (let i = 0; i < n; i++) { for (let c = 0; c < 4; c++) { V.writeUInt16LE(toHalfFloat(Math.min(65000, lit[i * 4 + c])), i * 16 + c * 2); V.writeInt8(dom[i * 4 + c], i * 16 + 8 + c); } for (let c = 0; c < 3; c++) V[i * 16 + 12 + c] = air[i * 3 + c]; }
        return block('v', new Uint8Array(V), n, ahead.LIGHT_SIZE);
      });
      index.light[`${s}/${tier}`] = write(`light${s}-${tier}`, { place, grade, pieces: tape.map((p) => ({ sig: p.sig.map((v) => +v.toPrecision(9)), floor: !!p.floor })) }, blocks);
    }
  }

  // ------------------------------------------------------------ done

  writeFileSync(`${OUT}/index.json`, `${JSON.stringify(index, null, 1)}\n`);
  const used = new Set(['index.json', ...Object.values(index.wear), index.poses, ...Object.values(index.light)]);
  for (const f of readdirSync(OUT)) if (!used.has(f)) unlinkSync(`${OUT}/${f}`);
  console.log(`Crownbreakers' slow work is done ahead of time (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
}
