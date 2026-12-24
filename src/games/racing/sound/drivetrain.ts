/**
 * Clutch, gearbox and flywheel: turns how fast a car goes and how hard the
 * driver pushes into engine speed and gear. Used by the engine sound, the rev
 * counter and the gear on the speedometer, so they always agree.
 */
import { engineOf, type EngineSpec } from '../config/engines';

export interface DriveInput {
  /** Forward speed in m/s (negative in reverse). */
  speed: number;
  /** Accelerator 0..1. */
  load: number;
  grounded: boolean;
  /** Driven wheels spinning or sliding, 0..1. */
  slip: number;
}

export class Drivetrain {
  spec: EngineSpec;
  rpm: number;
  gear = 1;
  /** 1 while the ignition is interrupted for a gear change. */
  cut = 0;
  /** What the engine really gets: the accelerator, minus gear changes, plus blips. */
  load = 0;
  private busy = 0;
  private blip = 0;
  /** Seconds until another gear change is allowed. */
  private wait = 0;
  private slip = 0;

  constructor(car: number) {
    this.spec = engineOf(car);
    this.rpm = this.spec.idle;
  }

  /** Put another engine in. */
  swap(car: number) {
    const spec = engineOf(car);
    if (spec === this.spec) return;
    this.spec = spec;
    this.rpm = spec.idle;
    this.gear = 1;
    this.busy = this.blip = this.wait = 0;
  }

  /** Advance by `dt` seconds. Returns 1 when changing up, -1 when changing down. */
  step(o: DriveInput, dt: number): -1 | 0 | 1 {
    const s = this.spec, G = s.gears, v = Math.abs(o.speed);
    let changed: -1 | 0 | 1 = 0;
    this.wait -= dt;
    // Far off (first seen at full speed, or the page was asleep): straight to the right gear.
    if (v > (G[this.gear] ?? 1e9) || (this.gear > 2 && v < G[this.gear - 3] * 0.6)) {
      this.gear = 1;
      while (this.gear < G.length && v > G[this.gear - 1]) this.gear++;
      this.wait = 0.3;
    }
    if (this.wait <= 0) {
      const up = G[this.gear - 1], down = this.gear > 1 ? G[this.gear - 2] : 0;
      // Part throttle: change earlier. Flat out, or slowing down: hold the gear.
      if (this.gear < G.length && v > up * (o.load > 0.15 ? 0.88 + 0.12 * o.load : 1)) { this.gear++; changed = 1; this.busy = s.shiftTime; this.wait = s.shiftTime + 0.22; }
      else if (this.gear > 1 && v < down * (o.load > 0.6 ? 0.74 : 0.66)) { this.gear--; changed = -1; this.blip = 0.13; this.wait = 0.2; }
    }
    this.busy = Math.max(0, this.busy - dt);
    this.blip = Math.max(0, this.blip - dt);
    this.cut = this.busy > 0 ? 1 : 0;
    this.load = this.busy > 0 ? o.load * 0.1 : this.blip > 0 ? Math.max(o.load, 0.55) : o.load;

    // Engine speed if the clutch is fully closed.
    let want = (v / G[this.gear - 1]) * s.shift;
    this.slip += (o.slip - this.slip) * Math.min(1, dt * 9);
    if (o.grounded) {
      // Pulling away the clutch slips, spinning wheels turn faster than the road.
      if (this.gear === 1) want = Math.max(want, s.idle + o.load * (s.shift * 0.5 - s.idle) * Math.max(0, 1 - v / (G[0] * 0.75)));
      want *= 1 + this.slip * o.load * 0.2;
      if (v < 1.2) want = s.idle + o.load * (s.shift * 0.72 - s.idle);
    } else want = Math.max(want, want + o.load * s.shift * 0.22);
    want = Math.min(Math.max(want, s.idle), o.grounded ? s.redline * 1.0 : s.redline * 1.02);

    // Joined to the wheels it follows at once; free, only as fast as its flywheel lets it.
    const free = !o.grounded || v < 1.2 || this.busy > 0;
    const rate = !free ? 18 : want > this.rpm ? 5.5 * s.free : 3.2 * s.free;
    this.rpm += (want - this.rpm) * (1 - Math.exp(-dt * (this.busy > 0 ? Math.max(rate, 2.2 / s.shiftTime) : rate)));
    return changed;
  }
}
