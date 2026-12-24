/** Air of a place: wind, rain or running water from filtered noise, plus small sounds now and then. */
import type { AudioManager } from '../../../platform/audio/audio';
import type { BiomeId } from './biomes';

interface Layer { type: BiquadFilterType; f: number; q: number; vol: number; sway: number }
const AIR: Record<BiomeId, { layers: Layer[]; now: string[]; every: number }> = {
  glasshouse: { layers: [{ type: 'bandpass', f: 420, q: 0.5, vol: 0.05, sway: 0.5 }, { type: 'highpass', f: 6500, q: 0.4, vol: 0.006, sway: 0.7 }], now: ['rlChirp', 'rlDrip', 'rlChirp', 'rlCreak'], every: 4 },
  waterworks: { layers: [{ type: 'lowpass', f: 320, q: 0.7, vol: 0.13, sway: 0.15 }, { type: 'bandpass', f: 1500, q: 0.6, vol: 0.02, sway: 0.4 }], now: ['rlDrip', 'rlDrip', 'rlDrip', 'rlCreak'], every: 1.9 },
  stormcrown: { layers: [{ type: 'bandpass', f: 520, q: 0.8, vol: 0.15, sway: 0.8 }, { type: 'highpass', f: 3800, q: 0.3, vol: 0.016, sway: 0.15 }], now: ['rlCreak'], every: 7 },
  hush: { layers: [{ type: 'lowpass', f: 110, q: 1.5, vol: 0.3, sway: 0.35 }], now: ['rlCreak'], every: 8 },
};

export class Ambience {
  private out: GainNode | null = null;
  private src: AudioBufferSourceNode | null = null;
  private gains: { g: GainNode; f: BiquadFilterNode; l: Layer }[] = [];
  private biome: BiomeId = 'glasshouse';
  private t = 0; private next = 3;
  constructor(private audio: AudioManager) {}

  set(b: BiomeId) { if (b !== this.biome || !this.out) { this.stop(); this.biome = b; } }
  private start() {
    const ctx = this.audio.ctx, noise = this.audio.noise;
    if (!ctx || !noise || ctx.state !== 'running') return;
    this.out = ctx.createGain(); this.out.gain.value = 0; this.out.gain.setTargetAtTime(1, ctx.currentTime, 1.2); this.out.connect(this.audio.sfxBus);
    this.src = ctx.createBufferSource(); this.src.buffer = noise; this.src.loop = true;
    for (const l of AIR[this.biome].layers) {
      const f = ctx.createBiquadFilter(), g = ctx.createGain();
      f.type = l.type; f.frequency.value = l.f; f.Q.value = l.q; g.gain.value = l.vol;
      this.src.connect(f).connect(g).connect(this.out); this.gains.push({ g, f, l });
    }
    this.src.start();
  }
  update(dt: number, strength: number) {
    if (!this.out) { this.start(); if (!this.out) return; }
    this.t += dt;
    const now = this.audio.ctx!.currentTime;
    this.gains.forEach(({ g, f, l }, i) => {
      const s = 0.5 + 0.5 * Math.sin(this.t * 0.31 + i * 2) * Math.sin(this.t * 0.13 + 1);
      g.gain.setTargetAtTime(l.vol * (1 - l.sway + l.sway * s * 1.6) * strength, now, 0.4); f.frequency.setTargetAtTime(l.f * (0.75 + 0.5 * s), now, 0.5);
    });
    if ((this.next -= dt) < 0) { const a = AIR[this.biome]; this.next = a.every * (0.4 + Math.random() * 1.3); this.audio.sfx(a.now[Math.floor(Math.random() * a.now.length)], (0.35 + Math.random() * 0.5) * strength, 0.8 + Math.random() * 0.45); }
  }
  stop() {
    const ctx = this.audio.ctx;
    if (this.out && ctx) { const o = this.out, s = this.src; o.gain.setTargetAtTime(0, ctx.currentTime, 0.25); s?.stop(ctx.currentTime + 1.2); setTimeout(() => o.disconnect(), 1400); }
    this.out = null; this.src = null; this.gains = [];
  }
}
