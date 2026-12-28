/**
 * Work that was done before the page was ever opened: costumes cut to fit, the
 * animation clips worked out for both bodies, and the light on the stages.
 * scripts/build-duel-ahead.mjs writes the files (public/duel/ahead), this reads
 * them. Every one of them can be missing or out of date: then `null` comes back
 * and the page does the work itself, slowly.
 *
 * A file is a list of byte blocks (each packed by Meshopt where that helps) and
 * a little JSON that says what they are, the whole of it gzipped.
 */
import * as THREE from 'three';
import { AHEAD } from './aheadlist';
import type { Clip, ClipSet } from './clips';
import type { Cut } from './costume';
import type { BodyKind } from './bodies';
import type { Grade, Place } from './realkit';
import type { Piece } from './stagelight';
import { POSE_N } from './rig';

/** `how`: v = Meshopt vertices, i = Meshopt triangles, r = as they are. */
export interface Block { how: 'v' | 'i' | 'r'; n: number; size: number; bytes: number }
export interface Packed { head: Record<string, unknown>; blocks: Uint8Array<ArrayBuffer>[] }

interface Decoder { ready: Promise<void>; decodeVertexBuffer(to: Uint8Array, n: number, size: number, from: Uint8Array): void; decodeIndexBuffer(to: Uint8Array, n: number, size: number, from: Uint8Array): void }

async function read(file: string): Promise<Packed> {
  const [r, { MeshoptDecoder }] = await Promise.all([
    fetch(`${import.meta.env.BASE_URL ?? './'}duel/ahead/${file}`),
    import('three/examples/jsm/libs/meshopt_decoder.module.js'),
  ]);
  if (!r.ok || !r.body) throw new Error(`${file}: ${r.status}`);
  const all = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const decoder = MeshoptDecoder as unknown as Decoder;
  await decoder.ready;
  return unpack(all, decoder);
}

/** [length of the JSON, padded to 4][JSON][block][block]… */
export function unpack(all: ArrayBuffer, decoder: Decoder): Packed {
  const len = new DataView(all).getUint32(0, true), { head, blocks } = JSON.parse(new TextDecoder().decode(new Uint8Array(all, 4, len))) as { head: Record<string, unknown>; blocks: Block[] };
  let at = 4 + len;
  return {
    head,
    blocks: blocks.map((b) => {
      const from = new Uint8Array(all, at, b.bytes); at += b.bytes;
      const to = new Uint8Array(b.n * b.size);
      if (b.how === 'v') decoder.decodeVertexBuffer(to, b.n, b.size, from);
      else if (b.how === 'i') decoder.decodeIndexBuffer(to, b.n, b.size, from);
      else to.set(from);
      return to;
    }),
  };
}

const jobs = new Map<string, Promise<unknown>>();
/** Read a file once. A failure is told once and gives null. */
function once<T>(file: string | null | undefined, make: (p: Packed) => T): Promise<T | null> {
  if (!file || typeof fetch === 'undefined' || typeof DecompressionStream === 'undefined') return Promise.resolve(null);
  let job = jobs.get(file) as Promise<T | null> | undefined;
  if (!job) {
    job = read(file).then(make).catch((e) => { console.warn(`[duel] "${file}" could not be used; its work is done here`, e); jobs.delete(file); return null; });
    jobs.set(file, job);
  }
  return job;
}

// ---------------------------------------------------------------- costumes

/** Bytes of a costume's vertex: place 3×16, normal 3×16, bones 4×8, weights 4×16 (they add up to `WHOLE`), shade, length along and distance to the edge 3×16 (`FINE` to one), material 8 (+8 spare). */
export const WEAR_SIZE = 32, WHOLE = 1023, FINE = 8192;
export interface WearHead { box: number[]; mats: [number, number, number, number, number][]; cover: Cut['cover'] }

const cuts = new Map<string, Cut>();
/** The costume of a hero, if it came out of a file. */
export const readyCut = (id: string): Cut | null => cuts.get(id) ?? null;
export async function loadWear(ids: readonly string[]): Promise<void> {
  await Promise.all(ids.map(async (id) => { const c = await once(AHEAD.wear[id], openWear); if (c) cuts.set(id, c); }));
}

export function openWear({ head, blocks: [V, I] }: Packed): Cut {
  const { box, mats, cover } = head as unknown as WearHead, n = V.length / WEAR_SIZE, d = new DataView(V.buffer);
  const pos = new Float32Array(n * 3), nor = new Int16Array(n * 3), mat = new Float32Array(n * 4), fx = new Float32Array(n * 4), si = new Uint8Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0, o = 0; i < n; i++, o += WEAR_SIZE) {
    for (let c = 0; c < 3; c++) { pos[i * 3 + c] = box[c] + d.getUint16(o + c * 2, true) * box[3 + c]; nor[i * 3 + c] = d.getInt16(o + 6 + c * 2, true); }
    for (let c = 0; c < 4; c++) { si[i * 4 + c] = V[o + 12 + c]; sw[i * 4 + c] = d.getUint16(o + 16 + c * 2, true) / WHOLE; }
    const m = mats[V[o + 30]];
    mat[i * 4] = m[0]; mat[i * 4 + 1] = m[1]; mat[i * 4 + 2] = m[2]; mat[i * 4 + 3] = m[3];
    fx[i * 4] = m[4]; for (let c = 0; c < 3; c++) fx[i * 4 + 1 + c] = d.getUint16(o + 24 + c * 2, true) / FINE;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3, true));
  g.setAttribute('aMat', new THREE.BufferAttribute(mat, 4));
  g.setAttribute('aFx', new THREE.BufferAttribute(fx, 4));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  const idx = new Uint32Array(I.buffer);
  g.setIndex(new THREE.BufferAttribute(n > 65535 ? idx : new Uint16Array(idx), 1));
  return { geometry: g, cover };
}

// ---------------------------------------------------------------- clips

export interface PosesHead { bodies: { kind: BodyKind; key: string; lo: number[]; step: number[] }[]; clips: { name: string; frames: number; loop: boolean }[] }
/** Every clip as poses for both bodies, by the key of the body's measurements (see clips.ts). */
export const loadPoses = (): Promise<Map<string, ClipSet> | null> => once(AHEAD.poses, openPoses);
export function openPoses({ head, blocks }: Packed): Map<string, ClipSet> {
  const { bodies, clips } = head as unknown as PosesHead, out = new Map<string, ClipSet>();
  bodies.forEach((b, k) => {
    const raw = new Uint16Array(blocks[k].buffer), set = new Map<string, Clip>();
    let at = 0;
    for (const c of clips) {
      const data = new Float32Array(c.frames * POSE_N);
      for (let i = 0; i < data.length; i++, at++) { const f = i % POSE_N; data[i] = b.lo[f] + raw[at] * b.step[f]; }
      set.set(c.name, { ...c, data });
    }
    out.set(b.key, set);
  });
  return out;
}

// ---------------------------------------------------------------- stage light

/** Bytes of a lit vertex: rgb and second circuit 4×16 (half floats), direction and openness 4×8, haze 3×8 (+8 spare). */
export const LIGHT_SIZE = 16;
export interface LightHead { pieces: { sig: number[]; floor: boolean }[]; place: Place; grade: Grade }
/** The light on a stage: its set's, and which captured light it has. */
export interface StageLight { pieces: Piece[]; place: Place; grade: Grade }
export const loadLight = (stage: number, quality: string): Promise<StageLight | null> => once(AHEAD.light[`${stage}/${quality === 'low' ? 'low' : 'full'}`], openLight);
export function openLight({ head, blocks }: Packed): StageLight {
  const half = THREE.DataUtils.fromHalfFloat;
  const { pieces, place, grade } = head as unknown as LightHead;
  return { place, grade, pieces: pieces.map(({ sig, floor }, k) => {
    const V = blocks[k], H = new Uint16Array(V.buffer);
    if (floor) return { sig, floor: H };
    const n = V.length / LIGHT_SIZE, lit = new Float32Array(n * 4), dom = new Int8Array(n * 4), air = new Uint8Array(n * 3), S = new Int8Array(V.buffer);
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < 4; c++) { lit[i * 4 + c] = half(H[i * 8 + c]); dom[i * 4 + c] = S[i * 16 + 8 + c]; }
      for (let c = 0; c < 3; c++) air[i * 3 + c] = V[i * 16 + 12 + c];
    }
    return { sig, set: { lit, dom, air } };
  }) };
}
