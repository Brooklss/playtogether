/**
 * Turns the downloaded "Universal Animation Library" 1 and 2 (Quaternius, CC0,
 * see CREDITS.md) into one compact file of fight animation for Crownbreakers:
 *   public/duel/clips/clips.bin   16-bit frames, 30 a second
 *   public/duel/clips/clips.json  bone names, rest pose and where each clip starts
 *
 * The libraries are animated on the same skeleton as the hero bodies
 * (build-duel-heroes.mjs), so a clip's bones map to a hero's by name.
 * Finger bones are left out: the game shapes hands itself (view/hands.ts).
 *
 * Each frame is: pelvis position (3 numbers, 1/8192 m, relative to the root bone),
 * then one quaternion (x, y, z, w, 1/32767) per bone in `bones` order, each
 * the bone's rotation relative to its parent. `offsets` are the bones' places
 * in their parents (they never change; the pelvis' is `pelvisRest`).
 *
 * The sources are in assets-src/duel/pack, from the packs' free Standard
 * downloads (the versions without root motion). Run:
 *   node scripts/build-duel-clips.mjs
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const FPS = 30;
const OUT = 'public/duel/clips';

/** Which clips the game uses, by library. A name ending in _Loop repeats. */
const SOURCES = [
  {
    file: 'assets-src/duel/pack/Universal Animation Library[Standard]/UAL1_Standard.glb',
    clips: ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Crouch_Idle_Loop', 'Crouch_Fwd_Loop', 'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Roll',
      'Hit_Chest', 'Hit_Head', 'Death01', 'Punch_Jab', 'Punch_Cross', 'Sword_Attack', 'Sword_Idle',
      'Spell_Simple_Enter', 'Spell_Simple_Idle_Loop', 'Spell_Simple_Shoot', 'Spell_Simple_Exit', 'PickUp_Table', 'Push_Loop', 'Dance_Loop', 'Interact'],
  },
  {
    file: 'assets-src/duel/pack/Universal Animation Library 2[Standard]/UAL2_Standard.glb',
    clips: ['Hit_Knockback', 'Melee_Hook', 'Melee_Hook_Rec', 'NinjaJump_Start', 'NinjaJump_Idle_Loop', 'NinjaJump_Land', 'OverhandThrow',
      'Shield_Dash', 'Shield_OneShot', 'Idle_Shield_Break', 'Idle_Shield_Loop', 'Slide_Start', 'Slide_Loop', 'Slide_Exit',
      'Sword_Block', 'Sword_Dash', 'Sword_Heavy_Combo', 'Sword_Regular_A', 'Sword_Regular_A_Rec', 'Sword_Regular_B', 'Sword_Regular_B_Rec', 'Sword_Regular_C', 'Sword_Regular_Combo',
      'LayToIdle', 'Idle_FoldArms_Loop', 'Idle_No_Loop', 'Yes', 'Walk_Carry_Loop', 'Zombie_Scratch'],
  },
];

const isFinger = (n) => /^(index|middle|ring|pinky|thumb)_|_leaf_/.test(n);

function slerp(a, b, t) {
  let [ax, ay, az, aw] = a; let [bx, by, bz, bw] = b;
  let dot = ax * bx + ay * by + az * bz + aw * bw;
  if (dot < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; dot = -dot; }
  let s0 = 1 - t, s1 = t;
  if (dot < 0.9995) { const th = Math.acos(dot), sn = Math.sin(th); s0 = Math.sin((1 - t) * th) / sn; s1 = Math.sin(t * th) / sn; }
  const q = [ax * s0 + bx * s1, ay * s0 + by * s1, az * s0 + bz * s1, aw * s0 + bw * s1];
  const l = Math.hypot(...q) || 1;
  return q.map((v) => v / l);
}
/** A track's value at a time, between its two nearest keys. */
function sample(times, values, size, t, quat) {
  const n = times.length;
  if (t <= times[0]) return Array.from(values.subarray(0, size));
  if (t >= times[n - 1]) return Array.from(values.subarray((n - 1) * size, n * size));
  let i = 0;
  while (i < n - 2 && times[i + 1] <= t) i++;
  const k = (t - times[i]) / (times[i + 1] - times[i]);
  const a = Array.from(values.subarray(i * size, i * size + size)), b = Array.from(values.subarray((i + 1) * size, (i + 1) * size + size));
  return quat ? slerp(a, b, k) : a.map((v, j) => v + (b[j] - v) * k);
}

let bones = null, rest = null, offsets = null, parents = null, pelvisRest = null, rootRest = null;
const clips = [];
const frames = [];
let cursor = 0;

for (const src of SOURCES) {
  const doc = await io.read(src.file);
  const root = doc.getRoot();
  const skin = root.listSkins()[0];
  const joints = skin.listJoints();
  const names = joints.map((j) => j.getName()).filter((n) => !isFinger(n) && n !== 'root');
  if (!bones) {
    bones = names;
    const byName = new Map(joints.map((j) => [j.getName(), j]));
    rest = bones.map((n) => byName.get(n).getRotation().map((v) => +v.toFixed(6)));
    offsets = bones.map((n) => byName.get(n).getTranslation().map((v) => +v.toFixed(5)));
    parents = bones.map((n) => { const p = byName.get(n).getParentNode(); return p ? bones.indexOf(p.getName()) : -1; });
    pelvisRest = byName.get('pelvis').getTranslation().map((v) => +v.toFixed(5));
    rootRest = byName.get('root').getRotation().map((v) => +v.toFixed(6));
  } else if (names.join() !== bones.join()) throw new Error(`${src.file}: a different skeleton`);
  const anims = new Map(root.listAnimations().map((a) => [a.getName(), a]));
  for (const name of src.clips) {
    const anim = anims.get(name);
    if (!anim) throw new Error(`${src.file}: no clip called ${name}`);
    const rot = new Map(); let pelvisT = null, end = 0;
    for (const ch of anim.listChannels()) {
      const node = ch.getTargetNode()?.getName(), path = ch.getTargetPath(), s = ch.getSampler();
      const times = s.getInput().getArray(), values = s.getOutput().getArray();
      end = Math.max(end, times[times.length - 1]);
      if (path === 'rotation' && bones.includes(node)) rot.set(node, [times, values]);
      if (path === 'translation' && node === 'pelvis') pelvisT = [times, values];
    }
    const loop = name.endsWith('_Loop');
    // A looping clip's last key equals its first: leave it out, so the loop does not stutter.
    const count = Math.max(2, Math.round(end * FPS) + (loop ? 0 : 1));
    for (let f = 0; f < count; f++) {
      const t = f / FPS;
      const p = pelvisT ? sample(pelvisT[0], pelvisT[1], 3, t, false) : pelvisRest;
      for (const v of p) frames.push(Math.max(-32767, Math.min(32767, Math.round(v * 8192))));
      for (let b = 0; b < bones.length; b++) {
        const tr = rot.get(bones[b]);
        const q = tr ? sample(tr[0], tr[1], 4, t, true) : rest[b];
        for (const v of q) frames.push(Math.round(Math.max(-1, Math.min(1, v)) * 32767));
      }
    }
    clips.push({ name, start: cursor, frames: count, loop });
    cursor += count;
  }
}

mkdirSync(OUT, { recursive: true });
const bin = new Int16Array(frames);
writeFileSync(`${OUT}/clips.bin`, Buffer.from(bin.buffer));
writeFileSync(`${OUT}/clips.json`, JSON.stringify({ fps: FPS, stride: 3 + bones.length * 4, bones, parents, rest, offsets, pelvisRest, rootRest, clips }));
const kb = (f) => (statSync(f).size / 1024).toFixed(0) + ' KB';
console.log(`${clips.length} clips, ${cursor} frames, ${bones.length} bones: clips.bin ${kb(`${OUT}/clips.bin`)}, clips.json ${kb(`${OUT}/clips.json`)}`);
