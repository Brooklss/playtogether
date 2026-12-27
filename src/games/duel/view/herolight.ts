/**
 * What a stage throws on the two fighters, worked out once a frame per fighter
 * and handed to their materials as light from six sides (rim.ts). The set's own
 * lamps are summed up along the fight line when the stage is built (the same
 * lamps its walls are lit by: `Bake`); on top come its second circuit (fires,
 * alarms), the effect lights of blows and beams, lightning, a Crown Art's wave,
 * and the main light coming back up from the floor. No shader loops over lamps.
 */
import * as THREE from 'three';
import type { Arena } from './arena';
import type { Rim } from './rim';
import { lightUp, type Bake } from './stagelight';
import { FX_LIGHTS } from './stagekit';

/** Points along the fight line, and how far out the first and last of them are. */
const N = 25, REACH = 9.5, UP = 1.15;
const DIRS = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, -1]] as const;
/** The place's own light is already in the environment picture; where there is none (Low) it is taken from here. */
const PLACE = 0.35, PLACE_LOW = 1.6;

export class HeroLight {
  /** Per point and side: r, g, b of the lamps and the strength of the second circuit. */
  private along = new Float32Array(N * 6 * 4);
  private drawn = new Float32Array(4);
  private floor = new THREE.Color();
  private wet: number;

  /** `rain`: it falls on them here (and not only lies on the ground). */
  constructor(private arena: Arena, private rims: readonly [Rim, Rim], rain: boolean) {
    const ground = arena.floor?.userData, bake = ground?.bake as Bake | undefined, look = arena.look;
    this.wet = ((ground?.wet as number | undefined) ?? 0) * (rain ? 1 : 0.15);
    this.floor.set(look.ground);
    if (bake) {
      const out = new Float32Array(8), b: Bake = { ...bake, occ: undefined, free: true, keyK: 0, amb: bake.amb * (arena.light.env ? PLACE : PLACE_LOW) };
      for (let i = 0; i < N; i++) for (let d = 0; d < 6; d++) {
        lightUp(b, -REACH + i * 2 * REACH / (N - 1), UP, 0.1, DIRS[d][0], DIRS[d][1], DIRS[d][2], out);
        this.along.set([out[0], out[1], out[2], out[3]], (i * 6 + d) * 4);
      }
    }
  }

  /**
   * `key`: the main light as it is now; `edge`: strength of the rim. `drawn`: the
   * depth picture is made again this frame (between two pictures the shadow is moved along with its owner).
   */
  update(x: Float32Array, y: Float32Array, key: THREE.DirectionalLight, back: THREE.DirectionalLight, edge: number, dim: number, drawn: boolean) {
    const u = this.arena.u, A = this.along, hot = Math.max(0, Math.min(1, (u.uHeat.value - 0.5) / 1.5)), h = hot * hot * (3 - 2 * hot), H = u.uHot.value, hk = u.uHotK.value, B = u.uLampB.value, F = u.uFlash.value, main = u.uMain.value, W = u.uCrown.value;
    const bounce = key.intensity * 0.05;
    for (let i = 0; i < 2; i++) {
      const r = this.rims[i], S = r.sides.value, X = x[i], Y = Math.max(0, y[i]) + UP, at = Math.max(0, Math.min(N - 1.001, (X + REACH) / (2 * REACH) * (N - 1))), i0 = at | 0, t = at - i0;
      const wave = Math.max(0, Math.min(1, (W.w - Math.abs(X - u.uCrownO.value.x)) / 2)) * 0.35;
      for (let d = 0; d < 6; d++) {
        const a = (i0 * 6 + d) * 4, b = a + 24, [nx, ny, nz] = DIRS[d];
        let q = A[a] + (A[b] - A[a]) * t, g = A[a + 1] + (A[b + 1] - A[a + 1]) * t, l = A[a + 2] + (A[b + 2] - A[a + 2]) * t;
        // The set's colours at the climax (`hotter` in stagekit.ts).
        if (h > 0) { const m = (q * 0.35 + g * 0.45 + l * 0.2) * hk; q += (q * H.r * (1 - hk) + H.r * m - q) * h; g += (g * H.g * (1 - hk) + H.g * m - g) * h; l += (l * H.b * (1 - hk) + H.b * m - l) * h; }
        const s = A[a + 3] + (A[b + 3] - A[a + 3]) * t, f = 0.4 + 0.6 * Math.max(0, ny) + 0.3 * Math.abs(nx);
        q = q * main + B.r * s + F.r * f + W.x * wave; g = g * main + B.g * s + F.g * f + W.y * wave; l = l * main + B.b * s + F.b * f + W.z * wave;
        // (what a bright hall pours down is held back: the main light has to model them)
        const L = q * 0.3 + g * 0.5 + l * 0.2, soft = 0.68 / (1 + 0.4 * L); q *= soft; g *= soft; l *= soft;
        // Beams and blows: the nearest three, on both of them.
        let fr = 0, fg = 0, fb = 0;
        for (let k = 0; k < FX_LIGHTS; k++) {
          const p = u.uFxPos.value[k], c = u.uFxCol.value[k]; if (p.y < -40) continue;
          const dx = p.x - X, dy = p.y - Y, dz = p.z, Q = dx * dx + dy * dy + dz * dz, v = (0.12 + 0.88 * Math.max(0, (nx * dx + ny * dy + nz * dz) / Math.sqrt(Q + 0.05))) * p.w * p.w / (Q + p.w * p.w * 0.35) * 0.55;
          fr += c.r * v; fg += c.g * v; fb += c.b * v;
        }
        const least = 1 / (1 + 0.9 * (fr * 0.3 + fg * 0.5 + fb * 0.2)); q += fr * least; g += fg * least; l += fb * least; // (bright, never white)
        // The pool of light they stand in comes back up.
        if (ny < 0) { q += key.color.r * this.floor.r * bounce; g += key.color.g * this.floor.g * bounce; l += key.color.b * this.floor.b * bounce; }
        S[d].set(q, g, l).multiplyScalar(0.35 + 0.65 * dim);
      }
      const D = r.dir.value; D.set(back.position.x - back.target.position.x, back.position.y - back.target.position.y, back.position.z - back.target.position.z, 0); D.multiplyScalar(1 / Math.max(1e-3, D.length())); D.w = 0.16;
      r.strength.value = edge * (0.45 + 0.55 * dim);
      const K = r.k.value, sh = u.uShad.value ? u.uShadK.value : null;
      K.set(this.wet, sh ? 0.9 : 0, sh ? sh.y * 0.55 : 0, 1);
      r.shad.value = u.uShad.value; r.shadM.value = u.uShadM.value;
      if (drawn) { this.drawn[i * 2] = X; this.drawn[i * 2 + 1] = y[i]; }
      const mx = this.drawn[i * 2] - X, my = this.drawn[i * 2 + 1] - y[i];
      r.moved.value.set(Math.abs(mx) < 1 ? mx : 0, Math.abs(my) < 1 ? my : 0, 0);
    }
  }
}
