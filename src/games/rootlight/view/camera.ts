/**
 * The camera. With one hero of our own it stays close to them, looks where they
 * go or aim, and keeps still while they hop up and down; whoever stands and
 * thinks for a moment gets to see more of the room. Two heroes on one screen
 * are both kept in the picture. And it shakes.
 */
import * as THREE from 'three';
import type { Box } from '../sim/level';
export interface Seen { x: number; y: number; vx: number; vy: number; face: number; ground: boolean; swim: boolean; climb: boolean; zip: boolean; hook: unknown; draw: number; aim: number }

export class Cam {
  readonly cam = new THREE.PerspectiveCamera(28, 16 / 9, 1, 200);
  x = 0; y = 0; h = 15;
  private vx = 0; private vy = 0; private vh = 0; private ahead = 0; private lookY = 0; private floor = 0; private still = 0; private wide = 0; private shakeT = 0; private shakeP = 0; private t = 0;
  /** Thumbs cover the lower part of the screen: keep the heroes above them. */
  thumbs = false;
  /** Pull towards a place for a moment (story). */
  focus: { x: number; y: number; h: number; k: number } | null = null;

  shake(p: number, t = 0.3) { if (p >= this.shakeP * (this.shakeT > 0 ? 1 : 0)) { this.shakeP = p; this.shakeT = t; } }

  /** `me` = heroes that must be seen, `all` = heroes it would be nice to see. */
  update(dt: number, me: Seen[], all: { x: number; y: number }[], room: Box, cut = false) {
    const asp = this.cam.aspect, narrow = asp < 1.2, one = me.length === 1, min = narrow ? 15.5 : 12.2, h0 = me[0];
    // Standing around for a while: show more.
    if (cut) this.still = this.wide = 0;
    this.still = one && Math.abs(h0.vx) + Math.abs(h0.vy) < 0.5 && h0.draw < 0 ? this.still + dt : 0;
    this.wide += ((this.still > 2.2 ? 1 : 0) - this.wide) * (1 - Math.exp(-dt * (this.still ? 1.3 : 2.6)));
    const far = narrow ? 30 : 23.5, max = one ? (narrow ? 20 : 16) + (far - (narrow ? 20 : 16)) * this.wide : far;
    // The floor we came from counts, not every hop.
    if (cut || h0.ground || h0.swim || h0.climb || h0.zip || h0.hook || h0.y < this.floor) this.floor = h0.y; else if (h0.y > this.floor + 2.4) this.floor = h0.y - 2.4;
    if (one) {
      const aims = h0.draw >= 0, most = this.h * asp * 0.17, ax = Math.max(-most, Math.min(most, aims ? Math.cos(h0.aim) * h0.face * 2.6 : h0.face * 0.9 + h0.vx * 0.2)), ay = aims ? Math.sin(h0.aim) * 1.8 : h0.vy < -12 ? -1.8 : 0;
      this.ahead += (ax - this.ahead) * (1 - Math.exp(-dt * 2.4)); this.lookY += (ay - this.lookY) * (1 - Math.exp(-dt * 3));
    } else this.ahead = this.lookY = 0;
    const spot = (p: { x: number; y: number }) => (one && p === h0 ? { x: p.x + this.ahead, y: p.y + (this.floor - p.y) * 0.85 + this.lookY } : p);
    const box = (q: { x: number; y: number }[]) => { const l = q.map(spot); const x0 = Math.min(...l.map((p) => p.x)), x1 = Math.max(...l.map((p) => p.x)), y0 = Math.min(...l.map((p) => p.y)), y1 = Math.max(...l.map((p) => p.y)); return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 + 1, h: Math.max(y1 - y0 + 8.5, (x1 - x0 + 11) / asp) }; };
    let g = box(all);
    if (g.h > max) {
      // Too far apart: stay with my own hero, but lean towards the other one.
      const m = box(me), over = Math.min(1, (g.h - max) / 5);
      g = { x: g.x + (m.x - g.x) * over, y: g.y + (m.y - g.y) * over, h: me.length > 1 ? g.h : max };
    }
    if (this.thumbs) g.y -= narrow ? 2 : 1.2;
    g.h = Math.max(min, me.length > 1 ? Math.min(30, g.h) : Math.min(max, g.h));
    if (this.focus) {
      const f = this.focus, k = f.k;
      g = { x: g.x + (f.x - g.x) * k, y: g.y + (f.y - g.y) * k, h: g.h + (f.h - g.h) * k };
      // Whoever plays here must stay in the picture, whatever there is to see.
      const x0 = Math.min(...me.map((p) => p.x)) - 2, x1 = Math.max(...me.map((p) => p.x)) + 2;
      g.h = Math.max(g.h, Math.min(26, (x1 - x0) / asp)); const half = (g.h * asp) / 2;
      g.x = Math.max(x1 - half, Math.min(x0 + half, g.x));
    }
    // Stay inside the room (a little rock around it may show).
    const w = g.h * asp, m = 1.6, fit = (c: number, half: number, a: number, b: number) => (b - a <= half * 2 ? (a + b) / 2 : Math.max(a + half, Math.min(b - half, c)));
    g.x = fit(g.x, w / 2, room.x - m, room.x + room.w + m); g.y = fit(g.y, g.h / 2, room.y - (this.thumbs ? 4 : m), room.y + room.h + m);
    if (cut) { this.x = g.x; this.y = g.y; this.h = g.h; this.vx = this.vy = this.vh = 0; } else {
      [this.x, this.vx] = damp(this.x, g.x, this.vx, 0.2, dt); [this.y, this.vy] = damp(this.y, g.y, this.vy, 0.22, dt); [this.h, this.vh] = damp(this.h, g.h, this.vh, 0.7, dt);
      if (one && !this.focus) {
        // However fast it goes: nobody leaves the middle of the picture.
        const hw = this.h * asp * 0.5, hh = this.h * 0.5, near = (c: number, v: number, half: number) => Math.max(v - half, Math.min(v + half, c));
        this.x = fit(near(this.x, h0.x, hw * 0.5), hw, room.x - m, room.x + room.w + m); this.y = fit(near(this.y, h0.y + 0.8, hh * 0.66), hh, room.y - (this.thumbs ? 4 : m), room.y + room.h + m);
      }
    }
    this.t += dt; this.shakeT = Math.max(0, this.shakeT - dt);
    const s = this.shakeT > 0 ? this.shakeP * Math.min(1, this.shakeT * 5) : 0; if (!this.shakeT) this.shakeP = 0;
    const d = this.h / 2 / Math.tan((this.cam.fov * Math.PI) / 360);
    this.cam.position.set(this.x + Math.sin(this.t * 71) * s, this.y + Math.sin(this.t * 83 + 1) * s, d);
    this.cam.rotation.set(0, 0, Math.sin(this.t * 61) * s * 0.012);
    this.cam.updateMatrixWorld();
  }
  /** Where a place in the world is on screen, 0..1 from the top left. */
  screen(x: number, y: number) { const w = this.h * this.cam.aspect; return { x: 0.5 + (x - this.x) / w, y: 0.5 - (y - this.y) / this.h }; }
}

/** Smooth follow without overshoot. */
function damp(v: number, goal: number, vel: number, time: number, dt: number): [number, number] {
  const o = 2 / time, x = o * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x), c = v - goal, t = (vel + o * c) * dt;
  return [goal + (c + t) * e, (vel - o * t) * e];
}
