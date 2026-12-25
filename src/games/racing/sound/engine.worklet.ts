/**
 * Runs an EngineVoice in the browser's audio thread. The page sends engine
 * speed, load and road speed as parameters, and swaps the engine with a message.
 * Output 0 is the exhaust, output 1 everything heard from the front of the car.
 */
import type { EngineSpec } from '../config/engines';
import { EngineVoice } from './engineVoice';

declare const sampleRate: number;
declare class AudioWorkletProcessor { readonly port: MessagePort; constructor(options?: unknown) }
declare function registerProcessor(name: string, processor: unknown): void;

const param = (name: string, maxValue: number) => ({ name, defaultValue: 0, minValue: 0, maxValue, automationRate: 'k-rate' });

registerProcessor('racing-engine', class extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [param('rpm', 20000), param('load', 1), param('speed', 200), param('cut', 1), param('on', 1)]; }
  private voice: EngineVoice;
  private alive = true;
  private quiet = 0;

  constructor(options: { processorOptions: { spec: EngineSpec; seed: number } }) {
    super(options);
    this.voice = new EngineVoice(sampleRate, options.processorOptions.spec, options.processorOptions.seed);
    this.port.onmessage = (e: MessageEvent<EngineSpec | 'stop'>) => {
      if (e.data === 'stop') this.alive = false;
      else this.voice.use(e.data);
    };
  }

  process(_: Float32Array[][], outputs: Float32Array[][], p: Record<string, Float32Array>) {
    const a = outputs[0][0], b = outputs[1][0];
    // A car too far away to hear costs nothing, once its last sound has faded.
    this.quiet = p.on[0] > 0.5 ? 0 : this.quiet + 1;
    if (this.quiet > 160 || !a || !b) return this.alive;
    const w = this.voice.want;
    w.rpm = p.rpm[0] || w.rpm; w.load = p.load[0]; w.speed = p.speed[0]; w.cut = p.cut[0];
    this.voice.process(a, b);
    return this.alive;
  }
});
