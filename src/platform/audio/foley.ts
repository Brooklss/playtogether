/**
 * Plays the sounds of duelFoley.ts and duelPlaces.ts: a mixer with a fixed
 * number of voices, a room, a bed, and a stereo place for everything.
 *
 * A "voice" is one event, however many parts it is made of. When all voices
 * are taken, the least important one gives way (the oldest among equals); a
 * newcomer less important than all of them is not played. Every node is taken
 * out of the graph again when its voice ends.
 *
 *   part ─┐                        ┌ pan ┬───────────── dry ─┐
 *   part ─┴ out (fades, loudness) ─┘     └ send ─ room ──────┴ glue ─┐
 *   beds ──────────────────────── bed (dips under big hits) ─────────┴ out ─ effects bus
 */
import { dip, type AudioManager } from './audio';
import type { SoundName } from './duelFoley';
import type { Place, Reaction } from './duelPlaces';
import type { FoleyAsk, FoleyReply } from './foleyWorker';
import { RATE } from './synth';

export type Name = SoundName | Reaction;

// -------------------------------------------------------------------- bank

/** Takes by name; a place's own under `place/name`. Kept for the session, except that only two places are. */
const bank = new Map<string, AudioBuffer[]>();
const asked = new Set<string>(), done = new Set<string>();
/** How long to wait after a worker failed before making another. */
const RETRY_MS = 20000;
const places: Place[] = [];

const toBuffer = (channels: Float32Array[], rate: number) => {
  const b = new AudioBuffer({ numberOfChannels: channels.length, length: channels[0].length, sampleRate: rate });
  channels.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i));
  return b;
};

function ask(key: string, a: FoleyAsk, into: (name: string) => string) {
  if (asked.has(key) || typeof Worker === 'undefined') return;
  asked.add(key);
  const w = new Worker(new URL('./foleyWorker.ts', import.meta.url), { type: 'module' });
  w.onmessage = ({ data }: MessageEvent<FoleyReply>) => {
    if (asked.has(key)) bank.set(into(data.name), data.takes.map((t) => toBuffer(t, data.rate ?? RATE)));
    if (data.last) { done.add(key); w.terminate(); }
  };
  // Without them the fight is silent, not broken. Callers ask again every frame, so wait before
  // another try: a missing file (the site was republished) or a dropped connection must not start a worker per frame.
  w.onerror = (e) => { console.warn('[audio] fight sounds', e.message); w.terminate(); setTimeout(() => asked.delete(key), RETRY_MS); };
  w.postMessage(a);
}

/** Get the sounds ready ahead of time (they are made in a worker, once). */
export function prepareFoley(place?: Place) {
  ask('sounds', { what: 'sounds' }, (n) => n);
  if (!place) return;
  const i = places.indexOf(place);
  if (i >= 0) places.splice(i, 1);
  places.push(place);
  while (places.length > 2) { const old = places.shift()!; asked.delete(`place/${old}`); done.delete(`place/${old}`); for (const k of [...bank.keys()]) if (k.startsWith(`${old}/bed`)) bank.delete(k); }
  ask(`place/${place}`, { what: 'place', place }, (n) => (n.startsWith('bed') ? `${place}/${n}` : n));
}

/** Are they there yet? A place's bed is the last of it to arrive. */
export const foleyReady = (place: Place) => done.has('sounds') && done.has(`place/${place}`);

// ------------------------------------------------------------------- mixer

export interface Part { s: Name; /** Loudness and speed (1 = as made), and seconds to wait. */ g?: number; rate?: number; at?: number }
export interface How {
  g?: number;
  /** −1 (left) … 1. */
  pan?: number;
  /** How much of it goes into the room (0…1). */
  room?: number;
  /** 0 = a footstep … 5 = the last blow of the match. */
  rank?: number;
  /** Sounds with the same key keep at least `gap` seconds between them; one that comes too soon is not played. */
  key?: string; gap?: number;
  /** How unlike two plays are: 1 = the usual ±4 % in pitch and ±1 dB; 0 = always the same. */
  loose?: number;
}

/** At most this many events and sources at once (loops and beds come on top; there are never more than about a dozen). */
const VOICES = 22, SOURCES = 56;

export class Voice {
  left = 0;
  srcs: AudioBufferSourceNode[] = [];
  constructor(readonly name: string, readonly rank: number, readonly born: number, readonly out: GainNode, readonly nodes: AudioNode[]) {}
  /** Let it go over `seconds`, before its time. */
  fade(now: number, seconds = 0.03) {
    const g = this.out.gain; g.cancelScheduledValues(now); g.setValueAtTime(g.value, now); g.linearRampToValueAtTime(0, now + seconds);
    for (const s of this.srcs) try { s.stop(now + seconds + 0.01); } catch { /* already over */ }
  }
}

interface Loop { src: AudioBufferSourceNode; out: GainNode; pan: StereoPannerNode; send: GainNode; g: number; at: number; rate: number; kept: boolean }

export class Foley {
  private ctx: AudioContext | null = null;
  private out!: GainNode; private dry!: GainNode; private bed!: GainNode; private room!: ConvolverNode; private roomIn!: GainNode; private fixed: AudioNode[] = [];
  private voices: Voice[] = [];
  private loops = new Map<string, Loop>();
  private beds: { src: AudioBufferSourceNode; gain: GainNode; g: number }[] = [];
  private last = new Map<string, number>();
  private lastTake = new Map<string, number>();
  private place: Place | null = null;
  private roomOf = '';
  private off = false;
  private quiet = 1;
  /** Counters for checking that nothing leaks: nodes made and taken out again, voices refused and cut short. */
  readonly count = { made: 0, freed: 0, played: 0, refused: 0, stolen: 0, most: 0 };
  /** Development: called with everything that is played. */
  onPlay: ((parts: readonly Part[], how: How) => void) | null = null;

  constructor(private audio: AudioManager) {}

  get nodes() { return this.count.made - this.count.freed; }
  get busy() { return this.voices.length; }
  get looping() { return [...this.loops.keys()]; }
  /** Sounds started on a sleeping context would all go off at once when it wakes. */
  protected get awake() { return this.ctx?.state === 'running'; }
  private get sources() { let n = 0; for (const v of this.voices) n += v.left; return n; }

  /** The graph is built on first use: before the player has touched the page there is no audio context. */
  private ready() {
    if (this.ctx) return true;
    const ctx = this.audio.ctx;
    if (!ctx) return false;
    this.ctx = ctx;
    const gain = (v: number) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    this.out = gain(this.off ? 0 : 1);
    this.dry = gain(1); this.bed = gain(1); this.roomIn = gain(1);
    this.room = new ConvolverNode(ctx, { disableNormalization: true });
    // Holds a flurry together: ten blows on top of each other are hardly louder than two.
    const glue = ctx.createDynamicsCompressor(), trim = gain(GLUE_TRIM), wet = gain(1);
    glue.threshold.value = -14; glue.knee.value = 10; glue.ratio.value = 3.5; glue.attack.value = 0.004; glue.release.value = 0.13;
    this.dry.connect(glue); this.roomIn.connect(this.room).connect(wet).connect(glue); glue.connect(trim).connect(this.out);
    this.bed.connect(this.out); this.out.connect(this.audio.sfxBus);
    this.fixed = [this.out, this.dry, this.bed, this.roomIn, this.room, glue, trim, wet];
    this.count.made += this.fixed.length;
    return true;
  }

  /** Go somewhere: its bed starts as soon as it is there. `null` = leave. */
  enter(place: Place | null) {
    if (place === this.place) return;
    this.place = place;
    const t = this.ctx?.currentTime ?? 0;
    for (const b of this.beds) { b.gain.gain.cancelScheduledValues(t); b.gain.gain.setTargetAtTime(0, t, 0.25); b.src.stop(t + 1.4); this.after(b.src, [b.src, b.gain]); }
    this.beds = [];
    if (place) prepareFoley(place);
    else for (const k of this.loops.keys()) this.drop(k);
  }

  /**
   * Get a place and its echo ready while something else is on screen. Giving
   * the browser a new echo holds the page up for some tens of milliseconds, so
   * it must not wait for the first blow.
   */
  prepare(place: Place) {
    prepareFoley(place);
    this.next = place;
    const look = () => { if (this.next === place && !this.gone && !this.furnish(place)) setTimeout(look, 150); };
    look();
  }
  private next: Place | null = null;
  private gone = false;

  /** Put the echo of a place into the room; false while it is not there yet. */
  private furnish(place: Place) {
    if (this.roomOf === place) return true;
    if (!this.ready()) return false;
    const rate = this.ctx!.sampleRate, key = `room/${place}/${rate}`, have = bank.get(key);
    ask(key, { what: 'room', place, rate }, () => key);
    if (!have) return false;
    this.room.buffer = have[0]; this.roomOf = place;
    return true;
  }

  private after(src: AudioScheduledSourceNode, nodes: AudioNode[]) { src.onended = () => { for (const n of nodes) n.disconnect(); this.count.freed += nodes.length; }; }

  // ---------------------------------------------------------------- one-shots

  play(parts: Part[], how: How = {}): Voice | null {
    if (this.off || !this.ready() || !this.awake) return null;
    const ctx = this.ctx!, now = ctx.currentTime, rank = how.rank ?? 1;
    if (how.key) { const was = this.last.get(how.key); if (was !== undefined && now - was < (how.gap ?? 0.05)) return null; }
    const found = parts.map((p) => ({ p, takes: bank.get(p.s) })).filter((f) => f.takes?.length);
    if (!found.length) return null;
    while (this.voices.length >= VOICES || this.sources + found.length > SOURCES) {
      let weak: Voice | null = null;
      for (const v of this.voices) if (!weak || v.rank < weak.rank || (v.rank === weak.rank && v.born < weak.born)) weak = v;
      if (!weak || weak.rank > rank) { this.count.refused++; return null; }
      weak.fade(now, 0.02); this.voices.splice(this.voices.indexOf(weak), 1); this.count.stolen++;
    }
    if (how.key) this.last.set(how.key, now);
    const loose = how.loose ?? 1, wide = (x: number) => 1 + (Math.random() * 2 - 1) * x * loose;
    const out = ctx.createGain(), pan = ctx.createStereoPanner(), nodes: AudioNode[] = [out, pan];
    out.gain.value = (how.g ?? 1) * wide(0.1);
    pan.pan.value = Math.max(-1, Math.min(1, how.pan ?? 0));
    out.connect(pan).connect(this.dry);
    if (how.room) { const send = ctx.createGain(); send.gain.value = how.room; pan.connect(send).connect(this.roomIn); nodes.push(send); }
    const v = new Voice(parts[0].s, rank, now, out, nodes), together = wide(0.035);
    found.forEach(({ p, takes }, i) => {
      const src = ctx.createBufferSource(), g = ctx.createGain();
      let k = (Math.random() * takes!.length) | 0;
      if (takes!.length > 1 && k === this.lastTake.get(p.s)) k = (k + 1) % takes!.length;
      this.lastTake.set(p.s, k);
      src.buffer = takes![k];
      src.playbackRate.value = (p.rate ?? 1) * together * wide(0.015);
      g.gain.value = p.g ?? 1;
      src.connect(g).connect(out);
      // The parts of a blow never land quite together.
      src.start(now + (p.at ?? 0) + (i ? Math.random() * 0.003 * loose : 0));
      nodes.push(src, g); v.srcs.push(src); v.left++;
      src.onended = () => {
        if (--v.left > 0) return;
        for (const n of nodes) n.disconnect();
        this.count.freed += nodes.length;
        const at = this.voices.indexOf(v); if (at >= 0) this.voices.splice(at, 1);
      };
    });
    this.count.made += nodes.length; this.count.played++;
    this.voices.push(v);
    this.count.most = Math.max(this.count.most, this.voices.length);
    this.onPlay?.(parts, how);
    return v;
  }

  /** Cut a voice short (a swing that has landed). */
  hushVoice(v: Voice | null, seconds?: number) { if (v && v.left > 0 && this.ctx) v.fade(this.ctx.currentTime, seconds); }

  // ------------------------------------------------------------------- loops

  /** Something that lasts: call it every frame while it does. It fades out by itself when the calls stop. */
  keep(key: string, name: Name, how: { g: number; rate?: number; pan?: number; room?: number }) {
    if (this.off || !this.ready() || !this.awake) return;
    const ctx = this.ctx!, now = ctx.currentTime, rate = how.rate ?? 1, at = Math.max(-1, Math.min(1, how.pan ?? 0));
    let l = this.loops.get(key);
    if (!l) {
      const take = bank.get(name)?.[0];
      if (!take) return;
      const src = ctx.createBufferSource(), out = ctx.createGain(), pan = ctx.createStereoPanner(), send = ctx.createGain();
      src.buffer = take; src.loop = true; src.playbackRate.value = rate; out.gain.value = 0; pan.pan.value = at; send.gain.value = how.room ?? 0.2;
      src.connect(out).connect(pan).connect(this.dry); pan.connect(send).connect(this.roomIn);
      src.start(now, Math.random() * take.duration);
      out.gain.setTargetAtTime(how.g, now, 0.025);
      this.count.made += 4;
      this.loops.set(key, (l = { src, out, pan, send, g: how.g, at, rate, kept: true }));
      this.onPlay?.([{ s: name, g: how.g }], { key: `loop:${key}` });
      return;
    }
    l.kept = true;
    if (Math.abs(how.g - l.g) > 0.03 * Math.max(how.g, l.g)) { l.g = how.g; l.out.gain.setTargetAtTime(how.g, now, 0.04); }
    if (Math.abs(at - l.at) > 0.03) { l.at = at; l.pan.pan.setTargetAtTime(at, now, 0.04); }
    if (Math.abs(rate - l.rate) > 0.01) { l.rate = rate; l.src.playbackRate.setTargetAtTime(rate, now, 0.05); }
  }

  private drop(key: string, seconds = 0.05) {
    const l = this.loops.get(key), t = this.ctx!.currentTime;
    if (!l) return;
    this.loops.delete(key);
    l.out.gain.cancelScheduledValues(t); l.out.gain.setTargetAtTime(0, t, seconds); l.src.stop(t + seconds * 7);
    this.after(l.src, [l.src, l.out, l.pan, l.send]);
  }

  /** Once a frame: ends the loops nobody asked for, starts the bed when it has been made, and sets how loud its two layers are. */
  frame(base: number, hot: number) {
    if (!this.ready() || !this.awake) return;
    for (const [k, l] of this.loops) { if (!l.kept) this.drop(k); l.kept = false; }
    const ctx = this.ctx!, place = this.place;
    if (!place) return;
    const now = ctx.currentTime;
    if (this.roomOf !== place) this.furnish(place);
    if (!this.beds.length) {
      const takes = [bank.get(`${place}/bed`)?.[0], bank.get(`${place}/bedHot`)?.[0]];
      if (takes[0] && takes[1]) this.beds = takes.map((t) => {
        const src = ctx.createBufferSource(), gain = ctx.createGain();
        src.buffer = t!; src.loop = true; gain.gain.value = 0;
        src.connect(gain).connect(this.bed); src.start(now, Math.random() * t!.duration);
        this.count.made += 2;
        return { src, gain, g: 0 };
      });
    }
    this.beds.forEach((b, i) => { const g = i ? hot : base; if (Math.abs(g - b.g) > 0.02 * Math.max(g, b.g)) { b.g = g; b.gain.gain.setTargetAtTime(g, now, 0.3); } });
  }

  // --------------------------------------------------------------------- mix

  /** A big hit: the bed dips with the music (see AudioManager.duckMusic) and comes back. `depth` in dB. */
  duck(depth: number, hold: number, back: number) {
    this.audio.duckMusic(depth, hold, back);
    if (!this.ctx) return;
    dip(this.bed.gain, this.ctx.currentTime, 10 ** (-depth / 20) * this.quiet, hold, back, this.quiet);
  }

  /** How loud the bed may be at all: 1 as usual, near 0 in the hush of the finale. */
  hush(k: number) {
    if (k === this.quiet) return;
    this.quiet = k;
    if (!this.ctx) return;
    const t = this.ctx.currentTime, p = this.bed.gain; p.cancelScheduledValues(t); p.setTargetAtTime(k, t, 0.2);
  }

  /** The page is hidden, or the game paused: silent until it is back, and nothing that happens meanwhile is played later. */
  sleep(on: boolean) {
    if (on === this.off) return;
    this.off = on;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t); this.out.gain.setTargetAtTime(on ? 0 : 1, t, on ? 0.04 : 0.15);
    if (on) { for (const k of this.loops.keys()) this.drop(k); for (const v of this.voices.slice()) v.fade(t, 0.1); }
  }

  dispose() {
    this.gone = true;
    this.enter(null);
    const ctx = this.ctx;
    if (!ctx) return;
    for (const v of this.voices.slice()) v.fade(ctx.currentTime, 0.4);
    this.off = true;
    const fixed = this.fixed;
    setTimeout(() => { for (const n of fixed) n.disconnect(); this.count.freed += fixed.length; }, 1800);
  }
}

/** What puts a jab a little above the music and a finisher far above it, at the default volumes (the make-up gain the browser's compressor adds is counted in). */
const GLUE_TRIM = 1.1;
