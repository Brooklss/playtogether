/**
 * How the fight feels to the place it happens in. The stages do not read the
 * simulation themselves: this turns the state and its events into a handful
 * of smooth numbers they can hang light, weather and machinery on.
 *
 *   calm    0  the round is young
 *   tense   1  somebody is below 40% health, or the clock is below 25 s
 *   climax  2  the deciding round, or both are below 40%
 *
 * Within a round it only ever gets worse; a new round starts over.
 */
import * as THREE from 'three';
import type { DuelEvent, DuelState } from '../sim/types';

const LOW = 0.4, LATE = 25 * 60;

export class Mood {
  /** Where the fight stands: 0, 1 or 2. */
  level = 0;
  /** The same, moving smoothly. */
  heat = 0;
  /** Crown Art: 0…1 while it goes on, its colour, how far its wave has run and from where. */
  crown = 0; crownR = -20; crownX = 0; crownWho = 0;
  readonly crownC = new THREE.Color();
  /** Seconds since the last knockout, Crown Art and round start (large = long ago). */
  koAge = 99; crownAge = 99; fightAge = 99; endAge = 99;
  /** Health of both, 0…1, as shown on screens (follows softly), and how excited everybody is. */
  readonly hp = new Float32Array([1, 1]);
  loud = 0;
  /** Side that won the match, once it is over. */
  winner = -1;
  over = false;
  /** How far a Crown Art takes the stage over: all the way, or less when a knockout goes off at the same moment. */
  private crownTop = 1;
  /** The finale's silence, 0…1 (set by the view). */
  hush = 0;
  /** Development only: hold a level (−1 = follow the fight). */
  force = -1;

  constructor(private colours: [THREE.Color, THREE.Color], private roundsToWin = 2) {}

  event(e: DuelEvent, s: DuelState) {
    switch (e.type) {
      case 'crownArt': this.crownTop = 1; this.crownAge = 0; this.crownR = 0; this.crownWho = e.by; this.crownX = s.fighters[e.by].x; this.crownC.copy(this.colours[e.by]); this.loud = 1; break;
      case 'hit': if (!e.blocked) this.loud = Math.min(1, this.loud + (e.heavy ? 0.16 : 0.05) + e.damage / 700); break;
      case 'wallBounce': case 'groundBounce': this.loud = Math.min(1, this.loud + 0.4); break;
      case 'ko': this.koAge = 0; this.loud = 1; break;
      case 'round': this.reset(); break;
      // The crowd loves a show-off, a deadlock and anything that goes bang.
      case 'taunt': this.loud = Math.min(1, this.loud + (e.done ? 0.6 : 0.2)); break;
      case 'clash': case 'clashEnd': case 'burst': this.loud = Math.min(1, this.loud + 0.5); break;
      case 'parry': case 'throwEscape': case 'propGrab': this.loud = Math.min(1, this.loud + 0.15); break;
      case 'propBreak': this.loud = Math.min(1, this.loud + (e.explosion ? 0.7 : 0.35)); break;
      case 'finale': this.loud = 0; break;
      case 'fight': this.fightAge = 0; this.loud = Math.max(this.loud, 0.8); break;
      case 'matchEnd': this.endAge = 0; this.winner = e.winner; this.loud = 1; break;
      default: break;
    }
  }

  /** The last blow of the match: the reactions to a Crown Art and to a knockout at once. */
  erupt(who: number, x: number) { this.crownTop = 0.4; this.crownAge = 0; this.crownR = 0; this.crownWho = who; this.crownX = x; this.crownC.copy(this.colours[who]); this.koAge = 0; this.loud = 1; this.hush = 0; }

  /** The round that settles the match: both are one win away. */
  private deciding(a: number, b: number) { return this.roundsToWin > 1 && a === this.roundsToWin - 1 && b === this.roundsToWin - 1; }

  private reset() { this.level = 0; this.koAge = this.crownAge = this.fightAge = this.endAge = 99; this.crown = 0; this.crownR = -20; this.winner = -1; this.hp[0] = this.hp[1] = 1; }

  update(s: DuelState, dt: number) {
    const [a, b] = s.fighters, ha = a.health / Math.max(1, a.maxHealth), hb = b.health / Math.max(1, b.maxHealth);
    if (s.phase === 'fight') {
      const deciding = this.deciding(a.wins, b.wins), late = s.timer > 0 && s.timer < LATE;
      const now = deciding || (ha < LOW && hb < LOW) ? 2 : ha < LOW || hb < LOW || late ? 1 : 0;
      if (now > this.level) this.level = now;
    } else if (s.phase === 'intro' && this.deciding(a.wins, b.wins)) this.level = 2;
    const to = this.force >= 0 ? this.force : this.level;
    this.heat += (to - this.heat) * (1 - Math.exp(-dt * 1.1));
    this.koAge += dt; this.crownAge += dt; this.fightAge += dt; this.endAge += dt;
    this.over = s.phase === 'matchEnd';
    // The art holds the stage for as long as the move lasts, and a moment more.
    const w = s.fighters[this.crownWho], on = this.crownAge < 1.3 || (this.crownAge < 12 && w.state === 'attack' && w.move === 'crownArt');
    this.crown += ((on ? this.crownTop : 0) - this.crown) * (1 - Math.exp(-dt * (on ? 12 : 2.6)));
    if (this.crownAge < 12) this.crownR += dt * (18 + this.crownR * 1.6); else this.crownR = -20;
    if (this.crownR > 400) this.crownR = 400;
    this.loud = Math.max(this.koAge < 3.5 || this.endAge < 9 ? 0.95 : 0.12 + this.heat * 0.14, this.loud - dt * 0.35);
    if (this.hush > 0.05) this.loud *= 1 - 0.9 * this.hush;
    const k = 1 - Math.exp(-dt * 5); this.hp[0] += (ha - this.hp[0]) * k; this.hp[1] += (hb - this.hp[1]) * k;
  }
}
