/**
 * Crownbreakers: the game shell. It connects the simulation (`sim/`), the
 * visuals (`view/`), the HUD and the controls to the platform.
 *
 * Ways to play:
 *  - against the computer: one player, the computer plays the other side.
 *  - two on one keyboard:  both sides are read from this device.
 *  - online:               the host plays side 0 (left), the other player
 *                          side 1. See "Networking" below.
 *
 * Networking, in plain words:
 *  - Both peers run the same deterministic DuelSim, one step per update().
 *  - The guest sends its held buttons every tick, tagged with the tick number,
 *    repeating the last few in each packet, so a lost packet changes nothing.
 *  - The host steps with its own buttons and the guest's buttons for that
 *    tick (if they are late, it keeps using the last ones it had).
 *  - 30 times a second the host sends a snapshot: its tick, the two inputs it
 *    used last, and the whole simulation state (`sim.save()`).
 *  - The guest does not wait: it steps its own copy every tick with its real
 *    buttons and a guess for the host's (the last ones it saw), so its fighter
 *    answers at once. When a snapshot arrives it loads it, then re-runs the
 *    ticks from the snapshot's tick up to its own tick with the buttons it
 *    remembers pressing. Sounds and sparks that already played are not played
 *    again (see `isNewEvent`).
 *  - The guest runs a little ahead of the host (about one round trip), so its
 *    buttons reach the host just in time. If the two clocks drift apart, the
 *    guest skips a step or takes an extra one.
 */
import type { GameContext, GameInstance, PlayerInfo } from '../../platform/types';
import { BinReader, BinWriter, toBytes } from '../../platform/net/codec';
import { FIGHTERS, unpackPick } from './config/fighters';
import { NO_INPUT, packInput, unpackInput, type CpuMemory, type DuelEvent, type DuelState, type FighterInput, type ProjectileKind } from './sim/types';
import { DuelSim } from './sim/duel';
import { cpuInput, newCpuMemory } from './sim/ai';
import { MOVES } from './sim/moves';
import { DuelView, STAGES } from './view/stage';
import { preloadHeroes } from './view/heroes';
import { DuelHud, type MoveListColumn, type SideInfo } from './view/hud';
import { DuelInput, KEY_LABELS, PAD_LABELS, wantsTouch } from './input';

/** Who drives one side on this device. */
type Ctrl = 'local' | 'local2' | 'remote' | 'cpu';

/** Everything both peers must agree on for one match. Sent in every snapshot. */
interface MatchPlan {
  /** Counts up (mod 256) for every new match: rematch, a player joining. */
  serial: number;
  fighters: [number, number];
  outfits: [number, number];
  stage: number;
  roundsToWin: number;
  roundSeconds: number;
  /** Sides the computer plays (it runs on the host). */
  cpu: [boolean, boolean];
  /** The side the online guest plays; NO_GUEST when there is none. */
  guestSide: number;
}

const NO_GUEST = 255;
const SNAP_VERSION = 1;
const SNAP_HEADER = 17;
/** How many past inputs the guest repeats in each packet. */
const INPUT_REDUNDANCY = 8;
/** The longest re-simulation after a snapshot, in ticks. */
const MAX_RESIM = 40;
const RING = 256;
const SIDE_COLORS = ['#ff2d46', '#4cc4ff'];
const CPU_COLOR = '#9aa4b5';
const SKILL: Record<string, number> = { easy: 0.25, normal: 0.6, hard: 1 };
const TOUCH_LABELS = { move: 'Stick ← →', jump: 'Stick ↑', crouch: 'Stick ↓', light: 'Light', heavy: 'Heavy', special: 'Special', block: 'Block' };

export class DuelGame implements GameInstance {
  private sim!: DuelSim;
  private view: DuelView | null = null;
  private viewKey = '';
  private hud!: DuelHud;
  private input = new DuelInput();
  private plan!: MatchPlan;
  private ctrl: [Ctrl, Ctrl] = ['local', 'cpu'];
  /** The side this device's (first) player controls. */
  private mySide: 0 | 1 = 0;
  /** Host: the online guest's peer id. */
  private guestId: string | null = null;
  /** Ticks stepped in this match: the simulation state is "after `tick` steps". */
  private tick = 0;
  private skill = SKILL.normal;
  private cpuMem: [CpuMemory, CpuMemory] = [{}, {}];
  /** Events since the last render, for the view. */
  private pendingEvents: DuelEvent[] = [];
  private disposed = false;

  // Host side of the network.
  /** The guest's inputs by tick (ring buffer): which tick each slot holds, and the packed input. */
  private guestTicks = new Int32Array(RING).fill(-1);
  private guestBytes = new Uint8Array(RING);
  /** The guest input used last; held when the next one is late. */
  private guestHeld = 0;
  /** The two inputs used in the latest step (sent in snapshots). */
  private lastUsed: [number, number] = [0, 0];

  // Guest side of the network.
  /** My own inputs by tick, to re-run ticks after a snapshot. */
  private myTicks = new Int32Array(RING).fill(-1);
  private myBytes = new Uint8Array(RING);
  private lastMine = 0;
  /** False until the first snapshot of this match arrived. */
  private started = false;
  private lastSnapTick = -1;
  /** Guess of the host's input: the last one seen in a snapshot. */
  private hostGuess: FighterInput = NO_INPUT;
  /** Smoothed estimate of the host's tick (as of the latest snapshot), advanced one per update. */
  private hostEst = 0;
  /** Counts snapshot loads; each one starts a new "timeline" for event de-duplication. */
  private timeline = 0;
  /** Recently played events, so re-simulated copies are not played twice. */
  private played: { tick: number; key: string; tl: number }[] = [];

  // Announcer and panels.
  private announced = new Set<string>();
  private matchEndShown = false;
  private touchOn = false;
  private touchCheck = 0;

  constructor(private ctx: GameContext) {}

  // ------------------------------------------------------------------ setup

  async init() {
    const { net, loading, options } = this.ctx;
    this.skill = SKILL[String(options.cpuSkill ?? 'normal')] ?? SKILL.normal;
    this.input.enabled = () => this.ctx.input.enabled;
    this.hud = new DuelHud(this.ctx.hud, () => this.hud.toggleMoves());

    const players = [...net.players()].sort((a, b) => a.joinOrder - b.joinOrder);
    const host = players.find((p) => p.isHost) ?? net.self();
    let plan: MatchPlan;
    if (net.isHost()) {
      const other = players.find((p) => p.id !== net.selfId) ?? null;
      this.mySide = 0;
      this.guestId = other?.id ?? null;
      plan = this.makePlan(0, [net.self(), other], other ? 'online' : String(options.alone ?? 'cpu') === 'couch' ? 'couch' : 'cpu');
    } else {
      // A guess of what the host will send; the first snapshot corrects it if needed.
      this.mySide = 1;
      plan = this.makePlan(0, [host, net.self()], 'online');
    }
    const [a, b] = plan.fighters.map((f) => FIGHTERS[f]?.name ?? '?');
    loading.progress(0.25, `${a} vs ${b}`);
    await preloadHeroes(this.ctx.assets);
    await nextFrame();
    this.newMatch(plan);
    loading.progress(0.9, `${a} vs ${b}`);

    net.on('di', (data: unknown, from: string) => this.onGuestInput(data, from));
    this.ctx.audio.playMusic('boss');
    this.applyTouch();
    this.showControlsHint();
  }

  /**
   * Decide fighters, outfits and stage for a new match. `humans[s]` is the
   * player on side s, or null for the computer / the second keyboard player.
   */
  private makePlan(serial: number, humans: [PlayerInfo | null, PlayerInfo | null], mode: 'online' | 'cpu' | 'couch', keep?: { side: number; fighter: number; outfit: number }): MatchPlan {
    const { options, seed } = this.ctx;
    const n = FIGHTERS.length;
    const fighters: [number, number] = [0, 0];
    const outfits: [number, number] = [0, 0];
    const free: number[] = [];
    for (const s of [0, 1] as const) {
      const p = humans[s];
      if (keep && keep.side === s) { fighters[s] = keep.fighter; outfits[s] = keep.outfit; }
      else if (p && !(mode === 'couch' && s === 1)) {
        const pick = unpackPick(p.look, mix(seed, s + 1) % n);
        fighters[s] = pick.fighter;
        outfits[s] = pick.outfit;
      } else free.push(s);
    }
    // The computer's fighter (also player 2's on one keyboard): the option, or random and different.
    for (const s of free) {
      const other = fighters[1 - s];
      const opt = String(options.cpuFighter ?? 'random');
      const fixed = Number(opt);
      if (opt !== 'random' && Number.isInteger(fixed) && fixed >= 0 && fixed < n) fighters[s] = fixed;
      else {
        const r = mix(seed + serial * 131, 11) % Math.max(1, n - 1);
        fighters[s] = n > 1 && r >= other ? r + 1 : r;
      }
      outfits[s] = 0;
    }
    // Same fighter in the same clothes on both sides: dress side 1 differently.
    if (fighters[0] === fighters[1] && outfits[0] === outfits[1] && outfits[1] !== 3) outfits[1] = outfits[1] === 0 ? 1 : 0;

    const stageCount = Math.max(1, STAGES.length);
    const stageOpt = String(options.stage ?? 'random');
    const stage = stageOpt === 'random' || !Number.isInteger(Number(stageOpt)) ? mix(seed + serial * 977, 3) % stageCount : Math.max(0, Math.min(stageCount - 1, Number(stageOpt)));
    // The online guest sits opposite the host; the computer sits opposite me.
    const hostSide = this.ctx.net.isHost() ? this.mySide : 1 - this.mySide;
    const other = 1 - this.mySide;
    return {
      serial: serial & 255,
      fighters,
      outfits,
      stage,
      roundsToWin: Math.max(1, Math.min(3, Math.round(Number(options.rounds ?? 2)) || 2)),
      roundSeconds: Number(options.time) === 60 ? 60 : 99,
      cpu: [mode === 'cpu' && other === 0, mode === 'cpu' && other === 1],
      guestSide: mode === 'online' ? 1 - hostSide : NO_GUEST,
    };
  }

  /** Start a match: fresh simulation, view (rebuilt only if the look changed), HUD. */
  private newMatch(plan: MatchPlan) {
    this.plan = plan;
    this.sim = new DuelSim({ fighters: plan.fighters, roundsToWin: plan.roundsToWin, roundSeconds: plan.roundSeconds, seed: (this.ctx.seed + plan.serial * 7919) >>> 0 });
    this.tick = 0;
    this.guestTicks.fill(-1);
    this.myTicks.fill(-1);
    this.guestHeld = 0;
    this.lastUsed = [0, 0];
    this.lastMine = 0;
    this.started = this.ctx.net.isHost();
    this.lastSnapTick = -1;
    this.hostGuess = NO_INPUT;
    this.played = [];
    this.pendingEvents = [];
    this.announced.clear();
    this.matchEndShown = false;
    this.cpuMem = [newCpuMemory((this.ctx.seed ^ 0x51) + plan.serial), newCpuMemory((this.ctx.seed ^ 0xa3) + plan.serial)];
    this.updateCtrl();

    const colors = this.sideColors();
    const key = `${plan.fighters}|${plan.outfits}|${plan.stage}|${colors}|${plan.roundsToWin}`;
    if (!this.view || key !== this.viewKey) {
      this.view?.dispose();
      this.view = new DuelView(this.ctx.render, { fighters: plan.fighters, outfits: plan.outfits, colors, stage: plan.stage, roundsToWin: plan.roundsToWin });
      this.viewKey = key;
    }
    this.hud.hidePanel();
    this.hud.clearAnnounce();
    this.refreshSides();
  }

  /** Who drives each side on this device, from the plan. */
  private updateCtrl() {
    const p = this.plan;
    const net = this.ctx.net;
    const ctrl: [Ctrl, Ctrl] = ['cpu', 'cpu'];
    for (const s of [0, 1] as const) {
      if (s === this.mySide) ctrl[s] = 'local';
      else if (!net.isHost()) ctrl[s] = 'remote'; // the guest only predicts the host's side
      else if (p.guestSide === s && this.guestId) ctrl[s] = 'remote';
      else if (p.cpu[s]) ctrl[s] = 'cpu';
      else ctrl[s] = 'local2';
    }
    this.ctrl = ctrl;
  }

  private get couch() {
    return this.ctrl.includes('local2');
  }

  private playerOnSide(s: number): PlayerInfo | null {
    const net = this.ctx.net;
    const ps = net.players();
    if (this.ctrl[s] === 'local') return net.self();
    if (this.ctrl[s] === 'remote') return net.isHost() ? ps.find((p) => p.id === this.guestId) ?? null : ps.find((p) => p.isHost) ?? null;
    return null;
  }

  private sideColors(): [string, string] {
    return [0, 1].map((s) => this.playerOnSide(s)?.color ?? (this.ctrl[s] === 'local2' ? SIDE_COLORS[s] : CPU_COLOR)) as [string, string];
  }

  /** Name plates, the move list and touch controls for the current sides. */
  private refreshSides() {
    const sides = [0, 1].map((s): SideInfo => {
      const fighter = this.plan.fighters[s];
      const first = FIGHTERS[fighter]?.name.split(' ')[0] ?? 'Fighter';
      const p = this.playerOnSide(s);
      if (this.couch) return { fighter, tag: s === 0 ? 'P1' : 'P2', winnerName: s === 0 ? (p?.name || 'Player 1') : 'Player 2' };
      if (this.ctrl[s] === 'cpu') return { fighter, tag: 'CPU', winnerName: first };
      if (this.ctrl[s] === 'local') return { fighter, tag: 'You', winnerName: p?.name || first };
      return { fighter, tag: short(p?.name || 'Rival'), winnerName: p?.name || first };
    }) as [SideInfo, SideInfo];
    this.hud.setup(sides, this.plan.roundsToWin);

    const cols: MoveListColumn[] = [];
    const touch = this.touchOn;
    for (const s of [0, 1] as const) {
      const c = this.ctrl[s];
      if (c !== 'local' && c !== 'local2') continue;
      const id = FIGHTERS[this.plan.fighters[s]]?.id;
      const keys = this.couch ? KEY_LABELS[s === 0 ? 'p1' : 'p2'] : touch ? TOUCH_LABELS : KEY_LABELS.solo;
      cols.push({ fighter: this.plan.fighters[s], heading: this.couch ? `Player ${s + 1}` : 'Your fighter', moves: (id && MOVES[id]) || null, keys });
    }
    const pad = PAD_LABELS;
    this.hud.buildMoves(cols, `Gamepad${this.couch ? ' (pad 1 = P1, pad 2 = P2)' : ''}: ${pad.move} · ${pad.jump} jump · ${pad.light} light · ${pad.heavy} heavy · ${pad.special} special · ${pad.block} block`);
  }

  private showControlsHint() {
    if (this.couch) {
      this.hud.showHint([
        ['Player 1', 'WASD · F light · G heavy · H special · L-Shift block'],
        ['Player 2', 'Arrows · 1 2 3 or , . / attacks · R-Shift or Enter block'],
        ['Moves', 'Hold Tab'],
      ], 'Two players, one keyboard', true);
      return;
    }
    if (this.touchOn) {
      this.hud.showHint([['Stick', 'move, jump (up), crouch (down)'], ['Dash', 'flick the stick twice'], ['Buttons', 'Light, Heavy, Special, Block'], ['Crown Art', 'down + Special with a full meter']], 'Controls');
      return;
    }
    const k = KEY_LABELS.solo;
    this.hud.showHint([
      ['Move', k.move], ['Jump', k.jump], ['Crouch', k.crouch], ['Dash', 'double tap'],
      ['Light', k.light], ['Heavy', k.heavy], ['Special', k.special], ['Block', k.block],
      ['Crown Art', '↓ + Special, full meter'], ['Moves', 'hold Tab'],
    ], 'Controls');
  }

  /** On-screen controls when one player uses a touch screen (follows the "Touch buttons" setting). */
  private applyTouch() {
    const want = !this.couch && wantsTouch(this.ctx.settings.touchControls);
    if (want === this.touchOn) return;
    this.touchOn = want;
    this.input.buildTouch(want ? this.hud.root : null);
    // An empty platform layout keeps its pause button on touch screens.
    this.ctx.input.setTouchLayout(want ? { steer: false, buttons: [] } : null);
    this.refreshSides();
  }

  // ------------------------------------------------------------------ simulation

  update(_dt: number) {
    if (this.disposed || !this.sim) return;
    if (!this.ctx.net.isHost()) {
      this.guestUpdate();
      return;
    }
    // Paused with nobody else playing: freeze the fight.
    if (!this.ctx.input.enabled && !this.ctrl.includes('remote')) return;
    const inputs: [FighterInput, FighterInput] = [this.inputFor(0), this.inputFor(1)];
    this.lastUsed = [packInput(inputs[0]), packInput(inputs[1])];
    this.stepSim(inputs);
  }

  /** Host / offline: the buttons for side `s` this tick. */
  private inputFor(s: 0 | 1): FighterInput {
    switch (this.ctrl[s]) {
      case 'local': return this.input.read(this.couch ? 'p1' : 'solo');
      case 'local2': return this.input.read('p2');
      case 'cpu': return cpuInput(this.sim.state, s, this.skill, this.cpuMem[s]);
      case 'remote': {
        // The guest's buttons for exactly this tick if we have them, else the last ones used.
        const i = this.tick & (RING - 1);
        if (this.guestTicks[i] === this.tick) this.guestHeld = this.guestBytes[i];
        return unpackInput(this.guestHeld);
      }
    }
  }

  /** One simulation step; its events go to sound and the view. */
  private stepSim(inputs: [FighterInput, FighterInput]) {
    const events = this.sim.step(inputs);
    const t = this.tick++;
    for (const e of events) {
      if (!this.isNewEvent(e, t)) continue;
      this.playEvent(e);
      this.pendingEvents.push(e);
    }
    // If nothing draws for a while (hidden tab), do not let events pile up.
    if (this.pendingEvents.length > 240) this.pendingEvents.splice(0, this.pendingEvents.length - 240);
  }

  /** Guest: step my copy every tick with my real buttons and a guess for the host's. */
  private guestUpdate() {
    if (!this.started) return; // nothing to do until the first snapshot of this match
    // Where should we be? About one round trip ahead of the host's last known tick.
    this.hostEst += 1;
    const lead = this.lead();
    const target = Math.round(this.hostEst) + lead;
    const drift = this.tick - target;
    const steps = drift > 3 ? 0 : drift < -3 ? 2 : 1;
    const mine = this.input.read('solo');
    const b = packInput(mine);
    this.lastMine = b;
    for (let i = 0; i < steps; i++) {
      const slot = this.tick & (RING - 1);
      this.myTicks[slot] = this.tick;
      this.myBytes[slot] = b;
      this.stepSim(this.guestInputs(mine));
    }
    this.sendMyInputs();
  }

  /** The guest's input pair: mine on my side, the guess on the host's side. */
  private guestInputs(mine: FighterInput): [FighterInput, FighterInput] {
    return this.mySide === 0 ? [mine, this.hostGuess] : [this.hostGuess, mine];
  }

  /** How many ticks the guest runs ahead of the host's last snapshot: a round trip plus a margin. */
  private lead() {
    const rtt = Math.max(0, this.ctx.net.ping() || 0);
    return Math.max(2, Math.min(24, Math.round(rtt / (1000 / 60)) + 2));
  }

  /** Guest → host: my last few inputs, newest first. [serial u8][newest tick u32][count u8][inputs…] */
  private sendMyInputs() {
    const newest = this.tick - 1;
    if (newest < 0) return;
    const list: number[] = [];
    for (let t = newest; t >= 0 && list.length < INPUT_REDUNDANCY; t--) {
      const i = t & (RING - 1);
      if (this.myTicks[i] !== t) break;
      list.push(this.myBytes[i]);
    }
    if (!list.length) return;
    const w = new BinWriter(8 + list.length);
    w.u8(this.plan.serial).u32(newest).u8(list.length);
    for (const v of list) w.u8(v);
    this.ctx.net.send('di', w.finish(), this.ctx.net.hostId());
  }

  /** Host: store the guest's inputs by tick. */
  private onGuestInput(data: unknown, from: string) {
    if (!this.ctx.net.isHost() || from !== this.guestId || !this.sim) return;
    const bytes = toBytes(data);
    if (!bytes || bytes.length < 6) return;
    const r = new BinReader(bytes);
    if (r.u8() !== this.plan.serial) return; // meant for an older match
    const newest = r.u32();
    const n = Math.min(r.u8(), r.remaining, 16);
    // Ignore nonsense far ahead (it would overwrite slots we still need).
    if (newest > this.tick + RING - 16) return;
    for (let k = 0; k < n; k++) {
      const t = newest - k;
      const v = r.u8();
      if (t < this.tick) break; // already stepped past it
      const i = t & (RING - 1);
      this.guestTicks[i] = t;
      this.guestBytes[i] = v;
    }
  }

  /**
   * Was this event already played? Only matters on the guest, where re-running
   * ticks after a snapshot produces the same hits again. An event is a repeat
   * if an event of the same kind by the same fighter played within 8 ticks in
   * an earlier timeline (before the latest snapshot load). Repeats within one
   * timeline (a flurry of hits) all play.
   */
  private isNewEvent(e: DuelEvent, tick: number) {
    if (this.ctx.net.isHost()) return true;
    const key = eventKey(e);
    let best = -1, bestD = 9;
    for (let i = 0; i < this.played.length; i++) {
      const r = this.played[i];
      if (r.key !== key || r.tl >= this.timeline) continue;
      const d = Math.abs(r.tick - tick);
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best >= 0) {
      // Same event seen again: it now belongs to this timeline.
      this.played[best].tl = this.timeline;
      this.played[best].tick = tick;
      return false;
    }
    this.played.push({ tick, key, tl: this.timeline });
    if (this.played.length > 64) this.played = this.played.filter((r) => tick - r.tick < 120);
    return true;
  }

  // ------------------------------------------------------------------ sound

  private playEvent(e: DuelEvent) {
    const a = this.ctx.audio;
    switch (e.type) {
      case 'hit':
        if (e.blocked) a.sfx('duelBlock', 0.7);
        else {
          const id = FIGHTERS[this.plan.fighters[e.by]]?.id, blade = id === 'zephyra' || id === 'foldwalker';
          if (e.projectile && id === 'helia') a.sfx('duelBeamHit', 0.75);
          else a.sfx(blade ? 'duelBlade' : e.heavy ? 'duelHeavy' : 'duelLight', Math.min(1, 0.55 + e.damage / 250), e.projectile ? 1.15 : 1);
          if (blade && e.heavy) a.sfx('duelHeavy', 0.5);
          // The tether's bite: the reel starts pulling.
          if (e.projectile && id === 'tessel' && this.sim.state.fighters[1 - e.by].state === 'pulled') a.sfx('duelReel', 0.8);
        }
        break;
      case 'swing': a.sfx('duelWhoosh', 0.6, /heavy/i.test(e.slot) ? 0.75 : 1.1); break;
      case 'special': a.sfx('duelSpecial', 0.7); break;
      case 'crownArt': a.sfx('duelCrown', 0.9); break;
      case 'throw': a.sfx('duelThrow', 0.8); break;
      case 'projectile': { const s = SHOT_SFX[e.kind]; a.sfx(s[0], s[1], 0.95 + ((e.x * 7919) % 1 + 1) % 1 * 0.1); break; }
      case 'impact': { const s = IMPACT_SFX[e.kind]; if (s) a.sfx(s[0], s[1]); break; }
      case 'wallBounce': a.sfx('duelWall', 0.9); break;
      case 'groundBounce': a.sfx('duelGround', 0.85); break;
      case 'jump': a.sfx('jump', 0.25); break;
      case 'land': a.sfx('land', 0.3); break;
      case 'dash': a.sfx('dash', 0.35); break;
      case 'knockdown': a.sfx('duelThud', 0.8); break;
      // Round, Fight, K.O. and the rest come from the state (see watchPhase), so every peer hears them once.
      default: break;
    }
  }

  // ------------------------------------------------------------------ announcer

  /** Announce phase changes of the state on screen. Works the same on every peer. */
  private watchPhase(st: DuelState) {
    const key = (k: string) => `${st.round}:${k}`;
    const once = (k: string) => {
      if (this.announced.has(key(k))) return false;
      this.announced.add(key(k));
      return true;
    };
    // A peer that arrives late skips stale shouts.
    const fresh = st.phaseTicks < (st.phase === 'intro' ? 100 : 45);
    const a = this.ctx.audio;
    const [f0, f1] = st.fighters;
    switch (st.phase) {
      case 'intro':
        if (once('intro') && fresh) {
          const final = this.plan.roundsToWin > 1 && f0.wins === this.plan.roundsToWin - 1 && f1.wins === this.plan.roundsToWin - 1;
          this.hud.announce(final ? 'Final round' : `Round ${st.round}`, '', '#fff', 1300);
          a.sfx('duelBell', 0.8);
        }
        break;
      case 'fight':
        if (once('fight') && fresh) {
          this.hud.announce('Fight!', '', 'var(--accent-hi)', 750);
          a.sfx('duelFight', 0.8);
        }
        break;
      case 'ko':
        if (once('ko') && fresh) {
          if (st.timer <= 0) { this.hud.announce('Time up', '', 'var(--warn)', 1400); a.sfx('duelTimeUp', 0.8); }
          else { this.hud.announce('K.O.', '', '#ff2d46', 1500); a.sfx('duelKo', 0.9); }
        }
        break;
      case 'roundEnd':
        if (once('roundEnd') && fresh) {
          const w = st.roundWinner;
          let big = 'Draw', sub = '', color = '#fff';
          if (w === 0 || w === 1) {
            const f = st.fighters[w];
            big = `${this.winnerName(w)} wins`;
            sub = f.health >= f.maxHealth ? 'Perfect' : '';
            color = SIDE_COLORS[w];
          }
          // Time ran out without a K.O. phase: say so first.
          if (st.timer <= 0 && !this.announced.has(key('ko'))) { sub = sub ? `Time up · ${sub}` : 'Time up'; a.sfx('duelTimeUp', 0.7); }
          this.hud.announce(big, sub, color, 1800);
          a.sfx(w === 2 ? 'duelTimeUp' : 'duelReady', 0.6);
        }
        break;
      case 'matchEnd':
        if (!this.matchEndShown && st.phaseTicks >= 60) this.showMatchEnd(st);
        break;
    }
  }

  private winnerName(side: number) {
    const s = this.hudSide(side);
    return s.winnerName;
  }

  private hudSide(side: number): SideInfo {
    const fighter = this.plan.fighters[side];
    const first = FIGHTERS[fighter]?.name.split(' ')[0] ?? 'Fighter';
    const p = this.playerOnSide(side);
    if (this.couch) return { fighter, tag: '', winnerName: side === 0 ? (p?.name || 'Player 1') : 'Player 2' };
    if (this.ctrl[side] === 'cpu') return { fighter, tag: '', winnerName: first };
    return { fighter, tag: '', winnerName: p?.name || first };
  }

  private showMatchEnd(st: DuelState) {
    this.matchEndShown = true;
    const w: 0 | 1 = st.matchWinner === 0 || st.matchWinner === 1 ? st.matchWinner : st.fighters[0].wins >= st.fighters[1].wins ? 0 : 1;
    this.ctx.audio.sfx('finish', 0.7);
    this.hud.showMatchEnd({
      winner: this.winnerName(w),
      color: SIDE_COLORS[w],
      fighter: this.plan.fighters[w],
      score: `${st.fighters[0].wins} – ${st.fighters[1].wins}`,
      isHost: this.ctx.net.isHost(),
      onRematch: () => this.rematch(),
      onLobby: () => this.ctx.returnToLobby(),
    });
  }

  /** Host: same fighters, same stage, fresh match. The guest follows through the next snapshot. */
  private rematch() {
    if (!this.ctx.net.isHost()) return;
    this.newMatch({ ...this.plan, serial: (this.plan.serial + 1) & 255 });
  }

  // ------------------------------------------------------------------ networking

  /** Host: [header][sim.save()]. Header: version, plan, tick, the two inputs used last. */
  serializeState(): Uint8Array | null {
    if (!this.sim || !this.guestId) return null;
    const p = this.plan;
    const w = new BinWriter(SNAP_HEADER);
    w.u8(SNAP_VERSION).u8(p.serial)
      .u8(p.fighters[0]).u8(p.fighters[1]).u8(p.outfits[0]).u8(p.outfits[1])
      .u8(p.stage).u8(p.roundsToWin).u8(p.roundSeconds)
      .u8((p.cpu[0] ? 1 : 0) | (p.cpu[1] ? 2 : 0)).u8(p.guestSide)
      .u32(this.tick).u8(this.lastUsed[0]).u8(this.lastUsed[1]);
    const head = w.finish();
    const body = this.sim.save();
    const out = new Uint8Array(head.length + body.length);
    out.set(head, 0);
    out.set(body, head.length);
    return out;
  }

  /** Guest: load the host's snapshot and re-run my ticks since then. */
  applyState(data: Uint8Array) {
    if (this.ctx.net.isHost() || !this.sim) return;
    const bytes = toBytes(data);
    if (!bytes || bytes.length < SNAP_HEADER) return;
    const r = new BinReader(bytes);
    if (r.u8() !== SNAP_VERSION) return;
    const plan: MatchPlan = {
      serial: r.u8(), fighters: [r.u8(), r.u8()], outfits: [r.u8(), r.u8()], stage: r.u8(),
      roundsToWin: r.u8(), roundSeconds: r.u8(), cpu: [false, false], guestSide: 0,
    };
    const flags = r.u8();
    plan.cpu = [!!(flags & 1), !!(flags & 2)];
    plan.guestSide = r.u8();
    const snapTick = r.u32();
    const used = [r.u8(), r.u8()];
    if (plan.guestSide !== 0 && plan.guestSide !== 1) return; // the host does not count us in (yet)
    if (plan.fighters.some((f) => f >= FIGHTERS.length)) return;

    // A different match (rematch, someone joined): start it fresh.
    const old = this.plan;
    const same = old.serial === plan.serial && old.fighters[0] === plan.fighters[0] && old.fighters[1] === plan.fighters[1]
      && old.outfits[0] === plan.outfits[0] && old.outfits[1] === plan.outfits[1] && old.stage === plan.stage
      && old.roundsToWin === plan.roundsToWin && old.roundSeconds === plan.roundSeconds && this.mySide === plan.guestSide;
    if (!same) {
      this.mySide = plan.guestSide as 0 | 1;
      this.newMatch(plan);
    } else if (old.cpu[0] !== plan.cpu[0] || old.cpu[1] !== plan.cpu[1]) {
      this.plan = { ...old, cpu: plan.cpu };
      this.refreshSides();
    }
    if (snapTick <= this.lastSnapTick) return; // older than what we have
    this.lastSnapTick = snapTick;

    // The host's clock, smoothed so one late packet does not jerk us around.
    if (!this.started || Math.abs(snapTick - this.hostEst) > 15) this.hostEst = snapTick;
    else this.hostEst += (snapTick - this.hostEst) * 0.1;
    this.hostGuess = unpackInput(used[1 - this.mySide]);

    try {
      this.sim.load(bytes.subarray(SNAP_HEADER));
    } catch (e) {
      console.warn('Crownbreakers: bad snapshot', e);
      return;
    }
    const was = this.tick;
    this.tick = snapTick;
    this.timeline++;
    // Re-run from the snapshot to where we were, with the buttons I pressed then.
    // (Behind the host, or never started: just jump to the snapshot.)
    const to = !this.started || was <= snapTick ? snapTick : Math.min(was, snapTick + MAX_RESIM);
    while (this.tick < to) {
      const i = this.tick & (RING - 1);
      const mine = unpackInput(this.myTicks[i] === this.tick ? this.myBytes[i] : this.lastMine);
      this.stepSim(this.guestInputs(mine));
    }
    this.started = true;
  }

  onPlayerJoin(p: PlayerInfo) {
    const net = this.ctx.net;
    if (!net.isHost() || p.id === net.selfId || !this.sim) return;
    if (this.guestId && net.players().some((q) => q.id === this.guestId)) return; // two players already
    // A new opponent: they take the other side with their own pick, and a new match starts.
    this.guestId = p.id;
    const humans: [PlayerInfo | null, PlayerInfo | null] = [null, null];
    humans[this.mySide] = net.self();
    humans[1 - this.mySide] = p;
    const plan = this.makePlan((this.plan.serial + 1) & 255, humans, 'online', { side: this.mySide, fighter: this.plan.fighters[this.mySide], outfit: this.plan.outfits[this.mySide] });
    plan.stage = this.plan.stage;
    this.newMatch(plan);
    this.applyTouch();
    this.ctx.toast(`${p.name} joined. New match!`);
  }

  onPlayerLeave(p: PlayerInfo) {
    const net = this.ctx.net;
    if (!net.isHost() || p.id !== this.guestId) return;
    this.handOverToCpu(`${p.name} left. The computer takes over.`);
  }

  /** The host left and we are the host now: carry on from our own state, the computer plays their side. */
  onHostChanged() {
    if (!this.ctx.net.isHost() || !this.sim) return;
    this.started = true;
    this.handOverToCpu('The host left. You are playing the computer now.');
  }

  /** The other side's player is gone: the computer plays that side from here on. */
  private handOverToCpu(msg: string) {
    const other = (1 - this.mySide) as 0 | 1;
    this.guestId = null;
    const cpu: [boolean, boolean] = [...this.plan.cpu];
    cpu[other] = true;
    this.plan = { ...this.plan, cpu, guestSide: NO_GUEST };
    this.cpuMem[other] = newCpuMemory((this.ctx.seed ^ 0x77) + this.tick);
    this.updateCtrl();
    this.refreshSides();
    this.ctx.toast(msg);
    // The guest's "waiting for the host" panel becomes the host's panel.
    if (this.matchEndShown) {
      this.matchEndShown = false;
      this.hud.hidePanel();
    }
  }

  // ------------------------------------------------------------------ drawing

  render(frameDt: number, _alpha: number) {
    if (this.disposed || !this.view || !this.sim) return;
    const dt = Math.min(0.1, Math.max(0, frameDt));
    // The "Touch buttons" setting can change from the pause menu; check now and then.
    if (++this.touchCheck % 30 === 0) this.applyTouch();
    const st = this.sim.state;
    this.watchPhase(st);
    const events = this.pendingEvents;
    this.pendingEvents = [];
    this.view.update(st, events, dt);
    this.hud.frame(st, dt, (x, y) => this.view!.project(x, y));
    this.hud.setMovesOpen(this.input.movesHeld);
  }

  dispose() {
    this.disposed = true;
    this.input.dispose();
    this.view?.dispose();
    this.view = null;
    this.hud?.dispose();
    this.ctx.input.setTouchLayout(null);
    this.pendingEvents = [];
    this.played = [];
  }
}

/** What each projectile sounds like when it is made, and when it breaks: recipe name and loudness. */
const SHOT_SFX: Record<ProjectileKind, [string, number]> = {
  boulder: ['duelBoulderFall', 0.8], spike: ['duelSpike', 0.6], knife: ['duelKnife', 0.75], beam: ['duelBeam', 0.8], tether: ['duelTether', 0.8],
  swarm: ['duelTiles', 0.7], hive: ['duelTiles', 1], blast: ['duelCannon', 0.75], rocket: ['duelRocket', 0.55],
};
const IMPACT_SFX: Partial<Record<ProjectileKind, [string, number]>> = {
  boulder: ['duelBoulder', 0.9], spike: ['duelCrumble', 0.35], knife: ['duelTing', 0.6], blast: ['duelBlast', 0.4], rocket: ['duelBlast', 0.65],
};

/** Stable key of an event, for de-duplication after re-simulation. */
function eventKey(e: DuelEvent): string {
  switch (e.type) {
    case 'hit': return `hit${e.by}${e.heavy ? 1 : 0}${e.blocked ? 1 : 0}${e.projectile ? 1 : 0}`;
    case 'swing': return `sw${e.by}${e.slot}`;
    case 'special': return `sp${e.by}${e.slot}`;
    case 'crownArt': return `ca${e.by}`;
    case 'throw': return `th${e.by}`;
    case 'projectile': return `pr${e.owner}${e.kind}`;
    case 'jump': case 'land': case 'dash': case 'knockdown': case 'wallBounce': case 'groundBounce': return `${e.type}${e.who}`;
    case 'impact': return `im${e.kind}`;
    case 'round': return `round${e.n}`;
    case 'ko': return `ko${e.loser}`;
    case 'roundEnd': case 'matchEnd': return `${e.type}${e.winner}`;
    default: return e.type;
  }
}

/** A small integer hash: the same on every peer. */
function mix(a: number, b: number) {
  let x = (a ^ Math.imul((b + 0x9e3779b9) | 0, 0x85ebca6b)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
}

function short(name: string) {
  return name.length > 12 ? `${name.slice(0, 11)}…` : name;
}

function nextFrame() {
  return new Promise<void>((r) => setTimeout(r, 0));
}
