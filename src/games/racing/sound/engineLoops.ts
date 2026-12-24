/**
 * Stand-in for browsers without an audio thread (and pages opened over plain
 * http): the same engine, drawn as a few short loops at different engine
 * speeds that are blended into each other. Each loop is only stretched a little.
 */
import type { EngineSpec } from '../config/engines';
import { EngineVoice } from './engineVoice';

/** Engine speeds that get a recording, as a fraction of the redline. */
export const LOOP_AT = [0.16, 0.34, 0.6, 0.93];

export interface EngineLoop { rpm: number; data: Float32Array }

/** One seamless loop at `at` × redline. */
export function drawLoop(sr: number, spec: EngineSpec, at: number): EngineLoop {
  const target = Math.max(spec.idle, spec.redline * at), turns = Math.max(6, Math.round((0.8 * target) / 120));
  const n = Math.round((turns * 120 * sr) / target), rpm = (turns * 120 * sr) / n;
  const fade = Math.round(sr * 0.05), warm = Math.round(sr * 0.35), all = warm + n + fade;
  const voice = new EngineVoice(sr, spec, 3), a = new Float32Array(all), b = new Float32Array(all);
  voice.want.rpm = rpm; voice.want.load = at < 0.2 ? 0.25 : 0.85;
  voice.process(a, b);
  const data = new Float32Array(n);
  for (let i = 0; i < n; i++) data[i] = a[warm + i] + b[warm + i] * 0.7;
  // Blend what follows the end into the start, so that the seam can't be heard.
  for (let i = 0; i < fade; i++) { const t = i / fade; data[i] = data[i] * t + (a[warm + n + i] + b[warm + n + i] * 0.7) * (1 - t); }
  return { rpm, data };
}
