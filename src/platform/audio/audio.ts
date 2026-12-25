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
import { DuelPlayer, isDuelSong, recordDuel, type Stinger } from './duelMusic';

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
  // Rootlight
  rlStep: [{ wave: 'noise', f0: 900, f1: 260, dur: 0.05, gain: 0.09, filter: 'lowpass' }],
  rlTap: [{ wave: 'noise', f0: 2600, f1: 900, dur: 0.035, gain: 0.07, filter: 'bandpass', q: 1.5 }, { wave: 'sine', f0: 900, f1: 500, dur: 0.03, gain: 0.04 }],
  rlJump: [{ wave: 'sine', f0: 210, f1: 430, dur: 0.13, gain: 0.2 }, { wave: 'noise', f0: 1400, f1: 500, dur: 0.08, gain: 0.07, filter: 'lowpass' }],
  rlJumpF: [{ wave: 'triangle', f0: 380, f1: 760, dur: 0.12, gain: 0.13 }, { wave: 'sine', f0: 1500, f1: 2100, dur: 0.08, gain: 0.03 }],
  rlLand: [{ wave: 'noise', f0: 520, f1: 90, dur: 0.13, gain: 0.3, filter: 'lowpass' }, { wave: 'sine', f0: 120, f1: 60, dur: 0.1, gain: 0.22 }],
  rlDash: [{ wave: 'noise', f0: 700, f1: 5200, dur: 0.2, gain: 0.26, filter: 'bandpass', q: 1.1 }, { wave: 'sawtooth', f0: 260, f1: 1250, dur: 0.11, gain: 0.06 }, { wave: 'noise', f0: 7000, dur: 0.16, gain: 0.05, filter: 'highpass', delay: 0.05 }],
  rlWhip: [{ wave: 'noise', f0: 500, f1: 2600, dur: 0.12, gain: 0.2, filter: 'bandpass', q: 2 }, { wave: 'noise', f0: 4500, dur: 0.03, gain: 0.2, filter: 'highpass', delay: 0.1 }],
  rlHook: [{ wave: 'triangle', f0: 520, f1: 390, dur: 0.16, gain: 0.2 }, { wave: 'noise', f0: 1800, f1: 600, dur: 0.1, gain: 0.16, filter: 'bandpass', q: 2 }],
  rlLeaf: [{ wave: 'noise', f0: 900, f1: 1700, dur: 0.3, gain: 0.11, filter: 'bandpass', q: 1.4 }],
  rlZip: [{ wave: 'sawtooth', f0: 180, f1: 720, dur: 0.24, gain: 0.08 }, { wave: 'noise', f0: 3800, f1: 6500, dur: 0.3, gain: 0.12, filter: 'bandpass', q: 3 }],
  rlHum: [{ wave: 'noise', f0: 5200, f1: 4200, dur: 0.09, gain: 0.06, filter: 'bandpass', q: 5 }, { wave: 'square', f0: 330, f1: 350, dur: 0.07, gain: 0.018 }],
  rlSplash: [{ wave: 'noise', f0: 2600, f1: 320, dur: 0.42, gain: 0.32, filter: 'lowpass', q: 1.2 }, { wave: 'sine', f0: 300, f1: 90, dur: 0.16, gain: 0.2 }, { wave: 'sine', f0: 620, f1: 1240, dur: 0.07, gain: 0.06, delay: 0.14 }, { wave: 'sine', f0: 760, f1: 1500, dur: 0.06, gain: 0.05, delay: 0.24 }],
  rlStroke: [{ wave: 'noise', f0: 700, f1: 260, dur: 0.18, gain: 0.14, filter: 'lowpass' }, { wave: 'sine', f0: 420, f1: 820, dur: 0.06, gain: 0.05, delay: 0.05 }],
  rlGrow: [{ wave: 'triangle', f0: 196, f1: 392, dur: 0.5, gain: 0.16 }, { wave: 'triangle', f0: 294, f1: 587, dur: 0.5, gain: 0.11, delay: 0.07 }, { wave: 'sine', f0: 784, f1: 1175, dur: 0.4, gain: 0.07, delay: 0.16 }, { wave: 'noise', f0: 600, f1: 2200, dur: 0.55, gain: 0.1, filter: 'bandpass', q: 1.6 }],
  rlWither: [{ wave: 'triangle', f0: 392, f1: 165, dur: 0.42, gain: 0.13 }, { wave: 'noise', f0: 2200, f1: 500, dur: 0.4, gain: 0.1, filter: 'bandpass', q: 1.6 }],
  rlSpark: [{ wave: 'sawtooth', f0: 90, f1: 440, dur: 0.22, gain: 0.1 }, { wave: 'noise', f0: 5000, f1: 2200, dur: 0.25, gain: 0.16, filter: 'bandpass', q: 2 }, { wave: 'sine', f0: 660, dur: 0.5, gain: 0.12, delay: 0.12 }, { wave: 'sine', f0: 990, dur: 0.55, gain: 0.08, delay: 0.16 }],
  rlRecall: [{ wave: 'sine', f0: 1320, f1: 660, dur: 0.22, gain: 0.12 }, { wave: 'noise', f0: 2200, f1: 6000, dur: 0.24, gain: 0.12, filter: 'bandpass', q: 2 }, { wave: 'triangle', f0: 880, dur: 0.25, gain: 0.1, delay: 0.18 }],
  rlNo: [{ wave: 'triangle', f0: 220, f1: 180, dur: 0.12, gain: 0.16 }, { wave: 'triangle', f0: 185, f1: 150, dur: 0.16, gain: 0.16, delay: 0.12 }],
  rlLever: [{ wave: 'noise', f0: 1600, f1: 500, dur: 0.05, gain: 0.3, filter: 'bandpass', q: 2 }, { wave: 'triangle', f0: 170, f1: 120, dur: 0.12, gain: 0.3, delay: 0.05 }, { wave: 'sine', f0: 620, dur: 0.2, gain: 0.07, delay: 0.08 }],
  rlPlate: [{ wave: 'triangle', f0: 150, f1: 100, dur: 0.1, gain: 0.32 }, { wave: 'sine', f0: 523, dur: 0.18, gain: 0.08, delay: 0.05 }],
  rlPlateUp: [{ wave: 'triangle', f0: 110, f1: 150, dur: 0.08, gain: 0.2 }, { wave: 'sine', f0: 392, dur: 0.14, gain: 0.06, delay: 0.03 }],
  rlDoor: [{ wave: 'noise', f0: 260, f1: 180, dur: 0.42, gain: 0.3, filter: 'lowpass', q: 2 }, { wave: 'sawtooth', f0: 62, f1: 74, dur: 0.36, gain: 0.07 }, { wave: 'noise', f0: 900, f1: 200, dur: 0.08, gain: 0.25, filter: 'lowpass', delay: 0.36 }],
  rlGate: [523, 659, 784, 1047].map((f, i) => ({ wave: 'triangle' as Wave, f0: f, dur: 0.55, gain: 0.14, delay: i * 0.09 })),
  rlDone: [392, 523, 659, 784, 1047, 1319].map((f, i) => ({ wave: 'triangle' as Wave, f0: f, dur: 0.8, gain: 0.14, delay: i * 0.12 })),
  rlSeed: [{ wave: 'sine', f0: 988, dur: 0.14, gain: 0.16 }, { wave: 'sine', f0: 1319, dur: 0.5, gain: 0.16, delay: 0.09 }, { wave: 'sine', f0: 1976, dur: 0.45, gain: 0.07, delay: 0.15 }],
  rlFallB: [{ wave: 'triangle', f0: 420, f1: 110, dur: 0.34, gain: 0.22 }, { wave: 'noise', f0: 1500, f1: 260, dur: 0.4, gain: 0.26, filter: 'lowpass' }],
  rlFallF: [{ wave: 'noise', f0: 6200, f1: 3000, dur: 0.3, gain: 0.22, filter: 'highpass' }, { wave: 'sine', f0: 2300, f1: 1500, dur: 0.24, gain: 0.07 }, { wave: 'sine', f0: 3100, f1: 2400, dur: 0.2, gain: 0.05, delay: 0.06 }, { wave: 'triangle', f0: 520, f1: 110, dur: 0.4, gain: 0.16 }],
  rlBack: [{ wave: 'triangle', f0: 330, f1: 660, dur: 0.22, gain: 0.14 }, { wave: 'sine', f0: 990, dur: 0.3, gain: 0.07, delay: 0.1 }],
  rlFlip: [{ wave: 'square', f0: 240, f1: 90, dur: 0.1, gain: 0.12 }, { wave: 'noise', f0: 1300, f1: 300, dur: 0.12, gain: 0.26, filter: 'lowpass' }, { wave: 'sine', f0: 300, f1: 620, dur: 0.14, gain: 0.16, delay: 0.03 }],
  rlBounce: [{ wave: 'sine', f0: 160, f1: 620, dur: 0.26, gain: 0.34 }, { wave: 'triangle', f0: 320, f1: 1240, dur: 0.2, gain: 0.1 }, { wave: 'noise', f0: 900, f1: 2600, dur: 0.18, gain: 0.08, filter: 'bandpass' }],
  rlCrack: [{ wave: 'noise', f0: 1900, f1: 240, dur: 0.22, gain: 0.26, filter: 'lowpass' }, { wave: 'noise', f0: 3000, dur: 0.03, gain: 0.16, filter: 'bandpass', delay: 0.07 }],
  rlRubble: [{ wave: 'noise', f0: 700, f1: 90, dur: 0.6, gain: 0.4, filter: 'lowpass' }, { wave: 'noise', f0: 1800, f1: 500, dur: 0.2, gain: 0.12, filter: 'bandpass', delay: 0.12 }],
  rlThud: [{ wave: 'sine', f0: 110, f1: 46, dur: 0.2, gain: 0.42 }, { wave: 'noise', f0: 500, f1: 120, dur: 0.12, gain: 0.26, filter: 'lowpass' }],
  rlSlash: [{ wave: 'noise', f0: 1200, f1: 6200, dur: 0.13, gain: 0.24, filter: 'bandpass', q: 1.3 }, { wave: 'triangle', f0: 900, f1: 1900, dur: 0.09, gain: 0.05, delay: 0.02 }],
  rlSlash3: [{ wave: 'noise', f0: 700, f1: 4800, dur: 0.2, gain: 0.32, filter: 'bandpass', q: 1.1 }, { wave: 'sine', f0: 190, f1: 90, dur: 0.16, gain: 0.2, delay: 0.03 }, { wave: 'triangle', f0: 1300, f1: 2500, dur: 0.12, gain: 0.05, delay: 0.03 }],
  rlHit: [{ wave: 'sine', f0: 230, f1: 62, dur: 0.15, gain: 0.5 }, { wave: 'noise', f0: 2600, f1: 260, dur: 0.12, gain: 0.36, filter: 'lowpass' }, { wave: 'square', f0: 420, f1: 120, dur: 0.05, gain: 0.08 }],
  rlKill: [{ wave: 'noise', f0: 1700, f1: 120, dur: 0.42, gain: 0.34, filter: 'lowpass' }, { wave: 'sine', f0: 320, f1: 70, dur: 0.3, gain: 0.3 }, { wave: 'triangle', f0: 740, f1: 1480, dur: 0.16, gain: 0.09, delay: 0.1 }, { wave: 'noise', f0: 3600, dur: 0.04, gain: 0.18, filter: 'bandpass', q: 3, delay: 0.16 }],
  rlBlock: [{ wave: 'triangle', f0: 1460, f1: 1380, dur: 0.34, gain: 0.14 }, { wave: 'sine', f0: 2210, f1: 2180, dur: 0.42, gain: 0.08 }, { wave: 'noise', f0: 5200, f1: 2600, dur: 0.05, gain: 0.26, filter: 'bandpass' }],
  rlOuch: [{ wave: 'square', f0: 460, f1: 150, dur: 0.2, gain: 0.13 }, { wave: 'sine', f0: 200, f1: 70, dur: 0.18, gain: 0.4 }, { wave: 'noise', f0: 1900, f1: 300, dur: 0.14, gain: 0.26, filter: 'lowpass' }],
  rlHeal: [{ wave: 'sine', f0: 523, f1: 659, dur: 0.14, gain: 0.13 }, { wave: 'sine', f0: 784, f1: 1047, dur: 0.24, gain: 0.12, delay: 0.1 }],
  rlDrawn: [{ wave: 'triangle', f0: 620, f1: 930, dur: 0.07, gain: 0.12 }, { wave: 'noise', f0: 3200, dur: 0.03, gain: 0.1, filter: 'bandpass', q: 4 }],
  rlCharged: [{ wave: 'sine', f0: 660, f1: 1320, dur: 0.2, gain: 0.14 }, { wave: 'sawtooth', f0: 220, f1: 440, dur: 0.18, gain: 0.04 }],
  rlShoot: [{ wave: 'triangle', f0: 340, f1: 130, dur: 0.12, gain: 0.26 }, { wave: 'noise', f0: 2400, f1: 6400, dur: 0.14, gain: 0.2, filter: 'bandpass', q: 1.6 }],
  rlStick: [{ wave: 'noise', f0: 1500, f1: 420, dur: 0.05, gain: 0.32, filter: 'bandpass', q: 2 }, { wave: 'triangle', f0: 210, f1: 170, dur: 0.12, gain: 0.18 }, { wave: 'triangle', f0: 220, f1: 200, dur: 0.1, gain: 0.08, delay: 0.05 }],
  rlWave: [{ wave: 'sawtooth', f0: 330, f1: 990, dur: 0.26, gain: 0.08 }, { wave: 'noise', f0: 1800, f1: 7200, dur: 0.3, gain: 0.22, filter: 'bandpass', q: 1.2 }, { wave: 'sine', f0: 880, f1: 1760, dur: 0.24, gain: 0.08 }],
  rlFire: [{ wave: 'noise', f0: 500, f1: 2400, dur: 0.3, gain: 0.28, filter: 'bandpass', q: 0.9 }, { wave: 'noise', f0: 5200, dur: 0.05, gain: 0.08, filter: 'highpass', delay: 0.1 }],
  rlBurn: [{ wave: 'noise', f0: 420, f1: 1900, dur: 0.8, gain: 0.34, filter: 'bandpass', q: 0.8 }, { wave: 'noise', f0: 3400, dur: 0.03, gain: 0.24, filter: 'bandpass', delay: 0.12 }, { wave: 'noise', f0: 2600, dur: 0.03, gain: 0.24, filter: 'bandpass', delay: 0.27 }, { wave: 'noise', f0: 3900, dur: 0.03, gain: 0.2, filter: 'bandpass', delay: 0.41 }],
  rlCut: [{ wave: 'noise', f0: 3400, f1: 900, dur: 0.13, gain: 0.34, filter: 'bandpass', q: 1.2 }, { wave: 'noise', f0: 1200, f1: 400, dur: 0.18, gain: 0.18, filter: 'lowpass', delay: 0.05 }],
  rlTarget: [{ wave: 'triangle', f0: 392, dur: 0.1, gain: 0.22 }, { wave: 'triangle', f0: 587, dur: 0.12, gain: 0.2, delay: 0.09 }, { wave: 'sine', f0: 1175, dur: 0.24, gain: 0.1, delay: 0.17 }],
  rlWary: [{ wave: 'sawtooth', f0: 150, f1: 240, dur: 0.22, gain: 0.07 }, { wave: 'noise', f0: 700, f1: 1500, dur: 0.2, gain: 0.08, filter: 'bandpass', q: 3 }],
  rlLeap: [{ wave: 'sine', f0: 150, f1: 380, dur: 0.16, gain: 0.18 }, { wave: 'noise', f0: 900, f1: 300, dur: 0.12, gain: 0.14, filter: 'lowpass' }],
  rlRise: [{ wave: 'sine', f0: 62, f1: 190, dur: 0.42, gain: 0.3 }, { wave: 'noise', f0: 240, f1: 1300, dur: 0.4, gain: 0.18, filter: 'bandpass', q: 1.6 }],
  rlSpit: [{ wave: 'sine', f0: 420, f1: 130, dur: 0.14, gain: 0.28 }, { wave: 'noise', f0: 1500, f1: 500, dur: 0.1, gain: 0.18, filter: 'bandpass', q: 2 }],
  rlSplat: [{ wave: 'noise', f0: 1100, f1: 200, dur: 0.16, gain: 0.26, filter: 'lowpass' }, { wave: 'sine', f0: 260, f1: 90, dur: 0.1, gain: 0.16 }],
  rlBurst: [{ wave: 'sine', f0: 110, f1: 55, dur: 0.9, gain: 0.5 }, { wave: 'noise', f0: 900, f1: 6800, dur: 0.7, gain: 0.26, filter: 'bandpass', q: 0.9 }, ...[392, 523, 659, 784, 1047].map((f, i) => ({ wave: 'triangle' as Wave, f0: f, dur: 0.7, gain: 0.13, delay: i * 0.05 }))],
  rlCallB: [{ wave: 'triangle', f0: 330, f1: 440, dur: 0.1, gain: 0.22 }, { wave: 'triangle', f0: 392, f1: 523, dur: 0.16, gain: 0.22, delay: 0.12 }],
  rlCallF: [{ wave: 'sine', f0: 1175, f1: 1397, dur: 0.1, gain: 0.14 }, { wave: 'sine', f0: 1397, f1: 1760, dur: 0.18, gain: 0.14, delay: 0.11 }],
  rlArc: [{ wave: 'noise', f0: 4200, f1: 1600, dur: 0.18, gain: 0.26, filter: 'bandpass', q: 1.4 }, { wave: 'sawtooth', f0: 120, f1: 900, dur: 0.1, gain: 0.1 }],
  rlSlam: [{ wave: 'sine', f0: 90, f1: 28, dur: 0.8, gain: 0.85 }, { wave: 'noise', f0: 1600, f1: 70, dur: 0.6, gain: 0.55, filter: 'lowpass' }, { wave: 'noise', f0: 260, f1: 60, dur: 1.1, gain: 0.3, filter: 'lowpass', delay: 0.05 }],
  rlHurt: [{ wave: 'sawtooth', f0: 190, f1: 46, dur: 0.9, gain: 0.22 }, { wave: 'sawtooth', f0: 201, f1: 52, dur: 0.9, gain: 0.2 }, { wave: 'noise', f0: 5000, f1: 900, dur: 0.6, gain: 0.24, filter: 'bandpass' }, { wave: 'sine', f0: 880, f1: 220, dur: 0.6, gain: 0.1 }],
  rlHush: [{ wave: 'sine', f0: 58, f1: 34, dur: 2.2, gain: 0.6, attack: 0.3 }, { wave: 'noise', f0: 180, f1: 620, dur: 2.0, gain: 0.34, filter: 'lowpass', attack: 0.5 }, { wave: 'sawtooth', f0: 73, f1: 55, dur: 1.8, gain: 0.07, attack: 0.3 }],
  rlHeart: [{ wave: 'sine', f0: 68, f1: 42, dur: 0.16, gain: 0.6 }, { wave: 'sine', f0: 60, f1: 38, dur: 0.2, gain: 0.45, delay: 0.19 }],
  rlVoiceB: [{ wave: 'triangle', f0: 250, f1: 225, dur: 0.055, gain: 0.13 }],
  rlVoiceF: [{ wave: 'sine', f0: 690, f1: 760, dur: 0.05, gain: 0.075 }, { wave: 'square', f0: 345, dur: 0.03, gain: 0.012 }],
  rlVoiceE: [{ wave: 'sine', f0: 130, f1: 118, dur: 0.12, gain: 0.16 }, { wave: 'noise', f0: 900, dur: 0.08, gain: 0.03, filter: 'bandpass' }],
  rlPage: [{ wave: 'noise', f0: 1600, f1: 3600, dur: 0.22, gain: 0.08, filter: 'bandpass', q: 0.9 }],
  rlDrip: [{ wave: 'sine', f0: 900, f1: 1900, dur: 0.05, gain: 0.07 }, { wave: 'sine', f0: 1100, f1: 2100, dur: 0.05, gain: 0.03, delay: 0.09 }],
  rlChirp: [{ wave: 'sine', f0: 2900, f1: 3500, dur: 0.06, gain: 0.035 }, { wave: 'sine', f0: 3300, f1: 2700, dur: 0.08, gain: 0.035, delay: 0.09 }],
  rlThunder: [{ wave: 'noise', f0: 420, f1: 50, dur: 2.6, gain: 0.5, filter: 'lowpass', attack: 0.04 }, { wave: 'sine', f0: 60, f1: 28, dur: 1.6, gain: 0.3 }],
  rlCreak: [{ wave: 'sawtooth', f0: 88, f1: 71, dur: 0.7, gain: 0.03, attack: 0.2 }, { wave: 'noise', f0: 300, f1: 200, dur: 0.9, gain: 0.08, filter: 'bandpass', q: 6, attack: 0.3 }],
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
  // Crownbreakers powers
  duelBeam: [{ wave: 'sawtooth', f0: 170, f1: 205, dur: 0.62, gain: 0.2, attack: 0.03 }, { wave: 'sawtooth', f0: 257, f1: 301, dur: 0.6, gain: 0.11, attack: 0.03 }, { wave: 'sine', f0: 1500, f1: 520, dur: 0.16, gain: 0.26 }, { wave: 'noise', f0: 3400, f1: 2300, dur: 0.62, gain: 0.2, filter: 'bandpass', q: 1.4, attack: 0.02 }, { wave: 'sine', f0: 78, f1: 62, dur: 0.6, gain: 0.35, attack: 0.02 }],
  duelBeamHit: [{ wave: 'noise', f0: 5200, f1: 700, dur: 0.34, gain: 0.42, filter: 'bandpass', q: 0.9 }, { wave: 'noise', f0: 7000, dur: 0.2, gain: 0.16, filter: 'highpass', delay: 0.05 }, { wave: 'sine', f0: 150, f1: 48, dur: 0.24, gain: 0.5 }],
  duelTether: [{ wave: 'square', f0: 380, f1: 1700, dur: 0.12, gain: 0.12 }, { wave: 'noise', f0: 1200, f1: 6200, dur: 0.2, gain: 0.26, filter: 'bandpass', q: 3 }, { wave: 'triangle', f0: 2100, f1: 900, dur: 0.22, gain: 0.12, delay: 0.08 }],
  duelReel: [{ wave: 'square', f0: 900, f1: 1500, dur: 0.05, gain: 0.18 }, { wave: 'sawtooth', f0: 130, f1: 440, dur: 0.34, gain: 0.18, attack: 0.03, delay: 0.03 }, { wave: 'noise', f0: 800, f1: 3400, dur: 0.34, gain: 0.24, filter: 'bandpass', q: 5, delay: 0.03 }],
  duelTiles: [{ wave: 'square', f0: 620, f1: 700, dur: 0.34, gain: 0.05, attack: 0.05 }, { wave: 'square', f0: 931, f1: 880, dur: 0.36, gain: 0.04, attack: 0.05, delay: 0.04 }, { wave: 'triangle', f0: 1400, f1: 2100, dur: 0.12, gain: 0.12 }, { wave: 'noise', f0: 2600, f1: 3600, dur: 0.36, gain: 0.1, filter: 'bandpass', q: 6 }],
  duelBoulderFall: [{ wave: 'sine', f0: 980, f1: 260, dur: 0.52, gain: 0.16, attack: 0.08 }, { wave: 'noise', f0: 420, f1: 1500, dur: 0.55, gain: 0.3, filter: 'bandpass', q: 1.6, attack: 0.25 }],
  duelBoulder: [{ wave: 'sine', f0: 105, f1: 26, dur: 0.65, gain: 0.95 }, { wave: 'noise', f0: 1500, f1: 70, dur: 0.6, gain: 0.7, filter: 'lowpass', q: 1.2 }, { wave: 'noise', f0: 2600, f1: 900, dur: 0.09, gain: 0.45, filter: 'bandpass', q: 1 }, { wave: 'noise', f0: 900, f1: 300, dur: 0.5, gain: 0.2, filter: 'bandpass', q: 4, delay: 0.22 }],
  duelSpike: [{ wave: 'noise', f0: 500, f1: 2400, dur: 0.14, gain: 0.5, filter: 'bandpass', q: 1.2 }, { wave: 'sine', f0: 60, f1: 170, dur: 0.14, gain: 0.55 }, { wave: 'noise', f0: 1200, f1: 300, dur: 0.24, gain: 0.22, filter: 'lowpass', delay: 0.1 }],
  duelCrumble: [{ wave: 'noise', f0: 800, f1: 160, dur: 0.32, gain: 0.26, filter: 'lowpass', q: 2 }, { wave: 'noise', f0: 1700, f1: 700, dur: 0.14, gain: 0.1, filter: 'bandpass', q: 4, delay: 0.1 }],
  duelRocket: [{ wave: 'noise', f0: 500, f1: 3000, dur: 0.55, gain: 0.36, filter: 'bandpass', q: 1.1, attack: 0.02 }, { wave: 'sawtooth', f0: 90, f1: 210, dur: 0.4, gain: 0.12 }, { wave: 'sine', f0: 160, f1: 60, dur: 0.12, gain: 0.4 }],
  duelBlast: [{ wave: 'noise', f0: 2400, f1: 60, dur: 0.6, gain: 0.7, filter: 'lowpass', q: 1 }, { wave: 'sine', f0: 140, f1: 30, dur: 0.5, gain: 0.8 }, { wave: 'noise', f0: 4000, f1: 1500, dur: 0.07, gain: 0.35, filter: 'highpass' }],
  duelKnife: [{ wave: 'noise', f0: 2200, f1: 6500, dur: 0.12, gain: 0.28, filter: 'bandpass', q: 3 }, { wave: 'triangle', f0: 2900, f1: 2300, dur: 0.22, gain: 0.1 }],
  duelBlade: [{ wave: 'noise', f0: 5200, f1: 1600, dur: 0.12, gain: 0.34, filter: 'bandpass', q: 1.6 }, { wave: 'triangle', f0: 3100, f1: 2500, dur: 0.16, gain: 0.09 }, { wave: 'sine', f0: 200, f1: 80, dur: 0.1, gain: 0.35 }],
  duelTing: [{ wave: 'triangle', f0: 3400, f1: 3200, dur: 0.3, gain: 0.14 }, { wave: 'square', f0: 5100, f1: 4800, dur: 0.1, gain: 0.04 }],
  duelCannon: [{ wave: 'sine', f0: 240, f1: 45, dur: 0.3, gain: 0.75 }, { wave: 'sawtooth', f0: 1300, f1: 180, dur: 0.18, gain: 0.18 }, { wave: 'noise', f0: 3800, f1: 260, dur: 0.26, gain: 0.45, filter: 'lowpass', q: 1.2 }],
  duelWall: [{ wave: 'sine', f0: 85, f1: 28, dur: 0.6, gain: 0.95 }, { wave: 'noise', f0: 2400, f1: 110, dur: 0.45, gain: 0.65, filter: 'lowpass', q: 1.3 }, { wave: 'square', f0: 420, f1: 140, dur: 0.16, gain: 0.1 }, { wave: 'noise', f0: 3300, f1: 1800, dur: 0.4, gain: 0.12, filter: 'bandpass', q: 5, delay: 0.12 }],
  duelGround: [{ wave: 'sine', f0: 90, f1: 25, dur: 0.55, gain: 0.95 }, { wave: 'noise', f0: 1000, f1: 80, dur: 0.42, gain: 0.55, filter: 'lowpass', q: 1.2 }],
  // Thunderhead: air charging up over a mark, lightning, its crackle, the rolling storm, and the vane with its chimes.
  duelCharge: [{ wave: 'sawtooth', f0: 110, f1: 240, dur: 0.62, gain: 0.07, attack: 0.3 }, { wave: 'noise', f0: 2600, f1: 7200, dur: 0.64, gain: 0.16, filter: 'bandpass', q: 7, attack: 0.4 }, { wave: 'noise', f0: 5200, dur: 0.03, gain: 0.2, filter: 'highpass', delay: 0.16 }, { wave: 'noise', f0: 6100, dur: 0.03, gain: 0.24, filter: 'highpass', delay: 0.31 }, { wave: 'noise', f0: 5600, dur: 0.04, gain: 0.28, filter: 'highpass', delay: 0.45 }, { wave: 'triangle', f0: 1318, f1: 1300, dur: 0.6, gain: 0.05, attack: 0.02 }],
  duelThunder: [{ wave: 'noise', f0: 8000, f1: 1800, dur: 0.07, gain: 0.7, filter: 'highpass', attack: 0.001 }, { wave: 'noise', f0: 4200, f1: 220, dur: 0.32, gain: 0.75, filter: 'lowpass', q: 1.2, attack: 0.002 }, { wave: 'sine', f0: 96, f1: 27, dur: 0.75, gain: 0.95 }, { wave: 'noise', f0: 420, f1: 70, dur: 1.5, gain: 0.55, filter: 'lowpass', q: 1.1, attack: 0.12, delay: 0.1 }, { wave: 'noise', f0: 240, f1: 60, dur: 1.2, gain: 0.35, filter: 'lowpass', attack: 0.3, delay: 0.6 }],
  duelZap: [{ wave: 'noise', f0: 6500, f1: 2400, dur: 0.06, gain: 0.45, filter: 'bandpass', q: 1.2, attack: 0.001 }, { wave: 'sawtooth', f0: 1900, f1: 140, dur: 0.12, gain: 0.16 }, { wave: 'square', f0: 118, f1: 96, dur: 0.2, gain: 0.1, delay: 0.03 }, { wave: 'noise', f0: 5000, dur: 0.03, gain: 0.26, filter: 'highpass', delay: 0.09 }, { wave: 'noise', f0: 5800, dur: 0.03, gain: 0.2, filter: 'highpass', delay: 0.16 }],
  duelStorm: [{ wave: 'noise', f0: 160, f1: 420, dur: 2.6, gain: 0.5, filter: 'lowpass', q: 1.3, attack: 0.7 }, { wave: 'sine', f0: 46, f1: 38, dur: 2.4, gain: 0.5, attack: 0.5 }, { wave: 'noise', f0: 900, f1: 2100, dur: 3.2, gain: 0.12, filter: 'bandpass', q: 0.8, attack: 1.1 }, { wave: 'noise', f0: 300, f1: 90, dur: 1.4, gain: 0.45, filter: 'lowpass', attack: 0.2, delay: 0.9 }],
  duelVane: [{ wave: 'noise', f0: 3400, f1: 900, dur: 0.09, gain: 0.32, filter: 'bandpass', q: 1.2 }, { wave: 'sine', f0: 170, f1: 62, dur: 0.16, gain: 0.55 }, { wave: 'triangle', f0: 1174, f1: 1160, dur: 0.4, gain: 0.1, attack: 0.002 }, { wave: 'triangle', f0: 1863, f1: 1850, dur: 0.28, gain: 0.06, attack: 0.002 }],
  duelChimes: [{ wave: 'triangle', f0: 1568, dur: 0.5, gain: 0.09, attack: 0.002 }, { wave: 'triangle', f0: 2093, dur: 0.45, gain: 0.07, attack: 0.002, delay: 0.05 }, { wave: 'sine', f0: 2637, dur: 0.5, gain: 0.06, attack: 0.002, delay: 0.09 }, { wave: 'triangle', f0: 1760, dur: 0.4, gain: 0.05, attack: 0.002, delay: 0.14 }],
  // Crownbreakers close combat. Whooshes by weight, then what the strike is made of, then what goes on top.
  duelSwishS: [{ wave: 'noise', f0: 1100, f1: 4200, dur: 0.075, gain: 0.34, filter: 'bandpass', q: 1.8, attack: 0.015 }],
  duelSwishM: [{ wave: 'noise', f0: 520, f1: 2500, dur: 0.15, gain: 0.45, filter: 'bandpass', q: 1.5, attack: 0.04 }, { wave: 'noise', f0: 3000, f1: 1500, dur: 0.08, gain: 0.05, filter: 'bandpass', q: 2, delay: 0.07 }],
  duelSwishL: [{ wave: 'noise', f0: 210, f1: 1500, dur: 0.25, gain: 0.32, filter: 'bandpass', q: 1.2, attack: 0.08 }, { wave: 'sine', f0: 70, f1: 130, dur: 0.22, gain: 0.16, attack: 0.08 }],
  duelJab: [{ wave: 'noise', f0: 3800, f1: 800, dur: 0.045, gain: 0.5, filter: 'bandpass', q: 0.8 }, { wave: 'sine', f0: 260, f1: 105, dur: 0.07, gain: 0.42 }, { wave: 'noise', f0: 900, f1: 260, dur: 0.07, gain: 0.25, filter: 'lowpass' }],
  duelBody: [{ wave: 'sine', f0: 145, f1: 52, dur: 0.17, gain: 0.7 }, { wave: 'noise', f0: 700, f1: 140, dur: 0.13, gain: 0.55, filter: 'lowpass', q: 1.6 }, { wave: 'noise', f0: 1500, f1: 700, dur: 0.04, gain: 0.18, filter: 'bandpass' }],
  duelKick: [{ wave: 'noise', f0: 2600, f1: 420, dur: 0.075, gain: 0.55, filter: 'bandpass', q: 0.9 }, { wave: 'sine', f0: 190, f1: 60, dur: 0.15, gain: 0.6 }, { wave: 'triangle', f0: 420, f1: 150, dur: 0.05, gain: 0.16 }],
  duelKnock: [{ wave: 'triangle', f0: 620, f1: 210, dur: 0.055, gain: 0.42 }, { wave: 'sine', f0: 165, f1: 70, dur: 0.12, gain: 0.55 }, { wave: 'noise', f0: 1900, f1: 900, dur: 0.03, gain: 0.3, filter: 'bandpass', q: 2.2 }],
  duelEnder: [{ wave: 'sine', f0: 118, f1: 30, dur: 0.42, gain: 0.85 }, { wave: 'noise', f0: 5200, f1: 1600, dur: 0.05, gain: 0.4, filter: 'highpass' }, { wave: 'noise', f0: 1700, f1: 90, dur: 0.34, gain: 0.5, filter: 'lowpass', q: 1.3 }, { wave: 'noise', f0: 420, f1: 130, dur: 0.4, gain: 0.18, filter: 'bandpass', q: 3, delay: 0.08 }],
  duelCounter: [{ wave: 'noise', f0: 6800, f1: 3000, dur: 0.09, gain: 0.34, filter: 'highpass' }, { wave: 'triangle', f0: 1480, f1: 740, dur: 0.26, gain: 0.17 }, { wave: 'triangle', f0: 2217, f1: 1109, dur: 0.2, gain: 0.09, delay: 0.015 }, { wave: 'sine', f0: 88, f1: 36, dur: 0.34, gain: 0.55 }],
  duelParry: [{ wave: 'noise', f0: 7200, f1: 3800, dur: 0.045, gain: 0.45, filter: 'highpass' }, { wave: 'triangle', f0: 2093, f1: 2060, dur: 0.55, gain: 0.2, attack: 0.002 }, { wave: 'sine', f0: 3390, f1: 3350, dur: 0.7, gain: 0.13, attack: 0.002 }, { wave: 'sine', f0: 5480, f1: 5430, dur: 0.4, gain: 0.07, attack: 0.002 }, { wave: 'sine', f0: 330, f1: 150, dur: 0.1, gain: 0.35 }],
  duelGuardBreak: [{ wave: 'sine', f0: 130, f1: 34, dur: 0.4, gain: 0.8 }, { wave: 'noise', f0: 2600, f1: 5200, dur: 0.09, gain: 0.5, filter: 'bandpass', q: 0.8 }, { wave: 'triangle', f0: 2900, f1: 1900, dur: 0.16, gain: 0.1, delay: 0.05 }, { wave: 'triangle', f0: 3700, f1: 2500, dur: 0.18, gain: 0.08, delay: 0.1 }, { wave: 'triangle', f0: 2300, f1: 1500, dur: 0.2, gain: 0.08, delay: 0.17 }, { wave: 'noise', f0: 6000, f1: 3600, dur: 0.34, gain: 0.14, filter: 'highpass', delay: 0.05 }],
  duelDodge: [{ wave: 'noise', f0: 3600, f1: 700, dur: 0.19, gain: 0.24, filter: 'bandpass', q: 1.7, attack: 0.02 }, { wave: 'sine', f0: 620, f1: 240, dur: 0.14, gain: 0.07 }],
  duelGrab: [{ wave: 'noise', f0: 1300, f1: 380, dur: 0.07, gain: 0.45, filter: 'bandpass', q: 1.2 }, { wave: 'sine', f0: 170, f1: 95, dur: 0.1, gain: 0.4 }, { wave: 'noise', f0: 2400, f1: 1300, dur: 0.12, gain: 0.1, filter: 'bandpass', q: 3, delay: 0.05 }],
  duelHeave: [{ wave: 'noise', f0: 260, f1: 1300, dur: 0.34, gain: 0.5, filter: 'bandpass', q: 1.2, attack: 0.14 }],
  duelSlam: [{ wave: 'sine', f0: 82, f1: 23, dur: 0.75, gain: 1 }, { wave: 'noise', f0: 1300, f1: 65, dur: 0.55, gain: 0.7, filter: 'lowpass', q: 1.2 }, { wave: 'noise', f0: 3600, f1: 1400, dur: 0.06, gain: 0.35, filter: 'bandpass' }, { wave: 'noise', f0: 760, f1: 240, dur: 0.5, gain: 0.18, filter: 'bandpass', q: 4, delay: 0.16 }],
  duelStagger: [{ wave: 'noise', f0: 800, f1: 300, dur: 0.1, gain: 0.16, filter: 'lowpass', delay: 0.12 }, { wave: 'noise', f0: 700, f1: 260, dur: 0.1, gain: 0.13, filter: 'lowpass', delay: 0.27 }, { wave: 'sine', f0: 240, f1: 170, dur: 0.24, gain: 0.08, delay: 0.1 }],
  duelEscape: [{ wave: 'noise', f0: 900, f1: 3000, dur: 0.12, gain: 0.32, filter: 'bandpass', q: 1.3 }, { wave: 'sine', f0: 180, f1: 330, dur: 0.12, gain: 0.3 }, { wave: 'noise', f0: 1600, f1: 600, dur: 0.06, gain: 0.3, filter: 'bandpass' }],
  duelReady: [{ wave: 'triangle', f0: 880, f1: 1760, dur: 0.2, gain: 0.16 }, { wave: 'sine', f0: 1760, f1: 2640, dur: 0.25, gain: 0.1, delay: 0.08 }],
  // Crownbreakers: clashes, bursts, showing off, and the finale.
  duelClash: [{ wave: 'noise', f0: 5200, f1: 700, dur: 0.3, gain: 0.55, filter: 'bandpass', q: 0.9, attack: 0.002 }, { wave: 'sine', f0: 150, f1: 48, dur: 0.5, gain: 0.8 }, { wave: 'triangle', f0: 740, f1: 700, dur: 0.7, gain: 0.16, attack: 0.002 }, { wave: 'triangle', f0: 1113, f1: 1060, dur: 0.55, gain: 0.1, attack: 0.002 }, { wave: 'sawtooth', f0: 70, f1: 150, dur: 0.9, gain: 0.14, attack: 0.3, delay: 0.1 }],
  duelShove: [{ wave: 'noise', f0: 900, f1: 260, dur: 0.11, gain: 0.4, filter: 'lowpass', q: 2 }, { wave: 'sine', f0: 170, f1: 90, dur: 0.12, gain: 0.45 }, { wave: 'triangle', f0: 520, f1: 640, dur: 0.07, gain: 0.08 }],
  duelRelease: [{ wave: 'sine', f0: 130, f1: 27, dur: 0.9, gain: 0.95 }, { wave: 'noise', f0: 6000, f1: 120, dur: 0.75, gain: 0.7, filter: 'lowpass', q: 1.1 }, { wave: 'sawtooth', f0: 420, f1: 70, dur: 0.35, gain: 0.2 }, { wave: 'noise', f0: 700, f1: 3400, dur: 0.5, gain: 0.2, filter: 'bandpass', q: 1.4, delay: 0.08 }],
  duelBurst: [{ wave: 'noise', f0: 300, f1: 5200, dur: 0.34, gain: 0.5, filter: 'bandpass', q: 1 }, { wave: 'sine', f0: 60, f1: 210, dur: 0.12, gain: 0.7 }, { wave: 'sine', f0: 190, f1: 40, dur: 0.6, gain: 0.75, delay: 0.07 }, { wave: 'triangle', f0: 523, f1: 1046, dur: 0.3, gain: 0.14, delay: 0.04 }],
  duelTaunt: [{ wave: 'triangle', f0: 392, dur: 0.12, gain: 0.16 }, { wave: 'triangle', f0: 523, dur: 0.12, gain: 0.16, delay: 0.09 }, { wave: 'triangle', f0: 659, dur: 0.12, gain: 0.17, delay: 0.18 }, { wave: 'sawtooth', f0: 784, dur: 0.4, gain: 0.09, delay: 0.28 }, { wave: 'triangle', f0: 1046, dur: 0.45, gain: 0.13, delay: 0.28 }, { wave: 'noise', f0: 1400, f1: 1000, dur: 0.9, gain: 0.14, filter: 'bandpass', q: 0.6, attack: 0.2, delay: 0.25 }],
  duelNotReady: [{ wave: 'square', f0: 150, f1: 120, dur: 0.06, gain: 0.13 }, { wave: 'noise', f0: 700, f1: 300, dur: 0.12, gain: 0.2, filter: 'lowpass', delay: 0.02 }],
  duelReadyTick: [{ wave: 'triangle', f0: 988, dur: 0.07, gain: 0.1 }, { wave: 'triangle', f0: 1480, dur: 0.12, gain: 0.1, delay: 0.05 }],
  duelRank: [{ wave: 'triangle', f0: 587, dur: 0.1, gain: 0.13 }, { wave: 'triangle', f0: 880, dur: 0.1, gain: 0.13, delay: 0.06 }, { wave: 'triangle', f0: 1175, dur: 0.24, gain: 0.14, delay: 0.12 }, { wave: 'sine', f0: 2350, dur: 0.22, gain: 0.05, delay: 0.13 }],
  duelHush: [{ wave: 'sine', f0: 210, f1: 32, dur: 1.6, gain: 0.6 }, { wave: 'noise', f0: 5000, f1: 90, dur: 1.3, gain: 0.32, filter: 'lowpass', attack: 0.02 }],
  duelHeart: [{ wave: 'sine', f0: 72, f1: 40, dur: 0.17, gain: 0.85 }, { wave: 'sine', f0: 62, f1: 36, dur: 0.22, gain: 0.6, delay: 0.2 }],
  duelLastBlow: [{ wave: 'sine', f0: 160, f1: 22, dur: 1.9, gain: 1 }, { wave: 'noise', f0: 9000, f1: 90, dur: 1.4, gain: 0.85, filter: 'lowpass', q: 1.1, attack: 0.002 }, { wave: 'noise', f0: 5200, f1: 1600, dur: 0.1, gain: 0.5, filter: 'highpass', attack: 0.001 }, { wave: 'sawtooth', f0: 220, f1: 55, dur: 0.8, gain: 0.2 }, { wave: 'triangle', f0: 440, f1: 430, dur: 1.6, gain: 0.12, delay: 0.12 }, { wave: 'triangle', f0: 659, f1: 650, dur: 1.6, gain: 0.1, delay: 0.12 }, { wave: 'noise', f0: 900, f1: 1500, dur: 2.4, gain: 0.26, filter: 'bandpass', q: 0.6, attack: 0.5, delay: 0.3 }],
  // Crownbreakers stage objects.
  duelPickUp: [{ wave: 'noise', f0: 500, f1: 1500, dur: 0.12, gain: 0.28, filter: 'bandpass', q: 1.4 }, { wave: 'triangle', f0: 260, f1: 390, dur: 0.12, gain: 0.2 }, { wave: 'square', f0: 1200, f1: 900, dur: 0.03, gain: 0.05 }],
  duelHurl: [{ wave: 'noise', f0: 350, f1: 2200, dur: 0.3, gain: 0.45, filter: 'bandpass', q: 1.2, attack: 0.04 }, { wave: 'sine', f0: 190, f1: 110, dur: 0.18, gain: 0.35 }],
  duelSmash: [{ wave: 'noise', f0: 3800, f1: 240, dur: 0.35, gain: 0.6, filter: 'lowpass', q: 1.3 }, { wave: 'square', f0: 540, f1: 190, dur: 0.16, gain: 0.12 }, { wave: 'triangle', f0: 1270, f1: 1190, dur: 0.4, gain: 0.12, attack: 0.002 }, { wave: 'noise', f0: 2600, f1: 1400, dur: 0.4, gain: 0.16, filter: 'bandpass', q: 5, delay: 0.12 }, { wave: 'sine', f0: 120, f1: 40, dur: 0.3, gain: 0.6 }],
  duelDrum: [{ wave: 'sine', f0: 210, f1: 120, dur: 0.35, gain: 0.55 }, { wave: 'triangle', f0: 410, f1: 380, dur: 0.4, gain: 0.18, attack: 0.002 }, { wave: 'noise', f0: 2600, f1: 900, dur: 0.6, gain: 0.2, filter: 'bandpass', q: 3 }],
  duelFuse: [{ wave: 'noise', f0: 5200, f1: 7600, dur: 0.16, gain: 0.14, filter: 'highpass' }, { wave: 'square', f0: 880, dur: 0.04, gain: 0.09 }],
  duelExplode: [{ wave: 'sine', f0: 120, f1: 22, dur: 1.3, gain: 1 }, { wave: 'noise', f0: 3600, f1: 60, dur: 1.2, gain: 0.9, filter: 'lowpass', q: 1, attack: 0.002 }, { wave: 'noise', f0: 6500, f1: 2000, dur: 0.08, gain: 0.45, filter: 'highpass', attack: 0.001 }, { wave: 'noise', f0: 700, f1: 200, dur: 1.4, gain: 0.25, filter: 'bandpass', q: 2, delay: 0.25 }],
  duelCoolant: [{ wave: 'noise', f0: 7500, f1: 1800, dur: 0.9, gain: 0.35, filter: 'highpass', attack: 0.01 }, { wave: 'triangle', f0: 2600, f1: 1500, dur: 0.5, gain: 0.12 }, { wave: 'triangle', f0: 3500, f1: 2900, dur: 0.4, gain: 0.08, delay: 0.06 }],
  duelWarnSteam: [{ wave: 'noise', f0: 1500, f1: 4600, dur: 0.95, gain: 0.26, filter: 'bandpass', q: 3, attack: 0.6 }, { wave: 'sine', f0: 700, f1: 1250, dur: 0.95, gain: 0.07, attack: 0.5 }],
  duelWarnCoil: [{ wave: 'sawtooth', f0: 90, f1: 380, dur: 0.95, gain: 0.12, attack: 0.5 }, { wave: 'square', f0: 60, f1: 240, dur: 0.95, gain: 0.06, attack: 0.4 }, { wave: 'noise', f0: 4000, f1: 7000, dur: 0.9, gain: 0.1, filter: 'bandpass', q: 6, attack: 0.6 }],
  duelWarnSparks: [{ wave: 'noise', f0: 5000, f1: 7800, dur: 0.95, gain: 0.2, filter: 'highpass', attack: 0.5 }, { wave: 'triangle', f0: 330, f1: 990, dur: 0.95, gain: 0.08, attack: 0.5 }],
  duelBeepSoon: [{ wave: 'square', f0: 1180, dur: 0.06, gain: 0.07 }],
  duelSteam: [{ wave: 'noise', f0: 2600, f1: 5200, dur: 1.1, gain: 0.5, filter: 'bandpass', q: 0.7, attack: 0.01 }, { wave: 'sine', f0: 95, f1: 45, dur: 0.4, gain: 0.55 }],
  duelCoil: [{ wave: 'square', f0: 120, f1: 116, dur: 0.9, gain: 0.13 }, { wave: 'sawtooth', f0: 1700, f1: 200, dur: 0.18, gain: 0.18 }, { wave: 'noise', f0: 6200, f1: 3000, dur: 0.85, gain: 0.3, filter: 'bandpass', q: 1.5, attack: 0.004 }, { wave: 'noise', f0: 5200, dur: 0.05, gain: 0.3, filter: 'highpass', delay: 0.2 }, { wave: 'noise', f0: 5600, dur: 0.05, gain: 0.3, filter: 'highpass', delay: 0.42 }],
  duelSparks: [{ wave: 'noise', f0: 3400, f1: 7600, dur: 1.0, gain: 0.42, filter: 'highpass', attack: 0.006 }, { wave: 'sine', f0: 160, f1: 55, dur: 0.35, gain: 0.6 }, { wave: 'noise', f0: 900, f1: 500, dur: 0.7, gain: 0.2, filter: 'bandpass', q: 1 }],
};

export class AudioManager {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  sfxBus!: GainNode;
  private noiseBuf: AudioBuffer | null = null;
  private music: { stop(): void; start(): void; speed?(rate: number): void; intensity?(level: number): void; stinger?(name: Stinger): void } | null = null;
  private musicLevel = 0;
  private playing = '';
  private pendingMusic: string | null = null;

  constructor(private settings: Settings) {
    if (import.meta.env?.DEV && typeof window !== 'undefined') {
      // Audition tracks from the console; needs one click on the page first.
      (window as any).__music = {
        play: (style: string) => { this.unlock(); this.playMusic(style); },
        intensity: (n: number) => this.setMusicIntensity(n),
        stinger: (name: Stinger) => this.musicStinger(name),
        stop: () => this.stopMusic(),
      };
    }
  }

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

  private lid: BiquadFilterNode | null = null;
  /** Close a lid over the music: 0 = open, 1 = far away and dull. Smoothed over about `seconds`. */
  muffleMusic(k: number, seconds = 0.3) {
    const ctx = this.ctx;
    if (!ctx || (!this.lid && k <= 0)) return;
    if (!this.lid) {
      this.lid = ctx.createBiquadFilter();
      this.lid.type = 'lowpass';
      this.lid.frequency.value = 20000;
      this.musicBus.disconnect();
      this.musicBus.connect(this.lid).connect(this.master);
    }
    this.lid.frequency.cancelScheduledValues(ctx.currentTime);
    this.lid.frequency.setTargetAtTime(20000 * Math.pow(180 / 20000, Math.max(0, Math.min(1, k))), ctx.currentTime, Math.max(0.01, seconds / 3));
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
    const before = this.music;
    const release = before instanceof DuelPlayer ? before.yield() : () => before?.stop();
    if (before) this.musicLevel = 0;
    this.playing = style;
    if (isDuelSong(style)) {
      // The old track plays on until the new one is recorded, then they cross over.
      this.music = new DuelPlayer(this.ctx, this.musicBus, style, release);
      this.music.start();
      this.music.intensity!(this.musicLevel);
      return;
    }
    release();
    this.music = SONGS[style] ? new LoopPlayer(this.ctx, this.musicBus, style) : new MusicPlayer(this.ctx, this.musicBus, this.noiseBuf!, style);
    this.music.start();
  }

  /** Hurry the music along (1 = normal), for the last lap. */
  musicSpeed(rate: number) {
    this.music?.speed?.(rate);
  }

  /**
   * How heated things are: 0 calm, 1 tense, 2 climax. Tracks that support it (the duel-* ones) bring
   * instruments in and out on bar lines; others ignore it. Fine to call every frame. A new track starts at 0.
   */
  setMusicIntensity(level: number) {
    const k = Number.isFinite(level) ? Math.max(0, Math.min(2, level)) : 0;
    if (k === this.musicLevel) return;
    this.musicLevel = k;
    this.music?.intensity?.(k);
  }

  /** A short hit in the key and time of a duel track. `finale` hushes the music until the next one or a new style. */
  musicStinger(name: Stinger) {
    this.music?.stinger?.(name);
  }

  /** Get a duel track ready ahead of time, so `playMusic` can start it at once. */
  prepareMusic(style: string) {
    if (isDuelSong(style)) recordDuel(style);
  }

  stopMusic() {
    this.pendingMusic = null;
    this.musicLevel = 0;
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
