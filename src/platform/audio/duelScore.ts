/**
 * The Crownbreakers score: five original pieces, written as data. Each one is
 * four stems of the same length that always run together:
 *
 *  - bed    always playing: core beat, simple bass, harmony
 *  - drive  tense: more percussion and a busier bass
 *  - hook   tense: the tune
 *  - peak   climax: counter-melody, harmony to the tune, the biggest drums
 *
 * duelRender.ts turns this into sound, duelMusic.ts plays it.
 *
 * How to read a part (16 steps to a bar, `|` between bars, short patterns repeat):
 *  - drum   X loud, x normal, o soft, . nothing
 *  - bass   r root, R octave up, 3 5 7 chord notes, a step into the next chord, . hold, - silence
 *  - chord  like drum, but . holds and - is silence
 *  - arp    chord note numbers, climbing past the top; any pattern length
 *  - line   note:length, _ is a rest
 *  - harm   follows another line a chord note lower
 */
export const STEMS = ['bed', 'drive', 'hook', 'peak'] as const;
export type Stem = (typeof STEMS)[number];

export interface Part {
  kind: 'drum' | 'bass' | 'chord' | 'arp' | 'line' | 'harm';
  inst: string;
  stem: Stem;
  vol: number;
  pan?: number;
  /** How much goes to the room and to the echo. */
  room?: number; echo?: number;
  /** Lowest MIDI note for bass, chord and arp. */
  low?: number;
  /** The line a `harm` part follows. */
  of?: string;
}

export interface Section { name: string; bars: number; chords: string; play: Record<string, string> }

export interface Sting { chords: [step: number, chord: string][]; line: string }

export interface Score {
  bpm: number;
  key: string;
  scale: string;
  swing: number;
  /** How far the kick pushes the other instruments down, 0..1. */
  pump: number;
  /** Room size 0..1 and level. */
  hall: number; wet: number;
  parts: Record<string, Part>;
  intro: Section;
  loop: Section[];
  /** Instruments and notes of the short hits. */
  sting: { lead: string; stab: string; low: number; start: Sting; ko: Sting; victory: Sting };
}

const x = (n: number, s: string) => Array(n).fill(s).join('|');

export const DUEL_SONGS: Record<string, Score> = {
  // Night city in the rain: plucked bass, brushes, vibraphone, a muted horn.
  'duel-rooftops': {
    bpm: 132, key: 'D minor', scale: 'D E F G A Bb C C#', swing: 0.14, pump: 0.25, hall: 0.6, wet: 0.5,
    parts: {
      kick: { kind: 'drum', inst: 'kickSoft', stem: 'bed', vol: 0.48 },
      snare: { kind: 'drum', inst: 'brush', stem: 'bed', vol: 0.34, room: 0.25 },
      shaker: { kind: 'drum', inst: 'shaker', stem: 'bed', vol: 0.15, pan: -0.3 },
      bass: { kind: 'bass', inst: 'upright', stem: 'bed', vol: 0.36, low: 28 },
      vibes: { kind: 'chord', inst: 'vibes', stem: 'bed', vol: 0.12, low: 57, room: 0.5, echo: 0.25 },
      motif: { kind: 'line', inst: 'vibes', stem: 'bed', vol: 0.2, pan: 0.35, room: 0.5, echo: 0.5 },
      rain: { kind: 'chord', inst: 'softStrings', stem: 'bed', vol: 0.085, low: 50, room: 0.5 },
      rim: { kind: 'drum', inst: 'rim', stem: 'drive', vol: 0.24, pan: 0.3, room: 0.3 },
      ride: { kind: 'drum', inst: 'ride', stem: 'drive', vol: 0.15, pan: 0.25 },
      snare2: { kind: 'drum', inst: 'snareTight', stem: 'drive', vol: 0.36, room: 0.2 },
      walk: { kind: 'bass', inst: 'twangBass', stem: 'drive', vol: 0.32, low: 40 },
      gtr: { kind: 'arp', inst: 'twang', stem: 'drive', vol: 0.16, low: 52, pan: -0.4, echo: 0.35, room: 0.2 },
      horn: { kind: 'line', inst: 'horn', stem: 'hook', vol: 0.34, room: 0.4, echo: 0.2 },
      toms: { kind: 'drum', inst: 'tom', stem: 'peak', vol: 0.4, pan: -0.15, room: 0.3 },
      open: { kind: 'drum', inst: 'ohat', stem: 'peak', vol: 0.13, pan: 0.2 },
      spicc: { kind: 'arp', inst: 'spiccato', stem: 'peak', vol: 0.21, low: 62, pan: 0.3, room: 0.35 },
      horn2: { kind: 'harm', of: 'horn', inst: 'horn', stem: 'peak', vol: 0.2, pan: -0.3, room: 0.4 },
      counter: { kind: 'line', inst: 'strings', stem: 'peak', vol: 0.2, room: 0.4 },
    },
    intro: { name: 'intro', bars: 4, chords: 'Dm9 Dm9 Bbmaj7 A7', play: {
      shaker: 'x.o.x.o.x.o.x.oo', rain: 'x...............', vibes: x(3, '......x...-.....') + '|......x...x.x.-.',
      bass: 'r.....----------|r.....--------5.|r.....--------5.|r...r...5...a...', motif: '_:16|_:8 A5:2 F5:2 E5:4|_:16|_:8 E5:2 G5:2 A5:4',
      snare: x(3, '................') + '|........o.o.xxXX', kick: x(2, '................') + '|X...............|X.......X.......',
    } },
    loop: [
      { name: 'A', bars: 8, chords: 'Dm9 Dm9 Gm7 Gm7 Bbmaj7 Gm6 Em7b5 A7b9', play: {
        kick: 'X.....x...x.....|X.....x...x..x..', snare: '....x.o...o.x...', shaker: 'x.oox.oox.oox.oo', rain: 'x...............',
        bass: 'r.....5.r...7.5.|r.....r.5...7.a.', vibes: '......x...x.--..', motif: '_:16|_:10 E5:2 F5:2 A5:2|_:16|_:10 D5:2 F5:2 G5:2|_:16|_:10 Bb4:2 D5:2 E5:2|_:16|_:12 C#5:2 E5:2',
        rim: '...x..x...x..x..', ride: 'x...x.x.x...x.x.', snare2: '....X.......X...|....X.......X.o.', walk: 'r.-.r.5.R.-.7.5.|r.-.r.5.3.5.7.a.', gtr: '0.2.3.1.4.2.3.1.',
        horn: '_:2 A4:2 D5:3 E5:1 F5:6 E5:2|C5:3 A4:9 _:4|_:2 G4:2 Bb4:3 D5:1 F5:4 D5:4|C5:2 Bb4:2 G4:8 _:4|_:2 F4:2 A4:3 D5:1 F5:6 G5:2|E5:3 D5:3 Bb4:6 _:4|_:2 Bb4:2 D5:2 E5:2 G5:4 E5:4|F5:2 E5:2 C#5:4 Bb4:2 A4:6',
        toms: x(3, '................') + '|..........x.xxX.', open: '..x...x...x...x.', spicc: '0121032101210321', horn2: '*', counter: 'A5:16|F5:16|D5:16|Bb4:8 D5:8|F5:16|E5:16|D5:8 E5:8|C#5:8 E5:8',
      } },
      { name: 'B', bars: 8, chords: 'Bbmaj7 C6 Am7 Dm7 Gm7 Bbmaj7 Em7b5 A7', play: {
        kick: 'X..x..x.X...x...|X..x..x.X..x..x.', snare: '....x.oo..o.x..o', shaker: 'x.oox.oox.oox.oo', rain: 'x...............',
        bass: 'r..r..5.r..r..5.|r..r..5.R...7.a.', vibes: 'x..-..x...-.x...', motif: '_:32|_:32|_:32|_:32',
        rim: 'x..x..x...x..x..', ride: 'x.x.x.x.x.x.x.x.', snare2: '....X.......X..o|....X..o....X...', walk: 'r.r.R.r.5.r.R.5.|r.r.R.r.5.7.R.a.', gtr: '012432012432',
        horn: 'D5:12 F5:4|E5:10 G5:6|C5:6 E5:2 G5:8|F5:6 E5:2 D5:8|Bb5:6 A5:2 G5:4 F5:4|D5:6 F5:2 A5:8|G5:4 E5:4 D5:4 Bb4:4|C#5:6 E5:2 G5:4 A5:4',
        toms: x(3, 'x..x..x.........') + '|x..x..x.x.x.xxX.', open: '..x...x...x...x.', spicc: '0102030201020302', horn2: '*', counter: x(7, '_:16') + '|_:16',
      } },
      { name: 'break', bars: 4, chords: 'Ebmaj7 Ebmaj7 Dm9 A7', play: {
        kick: 'X.........x.....|X...............', snare: x(3, '............o...') + '|....o...o.o.xxXX', shaker: 'x...o...x...o...', rain: 'x...............',
        bass: 'r.......5.......|r...........a...|r.......5.......|r...3...5...a...', vibes: 'x.....x.....x...', motif: 'G5:4 D5:4 Bb4:8|_:4 G5:4 F5:8|E5:4 A4:4 F5:8|G5:4 E5:4 C#5:8',
        rim: 'x..x..x..x..x.x.', ride: 'o...o...o...o...', gtr: '0-1-2-3-4-3-2-1-',
        horn: '_:48|_:8 A4:4 C#5:4', toms: 'x.....x...x.....|x.....x...x.x.x.', spicc: '0000111122221111', counter: 'G5:16|Bb5:16|A5:16|G5:8 C#6:8',
      } },
      { name: 'C', bars: 8, chords: 'Dm7 F6 Gm7 Bbmaj7 Dm7 Fmaj7 Em7b5 A7b9', play: {
        kick: 'X..x..x.X..x....|X..x..x.X..x..x.', snare: '....X..o....X..o', shaker: 'xoxoxoxoxoxoxoxo', rain: 'x...............',
        bass: 'r..r..r.R..r..5.|r..r..r.5..7..a.', vibes: 'x..x..-.x..x..-.', motif: '_:128',
        rim: '..x..x....x..x..', ride: 'x.x.x.x.x.x.x.x.', snare2: '....X..o.o..X...|....X..o.o..X.oo', walk: 'r.rr..r.R.rr..5.|r.rr..r.5.75..a.', gtr: '3.2.1.2.4.2.1.2.',
        horn: 'D5:3 D5:3 C5:2 D5:3 F5:3 D5:2|C5:3 A4:3 C5:2 D5:8|Bb4:3 D5:3 F5:2 G5:3 F5:3 D5:2|F5:6 D5:2 A4:8|D5:3 D5:3 F5:2 A5:3 G5:3 F5:2|E5:3 C5:3 A4:2 C5:8|D5:3 E5:3 G5:2 Bb5:4 G5:4|A5:4 G5:2 E5:2 C#5:4 E5:4',
        toms: x(3, 'x..x..x...x..x..') + '|x..x..x.x.xxxxX.', open: '..x...x...x...x.', spicc: '0120312003210213', horn2: '*', counter: 'A5:12 G5:4|F5:12 E5:4|D5:12 F5:4|D5:8 F5:8|A5:12 G5:4|A5:12 C6:4|Bb5:8 G5:8|E5:8 C#5:8',
      } },
      { name: 'turn', bars: 4, chords: 'Gm7 Gm7 Em7b5 A7', play: {
        kick: 'X.....x...x.....|X.....x...x.....|X.....x...x.....|X...X...X.X.X...', snare: x(3, '....x.o...o.x...') + '|....x...x.x.xXXX', shaker: 'x.oox.oox.oox.oo', rain: 'x...............',
        bass: 'r.....5.r...7.5.|r.....r.5...7.a.|r.....5.r...7.5.|r...3...5...a...', vibes: '......x...x.--..', motif: '_:10 D5:2 F5:4|_:16|_:10 Bb4:2 E5:4|_:16',
        rim: '...x..x...x..x..', ride: 'x...x.x.x...x.x.', snare2: x(3, '....X.......X...') + '|....X...x.x.XXXX', walk: 'r.-.r.5.R.-.7.5.|r.-.r.5.3.5.7.a.', gtr: '0.2.3.1.4.2.3.1.',
        horn: 'D5:8 Bb4:8|C5:4 D5:4 F5:8|E5:6 D5:2 Bb4:8|A4:4 C#5:4 E5:4 G5:4', toms: x(3, '..........x..x..') + '|x.x.x.x.xxxxXXXX', open: '..x...x...x...x.', spicc: '0121032101210321', horn2: '*', counter: 'G5:16|Bb5:16|G5:16|E5:16',
      } },
    ],
    sting: { lead: 'horn', stab: 'strings', low: 50,
      start: { chords: [[4, 'Dm']], line: 'D4:1 F4:1 A4:2 D5:12' },
      ko: { chords: [[0, 'Dm6']], line: 'A5:1 F5:1 E5:1 D5:13' },
      victory: { chords: [[0, 'Bb'], [8, 'C'], [16, 'D']], line: 'D5:3 F5:3 Bb5:2 G5:3 E5:3 C5:2|F#5:4 A5:12' } },
  },

  // Wrecked street at dusk: down-tuned guitars, big drums in half time that double up when it gets serious.
  'duel-avenue': {
    bpm: 150, key: 'E minor', scale: 'E F F# G A B C D D#', swing: 0, pump: 0.3, hall: 0.35, wet: 0.35,
    parts: {
      kick: { kind: 'drum', inst: 'kickHard', stem: 'bed', vol: 0.56 },
      snare: { kind: 'drum', inst: 'snareBig', stem: 'bed', vol: 0.5, room: 0.3 },
      hat: { kind: 'drum', inst: 'hat', stem: 'bed', vol: 0.18, pan: -0.2 },
      bass: { kind: 'bass', inst: 'growl', stem: 'bed', vol: 0.25, low: 28 },
      chug: { kind: 'chord', inst: 'chug', stem: 'bed', vol: 0.24, low: 40 },
      dusk: { kind: 'chord', inst: 'softStrings', stem: 'bed', vol: 0.1, low: 52, room: 0.4 },
      kick2: { kind: 'drum', inst: 'kickHard', stem: 'drive', vol: 0.42 },
      snare2: { kind: 'drum', inst: 'snareTight', stem: 'drive', vol: 0.44, room: 0.15 },
      hat2: { kind: 'drum', inst: 'hat', stem: 'drive', vol: 0.15, pan: 0.25 },
      gallop: { kind: 'bass', inst: 'growlMid', stem: 'drive', vol: 0.24, low: 40 },
      alarm: { kind: 'arp', inst: 'spiccato', stem: 'drive', vol: 0.17, low: 64, pan: 0.35, room: 0.25 },
      riff: { kind: 'line', inst: 'gtr', stem: 'hook', vol: 0.21, pan: -0.15, room: 0.12 },
      brass: { kind: 'line', inst: 'brass', stem: 'hook', vol: 0.27, pan: 0.12, room: 0.3 },
      taiko: { kind: 'drum', inst: 'taiko', stem: 'peak', vol: 0.42, room: 0.35 },
      crashes: { kind: 'drum', inst: 'crash', stem: 'peak', vol: 0.2, pan: 0.2 },
      high: { kind: 'harm', of: 'brass', inst: 'brass', stem: 'peak', vol: 0.18, pan: -0.35, room: 0.3 },
      low: { kind: 'harm', of: 'riff', inst: 'gtr', stem: 'peak', vol: 0.12, pan: 0.4 },
      counter: { kind: 'line', inst: 'strings', stem: 'peak', vol: 0.24, room: 0.4 },
    },
    intro: { name: 'intro', bars: 4, chords: 'E5 E5 F5 B7', play: {
      dusk: 'x...............', kick: 'X...............|X.........x.....|X.....x...x.....|X..x..x.X.X.X...', snare: x(3, '................') + '|........x.x.xxXX',
      chug: 'X.---.----------|X.---.----x.x.--|X.-X.-X.--------|X.-X.-X.X.X.X.X.', bass: 'r...............|r...............|r..r..r.........|r..r..r.r.r.r...', hat: '................|................|x...x...x...x...|x.x.x.x.x.x.x.x.',
    } },
    loop: [
      { name: 'A', bars: 8, chords: 'E5 E5 F5 E5 E5 E5 G5 F5', play: {
        kick: 'X.x...x...x.....|X.x...x..x....x.', snare: x(3, '........X.......') + '|........X.....xx', hat: 'x...x...x...x...', dusk: 'x...............',
        bass: 'r.rr..r.--r.r.r.|r.rr..r.--5.5.r.', chug: 'X-xX--X---X-x-X-|X-xX--X---X-xxX-',
        kick2: 'x...x..xx...x..x', snare2: '....X.......X...|....X.......X..o', hat2: 'x.xxx.xxx.xxx.xx', gallop: 'r.rrr.rrr.rrR.r5', alarm: '0--0--0--0--0-1-',
        riff: 'E3:2 E3:1 G3:3 E3:2 A3:2 G3:1 E3:3 D3:2|E3:2 E3:1 B3:3 A3:2 G3:4 _:4|F3:2 F3:1 A3:3 F3:2 C4:2 A3:1 F3:3 G3:2|E3:6 _:2 B3:2 A3:2 G3:2 F3:2|E3:2 E3:1 G3:3 E3:2 A3:2 G3:1 E3:3 D3:2|E3:2 E3:1 D4:3 B3:2 A3:4 G3:4|G3:2 G3:1 B3:3 D4:2 G3:2 B3:1 D4:5|F3:2 F3:1 A3:3 C4:2 F4:4 E4:4',
        taiko: 'X..x..x...x.x...|X..x..x...x.xxx.', crashes: 'X...............|................|................|................', low: '*',
        counter: 'B4:12 E5:4|G5:16|F5:12 C5:4|B4:16|E5:12 G5:4|B5:16|D5:12 G5:4|A5:8 C6:8',
      } },
      { name: 'B', bars: 8, chords: 'Am Am Em Em C D F B7', play: {
        kick: 'X.....x.x.x.....|X.....x.x....xx.', snare: x(3, '........X.......') + '|........X...x.xx', hat: 'x.x.x.x.x.x.x.x.', dusk: 'x...............',
        bass: 'r.....r.r.5.R.5.|r.....r.r.r.5.5.', chug: 'X.....X-X-X-....|X.....X-X-X-x-x-',
        kick2: 'x..x..x.x..x..x.', snare2: '....X..o....X..o', hat2: 'x.xxx.xxx.xxx.xx', gallop: 'r-rrr-rrr-rrR-R5', alarm: '0-2-1-2-0-2-1-2-',
        brass: 'A4:6 C5:2 E5:8|D5:3 C5:3 A4:10|G4:6 B4:2 E5:8|F#5:3 E5:3 B4:10|E5:6 G5:2 C5:8|F#5:6 A5:2 D5:8|A5:3 G5:3 F5:2 C5:8|D#5:6 F#5:2 B4:4 A4:4',
        taiko: 'X..x..X..x..x.x.', crashes: 'X...............|................|X...............|................', high: '*',
        counter: 'E5:8 C5:8|A4:8 E5:8|B4:8 G4:8|E5:8 G5:8|G5:8 E5:8|A5:8 F#5:8|C6:8 A5:8|F#5:8 D#5:8',
      } },
      { name: 'break', bars: 4, chords: 'Am C F F', play: {
        kick: 'X...............|X.............x.', snare: x(3, '................') + '|........x.x.xxXX', hat: '................', dusk: 'x...............',
        bass: 'r...............', chug: 'X.......--------',
        hat2: 'x...x...x...x...', gallop: 'r-----r---r-----', alarm: '0-1-2-1-3-2-1-2-', brass: 'A3:12 B3:4|C4:12 E4:4|F4:8 C4:8|A3:8 F3:8',
        taiko: 'X..x..x..x..x.x.|X..x..x..x..xxxx', counter: 'E5:16|G5:16|A5:16|C6:16', crashes: 'X...............|................|................|................',
      } },
      { name: 'C', bars: 8, chords: 'Em C Am F Em C Bb B7', play: {
        kick: 'X.x...x.x.x.....|X.x...x.x.x...x.', snare: x(3, '........X.......') + '|........X..x.xXX', hat: 'x.x.x.x.x.x.x.x.', dusk: 'x...............',
        bass: 'r.r..rr.r.r..r5.', chug: 'X-X--XX-X-X--XX-',
        kick2: 'x...x..xx...x.x.', snare2: '....X.......X..o|....X..o....X.oo', hat2: 'xxxxxxxxxxxxxxxx', gallop: 'rrrrrrRrrrrrRr5r', alarm: '012-012-012-0121',
        brass: 'B4:3 E5:3 G5:6 F#5:2 E5:2|E5:3 C5:3 G4:6 _:2 C5:2|C5:3 E5:3 A5:6 G5:2 E5:2|F5:6 E5:2 C5:8|B4:3 E5:3 G5:4 B5:6|A5:3 G5:3 E5:6 _:4|F5:3 D5:3 Bb4:2 F5:8|F#5:3 D#5:3 B4:2 A5:4 F#5:4',
        riff: 'E3:3 E3:3 E3:2 G3:4 E3:4|C3:3 C3:3 C3:2 E3:4 G3:4|A3:3 A3:3 A3:2 C4:4 A3:4|F3:3 F3:3 F3:2 A3:4 C4:4|E3:3 E3:3 E3:2 G3:4 E3:4|C3:3 C3:3 C3:2 E3:4 G3:4|Bb3:3 Bb3:3 Bb3:2 D4:8|B3:3 B3:3 B3:2 D#4:8',
        taiko: 'X..x..X.x.x..xx.|X..x..X.x.xxxxx.', crashes: 'X...............|................|X...............|................', high: '*',
        counter: 'G5:8 B5:8|G5:8 E5:8|E5:8 C6:8|A5:8 F5:8|G5:8 E5:8|C6:8 G5:8|D5:8 F5:8|D#5:8 F#5:8',
      } },
      { name: 'turn', bars: 4, chords: 'E5 F5 E5 B7', play: {
        kick: 'X..x..x.........|X..x..x.........|X..x..x.........|X..x..x.X.X.X.X.', snare: x(3, '........X.......') + '|........X.x.XXXX', hat: 'x...x...x...x...', dusk: 'x...............',
        bass: 'r..r..r.--------|r..r..r.--------|r..r..r.--------|r..r..r.r.5.r.5.', chug: 'X.-X.-X.--------|X.-X.-X.--------|X.-X.-X.--------|X.-X.-X.X.X.X.X.',
        kick2: '........x...x...', snare2: x(3, '............X...') + '|....X...X.X.XXXX', hat2: 'x.xxx.xxx.xxx.xx', gallop: '--------r.rrR.r5', alarm: '--------0-1-0-1-',
        riff: 'E4:2 E4:1 G4:3 E4:2 B4:8|F4:2 F4:1 A4:3 F4:2 C5:8|E4:2 E4:1 G4:3 B4:2 E5:8|D#5:4 B4:4 F#4:4 A4:4',
        taiko: 'x..x..X.x.x.x.x.|x..x..X.x.xxxxxx', crashes: 'X...............|................|................|................', low: '*', counter: '_:8 E5:8|_:8 A5:8|_:8 G5:8|F#5:8 A5:8',
      } },
    ],
    sting: { lead: 'brass', stab: 'gtr', low: 40,
      start: { chords: [[0, 'E5'], [3, 'E5'], [6, 'E5']], line: 'E4:3 G4:3 B4:10' },
      ko: { chords: [[0, 'E5']], line: 'F5:2 E5:14' },
      victory: { chords: [[0, 'Am'], [8, 'B7'], [16, 'E']], line: 'C5:2 E5:4 A5:2 D#5:2 F#5:4 B5:2|G#5:4 B5:12' } },
  },

  // Research facility: a machine that never blinks. Seven-step sequences over a straight pulse.
  'duel-reactor': {
    bpm: 138, key: 'B minor', scale: 'B C C# D E F# G A', swing: 0, pump: 0.55, hall: 0.5, wet: 0.45,
    parts: {
      kick: { kind: 'drum', inst: 'kickClub', stem: 'bed', vol: 0.53 },
      tick: { kind: 'drum', inst: 'tick', stem: 'bed', vol: 0.22, pan: -0.35 },
      relay: { kind: 'drum', inst: 'metal', stem: 'bed', vol: 0.13, pan: 0.4, room: 0.5, echo: 0.3 },
      bass: { kind: 'bass', inst: 'pulseBass', stem: 'bed', vol: 0.25, low: 28 },
      glass: { kind: 'chord', inst: 'glass', stem: 'bed', vol: 0.13, low: 59, room: 0.5 },
      seq: { kind: 'arp', inst: 'blip', stem: 'bed', vol: 0.2, low: 59, pan: -0.25, echo: 0.35 },
      clap: { kind: 'drum', inst: 'clapCold', stem: 'drive', vol: 0.32, room: 0.25 },
      hat: { kind: 'drum', inst: 'ohat', stem: 'drive', vol: 0.15, pan: 0.15 },
      hat2: { kind: 'drum', inst: 'hat', stem: 'drive', vol: 0.12, pan: -0.2 },
      acid: { kind: 'bass', inst: 'acid', stem: 'drive', vol: 0.21, low: 40, echo: 0.1 },
      lead: { kind: 'line', inst: 'fmLead', stem: 'hook', vol: 0.24, room: 0.25, echo: 0.4 },
      clang: { kind: 'drum', inst: 'metalBig', stem: 'peak', vol: 0.23, pan: -0.3, room: 0.4 },
      roll: { kind: 'drum', inst: 'tomSynth', stem: 'peak', vol: 0.3, pan: 0.2 },
      seq2: { kind: 'arp', inst: 'supersaw', stem: 'peak', vol: 0.17, low: 66, pan: 0.2, echo: 0.2, room: 0.2 },
      lead2: { kind: 'harm', of: 'lead', inst: 'fmLead', stem: 'peak', vol: 0.16, pan: 0.35, echo: 0.3 },
      counter: { kind: 'line', inst: 'strings', stem: 'peak', vol: 0.22, room: 0.4 },
    },
    intro: { name: 'intro', bars: 4, chords: 'Bsus2 Bsus2 Bsus2 F#sus4', play: {
      tick: 'x...x...x...x...|x...x...x...x...|x.x.x.x.x.x.x.x.|x.x.x.x.xxxxxxxx', seq: '0--1--2', glass: 'x...............', relay: '............x...', kick: x(2, '................') + '|X.......X.......|X...X...X.X.XXXX', bass: x(2, '----------------') + '|r-r-r-r-r-r-r-r-|r-r-r-r-rrrrrrrr',
    } },
    loop: [
      { name: 'A', bars: 8, chords: 'Bm Bm Bm Bm Gmaj7 Gmaj7 Em9 F#sus4', play: {
        kick: 'X...X...X...X...', tick: 'x.xxx.xxx.xxx.xx', relay: '...x......x.....|...x......x..x..', glass: 'x...............', seq: '0-2-13-', bass: '-.r.-.r.-.r.-.r.|-.r.-.r.-.r.-r5.',
        clap: '....X.......X...|....X.......X..o', hat: '..x...x...x...x.', hat2: 'x.xxx.xxx.xxx.xx', acid: 'r-rR-r-rr-r5-rR-',
        lead: 'F#5:2 _:1 F#5:2 _:1 D5:2 B4:8|_:4 C#5:2 _:1 D5:2 _:1 F#4:6|F#5:2 _:1 F#5:2 _:1 A5:2 B5:8|A5:3 F#5:3 D5:2 C#5:8|D5:2 _:1 D5:2 _:1 B4:2 G4:8|_:4 A4:2 _:1 B4:2 _:1 F#5:6|G5:2 _:1 G5:2 _:1 F#5:2 E5:8|F#5:3 E5:3 C#5:2 B4:8',
        clang: 'x.....x.....x...|x.....x...x.....', roll: '..........x.x...|..........x.xxx.', seq2: '0-1-2-1-', lead2: '*', counter: 'D5:16|F#5:16|B5:16|A5:8 F#5:8|D5:16|B4:16|G5:16|C#5:8 F#5:8',
      } },
      { name: 'B', bars: 8, chords: 'Em7 Em7 Bm Bm Cmaj7 Cmaj7 F#m7 F#m7', play: {
        kick: 'X...X...X...X...|X...X...X...X.x.', tick: 'x.xxx.xxx.xxx.xx', relay: 'x..x..x.....x...', glass: 'x...............', seq: '01-23', bass: 'r.-r.-r.-r.-r.-.|r.-r.-r.-r.-R.5.',
        clap: '....X.......X...', hat: '..x...x...x...x.', hat2: 'xxxxxxxxxxxxxxxx', acid: 'rr-Rr-rr-Rr-5r7R',
        lead: 'B5:16|G5:10 A5:6|F#5:16|D5:10 E5:6|E5:16|G5:10 B5:6|C#5:16|E5:8 A5:8',
        clang: 'x..x..x..x..x.x.', roll: '....x.....x...x.|....x.....xxxxx.', seq2: '0121', lead2: '*', counter: 'G5:8 E5:8|D5:8 B4:8|D5:8 B4:8|F#5:8 D5:8|G5:8 E5:8|B5:8 G5:8|A5:8 F#5:8|C#5:8 E5:8',
      } },
      { name: 'break', bars: 4, chords: 'Cmaj7 Cmaj7 Bm F#sus4', play: {
        kick: x(3, 'X...............') + '|X...X...X.X.XXXX', tick: 'x.......x.......', relay: '..x..x..x..x..x.', glass: 'x...............', seq: '0--2--1--3-', bass: 'r...............|r...............|r...............|r-r-r-r-rrrrrrrr',
        hat2: 'x...x...x...x...|x...x...x...x...|x.x.x.x.x.x.x.x.|xxxxxxxxxxxxxxxx', acid: 'r---R---r---5---', lead: 'B5:4 _:12|G5:4 _:12|F#5:4 _:12|C#5:4 _:4 F#5:4 _:4',
        clang: 'X.......x.......', seq2: '0-1-2-3-2-1-', counter: 'E5:16|G5:16|F#5:16|B5:8 C#6:8',
      } },
      { name: 'C', bars: 8, chords: 'Bm Bm Em7 G Bm D Cmaj7 F#m7', play: {
        kick: 'X...X...X...X...|X...X...X..xX...', tick: 'x.xxx.xxx.xxx.xx', relay: '...x..x...x..x..', glass: 'x.......x.......', seq: '0213-21', bass: '-.rr-.rr-.rr-.rR|-.rr-.rr-.rr-.5r',
        clap: '....X.......X...|....X..o....X.o.', hat: '..x...x...x...x.', hat2: 'xxxxxxxxxxxxxxxx', acid: 'rRr5rRr7rRr5r7R5',
        lead: 'B4:2 D5:2 F#5:2 B5:4 A5:2 F#5:4|E5:2 F#5:2 D5:4 C#5:2 B4:6|B4:2 E5:2 G5:2 B5:4 A5:2 G5:4|F#5:2 G5:2 D5:4 B4:8|B4:2 D5:2 F#5:2 B5:4 C#6:2 D6:4|A5:4 F#5:4 D5:8|E5:2 G5:2 B5:4 G5:2 E5:6|C#5:2 E5:2 F#5:4 A5:4 C#6:4',
        clang: 'X..x..x.X..x..x.', roll: '......x...x..x..|......x...x.xxxx', seq2: '0123', lead2: '*', counter: 'F#5:12 D5:4|B4:12 D5:4|G5:12 E5:4|D5:12 G5:4|F#5:12 B5:4|A5:12 F#5:4|G5:12 E5:4|C#5:8 F#5:8',
      } },
      { name: 'turn', bars: 4, chords: 'Bm Bm Cmaj7 F#sus4', play: {
        kick: x(3, 'X...X...X...X...') + '|X..X..X.........', tick: 'x.xxx.xxx.xxx.xx', relay: '...x......x.....|x..x..x..x..x..x', glass: 'x...............', seq: '0-2-13-', bass: '-.r.-.r.-.r.-.r.|-.r.-.r.-.r.-.r.|-.r.-.r.-.r.-.r.|r..r..r.-----r5r',
        clap: x(3, '....X.......X...') + '|....X...x.x.xxXX', hat: '..x...x...x...x.', hat2: 'x.xxx.xxx.xxx.xx', acid: 'r-rR-r-rr-r5-rR-', lead: 'F#5:2 _:1 F#5:2 _:1 D5:2 B4:8|_:16|G5:2 _:1 G5:2 _:1 E5:2 B4:8|C#5:4 F#5:4 B5:8',
        clang: 'x.....x.....x...', roll: '..........x.x...|x.x.x.x.xxxxXXXX', seq2: '0-1-2-1-', lead2: '*', counter: 'B4:16|D5:16|E5:16|F#5:8 C#5:8',
      } },
    ],
    sting: { lead: 'fmLead', stab: 'supersaw', low: 54,
      start: { chords: [[0, 'Bsus2'], [6, 'Bm']], line: 'B4:1 _:1 B4:1 _:1 F#5:2 B5:10' },
      ko: { chords: [[0, 'Bm']], line: 'C6:1 B5:1 F#5:1 D5:1 B4:12' },
      victory: { chords: [[0, 'Em'], [8, 'F#'], [16, 'B']], line: 'E5:2 G5:2 B5:4 A#5:4 F#5:4|D#5:2 F#5:2 B5:12' } },
  },

  // Championship arena: brass, organ, claps from the stands and a crowd that shouts back.
  'duel-hall': {
    bpm: 126, key: 'A major (mixolydian turns)', scale: 'A B C# D E F# G G#', swing: 0.04, pump: 0.3, hall: 0.85, wet: 0.5,
    parts: {
      kick: { kind: 'drum', inst: 'kickHard', stem: 'bed', vol: 0.53 },
      clap: { kind: 'drum', inst: 'clapCrowd', stem: 'bed', vol: 0.32, room: 0.5 },
      hat: { kind: 'drum', inst: 'shaker', stem: 'bed', vol: 0.17, pan: 0.2 },
      bass: { kind: 'bass', inst: 'growl', stem: 'bed', vol: 0.25, low: 28 },
      organ: { kind: 'chord', inst: 'organ', stem: 'bed', vol: 0.14, low: 57, room: 0.35 },
      stands: { kind: 'line', inst: 'organLead', stem: 'bed', vol: 0.16, pan: 0.2, room: 0.5, echo: 0.2 },
      snare: { kind: 'drum', inst: 'snareBig', stem: 'drive', vol: 0.42, room: 0.35 },
      hat2: { kind: 'drum', inst: 'ohat', stem: 'drive', vol: 0.14, pan: -0.2 },
      run: { kind: 'bass', inst: 'growlMid', stem: 'drive', vol: 0.22, low: 40 },
      stabs: { kind: 'chord', inst: 'gtrStab', stem: 'drive', vol: 0.12, low: 52, pan: -0.3, room: 0.2 },
      brass: { kind: 'line', inst: 'brass', stem: 'hook', vol: 0.32, room: 0.4 },
      hey: { kind: 'chord', inst: 'gang', stem: 'peak', vol: 0.15, low: 52, room: 0.6 },
      toms: { kind: 'drum', inst: 'taiko', stem: 'peak', vol: 0.36, room: 0.35 },
      crashes: { kind: 'drum', inst: 'crash', stem: 'peak', vol: 0.19, pan: 0.2 },
      brass2: { kind: 'harm', of: 'brass', inst: 'brass', stem: 'peak', vol: 0.22, pan: -0.35, room: 0.4 },
      sparkle: { kind: 'arp', inst: 'supersaw', stem: 'peak', vol: 0.15, low: 64, pan: 0.3, room: 0.3 },
      counter: { kind: 'line', inst: 'strings', stem: 'peak', vol: 0.2, room: 0.4 },
    },
    intro: { name: 'intro', bars: 4, chords: 'A A D E', play: {
      kick: 'X..x..X.........|X..x..X.........|X..x..X...X.....|X..x..X.X.X.X.X.', clap: x(3, '..........x..x..') + '|..........x.xxxx', organ: x(2, '----------------') + '|x...............|x...............', bass: 'r..r..r.--------', stands: '_:32|D5:4 F#5:4 A5:8|G#5:4 E5:4 B4:8', hat: 'x.x.x.x.x.x.x.x.',
    } },
    loop: [
      { name: 'A', bars: 8, chords: 'A A G D A A F#m E', play: {
        kick: 'X..x..x.X.......|X..x..x.X..x..x.', clap: '....X.......X..x', hat: 'x.o.x.o.x.o.x.o.', bass: 'r..r..r.R...5...|r..r..r.R..5..5.', organ: 'x..x..-.x...-...', stands: '_:12 E5:2 C#5:2|_:16|_:12 D5:2 B4:2|_:16|_:12 E5:2 A5:2|_:16|_:12 A5:2 F#5:2|_:16',
        snare: '....X.......X...|....X..o....X.o.', hat2: '..x...x...x...x.', run: 'r-rrR-r-r-rrR-5-', stabs: 'x-----x---x-----|x-----x---x-x---',
        brass: 'E4:4 A4:3 B4:1 C#5:8|B4:3 A4:3 E4:2 A4:8|D5:4 B4:3 D5:1 G5:8|F#5:3 E5:3 D5:2 A4:8|E4:4 A4:3 B4:1 C#5:4 E5:4|A5:6 G5:2 E5:8|C#5:4 F#5:3 E5:1 C#5:8|B4:3 C#5:3 D5:2 E5:8',
        hey: '----------------|------------X.--', toms: 'X..x..x...x..x..', crashes: 'X...............|................|................|................', brass2: '*', sparkle: '0120312001203120', counter: 'C#5:16|E5:16|D5:16|F#5:16|E5:16|C#5:16|A5:16|G#5:8 B5:8',
      } },
      { name: 'B', bars: 8, chords: 'Bm D A E Bm D F#m E', play: {
        kick: 'X...X...X...X...', clap: '....X.......X...|....X.......X.xx', hat: 'x.o.x.o.x.o.x.o.', bass: 'r...r.5.R...5...|r...r.5.R.5.r...', organ: 'x...............', stands: '_:128',
        snare: x(3, '....X.......X...') + '|....X...x.x.xxXX', hat2: '..x...x...x...x.', run: 'r-r-R-r-r-r-R-5-', stabs: '--x---x---x---x-',
        brass: 'F#5:6 E5:2 D5:8|A5:6 F#5:2 D5:8|E5:6 C#5:2 A4:8|G#4:4 B4:4 E5:8|D5:3 F#5:3 B5:10|A5:6 F#5:2 A5:8|C#6:6 A5:2 F#5:8|G#5:8 B5:8',
        hey: x(3, '----------------') + '|----X.--X.--X.X.', toms: 'x...x.x.x...x.x.', crashes: 'X...............|................|................|................', brass2: '*', sparkle: '0-1-2-1-3-2-1-2-', counter: 'B4:8 D5:8|F#5:8 A5:8|C#5:8 E5:8|B4:8 G#4:8|F#5:8 D5:8|D5:8 F#5:8|A5:8 C#6:8|B5:8 G#5:8',
      } },
      { name: 'break', bars: 4, chords: 'D D E E', play: {
        kick: 'X.....X...X.....|X.....X...X..x..|X.....X...X.....|X...X...X.X.XXXX', clap: '...x....x...x...|...x....x...x.xx', hat: 'x...x...x...x...', bass: 'r---------------', organ: '----------------|----------------|x...............|x...............', stands: 'F#5:3 _:1 D5:4 A4:8|F#5:3 _:1 A5:4 D5:8|G#5:3 _:1 E5:4 B4:8|B5:4 G#5:4 E5:8',
        snare: x(3, '................') + '|x.x.x.x.xxxxXXXX', hat2: '....x.......x...', run: 'r-----r---r-----', stabs: 'x---------------', hey: '--------X.--X.--|--------X.--X.X.', toms: 'x.....x...x.....|x.....x...x.x.x.', counter: 'A5:16|F#5:16|G#5:16|B5:16',
      } },
      { name: 'C', bars: 8, chords: 'A C#m D G A C#m Bm Esus4', play: {
        kick: 'X..x..x.X..x..x.', clap: '....X.......X...|....X..x....X..x', hat: 'xoxoxoxoxoxoxoxo', bass: 'r..r..r.R..r..5.', organ: 'x.......x.......', stands: '_:128',
        snare: '....X.......X...|....X..o....X.oo', hat2: '..x...x...x...x.', run: 'rrr-R-r-rrr-R-5-', stabs: 'x--x--x---x--x--',
        brass: 'A5:6 E5:2 C#5:4 E5:4|G#5:6 E5:2 C#5:8|F#5:6 A5:2 D5:4 F#5:4|G5:4 D5:4 B4:8|A5:6 E5:2 C#5:4 E5:4|B5:6 G#5:2 E5:8|D5:4 F#5:4 B5:4 A5:4|B5:8 A5:4 E5:4',
        hey: '----------------|--------X.--X.--', toms: 'X..x..x.X..x..x.|X..x..x.X..xxxx.', crashes: 'X...............|................|................|................', brass2: '*', sparkle: '0123210301232103', counter: 'C#5:8 A5:8|E5:8 G#5:8|A5:8 F#5:8|D5:8 G5:8|E5:8 C#5:8|G#5:8 E5:8|F#5:8 D5:8|E5:8 B5:8',
      } },
      { name: 'turn', bars: 4, chords: 'D G A E', play: {
        kick: x(3, 'X..x..x.X.......') + '|X..x..x.X.X.X.X.', clap: x(3, '....X.......X..x') + '|....X...x.x.xxxx', hat: 'x.o.x.o.x.o.x.o.', bass: 'r..r..r.R...5...', organ: 'x..x..-.x...-...', stands: '_:12 D5:2 F#5:2|_:12 G5:2 B5:2|_:12 A5:2 E5:2|_:16',
        snare: x(3, '....X.......X...') + '|....X...x.x.XXXX', hat2: '..x...x...x...x.', run: 'r-rrR-r-r-rrR-5-', stabs: 'x-----x---x-----', brass: 'F#5:4 D5:4 A4:8|G5:4 D5:4 B4:8|A4:3 C#5:3 E5:2 A5:8|G#5:4 E5:4 B4:8',
        hey: x(3, '------------X.--') + '|--------X.X.X.X.', toms: x(3, 'X..x..x...x..x..') + '|x.x.x.x.xxxxXXXX', brass2: '*', sparkle: '0120312001203120', counter: 'A5:16|B5:16|C#6:16|B5:16', crashes: 'X...............|................|................|................',
      } },
    ],
    sting: { lead: 'brass', stab: 'organ', low: 57,
      start: { chords: [[0, 'E'], [6, 'A']], line: 'B4:2 E5:2 G#5:2 A5:10' },
      ko: { chords: [[0, 'Am']], line: 'G5:2 E5:2 C5:2 A4:10' },
      victory: { chords: [[0, 'D'], [8, 'E'], [16, 'A']], line: 'D5:3 F#5:3 A5:2 B5:3 G#5:3 E5:2|C#6:4 E5:2 A5:10' } },
  },

  // The locker room: finger snaps, a sure-footed bass and a tune that is already warming up.
  'duel-select': {
    bpm: 112, key: 'F minor (dorian turns)', scale: 'F G Ab Bb C Db D Eb E', swing: 0.16, pump: 0.3, hall: 0.55, wet: 0.45,
    parts: {
      kick: { kind: 'drum', inst: 'kickSoft', stem: 'bed', vol: 0.48 },
      snap: { kind: 'drum', inst: 'snap', stem: 'bed', vol: 0.24, room: 0.4 },
      hat: { kind: 'drum', inst: 'shaker', stem: 'bed', vol: 0.17, pan: 0.25 },
      bass: { kind: 'bass', inst: 'roundBass', stem: 'bed', vol: 0.31, low: 29 },
      keys: { kind: 'chord', inst: 'rhodes', stem: 'bed', vol: 0.17, low: 56, room: 0.35, echo: 0.15 },
      air: { kind: 'chord', inst: 'softStrings', stem: 'bed', vol: 0.07, low: 53, room: 0.4 },
      tune: { kind: 'line', inst: 'pluckLead', stem: 'bed', vol: 0.26, room: 0.3, echo: 0.35 },
      snare: { kind: 'drum', inst: 'snareTight', stem: 'drive', vol: 0.32, room: 0.25 },
      hat2: { kind: 'drum', inst: 'hat', stem: 'drive', vol: 0.12, pan: -0.2 },
      octave: { kind: 'bass', inst: 'pulseMid', stem: 'drive', vol: 0.17, low: 41 },
      arp: { kind: 'arp', inst: 'blip', stem: 'hook', vol: 0.16, low: 60, pan: -0.35, echo: 0.3, room: 0.2 },
      tune2: { kind: 'harm', of: 'tune', inst: 'pluckLead', stem: 'hook', vol: 0.15, pan: 0.35, echo: 0.25 },
      brass: { kind: 'line', inst: 'brass', stem: 'peak', vol: 0.24, room: 0.4 },
      toms: { kind: 'drum', inst: 'tom', stem: 'peak', vol: 0.36, room: 0.25 },
      open: { kind: 'drum', inst: 'ohat', stem: 'peak', vol: 0.13, pan: 0.2 },
    },
    intro: { name: 'intro', bars: 4, chords: 'Fm9 Fm9 Dbmaj7 C7sus4', play: {
      snap: '....x.......x...', keys: 'x.....x.........', air: 'x...............', hat: x(2, '................') + '|x...o...x...o...|x.o.x.o.x.o.x.oo', bass: '----------------|----------r.5.r.|r.......5.......|r.......--5.7.5.', kick: x(2, '................') + '|X...............|X.......x..xx...',
    } },
    loop: [
      { name: 'A', bars: 8, chords: 'Fm9 Bb7 Fm9 Bb7 Dbmaj7 Eb6 Cm7 Cm7', play: {
        kick: 'X......x..x.....|X......x..x..x..', snap: '....x.......x...', hat: 'x.o.x.oox.o.x.oo', keys: '..x...x...--x...', air: 'x...............', bass: 'r..r..-.--r.5.7.|r..r..-.--5.r.5.',
        tune: '_:4 C5:2 Eb5:2 F5:3 Eb5:5|D5:3 C5:3 Ab4:2 Bb4:8|_:4 C5:2 Eb5:2 G5:3 F5:5|F5:3 D5:3 C5:2 Bb4:8|_:4 Ab4:2 C5:2 F5:3 Eb5:5|Eb5:3 C5:3 Bb4:2 G4:8|_:4 G4:2 Bb4:2 Eb5:8|D5:3 C5:3 Bb4:2 G4:8',
        snare: '....X.......X..o', hat2: 'x.xxx.xxx.xxx.xx', octave: 'r-R--r-Rr-R--r5-', arp: '0-2-3-1-', tune2: '*', brass: 'Ab4:12 G4:4|F4:16|Ab4:12 C5:4|D5:16|F5:12 Eb5:4|G4:16|Eb5:16|G4:8 Bb4:8', toms: '..........x..x..|..........x.xxx.', open: '..x...x...x...x.',
      } },
      { name: 'B', bars: 8, chords: 'Dbmaj7 Eb6 Fm7 Fm7 Dbmaj7 Cm7 Bbm7 C7sus4', play: {
        kick: 'X...x...X...x...|X...x...X..xx...', snap: '....x.......x...|....x.......x..x', hat: 'x.o.x.oox.o.x.oo', keys: 'x.....x...x.....', air: 'x...............', bass: 'r...r.5.r...5.7.|r...r.5.R...7.5.',
        tune: 'F5:6 Eb5:2 C5:8|G5:6 F5:2 Eb5:8|Ab5:6 G5:2 F5:4 Eb5:4|C5:12 _:4|F5:6 Eb5:2 Ab4:8|Eb5:6 D5:2 Bb4:8|Db5:6 F5:2 Ab5:8|G5:6 F5:2 C5:8',
        snare: '....X.......X...', hat2: 'x.xxx.xxx.xxx.xx', octave: 'r-r-R-r-r-r-R-5-', arp: '012', tune2: '*', brass: 'Ab4:8 F5:8|Eb5:8 Bb4:8|C5:16|Ab4:8 C5:8|Db5:8 F5:8|G4:8 Eb5:8|F5:8 Db5:8|C5:8 Bb4:8', toms: 'x..x..x.........', open: '..x...x...x...x.',
      } },
      { name: 'break', bars: 4, chords: 'Bbm7 Bbm7 Dbmaj7 C7', play: {
        kick: 'X...............|X.......x.......|X...............|X.......x.x.....', snap: '....x..x....x..x', hat: 'x...o...x...o...', keys: 'x.......x.......', air: 'x...............', bass: 'r...............|r.......--5.7.5.|r...............|r...3...5...7...',
        tune: '_:64', snare: x(3, '................') + '|........x.x.xxXX', hat2: 'x.x.x.x.x.x.x.x.', octave: 'r---R---r---5---', arp: '0-1-2-3-2-1-', brass: 'F4:16|Db5:16|F5:16|E5:8 G5:8', toms: 'x.....x...x.....',
      } },
      { name: 'C', bars: 8, chords: 'Fm9 Fm9 Abmaj7 Bb7 Dbmaj7 Dbmaj7 Eb6 C7', play: {
        kick: 'X..x..x...x.....|X..x..x...x..x..', snap: '....x.......x...|....x..x....x...', hat: 'x.oox.oox.oox.oo', keys: 'x..x..--..x...--', air: 'x...............', bass: 'r..r..r.--5.7.R.|r..r..r.--7.5.r.',
        tune: 'F5:3 C5:3 Ab4:2 C5:8|Eb5:3 C5:3 G4:2 Ab4:8|C5:3 Eb5:3 G5:2 Eb5:8|D5:3 F5:3 Ab5:2 F5:8|F5:3 Db5:3 Ab4:2 C5:8|Eb5:3 F5:3 Ab5:2 F5:8|G5:3 Eb5:3 Bb4:2 C5:8|E5:6 G5:2 Bb5:4 G5:4',
        snare: '....X.......X..o', hat2: 'xxx.xxx.xxx.xxx.', octave: 'rr-rR-r-rr-rR-5-', arp: '0213', tune2: '*', brass: 'Ab4:8 C5:8|G4:8 F4:8|Eb5:8 C5:8|F5:8 D5:8|Db5:8 Ab4:8|F5:8 Db5:8|Bb4:8 G5:8|E5:8 C5:8', toms: 'x..x..x...x.x...', open: '..x...x...x...x.',
      } },
      { name: 'turn', bars: 4, chords: 'Fm9 Fm9 Dbmaj7 C7sus4', play: {
        kick: 'X......x..x.....|X......x..x..x..|X......x..x.....|X.......X.x.x...', snap: x(3, '....x.......x...') + '|....x...x.x.x.xx', hat: 'x.o.x.oox.o.x.oo', keys: '..x...x...--x...', air: 'x...............', bass: 'r..r..-.--r.5.7.|r..r..-.--5.r.5.|r..r..-.--r.5.7.|r...5...7...5...',
        tune: '_:16|_:4 C5:2 Eb5:2 F5:8|Ab4:8 C5:8|Bb4:8 G4:8', snare: x(3, '....X.......X..o') + '|....X...x.x.xxXX', hat2: 'x.xxx.xxx.xxx.xx', octave: 'r-R--r-Rr-R--r5-', arp: '0-2-3-1-', tune2: '*', brass: 'C5:16|Ab4:16|F5:16|C5:8 G5:8', toms: x(3, '..........x..x..') + '|x.x.x.x.x.xxxxXX', open: '..x...x...x...x.',
      } },
    ],
    sting: { lead: 'pluckLead', stab: 'rhodes', low: 56,
      start: { chords: [[0, 'C7sus4'], [4, 'Fm9']], line: 'C5:2 G5:2 F5:12' },
      ko: { chords: [[0, 'Fm']], line: 'Eb5:2 C5:2 Ab4:2 F4:10' },
      victory: { chords: [[0, 'Db'], [8, 'Eb'], [16, 'F']], line: 'F5:4 Ab5:4 G5:4 Bb5:4|A5:16' } },
  },
};

/** The first two loop bars are recorded a second time at the end, so the tape can jump back while nothing changes. */
export const OVERLAP = 2;
/** Recording rate; the stem without drums uses three quarters of it. */
export const RATE = 32000;

/** Length of a sixteenth in seconds: a whole number of samples, so beats and loop points are exact. */
export const stepSeconds = (s: Score) => (Math.round((60 / s.bpm / 4) * (RATE / 4)) * 4) / RATE;
export const loopBars = (s: Score) => s.loop.reduce((n, p) => n + p.bars, 0);
