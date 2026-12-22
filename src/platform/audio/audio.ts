/**
 * AudioManager: everything is synthesized with the Web Audio API, so there
 * are no audio files to download or license.
 *
 *  - `sfx(name)`        one-shot sound effects from a small recipe table
 *  - `createEngine()`   a continuous engine/skid voice for vehicles
 *  - `playMusic(style)` the soundtrack (see soundtrack.ts), or a simple step sequencer
 *
 * Browsers only allow audio after a user gesture; `unlock()` is wired to the
 * first click/key press by the app.
 */
import type { Settings } from '../storage';
import { SONGS, songLoop } from './soundtrack';

type Wave = OscillatorType | 'noise';

interface Layer {
  wave: Wave;
  /** Start and end frequency (Hz). For noise: filter cutoff. */
  f0: number;
  f1?: number;
  dur: number;
  gain?: number;
  attack?: number;
  delay?: number;
  filter?: BiquadFilterType;
  q?: number;
}

/** Recipes for every sound effect. Add new sounds here. */
const SFX: Record<string, Layer[]> = {
  click: [{ wave: 'square', f0: 660, f1: 880, dur: 0.05, gain: 0.15 }],
  beep: [{ wave: 'square', f0: 440, dur: 0.18, gain: 0.25 }],
  beepGo: [{ wave: 'square', f0: 880, dur: 0.45, gain: 0.25 }, { wave: 'triangle', f0: 1320, dur: 0.45, gain: 0.15 }],
  pickup: [{ wave: 'triangle', f0: 500, f1: 1400, dur: 0.18, gain: 0.3 }, { wave: 'sine', f0: 1500, f1: 2200, dur: 0.12, gain: 0.15, delay: 0.08 }],
  itemRoll: [{ wave: 'square', f0: 900, dur: 0.03, gain: 0.08 }],
  boost: [{ wave: 'noise', f0: 600, f1: 3000, dur: 0.6, gain: 0.35, filter: 'bandpass', q: 1.5 }, { wave: 'sawtooth', f0: 120, f1: 380, dur: 0.5, gain: 0.12 }],
  missile: [{ wave: 'noise', f0: 1500, f1: 400, dur: 0.7, gain: 0.3, filter: 'bandpass', q: 3 }],
  explosion: [{ wave: 'noise', f0: 1200, f1: 80, dur: 0.9, gain: 0.6, filter: 'lowpass', q: 1 }, { wave: 'sine', f0: 120, f1: 30, dur: 0.6, gain: 0.5 }],
  shield: [{ wave: 'sine', f0: 300, f1: 900, dur: 0.4, gain: 0.25 }, { wave: 'triangle', f0: 600, f1: 1800, dur: 0.4, gain: 0.1, delay: 0.05 }],
  hit: [{ wave: 'square', f0: 300, f1: 60, dur: 0.35, gain: 0.3 }, { wave: 'noise', f0: 2000, f1: 200, dur: 0.3, gain: 0.25, filter: 'lowpass' }],
  oil: [{ wave: 'sine', f0: 200, f1: 90, dur: 0.3, gain: 0.35 }, { wave: 'noise', f0: 500, dur: 0.25, gain: 0.15, filter: 'lowpass' }],
  shockwave: [{ wave: 'sine', f0: 90, f1: 30, dur: 1.0, gain: 0.6 }, { wave: 'noise', f0: 3000, f1: 100, dur: 0.8, gain: 0.3, filter: 'lowpass' }],
  lap: [{ wave: 'triangle', f0: 660, dur: 0.12, gain: 0.25 }, { wave: 'triangle', f0: 880, dur: 0.2, gain: 0.25, delay: 0.12 }],
  finish: [660, 880, 990, 1320].map((f, i) => ({ wave: 'triangle' as Wave, f0: f, dur: 0.25, gain: 0.25, delay: i * 0.12 })),
  land: [{ wave: 'noise', f0: 400, f1: 100, dur: 0.18, gain: 0.3, filter: 'lowpass' }],
  bump: [{ wave: 'noise', f0: 800, f1: 150, dur: 0.15, gain: 0.35, filter: 'lowpass' }, { wave: 'sine', f0: 150, f1: 60, dur: 0.12, gain: 0.3 }],
  miniturbo: [{ wave: 'sawtooth', f0: 300, f1: 900, dur: 0.25, gain: 0.12 }, { wave: 'noise', f0: 2500, dur: 0.3, gain: 0.15, filter: 'highpass' }],
  join: [{ wave: 'sine', f0: 520, dur: 0.1, gain: 0.2 }, { wave: 'sine', f0: 780, dur: 0.15, gain: 0.2, delay: 0.1 }],
  leave: [{ wave: 'sine', f0: 780, dur: 0.1, gain: 0.2 }, { wave: 'sine', f0: 520, dur: 0.15, gain: 0.2, delay: 0.1 }],
  // Kindred Skies
  jump: [{ wave: 'square', f0: 260, f1: 520, dur: 0.12, gain: 0.12 }],
  djump: [{ wave: 'triangle', f0: 420, f1: 980, dur: 0.16, gain: 0.2 }, { wave: 'noise', f0: 3000, dur: 0.1, gain: 0.06, filter: 'highpass' }],
  dash: [{ wave: 'noise', f0: 900, f1: 3500, dur: 0.22, gain: 0.22, filter: 'bandpass', q: 1.2 }],
  glide: [{ wave: 'noise', f0: 500, f1: 1200, dur: 0.4, gain: 0.08, filter: 'bandpass', q: 2 }],
  pound: [{ wave: 'sine', f0: 140, f1: 40, dur: 0.35, gain: 0.6 }, { wave: 'noise', f0: 1500, f1: 120, dur: 0.35, gain: 0.35, filter: 'lowpass' }],
  freeze: [{ wave: 'sine', f0: 1800, f1: 600, dur: 0.5, gain: 0.15 }, { wave: 'triangle', f0: 2400, f1: 3200, dur: 0.35, gain: 0.08, delay: 0.05 }, { wave: 'noise', f0: 6000, dur: 0.4, gain: 0.08, filter: 'highpass' }],
  fall: [{ wave: 'triangle', f0: 700, f1: 150, dur: 0.5, gain: 0.25 }],
  lever: [{ wave: 'square', f0: 220, dur: 0.05, gain: 0.15 }, { wave: 'square', f0: 330, dur: 0.06, gain: 0.15, delay: 0.07 }],
  boing: [{ wave: 'sine', f0: 180, f1: 720, dur: 0.3, gain: 0.35 }, { wave: 'triangle', f0: 360, f1: 1440, dur: 0.25, gain: 0.12 }],
  // Crownbreakers
  duelLight: [{ wave: 'noise', f0: 2200, f1: 300, dur: 0.09, gain: 0.45, filter: 'lowpass', q: 1.2 }, { wave: 'sine', f0: 190, f1: 80, dur: 0.08, gain: 0.35 }],
  duelHeavy: [{ wave: 'noise', f0: 1500, f1: 110, dur: 0.22, gain: 0.6, filter: 'lowpass', q: 1.4 }, { wave: 'sine', f0: 130, f1: 42, dur: 0.24, gain: 0.6 }, { wave: 'square', f0: 240, f1: 90, dur: 0.06, gain: 0.08 }],
  duelBlock: [{ wave: 'square', f0: 1100, f1: 700, dur: 0.05, gain: 0.12 }, { wave: 'noise', f0: 3200, dur: 0.08, gain: 0.22, filter: 'highpass', q: 1 }, { wave: 'sine', f0: 320, f1: 200, dur: 0.07, gain: 0.15 }],
  duelWhoosh: [{ wave: 'noise', f0: 450, f1: 2400, dur: 0.14, gain: 0.14, filter: 'bandpass', q: 1.6, attack: 0.03 }],
  duelSpecial: [{ wave: 'sawtooth', f0: 220, f1: 660, dur: 0.28, gain: 0.1 }, { wave: 'noise', f0: 1200, f1: 4200, dur: 0.32, gain: 0.22, filter: 'bandpass', q: 2 }, { wave: 'triangle', f0: 880, f1: 1320, dur: 0.2, gain: 0.08, delay: 0.06 }],
  duelCrown: [{ wave: 'sine', f0: 110, f1: 55, dur: 1.1, gain: 0.55 }, { wave: 'triangle', f0: 440, f1: 880, dur: 0.6, gain: 0.16 }, { wave: 'triangle', f0: 660, f1: 1320, dur: 0.6, gain: 0.12, delay: 0.12 }, { wave: 'noise', f0: 600, f1: 5000, dur: 0.9, gain: 0.2, filter: 'bandpass', q: 1.2 }],
  duelThrow: [{ wave: 'noise', f0: 700, f1: 140, dur: 0.26, gain: 0.4, filter: 'lowpass' }, { wave: 'sine', f0: 210, f1: 60, dur: 0.28, gain: 0.4 }],
  duelThud: [{ wave: 'sine', f0: 95, f1: 32, dur: 0.38, gain: 0.6 }, { wave: 'noise', f0: 650, f1: 80, dur: 0.3, gain: 0.35, filter: 'lowpass' }],
  duelShot: [{ wave: 'triangle', f0: 720, f1: 300, dur: 0.24, gain: 0.16 }, { wave: 'noise', f0: 900, f1: 2600, dur: 0.22, gain: 0.12, filter: 'bandpass', q: 2.5 }],
  duelKo: [{ wave: 'sine', f0: 170, f1: 38, dur: 1.3, gain: 0.7 }, { wave: 'noise', f0: 2600, f1: 70, dur: 1.1, gain: 0.45, filter: 'lowpass' }, { wave: 'square', f0: 330, f1: 110, dur: 0.4, gain: 0.08 }],
  duelBell: [{ wave: 'sine', f0: 660, dur: 1.5, gain: 0.3, attack: 0.004 }, { wave: 'sine', f0: 1694, dur: 0.9, gain: 0.12, attack: 0.004 }, { wave: 'triangle', f0: 990, dur: 1.2, gain: 0.09 }, { wave: 'noise', f0: 5000, dur: 0.05, gain: 0.12, filter: 'highpass' }],
  duelFight: [{ wave: 'sawtooth', f0: 330, f1: 660, dur: 0.22, gain: 0.12 }, { wave: 'square', f0: 660, dur: 0.32, gain: 0.12, delay: 0.1 }, { wave: 'noise', f0: 900, f1: 3500, dur: 0.35, gain: 0.16, filter: 'bandpass', q: 1.2 }],
  duelTimeUp: [{ wave: 'square', f0: 440, f1: 220, dur: 0.5, gain: 0.16 }, { wave: 'square', f0: 330, f1: 165, dur: 0.6, gain: 0.12, delay: 0.18 }],
  duelReady: [{ wave: 'triangle', f0: 880, f1: 1760, dur: 0.2, gain: 0.16 }, { wave: 'sine', f0: 1760, f1: 2640, dur: 0.25, gain: 0.1, delay: 0.08 }],
};

export class AudioManager {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  sfxBus!: GainNode;
  private noiseBuf: AudioBuffer | null = null;
  private music: { stop(): void; start(): void; speed?(rate: number): void } | null = null;
  private playing = '';
  private pendingMusic: string | null = null;

  constructor(private settings: Settings) {}

  /** Create/resume the AudioContext. Must be called from a user gesture. */
  unlock() {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as any).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      const ctx = this.ctx!;
      this.master = ctx.createGain();
      // Gentle limiter so many overlapping sounds don't clip.
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.ratio.value = 6;
      this.master.connect(comp).connect(ctx.destination);
      this.musicBus = ctx.createGain();
      this.sfxBus = ctx.createGain();
      this.musicBus.connect(this.master);
      this.sfxBus.connect(this.master);
      this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.applyVolumes();
      if (this.pendingMusic) this.playMusic(this.pendingMusic);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  applyVolumes() {
    if (!this.ctx) return;
    const s = this.settings;
    this.master.gain.value = s.masterVolume;
    this.musicBus.gain.value = s.musicVolume * 0.5;
    this.sfxBus.gain.value = s.sfxVolume;
  }

  get noise() { return this.noiseBuf; }

  /** Play a one-shot effect. `volume` 0..1, `pitch` multiplier. */
  sfx(name: string, volume = 1, pitch = 1) {
    const ctx = this.ctx;
    const recipe = SFX[name];
    if (!ctx || !recipe || ctx.state !== 'running') return;
    const t0 = ctx.currentTime;
    for (const l of recipe) {
      const start = t0 + (l.delay ?? 0);
      const end = start + l.dur;
      const g = ctx.createGain();
      const peak = (l.gain ?? 0.3) * volume;
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), start + (l.attack ?? 0.008));
      g.gain.exponentialRampToValueAtTime(0.0001, end);
      g.connect(this.sfxBus);
      if (l.wave === 'noise') {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const f = ctx.createBiquadFilter();
        f.type = l.filter ?? 'lowpass';
        f.Q.value = l.q ?? 0.7;
        f.frequency.setValueAtTime(l.f0 * pitch, start);
        if (l.f1) f.frequency.exponentialRampToValueAtTime(l.f1 * pitch, end);
        src.connect(f).connect(g);
        src.start(start, Math.random());
        src.stop(end + 0.05);
      } else {
        const osc = ctx.createOscillator();
        osc.type = l.wave;
        osc.frequency.setValueAtTime(l.f0 * pitch, start);
        if (l.f1) osc.frequency.exponentialRampToValueAtTime(l.f1 * pitch, end);
        osc.connect(g);
        osc.start(start);
        osc.stop(end + 0.05);
      }
    }
  }

  /** A continuous engine voice. Returns null until audio is unlocked. */
  createEngine(): EngineVoice | null {
    if (!this.ctx || !this.noiseBuf) return null;
    return new EngineVoice(this.ctx, this.sfxBus, this.noiseBuf);
  }

  playMusic(style: string) {
    if (!this.ctx) {
      this.pendingMusic = style;
      return;
    }
    this.pendingMusic = null;
    if (this.music && this.playing === style) {
      this.music.speed?.(1);
      return;
    }
    this.music?.stop();
    this.playing = style;
    this.music = SONGS[style] ? new LoopPlayer(this.ctx, this.musicBus, style) : new MusicPlayer(this.ctx, this.musicBus, this.noiseBuf!, style);
    this.music.start();
  }

  /** Hurry the music along (1 = normal), for the last lap. */
  musicSpeed(rate: number) {
    this.music?.speed?.(rate);
  }

  stopMusic() {
    this.pendingMusic = null;
    this.music?.stop();
    this.music = null;
  }
}

/** Engine hum (two detuned oscillators) + tyre skid noise, both controllable. */
export class EngineVoice {
  private oscA: OscillatorNode;
  private oscB: OscillatorNode;
  private filter: BiquadFilterNode;
  private engineGain: GainNode;
  private skidGain: GainNode;
  private skidFilter: BiquadFilterNode;
  private skidSrc: AudioBufferSourceNode;
  private out: GainNode;

  constructor(private ctx: AudioContext, bus: AudioNode, noise: AudioBuffer) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(bus);
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.12;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 800;
    this.oscA = ctx.createOscillator();
    this.oscA.type = 'sawtooth';
    this.oscB = ctx.createOscillator();
    this.oscB.type = 'square';
    this.oscA.connect(this.filter);
    this.oscB.connect(this.filter);
    this.filter.connect(this.engineGain).connect(this.out);

    this.skidSrc = ctx.createBufferSource();
    this.skidSrc.buffer = noise;
    this.skidSrc.loop = true;
    this.skidFilter = ctx.createBiquadFilter();
    this.skidFilter.type = 'bandpass';
    this.skidFilter.frequency.value = 2200;
    this.skidFilter.Q.value = 2;
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    this.skidSrc.connect(this.skidFilter).connect(this.skidGain).connect(this.out);

    const t = ctx.currentTime;
    this.oscA.start(t);
    this.oscB.start(t);
    this.skidSrc.start(t);
    this.out.gain.setTargetAtTime(1, t, 0.3);
  }

  /** rpm 0..1, load 0..1 (throttle), skid 0..1, volume 0..1 */
  set(rpm: number, load: number, skid: number, volume = 1) {
    const t = this.ctx.currentTime;
    const f = 45 + rpm * 140;
    this.oscA.frequency.setTargetAtTime(f, t, 0.05);
    this.oscB.frequency.setTargetAtTime(f * 0.5 * 1.01, t, 0.05);
    this.filter.frequency.setTargetAtTime(400 + rpm * 1400 + load * 800, t, 0.08);
    this.engineGain.gain.setTargetAtTime((0.05 + load * 0.07 + rpm * 0.04) * volume, t, 0.1);
    this.skidGain.gain.setTargetAtTime(skid * 0.12 * volume, t, 0.05);
  }

  stop() {
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, 0.1);
    for (const n of [this.oscA, this.oscB, this.skidSrc]) n.stop(t + 0.5);
    setTimeout(() => this.out.disconnect(), 700);
  }
}

// ----------------------------------------------------------------- music

/** Plays a finished track from the soundtrack, over and over. */
class LoopPlayer {
  private out: GainNode;
  private src: AudioBufferSourceNode | null = null;
  private stopped = false;
  private rate = 1;

  constructor(private ctx: AudioContext, bus: AudioNode, private name: string) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(bus);
  }

  start() {
    songLoop(this.name).then((buffer) => {
      if (this.stopped) return;
      const s = (this.src = this.ctx.createBufferSource());
      s.buffer = buffer;
      s.loop = true;
      s.playbackRate.value = this.rate;
      s.connect(this.out);
      s.start();
      this.out.gain.setTargetAtTime(2.8, this.ctx.currentTime, 0.35);
    }).catch((e) => console.warn('[audio] music', e));
  }

  speed(rate: number) {
    this.rate = rate;
    this.src?.playbackRate.setTargetAtTime(rate, this.ctx.currentTime, 0.4);
  }

  stop() {
    this.stopped = true;
    this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.25);
    this.src?.stop(this.ctx.currentTime + 1.4);
    setTimeout(() => this.out.disconnect(), 1600);
  }
}

interface MusicStyle {
  bpm: number;
  root: number; // MIDI note
  scale: number[];
  progression: number[]; // scale degrees per bar
  lead: OscillatorType;
  swing: number;
  drums: string; // 16 steps: K kick, S snare, H hat, . rest
}

const STYLES: Record<string, MusicStyle> = {
  skies: { bpm: 112, root: 62, scale: [0, 2, 4, 5, 7, 9, 11], progression: [0, 5, 3, 4], lead: 'triangle', swing: 0.18, drums: 'K..HS.H.K.HHS..H' },
  boss: { bpm: 142, root: 50, scale: [0, 2, 3, 5, 7, 8, 11], progression: [0, 0, 5, 4], lead: 'square', swing: 0, drums: 'K.KHS.HKK.KHS.HS' },
};

class MusicPlayer {
  private timer: ReturnType<typeof setInterval> | null = null;
  private step = 0;
  private nextTime = 0;
  private out: GainNode;
  private style: MusicStyle;
  private melody: number[];

  constructor(private ctx: AudioContext, bus: AudioNode, private noise: AudioBuffer, styleName: string) {
    this.style = STYLES[styleName] ?? STYLES.skies;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(bus);
    // A deterministic little melody per style (pseudo-random walk on the scale).
    let seed = [...styleName].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    this.melody = [];
    let deg = 4;
    for (let i = 0; i < 64; i++) {
      deg = Math.max(0, Math.min(9, deg + Math.round((rnd() - 0.5) * 4)));
      this.melody.push(rnd() < 0.35 ? -1 : deg);
    }
  }

  start() {
    this.nextTime = this.ctx.currentTime + 0.1;
    this.out.gain.setTargetAtTime(1, this.ctx.currentTime, 1.5);
    this.timer = setInterval(() => this.schedule(), 25);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, 0.3);
    setTimeout(() => this.out.disconnect(), 1500);
  }

  private note(deg: number, octave: number) {
    const s = this.style.scale;
    const n = this.style.root + s[((deg % s.length) + s.length) % s.length] + 12 * (octave + Math.floor(deg / s.length));
    return 440 * Math.pow(2, (n - 69) / 12);
  }

  private schedule() {
    const stepDur = 60 / this.style.bpm / 4;
    while (this.nextTime < this.ctx.currentTime + 0.15) {
      const swing = this.step % 2 === 1 ? stepDur * this.style.swing : 0;
      this.playStep(this.step, this.nextTime + swing, stepDur);
      this.nextTime += stepDur;
      this.step++;
    }
  }

  private playStep(step: number, t: number, dur: number) {
    const s = this.style;
    const bar = Math.floor(step / 16) % s.progression.length;
    const chord = s.progression[bar];
    const i = step % 16;
    const d = s.drums[i];
    if (d === 'K') this.drum(t, 'kick');
    if (d === 'S') this.drum(t, 'snare');
    if (d === 'H' || i % 2 === 0) this.drum(t, 'hat');
    // Bass on 8th notes.
    if (i % 2 === 0) this.tone(t, this.note(chord, -2), dur * 1.8, 'sawtooth', 0.07, 500);
    // Pad chord at bar start.
    if (i === 0) for (const off of [0, 2, 4]) this.tone(t, this.note(chord + off, 0), dur * 15, 'triangle', 0.025, 1800);
    // Lead melody, every other bar pair for breathing room.
    const m = this.melody[step % this.melody.length];
    if (m >= 0 && Math.floor(step / 32) % 2 === 1 && i % 2 === 0) this.tone(t, this.note(chord + m, 1), dur * 1.6, s.lead, 0.035, 2600);
  }

  private tone(t: number, freq: number, dur: number, type: OscillatorType, gain: number, cutoff: number) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private drum(t: number, kind: 'kick' | 'snare' | 'hat') {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.connect(this.out);
    if (kind === 'kick') {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(140, t);
      o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
      g.gain.setValueAtTime(0.35, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      o.connect(g);
      o.start(t);
      o.stop(t + 0.3);
      return;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = kind === 'hat' ? 'highpass' : 'bandpass';
    f.frequency.value = kind === 'hat' ? 7000 : 1800;
    const len = kind === 'hat' ? 0.05 : 0.18;
    g.gain.setValueAtTime(kind === 'hat' ? 0.05 : 0.18, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(f).connect(g);
    src.start(t, Math.random());
    src.stop(t + len + 0.02);
  }
}
