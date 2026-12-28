/**
 * Plays the duel tracks. Four stems loop in lockstep the whole time and cost
 * next to nothing; intensity opens and closes them on bar lines, so the
 * arrangement changes rather than the volume. Nothing here runs on a timer:
 * every change is written into the audio clock's own schedule.
 */
import { DUEL_SONGS, OVERLAP, STEMS, loopBars, stepSeconds, type Stem } from './duelScore';
import { STING_BARS, type Stinger, type Take } from './duelRender';

export const isDuelSong = (name: string) => Object.hasOwn(DUEL_SONGS, name);
export type { Stinger };

export interface DuelReply { stings?: Record<Stinger, Take>; stem?: Stem; take?: Take }

interface Loop { buffer: AudioBuffer; power: number }
interface Recording { stings: Promise<Record<Stinger, AudioBuffer>>; stems: Record<Stem, Promise<Loop>>; done: boolean; cancel(): void }

const shelf = new Map<string, Recording>();

/** Samples copied in one go: well under a millisecond's work. */
const PIECE = 1 << 17;
/** A stem is some twenty megabytes and arrives while the fight is on: copy it a piece at a time, so that no frame is late for it. */
const toBuffer = async (t: Take) => {
  const b = new AudioBuffer({ numberOfChannels: 2, length: t.l.length, sampleRate: t.rate });
  for (const [ch, from] of [t.l, t.r].entries()) for (let i = 0; i < from.length; i += PIECE) {
    b.copyToChannel(from.subarray(i, i + PIECE), ch, i);
    if (from.length > PIECE) await new Promise((r) => setTimeout(r, 4));
  }
  return b;
};

const promise = <T>() => {
  let ok!: (v: T) => void, no!: (e: Error) => void;
  const p = new Promise<T>((a, b) => { ok = a; no = b; });
  p.catch(() => undefined);
  return { p, ok, no };
};

/** Record a track in its own worker, or take it from the shelf. The last two are kept. */
export function recordDuel(name: string): Recording {
  const had = shelf.get(name);
  if (had) { shelf.delete(name); shelf.set(name, had); return had; }
  const w = new Worker(new URL('./duelWorker.ts', import.meta.url), { type: 'module' });
  const stings = promise<Record<Stinger, AudioBuffer>>(), stems = Object.fromEntries(STEMS.map((s) => [s, promise<Loop>()])) as Record<Stem, ReturnType<typeof promise<Loop>>>;
  const fail = (e: Error) => { w.terminate(); if (shelf.get(name) === rec) shelf.delete(name); for (const p of [stings, ...Object.values(stems)]) p.no(e); };
  const rec: Recording = {
    stings: stings.p, stems: Object.fromEntries(STEMS.map((s) => [s, stems[s].p])) as Recording['stems'], done: false,
    cancel() { if (!rec.done) fail(new Error('replaced')); },
  };
  let left = STEMS.length;
  w.onmessage = ({ data }: MessageEvent<DuelReply>) => {
    if (data.stings) void Promise.all(Object.entries(data.stings).map(async ([k, t]) => [k, await toBuffer(t)] as const)).then((all) => stings.ok(Object.fromEntries(all) as Record<Stinger, AudioBuffer>), stings.no);
    const { stem, take } = data;
    if (!stem || !take) return;
    void toBuffer(take).then((buffer) => stems[stem].ok({ buffer, power: take.power }), stems[stem].no);
    if (--left) return;
    rec.done = true;
    w.terminate();
  };
  w.onerror = (e) => fail(new Error(e.message || 'music worker failed'));
  w.postMessage(name);
  shelf.set(name, rec);
  while (shelf.size > 2) { const [old, r] = shelf.entries().next().value!; r.cancel(); shelf.delete(old); }
  return rec;
}

/** Intensity at which each stem comes in; it leaves a little lower, so hovering on the line doesn't flicker. */
const ENTER: Record<Stem, number> = { bed: -1, drive: 0.5, hook: 0.9, peak: 1.5 };
const SLACK = 0.15;
/** Sits about 5 dB below the finished tracks in soundtrack.ts, to leave the punches room. */
const VOLUME = 2.3;
const SOON = 0.03;
/** Seconds of nothing between a knockout and its sting: after the blow that ends a round, and after a finisher. */
const BEAT = { round: 0.14, match: 0.5 };
/** Power of bed, drive and hook together, next to the bed alone: see BALANCE in duelRender.ts. */
const FULL = 1.75;
const warn = (e: unknown) => { if ((e as Error)?.message !== 'replaced') console.warn('[audio] music', e); };
/** Where the treble ends, in Hz. */
const brightness = (k: number) => 5200 * (15000 / 5200) ** (k / 2);

export class DuelPlayer {
  private out: GainNode; private lid: BiquadFilterNode; private mix: GainNode; private trim: GainNode; private enter: GainNode;
  private rec: Recording;
  private stems: Partial<Record<Stem, { src: AudioBufferSourceNode; gain: GainNode; power: number }>> = {};
  private on: Record<Stem, boolean> = { bed: true, drive: false, hook: false, peak: false };
  private level = 0;
  private toneAt = -1;
  /** When bar 0 started, on the audio clock; 0 until then. */
  private zero = 0;
  private step: number;
  private stopped = false;
  private hushed = false;
  private sting: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private stingNo = 0;

  /** `ready` is called once, when this track takes over (or gives up): the one before it plays until then. */
  constructor(private ctx: AudioContext, bus: AudioNode, private name: string, private ready: () => void) {
    this.step = stepSeconds(DUEL_SONGS[name]);
    this.out = ctx.createGain();
    this.out.gain.value = VOLUME;
    this.rec = recordDuel(name);
    // A shallow dip where punches and kicks speak.
    const dip = ctx.createBiquadFilter();
    dip.type = 'peaking';
    dip.frequency.value = 1500;
    dip.Q.value = 0.6;
    dip.gain.value = -3.5;
    this.lid = ctx.createBiquadFilter();
    this.lid.type = 'lowpass';
    this.lid.Q.value = 0.5;
    this.mix = ctx.createGain();
    this.trim = ctx.createGain();
    this.enter = ctx.createGain();
    this.enter.gain.value = 0;
    this.trim.connect(this.enter).connect(this.mix).connect(this.lid).connect(dip).connect(this.out).connect(bus);
    this.tone(0, true);
  }

  /** The bed opens the track; the other stems are still being recorded and join in step as they arrive. */
  start() {
    const { ctx, rec } = this;
    rec.stems.bed.then((bed) => {
      if (this.stopped) return;
      this.zero = ctx.currentTime + 0.08;
      this.join('bed', bed);
      this.trim.gain.value = this.balance();
      this.handOver();
      this.enter.gain.setValueAtTime(0, ctx.currentTime);
      this.enter.gain.linearRampToValueAtTime(1, this.zero + 0.02);
      for (const s of STEMS) if (s !== 'bed') rec.stems[s].then((loop) => { if (!this.stopped) this.join(s, loop); }).catch(warn);
    }).catch((e) => {
      if (this.stopped) return;
      warn(e);
      this.handOver();
    });
  }

  /** Start a stem on a bar line, at the place in the tape where the others are. */
  private join(s: Stem, { buffer, power }: Loop) {
    const { ctx } = this, score = DUEL_SONGS[this.name], bar = this.step * 16, from = (score.intro.bars + OVERLAP) * bar, long = loopBars(score) * bar;
    const t = this.next(16), src = ctx.createBufferSource(), gain = ctx.createGain();
    let at = t - this.zero;
    if (at >= from + long) at = from + ((at - from) % long);
    gain.gain.value = this.on[s] ? 1 : 0;
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = from;
    src.loopEnd = from + long;
    src.connect(gain).connect(this.trim);
    src.start(t, at);
    this.stems[s] = { src, gain, power };
    if (s !== 'bed' && this.on[s]) this.settle(t);
  }

  private handOver() { const f = this.ready; this.ready = () => undefined; f(); }

  /** Another track is taking over. Gives back what to call when it is ready; a track that never started steps aside at once. */
  yield(): () => void {
    if (this.zero || this.stopped) return () => this.stop();
    const before = this.ready;
    this.ready = () => undefined;
    this.stop();
    return before;
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.handOver();
    const t = this.ctx.currentTime;
    hold(this.out.gain, t);
    this.out.gain.linearRampToValueAtTime(0, t + 0.6);
    for (const s of STEMS) this.stems[s]?.src.stop(t + 0.7);
    this.sting?.src.stop(t + 0.7);
    setTimeout(() => this.out.disconnect(), 1000);
  }

  /** The next multiple of `steps` on the track's grid. */
  private next(steps: number, after = this.ctx.currentTime + SOON) {
    if (!this.zero) return after;
    const unit = steps * this.step;
    return this.zero + Math.max(0, Math.ceil((after - this.zero) / unit - 1e-6)) * unit;
  }

  /** Keeps the loudness near level as stems come and go: a fuller band, not a louder one. */
  private balance() {
    const p = (s: Stem) => this.stems[s]?.power ?? 0, full = FULL * p('bed');
    let now = 0;
    for (const s of STEMS) if (this.on[s]) now += p(s);
    return now ? (full / now) ** 0.38 : 1;
  }

  intensity(k: number) {
    if (k === this.level) return;
    this.level = k;
    this.tone(k);
    let changed = false;
    for (const s of STEMS) {
      const on = k >= ENTER[s] - (this.on[s] ? SLACK : 0);
      if (on === this.on[s]) continue;
      this.on[s] = on;
      changed = true;
      const g = this.stems[s]?.gain.gain;
      if (!g) continue;
      // In: exactly on the bar line. Out: let go over the first beat of the bar.
      const t = this.next(16);
      hold(g, this.ctx.currentTime);
      g.setValueAtTime(g.value, Math.max(this.ctx.currentTime, t - 0.012));
      g.linearRampToValueAtTime(on ? 1 : 0, on ? t : t + this.step * 4);
    }
    if (changed && this.zero) this.settle(this.next(16));
  }

  private settle(t: number) {
    const g = this.trim.gain;
    hold(g, this.ctx.currentTime);
    g.setTargetAtTime(this.balance(), Math.max(this.ctx.currentTime, t - 0.012), 0.03);
  }

  /** Brightness follows intensity all the way, without steps. */
  private tone(k: number, now = false) {
    if (this.hushed || (!now && Math.abs(k - this.toneAt) < 0.04 && k > 0 && k < 2)) return;
    this.toneAt = k;
    const f = brightness(k), p = this.lid.frequency;
    if (now) p.value = f; else { p.cancelScheduledValues(this.ctx.currentTime); p.setTargetAtTime(f, this.ctx.currentTime, 0.5); }
  }

  stinger(which: Stinger) {
    const { ctx } = this, no = ++this.stingNo;
    if (this.stopped || ctx.state !== 'running') return;
    void this.rec.stings.then((all) => {
      // Overtaken by a newer one while the track was still being recorded.
      if (this.stopped || no !== this.stingNo) return;
      // (a knockout stops everything at once; one that comes out of the heartbeat of a finale is the end of the match)
      const loop = which === 'finale', now = ctx.currentTime, late = which !== 'ko' ? 0 : this.hushed ? BEAT.match : BEAT.round;
      const t = this.next(which === 'ko' ? 1 : 4, now + SOON + late), out = late ? now : t, bar = this.step * 16;
      if (this.sting) {
        hold(this.sting.gain.gain, now);
        this.sting.gain.gain.setTargetAtTime(0, out, 0.03);
        this.sting.src.stop(out + 0.3);
      }
      const src = ctx.createBufferSource(), gain = ctx.createGain(), m = this.mix.gain;
      src.buffer = all[which];
      src.loop = loop;
      src.connect(gain).connect(this.out);
      src.start(t);
      this.sting = { src, gain };
      hold(m, now);
      hold(this.lid.frequency, now);
      this.hushed = loop;
      if (loop) {
        // Far away under the heartbeat.
        m.setTargetAtTime(0.16, t, 0.12);
        this.lid.frequency.setTargetAtTime(260, t, 0.12);
        return;
      }
      // The band stops for the hit and comes back in on a bar line.
      const back = this.next(16, t + (STING_BARS[which] - 0.3) * bar);
      m.setTargetAtTime(which === 'roundStart' ? 0.1 : 0, out, 0.015);
      m.setValueAtTime(which === 'roundStart' ? 0.1 : 0, back - 0.02);
      m.linearRampToValueAtTime(1, back);
      this.toneAt = this.level;
      this.lid.frequency.setTargetAtTime(brightness(this.level), t, 0.05);
    }).catch(() => undefined);
  }
}

/** Stop a parameter where it is now and forget what was planned. */
function hold(p: AudioParam, t: number) {
  const v = p.value;
  p.cancelScheduledValues(t);
  p.setValueAtTime(v, t);
}
