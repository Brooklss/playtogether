/**
 * One engine you can hear: the calculated engine (sound/engineVoice.ts), laid
 * through its silencer and bodywork, then placed in the world. Sound takes time
 * to arrive, and that delay changing is what bends the note of a passing car.
 */
import workletUrl from '../sound/engine.worklet.ts?worker&url';
import { engineOf, type EngineSpec } from '../config/engines';
import type { Drivetrain } from '../sound/drivetrain';
import { drawLoop, LOOP_AT, type EngineLoop } from '../sound/engineLoops';
import { bodyResponse } from '../sound/engineVoice';

let thread: Promise<boolean> | null = null;
/** Load the engine into the audio thread. False where the browser can't. */
export function engineThread(ctx: AudioContext): Promise<boolean> {
  return (thread ??= ctx.audioWorklet
    ? ctx.audioWorklet.addModule(workletUrl).then(() => true, (e) => { console.warn('[sound] engine thread unavailable', e); return false; })
    : Promise.resolve(false));
}

const bodies = new Map<EngineSpec, AudioBuffer>();
function bodyOf(ctx: AudioContext, spec: EngineSpec) {
  let b = bodies.get(spec);
  if (!b) {
    const d = bodyResponse(ctx.sampleRate, spec);
    b = ctx.createBuffer(1, d.length, ctx.sampleRate);
    b.getChannelData(0).set(d);
    bodies.set(spec, b);
  }
  return b;
}

const loops = new Map<EngineSpec, EngineLoop[]>();

/** Where the microphone is: behind the car, or sitting in it. */
export interface Listener {
  volume: number;
  pan: number;
  /** Metres to the car. */
  distance: number;
  /** 0 outside … 1 in the cabin. */
  inside: number;
  /** 1 behind the car (exhaust) … 0 in front of it. */
  behind: number;
}

export class EngineSound {
  private spec: EngineSpec;
  private node: AudioWorkletNode | null = null;
  private samples: { s: AudioBufferSourceNode; g: GainNode; rpm: number }[] = [];
  private exhaust: GainNode; private front: GainNode; private dry: GainNode; private wet: GainNode;
  private body: ConvolverNode; private far: BiquadFilterNode; private hum: BiquadFilterNode;
  private delay: DelayNode; private out: GainNode; private pan: StereoPannerNode;
  private swapAt = 0;
  private stopped = false;

  constructor(private ctx: AudioContext, bus: AudioNode, car: number, seed: number) {
    this.spec = engineOf(car);
    const gain = (v: number) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    this.exhaust = gain(1); this.front = gain(0.5); this.dry = gain(0.35); this.wet = gain(0.75);
    this.body = new ConvolverNode(ctx, { disableNormalization: true, buffer: bodyOf(ctx, this.spec) });
    // Distance and the walls of the cabin both take the edge off.
    this.far = ctx.createBiquadFilter();
    this.far.type = 'lowpass'; this.far.frequency.value = 16000; this.far.Q.value = 0.4;
    // A closed cabin booms.
    this.hum = ctx.createBiquadFilter();
    this.hum.type = 'peaking'; this.hum.frequency.value = 105; this.hum.Q.value = 0.8; this.hum.gain.value = 0;
    this.delay = ctx.createDelay(0.6);
    this.out = gain(0);
    this.pan = ctx.createStereoPanner();
    this.exhaust.connect(this.dry).connect(this.far);
    this.exhaust.connect(this.body).connect(this.wet).connect(this.far);
    this.far.connect(this.hum).connect(this.delay);
    this.front.connect(this.delay);
    this.delay.connect(this.out).connect(this.pan).connect(bus);
    void engineThread(ctx).then((ok) => {
      if (this.stopped) return;
      if (!ok) { this.fallback(); return; }
      this.node = new AudioWorkletNode(ctx, 'racing-engine', { numberOfInputs: 0, numberOfOutputs: 2, outputChannelCount: [1, 1], processorOptions: { spec: this.spec, seed } });
      this.node.connect(this.exhaust, 0);
      this.node.connect(this.front, 1);
    });
  }

  /** Draw the loops a piece at a time, so that the game doesn't stutter. */
  private fallback() {
    const spec = this.spec, set = loops.get(spec) ?? [];
    loops.set(spec, set);
    const next = () => {
      if (this.stopped || this.spec !== spec) return;
      if (set.length < LOOP_AT.length) { set.push(drawLoop(this.ctx.sampleRate, spec, LOOP_AT[set.length])); setTimeout(next, 30); return; }
      this.samples = set.map((l) => {
        const buffer = this.ctx.createBuffer(1, l.data.length, this.ctx.sampleRate);
        buffer.getChannelData(0).set(l.data);
        const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
        s.buffer = buffer; s.loop = true;
        g.gain.value = 0;
        s.connect(g).connect(this.exhaust);
        s.start();
        return { s, g, rpm: l.rpm };
      });
    };
    setTimeout(next, 30);
  }

  /** Fit another engine. The old one fades out first. */
  swap(car: number) {
    const spec = engineOf(car);
    if (spec === this.spec) { if (this.swapAt) return this.ctx.currentTime < this.swapAt; return false; }
    const t = this.ctx.currentTime;
    if (!this.swapAt) this.swapAt = t + 0.2;
    if (t < this.swapAt) return true;
    this.spec = spec;
    this.body.buffer = bodyOf(this.ctx, spec);
    this.node?.port.postMessage(spec);
    this.swapAt = 0;
    if (!this.node) { this.hush(); this.fallback(); }
    return false;
  }

  private hush() {
    for (const l of this.samples) { l.s.stop(); l.g.disconnect(); }
    this.samples = [];
  }

  set(car: number, drive: Drivetrain, speed: number, at: Listener) {
    const t = this.ctx.currentTime, s = this.spec, volume = this.swap(car) ? 0 : at.volume;
    // Real engines differ far more between idle and full throttle than is
    // comfortable next to music, so the quiet end is lifted.
    const lift = 1 + (1 - drive.load) * (1.1 + 1.6 * Math.max(0, 1 - (1.6 * drive.rpm) / s.redline));
    this.out.gain.setTargetAtTime(volume * lift, t, 0.06);
    this.pan.pan.setTargetAtTime(at.pan, t, 0.08);
    this.delay.delayTime.setTargetAtTime(Math.min(0.55, at.distance / 343), t, 0.07);
    this.far.frequency.setTargetAtTime(Math.min(16000, 16000 / (1 + (at.distance / 30) ** 1.4)) * (1 - at.inside * 0.88), t, 0.08);
    this.hum.gain.setTargetAtTime(at.inside * 6, t, 0.1);
    this.exhaust.gain.setTargetAtTime((0.55 + 0.45 * at.behind) * (1 - at.inside * 0.25), t, 0.08);
    this.front.gain.setTargetAtTime(0.75 - 0.35 * at.behind + at.inside * 0.75, t, 0.08);
    if (this.node) {
      const p = this.node.parameters as unknown as Map<string, AudioParam>;
      p.get('rpm')!.value = drive.rpm;
      p.get('load')!.value = Math.min(1, Math.max(0, drive.load));
      p.get('speed')!.value = Math.min(200, Math.abs(speed));
      p.get('cut')!.value = drive.cut;
      p.get('on')!.value = volume > 0.002 ? 1 : 0;
      return;
    }
    // Stand-in loops: the two nearest engine speeds, blended.
    const L = this.samples, power = (0.25 + 0.75 * drive.load) * (drive.cut ? 0.25 : 1);
    if (!L.length) return;
    let k = 0;
    while (k < L.length - 2 && drive.rpm > L[k + 1].rpm) k++;
    const f = Math.min(1, Math.max(0, (drive.rpm - L[k].rpm) / (L[k + 1].rpm - L[k].rpm)));
    L.forEach((l, i) => {
      l.s.playbackRate.setTargetAtTime(drive.rpm / l.rpm, t, 0.03);
      l.g.gain.setTargetAtTime(i === k ? Math.cos(f * 1.5708) * power : i === k + 1 ? Math.sin(f * 1.5708) * power : 0, t, 0.03);
    });
    this.dry.gain.setTargetAtTime(0.1 + 0.25 * drive.rpm / s.redline, t, 0.05);
  }

  stop() {
    this.stopped = true;
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, 0.08);
    setTimeout(() => {
      this.node?.port.postMessage('stop');
      this.node?.disconnect();
      this.hush();
      this.pan.disconnect();
    }, 700);
  }
}
