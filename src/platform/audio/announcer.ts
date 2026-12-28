/**
 * The voice that calls a match, spoken by the browser itself (the Web Speech
 * API). It cannot go through the mixer, so it is told how loud the player
 * wants things and keeps quiet at zero. Where there is no such voice (tests,
 * some phones before the first touch) nothing happens and nothing breaks.
 *
 * One call at a time: a new one takes the place of the last, spoken or still
 * waiting. Waiting is counted in the frames of the game, so a paused match
 * does not talk.
 */
export class Announcer {
  /** How loud the player has effects set, 0…1. Asked at every call. */
  loud: () => number = () => 1;
  private text = '';
  private wait = 0;
  private spoke = false;
  private voice: SpeechSynthesisVoice | null = null;

  /** Say this `after` so many seconds. */
  say(text: string, after = 0) { this.text = text; this.wait = after; }
  /** Forget what has not been said yet. */
  drop() { this.text = ''; }

  /** Once a frame. True when it has just begun to speak. */
  frame(dt: number): boolean {
    if (!this.text || (this.wait -= dt) > 0) return false;
    const text = this.text;
    this.text = '';
    return this.speak(text);
  }

  /** Silent at once. */
  stop() {
    this.text = '';
    if (!this.spoke) return;
    this.spoke = false;
    try { speechSynthesis.cancel(); } catch { /* there was nothing to stop */ }
  }

  private speak(text: string): boolean {
    const loud = this.loud();
    if (!(loud > 0) || typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') return false;
    try {
      if (this.spoke && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      this.voice ??= pick(speechSynthesis.getVoices());
      if (this.voice) u.voice = this.voice;
      u.lang = this.voice?.lang ?? 'en-US'; u.pitch = VOICE.pitch; u.rate = VOICE.rate; u.volume = Math.min(1, loud * VOICE.loud);
      speechSynthesis.speak(u);
      return (this.spoke = true);
    } catch { return false; }
  }
}

/** Deep, unhurried, and a little louder than the effects setting says, to be heard over a fight. */
const VOICE = { pitch: 0.45, rate: 0.85, loud: 1.4 };

/** An English voice that lives on this machine (one from the network comes too late), a man's if the name tells. */
function pick(all: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const mine = all.filter((v) => /^en/i.test(v.lang) && v.localService);
  return mine.find((v) => /\b(male|david|mark|daniel|george|james|guy|alex|fred)\b/i.test(v.name)) ?? mine[0] ?? null;
}
