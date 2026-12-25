/**
 * Crownbreakers: the game shell. It connects the simulation (`sim/`), the
 * visuals (`view/`), the HUD and the controls to the platform.
 *
 * Ways to play:
 *  - against the computer: one player, the computer plays the other side.
 *  - practice:             one player and a sparring partner that follows a
 *                          script (see view/practice.ts).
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
 *  - Before a match both choose their fighters (view/selectflow.ts) and watch the
 *    versus introduction (`launch`). That part runs on small JSON messages of
 *    type 'ds': `hi` and `rdy` (ready to fight) and `c` (cursor) from the guest,
 *    `sel` (the select screen as the host has it) and `go` (the plan of the next
 *    match) from the host. Snapshots are only sent once the fight itself is on,
 *    so somebody who comes in the middle of one goes straight to it.
 *  - The guest runs a little ahead of the host (about one round trip), so its
 *    buttons reach the host just in time. If the two clocks drift apart, the
 *    guest skips a step or takes an extra one.
 */
import type * as THREE from 'three';
import type { RenderCore } from '../../platform/render/renderCore';
import type { GameContext, GameInstance, PlayerInfo } from '../../platform/types';
import { BinReader, BinWriter, toBytes } from '../../platform/net/codec';
import { FIGHTERS, unpackPick } from './config/fighters';
import { NO_INPUT, packInput, unpackInput, type AnimId, type CpuMemory, type DuelEvent, type DuelState, type FighterInput, type MoveDef, type MoveSlot, type ProjectileKind, type PropSkin } from './sim/types';
import { DuelSim } from './sim/duel';
import { cpuInput, newCpuMemory } from './sim/ai';
import { MOVES } from './sim/moves';
import { STAGE_PROPS } from './sim/props';
import { DuelView, STAGES, paintAhead } from './view/stage';
import { cutCostume, preloadHeroes } from './view/heroes';
import { RUNG, STRUCK } from './view/moments';
import { DuelHud, type MoveListColumn, type SideInfo } from './view/hud';
import type { SideKeys } from './view/hudplus';
import { Practice } from './view/practice';
import { MenuInput, SelectFlow, type CursorMessage, type Pick, type Seat, type SelMessage } from './view/selectflow';
import { SelectSet, type Spot } from './view/selectset';
import { DOOR, VersusGraphics, type VersusSide } from './view/versus';
import { PROP_TIMES } from './view/proptimes';
import { DuelInput, KEY_LABELS, PAD_LABELS, wantsTouch } from './input';

// The tool that makes the menus' pictures of heroes and stages: see view/selectpictures.ts.
if (import.meta.env.DEV && typeof window !== 'undefined') void import('./view/selectpictures');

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
  /** Practice against a scripted partner (never online). */
  practice: boolean;
  /** The side the online guest plays; NO_GUEST when there is none. */
  guestSide: number;
}

type Mode = 'online' | 'cpu' | 'couch' | 'practice';
/** The full introduction with close-ups, or the short one over the stage. */
type ShowKind = 'full' | 'sting';
type SetupMessage = SelMessage | CursorMessage | { k: 'hi' } | { k: 'rdy'; n: number } | { k: 'go'; plan: MatchPlan; kind: ShowKind };

const NO_GUEST = 255;
const SNAP_VERSION = 2;
const SNAP_HEADER = 17;
/** How many past inputs the guest repeats in each packet. */
const INPUT_REDUNDANCY = 8;
/** The longest re-simulation after a snapshot, in ticks. */
const MAX_RESIM = 40;
const RING = 256;
const SIDE_COLORS = ['#ff2d46', '#4cc4ff'];
const CPU_COLOR = '#9aa4b5';
const SKILL: Record<string, number> = { easy: 0.25, normal: 0.6, hard: 1 };
/** The three things worth knowing first, for the controls hint. */
const TRICKS: [string, string][] = [['String', 'keep pressing Light, up to three hits'], ['Parry', 'tap Block just before a hit lands'], ['Dodge', 'tap down twice']];
const TOUCH_LABELS = { move: 'Stick ← →', jump: 'Stick ↑', crouch: 'Stick ↓', light: 'Light', heavy: 'Heavy', special: 'Special', block: 'Block' };

/** Each stage has its own score. */
const STAGE_MUSIC = ['duel-rooftops', 'duel-avenue', 'duel-reactor', 'duel-hall'];
const musicFor = (stage: number) => STAGE_MUSIC[stage] ?? 'duel-hall';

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
  /** The grip each side has on the other, as last seen: 0 = none, 1 = holding, 2 = let go. */
  private grip = [0, 0];
  private gripTick = -99;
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

  /** The checklist and the partner's script, in practice only. */
  private practice: Practice | null = null;
  /** What the prompts on the HUD were last written for. */
  private keysKey = '';
  // Sounds read from the state on screen: heartbeat, shoves in a clash, fuses and countdowns.
  private beat = 0; private lastClash = 0; private shoveAt = 0; private dull = false; private beeped = new Map<number, number>();

  // Announcer and panels.
  private announced = new Set<string>();
  private matchEndShown = false;
  private touchOn = false;
  private touchCheck = 0;

  // Before the fight: choosing fighters ('select'), the introduction ('show'), then 'fight'.
  private at: 'select' | 'show' | 'fight' = 'show';
  private mode: Mode = 'cpu';
  /** init() is done. */
  private ready = false;
  /** The line-up of 3D heroes. Built once, kept for the session. */
  private set: SelectSet | null = null;
  private flow: SelectFlow | null = null;
  private menu: MenuInput | null = null;
  private vs: VersusGraphics | null = null;
  /** The match being introduced. */
  private coming: MatchPlan | null = null;
  private comingKind: ShowKind = 'full';
  /** Counts up whenever the way into a match starts over, so that the old one stops. */
  private run = 0;
  /** Waits in game time (they stand still while a match against the computer is paused). */
  private waits: { left: number; skip: boolean; done: () => void }[] = [];
  private skipped = false;
  /** The picture is the stage's (true) or the line-up's. */
  private onStage = false;
  /** What DuelView gave the renderer, to be shown when its time comes. */
  private picture: { scene: THREE.Scene; camera: THREE.PerspectiveCamera; finish: RenderCore['finish']; exposure: number } | null = null;
  /** Host: the guest is ready to fight. */
  private guestReady = false;
  private goBeat = 0;
  /** Guest, while loading: the first thing heard from the host. */
  private heard: SelMessage | { k: 'go'; plan: MatchPlan; kind: ShowKind } | Uint8Array | null = null;
  private hinted = false;
  /** Who the match was made with (see PlayerInfo.token). */
  private rivalToken = '';

  constructor(private ctx: GameContext) {}

  // ------------------------------------------------------------------ setup

  async init() {
    const { net, loading, options } = this.ctx;
    this.skill = SKILL[String(options.cpuSkill ?? 'normal')] ?? SKILL.normal;
    this.input.enabled = () => this.ctx.input.enabled;
    this.hud = new DuelHud(this.ctx.hud, () => this.hud.toggleMoves());
    this.hud.plus.onSound = (name, side, rank) => {
      // Only for whoever plays here: the rival's dials are their business.
      if (this.ctrl[side] !== 'local' && this.ctrl[side] !== 'local2') return;
      if (name === 'ready') this.ctx.audio.sfx('duelReadyTick', 0.5, rank ? 0.84 : 1); else this.ctx.audio.sfx('duelRank', 0.5, 0.8 + rank * 0.1);
    };

    this.hud.root.style.visibility = 'hidden';
    this.vs = new VersusGraphics(this.ctx.hud, () => this.skipShow());
    this.menu = new MenuInput(this.input.enabled, (who, a) => {
      if (this.at === 'select') this.flow?.press(who, a);
      else if (this.at === 'show' && a === 'ok') this.skipShow();
    });
    net.on('di', (data: unknown, from: string) => this.onGuestInput(data, from));
    net.on('ds', (data: unknown, from: string) => this.onSetup(data as SetupMessage, from));

    const practice = net.isHost() && net.players().length < 2 && String(options.alone) === 'practice';
    // On touch screens an empty platform layout gives the pause button.
    if (wantsTouch(this.ctx.settings.touchControls)) this.ctx.input.setTouchLayout({ steer: false, buttons: [] });
    if (!practice) this.ctx.audio.playMusic('duel-select');
    loading.progress(0.15, 'Calling the fighters');
    // A guest may have walked in on a fight, or on an introduction: ask, and give the host a moment to answer.
    const listen = net.isHost() ? null : this.listen();
    await preloadHeroes(this.ctx.assets);
    if (this.disposed) return;
    if (practice) { await this.startPractice(); if (this.disposed) return; loading.progress(0.9, 'Your sparring partner is ready'); await this.warmStage(); if (!this.disposed) this.begin(); return; }
    await listen;
    if (this.disposed) return;

    const early = this.heard;
    if (!net.isHost() && early && !(early instanceof Uint8Array) && early.k === 'go') {
      // The introduction is on already: get the stage ready and join them at the bell.
      this.mySide = early.plan.guestSide === 0 ? 0 : 1;
      this.mode = 'online';
      await nextFrame();
      this.newMatch(early.plan);
      await this.warmStage();
      if (this.disposed) return;
      net.send('ds', { k: 'rdy', n: early.plan.serial }, net.hostId());
      this.begin();
      return;
    }
    if (!net.isHost() && early instanceof Uint8Array) {
      this.mySide = 1; this.mode = 'online';
      await nextFrame();
      this.at = 'fight'; this.ready = true;
      this.applyState(early);
      if (this.sim) { this.begin(); return; }
      this.ready = false; this.at = 'show';
    }
    // Everybody else chooses. One hero per frame: each takes a while the first time (their costume is cut to fit).
    this.set = new SelectSet(this.ctx.render);
    this.ctx.render.hold = true;
    try {
      const n = FIGHTERS.length;
      for (let i = 0; i < n; i++) {
        loading.progress(0.2 + 0.7 * (i / n), `${FIGHTERS[i].name} is on the way`);
        // (a breath between them, for the loading screen and for messages from the other player)
        await new Promise((r) => setTimeout(r, 30));
        if (this.disposed) return;
        this.set.addHero();
      }
      for (let i = 0; ; i++) { await nextFrame(); if (this.disposed) return; if (paintAhead(i)) break; }
      loading.progress(0.92, 'Lights up');
      this.set.show();
      await nextFrame();
      await this.warmSet();
    } finally { this.ctx.render.hold = false; }
    if (this.disposed) return;
    this.ready = true;
    const late = this.heard;
    if (!net.isHost() && late instanceof Uint8Array) { this.at = 'fight'; this.applyState(late); if (this.sim) { this.begin(); return; } this.at = 'show'; }
    this.openFlow(late && !(late instanceof Uint8Array) && late.k === 'sel' ? late.n : 0);
    if (!net.isHost() && late && !(late instanceof Uint8Array)) this.onSetup(late, net.hostId());
    // Draw it once behind the loading screen, so that its first frame costs nothing.
    this.flow?.draw(0);
    this.ctx.render.render(1 / 60);
  }

  // ------------------------------------------------------------------ before the fight

  /** Guest: until the host says where it is (or is clearly still loading itself). */
  private listen() {
    const { net } = this.ctx;
    return new Promise<void>((done) => {
      let n = 0;
      const ask = () => {
        if (this.disposed || this.heard || net.isHost() || n++ >= 10) { clearInterval(timer); done(); return; }
        net.send('ds', { k: 'hi' }, net.hostId());
      };
      const timer = setInterval(ask, 250);
      ask();
    });
  }

  /** Every shader of the line-up, and one drawing of all its textures and meshes, before anybody sees it. */
  private async warmSet() {
    const set = this.set, core = this.ctx.render;
    if (!set) return;
    for (let i = 0; i < FIGHTERS.length; i += 2) { set.point(0, spot(i), true); if (i + 1 < FIGHTERS.length) set.point(1, spot(i + 1), true); }
    set.update(1 / 60);
    await Promise.race([core.warm(set.scene, set.camera).catch(() => {}), new Promise((r) => setTimeout(r, 15000))]);
    if (this.disposed) return;
    core.hold = false;
    // With their mirror images in the floor.
    for (const h of set.heroes) h.lit = 1;
    set.update(1 / 60);
    core.render(1 / 60);
    set.lineUp();
  }

  /** The same for the stage, when somebody goes straight to a fight. */
  private async warmStage() {
    const p = this.picture, core = this.ctx.render;
    if (!p) return;
    core.hold = true;
    try { await Promise.race([core.warm(p.scene, p.camera).catch(() => {}), new Promise((r) => setTimeout(r, 15000))]); } finally { core.hold = false; }
  }

  /** The players in this room and how they play. */
  private seatPlayers() {
    const { net, options } = this.ctx;
    if (!net.isHost()) { this.mode = 'online'; return; }
    const other = [...net.players()].sort((a, b) => a.joinOrder - b.joinOrder).find((p) => p.id !== net.selfId) ?? null;
    this.guestId = other?.id ?? null;
    this.mode = other ? 'online' : String(options.alone ?? 'cpu') === 'couch' ? 'couch' : String(options.alone) === 'practice' ? 'practice' : 'cpu';
  }

  private humans(): [PlayerInfo | null, PlayerInfo | null] {
    const { net } = this.ctx, h: [PlayerInfo | null, PlayerInfo | null] = [null, null];
    h[this.mySide] = net.self();
    h[1 - this.mySide] = net.players().find((p) => p.id !== net.selfId) ?? null;
    return h;
  }

  /** Practice skips all of it: the player's own fighter, straight away. */
  private async startPractice() {
    this.mode = 'practice'; this.mySide = 0; this.guestId = null;
    const plan = this.makePlan(0, [this.ctx.net.self(), null], 'practice');
    this.ctx.audio.prepareMusic(musicFor(plan.stage));
    // The slow parts one by one, so that the loading screen keeps moving.
    for (let i = 0; ; i++) { await nextFrame(); if (paintAhead(i)) break; }
    for (const f of plan.fighters) { await nextFrame(); if (FIGHTERS[f]) cutCostume(FIGHTERS[f]); }
    await nextFrame();
    if (this.disposed) return;
    this.newMatch(plan);
  }

  /** Start choosing (the line-up is on screen). `serial` is that of the match being prepared. */
  private openFlow(serial: number) {
    const { net, options } = this.ctx, host = net.isHost();
    if (!this.plan) this.mySide = host ? 0 : 1;
    this.seatPlayers();
    const other = (1 - this.mySide) as 0 | 1, mode = this.mode;
    const from = this.plan ?? this.makePlan(serial, this.humans(), mode);
    const seats = [0, 1].map((i): Seat => ({
      who: i === this.mySide ? 'local' : mode === 'online' ? 'remote' : mode === 'couch' ? 'local2' : mode === 'practice' ? 'none' : 'cpu',
      fighter: i === other && (mode === 'cpu' || mode === 'practice') ? -1 : from.fighters[i], outfit: from.outfits[i], locked: false,
    })) as [Seat, Seat];
    const opt = Number(options.stage), cpu = Number(options.cpuFighter);
    const fixed = options.stage !== undefined && options.stage !== 'random' && Number.isInteger(opt) ? Math.max(0, Math.min(STAGES.length - 1, opt)) : mode === 'practice' ? from.stage : -1;
    this.flow?.dispose();
    this.menu!.couch = mode === 'couch';
    this.set!.dim = 0;
    this.flow = new SelectFlow(this.ctx, this.set!, { seats, mine: this.mySide, serial, stage: fixed, cpuFighter: options.cpuFighter !== undefined && options.cpuFighter !== 'random' && Number.isInteger(cpu) ? cpu : -1 }, wantsTouch(this.ctx.settings.touchControls));
    this.flow.onStageKnown = (stage) => this.ctx.audio.prepareMusic(musicFor(stage));
    if (fixed >= 0) this.flow.onStageKnown(fixed);
    this.flow.onDone = (picks, stage) => this.launch(this.planOf(serial, picks, stage), 'full');
    this.at = 'select';
    this.onStage = false;
  }

  /** The plan of a match from what was picked. */
  private planOf(serial: number, picks: [Pick, Pick], stage: number): MatchPlan {
    const plan = this.makePlan(serial, this.humans(), this.mode);
    for (const s of [0, 1] as const) if (picks[s].fighter >= 0) { plan.fighters[s] = picks[s].fighter; plan.outfits[s] = picks[s].outfit; }
    plan.stage = stage;
    tellApart(plan);
    return plan;
  }

  /**
   * Back to the fighter select, after a match or in the middle of one. Host (or
   * offline) only; an online guest is taken along. False if it cannot be done now.
   */
  changeFighters(): boolean {
    if (!this.ready || this.at !== 'fight' || !this.ctx.net.isHost()) return false;
    void this.toSelect((this.plan.serial + 1) & 255);
    return true;
  }

  private async toSelect(serial: number, table?: SelMessage) {
    const run = ++this.run, gone = () => run !== this.run || this.disposed;
    this.at = 'show'; this.skipped = false;
    this.coming = null;
    this.vs!.names(-1);
    this.vs!.close('Back to the line-up', 'Choose your fighter');
    await this.wait(DOOR + 0.06);
    if (gone()) return;
    this.hud.root.style.visibility = 'hidden';
    this.hud.hidePanel(); this.hush(false);
    this.ctx.audio.playMusic('duel-select'); this.ctx.audio.setMusicIntensity(0);
    if (!this.set) {
      const set = new SelectSet(this.ctx.render);
      while (!set.addHero()) { await this.wait(0.05); if (gone()) { set.dispose(); return; } }
      this.set = set;
      set.show(); this.onStage = false;
      await this.warmSet();
      if (gone()) return;
    } else { this.set.lineUp(); this.set.show(); this.onStage = false; }
    this.openFlow(serial);
    if (table && this.flow) { this.flow.table(table); this.mySide = this.flow.mine; }
    await this.wait(0.12);
    if (!gone()) this.vs!.open();
  }

  /** Alone (or two on one keyboard), nobody has to wait for the introduction. */
  private skipShow() {
    if (this.at !== 'show' || !this.input.enabled() || !this.alone) return;
    this.skipped = true;
    for (const w of this.waits) if (w.skip) w.left = 0;
  }
  private get alone() { return this.ctx.net.isHost() && !this.guestId; }

  /** Seconds of game time. `skip` = a confirm press cuts it short. */
  private wait(seconds: number, skip = false) {
    if (skip && this.skipped) return Promise.resolve();
    return new Promise<void>((done) => { this.waits.push({ left: seconds, skip, done }); });
  }
  private passTime(dt: number) {
    if (!this.waits.length) return;
    const over = this.waits.filter((w) => (w.left -= dt) <= 1e-6);
    if (!over.length) return;
    this.waits = this.waits.filter((w) => !over.includes(w));
    for (const w of over) w.done();
  }

  private sendGo() {
    this.goBeat = 0.6;
    if (this.ctx.net.isHost() && this.guestId && this.coming) this.ctx.net.send('ds', { k: 'go', plan: this.coming, kind: this.comingKind } satisfies SetupMessage);
  }

  private onSetup(m: SetupMessage, from: string) {
    if (!m || typeof m !== 'object' || this.disposed) return;
    const net = this.ctx.net;
    if (net.isHost()) {
      if (from === net.selfId) return;
      if (m.k === 'hi' && from === this.guestId && this.at === 'show') this.goBeat = 0;
      else if (m.k === 'c' && from === this.guestId) this.flow?.cursor(m);
      else if (m.k === 'rdy' && from === this.guestId && this.coming?.serial === m.n) this.guestReady = true;
      return;
    }
    if (from !== net.hostId() || (m.k !== 'sel' && m.k !== 'go')) return;
    if (!this.ready) { this.heard = m; return; }
    const have = this.at === 'select' ? this.flow!.serial : this.coming?.serial ?? this.plan?.serial ?? -1;
    if (m.k === 'sel') {
      // (already choosing: the host's word goes, whatever we thought we were preparing)
      if (this.at === 'select') { this.flow!.serial = m.n; this.flow!.table(m); this.mySide = this.flow!.mine; this.mode = 'online'; }
      else if (have < 0 || newer(m.n, have)) { if (!this.selecting) { this.selecting = true; void this.toSelect(m.n, m).finally(() => { this.selecting = false; }); } }
      return;
    }
    const plan = m.plan;
    if (!validPlan(plan)) return;
    if (this.at === 'select' ? plan.serial === have || newer(plan.serial, have) : have < 0 || newer(plan.serial, have)) void this.launch(plan, m.kind === 'sting' ? 'sting' : 'full');
  }
  private selecting = false;

  /** The way into a match: doors, the stage is built behind them, the introduction, the fight. */
  private async launch(plan: MatchPlan, kind: ShowKind) {
    const run = ++this.run, gone = () => run !== this.run || this.disposed;
    const { net, audio, render: core } = this.ctx, vs = this.vs!, set = this.set;
    if (!net.isHost()) this.mySide = plan.guestSide === 0 ? 0 : 1;
    this.at = 'show'; this.coming = plan; this.comingKind = kind;
    this.skipped = false; this.guestReady = false;
    this.sendGo();
    if (plan.guestSide !== NO_GUEST) this.rivalToken = net.players().find((p) => p.id !== net.selfId)?.token ?? this.rivalToken;
    audio.prepareMusic(musicFor(plan.stage));
    const full = kind === 'full' && !!set, fresh = !this.view || this.keyOf(plan) !== this.viewKey, name = STAGES[plan.stage]?.name ?? '';
    vs.prepare(this.showSides(plan), plan.stage, plan.roundsToWin, this.alone);
    vs.names(-1);
    if (full || fresh) {
      vs.close('Next bout at', name, plan.stage);
      await this.wait(DOOR + 0.06);
      if (gone()) return;
    }
    this.hud.root.style.visibility = 'hidden';
    this.flow?.dispose(); this.flow = null;

    let warm: Promise<unknown> = Promise.resolve();
    // (the plan may have changed meanwhile: somebody left)
    this.newMatch(this.coming, false);
    if (fresh && this.picture) warm = Promise.race([core.warm(this.picture.scene, this.picture.camera).catch(() => {}), new Promise((r) => setTimeout(r, 15000))]);
    if (full && set) {
      const colours = this.sideColors(), spotOf = (s: number): Spot => ({ fighter: plan.fighters[s], outfit: plan.outfits[s], colour: colours[s], locked: true, light: colours[s] });
      set.dim = 0;
      set.faceOff(spotOf(0), spotOf(1), plan.outfits[0] === plan.outfits[1]);
      // Shaders first: while they are being built the graphics chip stutters, so that happens behind the
      // doors, and so do the first drawings of the stage (meshes and pictures go to the chip then).
      if (fresh) {
        await Promise.race([warm, this.wait(2.5)]);
        if (gone()) return;
        this.showStage();
        await this.wait(0.08);
        if (gone()) return;
      }
      if (this.onStage) { set.show(); this.onStage = false; }
      await this.wait(0.1);
      if (gone()) return;
      // (with reduced motion the shots only cut: the camera stands still and the names fade in)
      for (const s of [0, 1] as const) {
        if (this.skipped) break;
        set.setShot(s ? 'faceB' : 'faceA'); vs.names(s);
        if (vs.shut) vs.open();
        audio.sfx('duelSwishL', 0.7, s ? 0.9 : 1);
        await this.wait(1.15, true);
        if (gone()) return;
      }
      if (!this.skipped) {
        set.setShot('both'); vs.names('both');
        if (vs.shut) vs.open();
        audio.musicStinger('roundStart'); audio.sfx('duelReady', 0.7);
        await this.wait(1.6, true);
        if (gone()) return;
      }
      await warm;
      if (gone()) return;
      vs.names(-1);
      if (!vs.shut) { vs.close('Now fighting at', name, plan.stage); await this.wait(DOOR + 0.06); if (gone()) return; }
      this.showStage();
    } else if (fresh) { this.showStage(); await warm; if (gone()) return; }
    // The first drawings of a new scene are slow: they happen behind the doors.
    if (vs.shut) { await this.wait(0.12); if (gone()) return; }
    if (!net.isHost()) net.send('ds', { k: 'rdy', n: plan.serial }, net.hostId());
    else for (let i = 0; i < 60 && this.guestId && !this.guestReady; i++) { await this.wait(0.1); if (gone()) return; }
    if (!full) {
      if (vs.shut) vs.open();
      vs.names('both', true);
      if (fresh) audio.playMusic(musicFor(plan.stage));
      audio.sfx('duelSwishL', 0.7); audio.musicStinger('roundStart');
      await this.wait(1.5, true);
      if (gone()) return;
      vs.names(-1);
    }
    this.begin();
  }

  /** The bell: from here on the simulation runs. */
  private begin() {
    this.ready = true;
    this.at = 'fight'; this.coming = null;
    if (!this.onStage) this.showStage();
    this.flow?.dispose(); this.flow = null;
    // Presses made during the introduction are not for the fight.
    for (const s of ['solo', 'p1', 'p2'] as const) this.input.read(s);
    this.ctx.audio.playMusic(musicFor(this.plan.stage));
    this.hud.root.style.visibility = '';
    this.applyTouch();
    if (!this.hinted) { this.hinted = true; this.showControlsHint(); }
    this.vs!.names(-1);
    if (this.vs!.shut) this.vs!.open();
  }

  /** Put the stage on screen. */
  private showStage() {
    const p = this.picture, core = this.ctx.render;
    this.onStage = true;
    if (!p) return;
    core.finish = p.finish; core.renderer.toneMappingExposure = p.exposure;
    core.setView(p.scene, p.camera);
  }

  /** Who is on each side, for the introduction (the match itself may not exist yet). */
  private showSides(plan: MatchPlan): [VersusSide, VersusSide] {
    const net = this.ctx.net, rival = net.players().find((p) => p.id !== net.selfId);
    return [0, 1].map((s): VersusSide => {
      const mine = s === this.mySide, online = plan.guestSide !== NO_GUEST;
      return { fighter: plan.fighters[s], light: SIDE_COLORS[s], who: this.mode === 'couch' ? `Player ${s + 1}` : mine ? net.self().name || 'You' : online ? rival?.name ?? 'Rival' : plan.practice ? 'Sparring partner' : 'Computer' };
    }) as [VersusSide, VersusSide];
  }

  /**
   * Decide fighters, outfits and stage for a new match. `humans[s]` is the
   * player on side s, or null for the computer / the second keyboard player.
   */
  private makePlan(serial: number, humans: [PlayerInfo | null, PlayerInfo | null], mode: Mode, keep?: { side: number; fighter: number; outfit: number }): MatchPlan {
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
    tellApart({ fighters, outfits });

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
      cpu: [(mode === 'cpu' || mode === 'practice') && other === 0, (mode === 'cpu' || mode === 'practice') && other === 1],
      practice: mode === 'practice',
      guestSide: mode === 'online' ? 1 - hostSide : NO_GUEST,
    };
  }

  /** Start a match: fresh simulation, view (rebuilt only if the look changed), HUD. */
  private newMatch(plan: MatchPlan, show = true) {
    this.plan = plan;
    this.sim = new DuelSim({ fighters: plan.fighters, roundsToWin: plan.roundsToWin, roundSeconds: plan.roundSeconds, seed: (this.ctx.seed + plan.serial * 7919) >>> 0, stage: plan.stage, practice: plan.practice });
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
    if (show) this.ctx.audio.playMusic(musicFor(plan.stage));
    this.matchEndShown = false;
    this.grip = [0, 0];
    this.gripTick = -99;
    this.cpuMem = [newCpuMemory((this.ctx.seed ^ 0x51) + plan.serial), newCpuMemory((this.ctx.seed ^ 0xa3) + plan.serial)];
    this.updateCtrl();

    const colors = this.sideColors();
    const key = this.keyOf(plan);
    if (!this.view || key !== this.viewKey) {
      this.view?.dispose();
      const core = this.ctx.render, was = { finish: core.finish, exposure: core.renderer.toneMappingExposure };
      // DuelView hands its scene to the renderer as soon as it is built. During the introduction
      // something else is on screen: keep what it asks for until `showStage`.
      let scene: THREE.Scene | null = null, camera: THREE.PerspectiveCamera | null = null;
      core.setView = (s, c) => { scene = s; camera = c; };
      try { this.view = new DuelView(core, { fighters: plan.fighters, outfits: plan.outfits, colors, stage: plan.stage, roundsToWin: plan.roundsToWin }); }
      finally { delete (core as Partial<RenderCore>).setView; }
      this.picture = scene && camera ? { scene, camera, finish: core.finish, exposure: core.renderer.toneMappingExposure } : null;
      core.finish = was.finish; core.renderer.toneMappingExposure = was.exposure;
      this.viewKey = key;
      if (show) this.showStage();
    } else if (show && !this.onStage) this.showStage();
    this.hud.hidePanel();
    this.hud.clearAnnounce();
    this.practice?.dispose();
    this.practice = null;
    this.beeped.clear();
    this.lastClash = 0;
    this.hush(false);
    this.hud.endless = plan.practice;
    if (plan.practice) {
      const skins: PropSkin[] = (STAGE_PROPS[plan.stage] ?? []).map((p) => p.skin);
      this.practice = new Practice(this.hud.root, this.mySide, plan.fighters[this.mySide], skins, () => this.ctx.returnToLobby());
      this.practice.onStep = (last) => this.ctx.audio.sfx(last ? 'duelTaunt' : 'duelRank', 0.7);
    }
    this.refreshSides();
  }

  /** What a view was built for: another match with the same key can use it again. */
  private keyOf(plan: MatchPlan) { return `${plan.fighters}|${plan.outfits}|${plan.stage}|${this.sideColors(plan)}|${plan.roundsToWin}`; }

  /** Who drives each side on this device, from the plan. */
  private updateCtrl() { this.ctrl = this.ctrlOf(this.plan); }
  private ctrlOf(p: MatchPlan): [Ctrl, Ctrl] {
    const net = this.ctx.net;
    const ctrl: [Ctrl, Ctrl] = ['cpu', 'cpu'];
    for (const s of [0, 1] as const) {
      if (s === this.mySide) ctrl[s] = 'local';
      else if (!net.isHost()) ctrl[s] = 'remote'; // the guest only predicts the host's side
      else if (p.guestSide === s && this.guestId) ctrl[s] = 'remote';
      else if (p.cpu[s]) ctrl[s] = 'cpu';
      else ctrl[s] = 'local2';
    }
    return ctrl;
  }

  private get couch() {
    return this.ctrl.includes('local2');
  }

  private playerOnSide(s: number, ctrl = this.ctrl): PlayerInfo | null {
    const net = this.ctx.net;
    const ps = net.players();
    if (ctrl[s] === 'local') return net.self();
    if (ctrl[s] === 'remote') return net.isHost() ? ps.find((p) => p.id === this.guestId) ?? null : ps.find((p) => p.isHost) ?? null;
    return null;
  }

  private sideColors(plan = this.plan): [string, string] {
    const ctrl = this.ctrlOf(plan);
    return [0, 1].map((s) => this.playerOnSide(s, ctrl)?.color ?? (ctrl[s] === 'local2' ? SIDE_COLORS[s] : CPU_COLOR)) as [string, string];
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
    const table = (s: number) => { const id = FIGHTERS[this.plan.fighters[s]]?.id; return (id && MOVES[id]) || null; };
    this.hud.setup(sides, this.plan.roundsToWin, [table(0), table(1)]);
    this.keysKey = '';
    this.refreshKeys();

    const cols: MoveListColumn[] = [];
    const touch = this.touchOn;
    for (const s of [0, 1] as const) {
      const c = this.ctrl[s];
      if (c !== 'local' && c !== 'local2') continue;
      const id = FIGHTERS[this.plan.fighters[s]]?.id;
      const keys = this.couch ? KEY_LABELS[s === 0 ? 'p1' : 'p2'] : touch ? TOUCH_LABELS : KEY_LABELS.solo;
      cols.push({ fighter: this.plan.fighters[s], heading: this.couch ? `Player ${s + 1}` : 'Your fighter', moves: (id && MOVES[id]) || null, compact: this.couch, keys });
    }
    const pad = PAD_LABELS;
    this.hud.buildMoves(cols, `Gamepad${this.couch ? ' (pad 1 = P1, pad 2 = P2)' : ''}: ${pad.move} · ${pad.jump} jump · ${pad.light} light · ${pad.heavy} heavy · ${pad.special} special · ${pad.block} block`);
  }

  /** The buttons to name in prompts, for whoever plays on this device and what they hold right now. */
  private refreshKeys() {
    const dev = (s: number) => (this.ctrl[s] === 'local' ? this.input.device[this.couch ? 'p1' : 'solo'] : this.ctrl[s] === 'local2' ? this.input.device.p2 : '-');
    const now = `${dev(0)}|${dev(1)}|${this.touchOn}`;
    if (now === this.keysKey) return;
    this.keysKey = now;
    const of = (s: number): SideKeys | null => {
      const c = this.ctrl[s], d = dev(s);
      if (c !== 'local' && c !== 'local2') return null;
      if (d === 'pad') return { keys: PAD_LABELS, touch: false };
      if (this.touchOn) return { keys: TOUCH_LABELS, touch: true };
      return { keys: KEY_LABELS[c === 'local2' ? 'p2' : this.couch ? 'p1' : 'solo'], touch: false };
    };
    const keys: [SideKeys | null, SideKeys | null] = [of(0), of(1)];
    this.hud.plus.setKeys(keys);
    this.practice?.setKeys(keys[this.mySide]);
  }

  private showControlsHint() {
    if (this.plan.practice) return; // the checklist tells it better
    if (this.couch) {
      this.hud.showHint([
        ['Player 1', 'WASD · F light · G heavy · H special · L-Shift block'],
        ['Player 2', 'Arrows · 1 2 3 or , . / attacks · R-Shift or Enter block'],
        ['Moves', 'Hold Tab'],
        ...TRICKS,
      ], 'Two players, one keyboard', true);
      return;
    }
    if (this.touchOn) {
      this.hud.showHint([['Stick', 'move, jump (up), crouch (down)'], ['Dash', 'flick the stick twice'], ['Buttons', 'Light, Heavy, Special, Block'], ['Crown Art', 'down + Special with a full meter'], ...TRICKS], 'Controls');
      return;
    }
    const k = KEY_LABELS.solo;
    this.hud.showHint([
      ['Move', k.move], ['Jump', k.jump], ['Crouch', k.crouch], ['Dash', 'double tap'],
      ['Light', k.light], ['Heavy', k.heavy], ['Special', k.special], ['Block', k.block],
      ['Crown Art', '↓ + Special, full meter'], ['Moves', 'hold Tab'],
      ...TRICKS,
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
    if (this.disposed) return;
    if (this.at !== 'fight') { this.before(_dt); return; }
    if (!this.sim) return;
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

  /** One tick of choosing fighters or of the introduction. */
  private before(dt: number) {
    if (!this.input.enabled() && this.alone) return; // paused, and nobody else is waiting
    this.menu?.poll();
    if (this.at === 'select') this.flow?.update(dt);
    else if (this.coming && this.guestId && !this.guestReady && (this.goBeat -= dt) <= 0) this.sendGo();
    this.passTime(dt);
  }

  /** Host / offline: the buttons for side `s` this tick. */
  private inputFor(s: 0 | 1): FighterInput {
    switch (this.ctrl[s]) {
      case 'local': return this.input.read(this.couch ? 'p1' : 'solo');
      case 'local2': return this.input.read('p2');
      case 'cpu': return this.practice ? this.practice.partner(this.sim.state) : cpuInput(this.sim.state, s, this.skill, this.cpuMem[s]);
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
      this.practice?.event(e, this.sim.state);
    }
    this.practice?.tick(this.sim.state);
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
      case 'hit': this.hitSound(e); break;
      case 'parry': a.sfx('duelParry', 0.85); a.sfx('duelStagger', 0.7); break;
      case 'guardBreak': a.sfx('duelGuardBreak', 0.9); a.sfx('duelStagger', 0.8); break;
      case 'dodge': a.sfx('duelDodge', 0.8); break;
      case 'swing': {
        const def = this.moveOf(e.by, e.slot), w = def?.throwStyle ? 1 : e.slot === 'heavy2' || e.slot === 'forwardHeavy' ? 2 : /heavy|dash|light3/i.test(e.slot) ? 1 : 0;
        // Slower wind-ups sound lower.
        const p = Math.max(0.75, Math.min(1.25, 1.25 - ((def?.startup ?? 8) - 5) * 0.03));
        a.sfx(w === 2 ? 'duelSwishL' : w ? 'duelSwishM' : 'duelSwishS', 0.75, p);
        if (FIGHTERS[this.plan.fighters[e.by]]?.id === 'thunderhead' && def && STEEL.has(def.anim)) a.sfx('duelChimes', 0.35, p);
        break;
      }
      case 'special':
        a.sfx('duelSpecial', 0.7);
        if (FIGHTERS[this.plan.fighters[e.by]]?.id === 'thunderhead') a.sfx('duelChimes', 0.8, e.slot === 'special1' ? 1 : 0.85);
        break;
      case 'crownArt': a.sfx('duelCrown', 0.9); break;
      case 'throw': a.sfx('duelGrab', 0.85); break; // the rest of it: see watchThrow
      case 'projectile': { const s = SHOT_SFX[e.kind]; a.sfx(s[0], s[1], 0.95 + ((e.x * 7919) % 1 + 1) % 1 * 0.1); break; }
      case 'impact': { const s = IMPACT_SFX[e.kind]; if (s) a.sfx(s[0], s[1]); break; }
      case 'wallBounce': a.sfx('duelWall', 0.9); break;
      case 'groundBounce': a.sfx('duelGround', 0.85); break;
      case 'clash': a.sfx('duelClash', 0.95); this.hud.announce('Clash!', '', '#ffd23f', 520); break;
      case 'clashEnd': a.sfx('duelRelease', e.winner === 2 ? 0.7 : 0.95, e.winner === 2 ? 1.2 : 1); break;
      case 'burst': a.sfx('duelBurst', 0.95); break;
      case 'taunt': a.sfx(e.done ? 'duelTaunt' : 'duelSwishS', e.done ? 0.75 : 0.5); break;
      case 'throwEscape': a.sfx('duelEscape', 0.8); break;
      case 'notReady': if (this.ctrl[e.who] === 'local' || this.ctrl[e.who] === 'local2') a.sfx('duelNotReady', 0.8); break;
      case 'propGrab': a.sfx('duelPickUp', 0.8); break;
      case 'propThrow': a.sfx('duelHurl', 0.85); break;
      case 'propKick': a.sfx('duelDrum', 0.9); a.sfx('duelKick', 0.6); break;
      case 'propBreak': {
        if (!e.explosion) { a.sfx('duelSmash', 0.9, this.skinOf(e.id) === 'speaker' ? 0.85 : this.skinOf(e.id) === 'dish' ? 1.15 : 1); break; }
        a.sfx('duelExplode', 1);
        if (this.skinOf(e.id) === 'canister') a.sfx('duelCoolant', 0.8);
        break;
      }
      case 'hazard': { const s = HAZARD_SFX[this.skinOf(e.id) ?? 'steamvent']; if (s) a.sfx(s[e.stage === 'warning' ? 0 : 1], e.stage === 'warning' ? 0.7 : 0.85); break; }
      case 'jump': a.sfx('jump', 0.25); break;
      case 'land': a.sfx('land', 0.3); break;
      case 'dash': a.sfx('dash', 0.35); break;
      case 'knockdown': a.sfx('duelThud', 0.8); break;
      // Round, Fight, K.O. and the rest come from the state (see watchPhase), so every peer hears them once.
      default: break;
    }
  }

  private skinOf(id: number): PropSkin | undefined { return this.sim.state.props?.find((p) => p.id === id)?.skin; }

  private moveOf(side: number, slot: MoveSlot | null): MoveDef | undefined {
    const id = FIGHTERS[this.plan.fighters[side]]?.id;
    return id && slot ? (MOVES[id] as Partial<Record<MoveSlot, MoveDef>>)[slot] : undefined;
  }

  /**
   * A blow is a few recipes on top of each other: what struck (fist, foot,
   * bone, blade), its weight, and an accent. The three hits of a string step
   * down in pitch and up in weight, so they never sound the same.
   */
  private hitSound(e: Extract<DuelEvent, { type: 'hit' }>) {
    const a = this.ctx.audio, id = FIGHTERS[this.plan.fighters[e.by]]?.id;
    if (e.blocked) { a.sfx('duelBlock', e.heavy ? 0.85 : 0.65, e.heavy ? 0.8 : 1.05); if (e.heavy) a.sfx('duelBody', 0.4, 0.9); return; }
    const vol = Math.min(1, 0.55 + e.damage / 250);
    if (e.projectile) {
      if (id === 'helia') a.sfx('duelBeamHit', 0.75);
      else if (id === 'thunderhead') a.sfx('duelZap', 0.8);
      else a.sfx(id === 'zephyra' ? 'duelBlade' : e.heavy ? 'duelHeavy' : 'duelLight', vol, 1.15);
      // The tether's bite: the reel starts pulling.
      if (id === 'tessel' && this.sim.state.fighters[1 - e.by].state === 'pulled') a.sfx('duelReel', 0.8);
    } else {
      const slot = this.sim.state.fighters[e.by].move, def = this.moveOf(e.by, slot), pitch = (slot && STEP_PITCH[slot]) ?? 1;
      const made = (def && MADE_OF[def.anim]) ?? 'duelJab', steel = (id === 'zephyra' || id === 'foldwalker' || id === 'thunderhead') && !!def && STEEL.has(def.anim);
      a.sfx(steel ? (id === 'thunderhead' ? 'duelVane' : 'duelBlade') : made, vol, pitch);
      // The vane lets its charge go: the third swing's shock, and the end of the leap.
      if (id === 'thunderhead' && (slot === 'light3' || slot === 'special2')) a.sfx('duelZap', slot === 'light3' ? 0.6 : 0.9, slot === 'light3' ? 1.15 : 0.9);
      if (steel && (e.heavy || slot === 'light3')) a.sfx('duelBody', 0.5, pitch);
      if (slot === 'light3' || slot === 'heavy2' || slot === 'forwardHeavy') a.sfx('duelEnder', slot === 'light3' ? 0.6 : 0.85, slot === 'light3' ? 1.15 : 1);
      else if (e.heavy) a.sfx('duelHeavy', 0.6, pitch);
    }
    if (e.counter) a.sfx('duelCounter', 0.8);
  }

  /**
   * Throws have one event, when the grip closes. The heave, the landing and an
   * escape are read from the state on screen, so every peer hears them once.
   */
  private watchThrow(st: DuelState) {
    for (const s of [0, 1] as const) {
      const f = st.fighters[s], v = st.fighters[1 - s], def = this.moveOf(s, f.move), a = this.ctx.audio;
      const throwing = f.state === 'attack' && (f.move === 'throw' || f.move === 'backThrow');
      if (this.grip[s] === 0) {
        // A guest's correction can step back a few ticks: do not start the same throw again.
        if (throwing && v.state === 'thrown' && (st.tick - this.gripTick > 20 || st.tick < this.gripTick - 60)) { this.grip[s] = 1; a.sfx('duelHeave', 0.7); }
        continue;
      }
      if (this.grip[s] === 1) {
        const at = def?.releaseTick ?? 1e9, held = v.state === 'thrown';
        if (held && (!throwing || f.stateTicks < at)) continue;
        this.grip[s] = 2; this.gripTick = st.tick;
        if (throwing) {
          const away = def?.throwStyle !== 'slam' && def?.throwStyle !== 'suplex';
          a.sfx(away ? 'duelThrow' : 'duelSlam', 0.9);
          if (away) a.sfx('duelSwishL', 0.7);
        } // an escape has an event of its own
      } else if (!throwing) this.grip[s] = 0;
    }
  }

  /** The music goes dull in the finale's silence. */
  private hush(on: boolean) {
    if (on === this.dull) return;
    this.dull = on;
    this.ctx.audio.muffleMusic(on ? 1 : 0, on ? 0.5 : 0.25);
  }

  /**
   * Sounds that follow the state on screen instead of an event, so every peer
   * hears them once: shoves in a clash, ticking fuses and hazard countdowns,
   * the heartbeat of the finale.
   */
  private watchState(st: DuelState, dt: number) {
    const a = this.ctx.audio;
    this.shoveAt -= dt;
    if ((st.clashTicks ?? 0) > 0) {
      if (Math.abs(st.clash - this.lastClash) > 0.035 && this.shoveAt <= 0) { this.lastClash = st.clash; this.shoveAt = 0.11; a.sfx('duelShove', 0.6, 0.85 + 0.5 * (1 - Math.min(1, st.clashTicks / PROP_TIMES.clash))); }
    } else this.lastClash = 0;
    for (const p of st.props ?? []) {
      // Fuses spit faster towards the end; hazards beep three times.
      const n = p.kind === 'explosive' && p.state === 'flying' ? Math.floor(7 * Math.pow(p.ticks / PROP_TIMES.fuse, 1.6)) : p.state === 'warning' ? 100 + Math.floor((p.ticks / PROP_TIMES.warning) * 4) : -1, was = this.beeped.get(p.id) ?? -1;
      if (n === was) continue;
      this.beeped.set(p.id, n);
      if (n >= 100) { if (n > 100 && n > was) a.sfx('duelBeepSoon', 0.7, 0.8 + (n - 100) * 0.12); } else if (n > was) a.sfx('duelFuse', 0.6, 0.9 + n * 0.06);
    }
    const w = st.phase !== 'finale' ? -1 : st.fighters[0].state === 'dazed' ? 1 : st.fighters[1].state === 'dazed' ? 0 : -1;
    const fin = st.fighters.findIndex((f) => f.state === 'attack' && f.move === 'finisher');
    if (w >= 0 && fin < 0) { this.beat -= dt; if (this.beat <= 0) { this.beat = 0.98; a.sfx('duelHeart', 0.9); } } else this.beat = 0.5;
    if (fin >= 0) {
      const def = this.moveOf(fin, 'finisher'), at = def?.hitTicks?.[def.hitTicks.length - 1] ?? def?.startup ?? 30;
      if (st.fighters[fin].stateTicks >= at && !this.announced.has('last')) { this.announced.add('last'); this.hush(false); a.sfx('duelLastBlow', 1); }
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
          a.musicStinger('roundStart');
        }
        // Thunderhead comes with the weather (the view shows the bolt on the same tick).
        if (st.phaseTicks >= STRUCK && this.plan.fighters.some((f) => FIGHTERS[f]?.id === 'thunderhead') && once('bolt') && fresh) a.sfx('duelThunder', 0.7);
        break;
      case 'fight':
        if (once('fight') && fresh) {
          this.hud.announce('Fight!', '', 'var(--accent-hi)', 750);
          a.sfx('duelFight', 0.8);
        }
        break;
      case 'finale':
        if (once('finale')) { this.hush(true); if (fresh) a.sfx('duelHush', 0.9); }
        break;
      case 'ko':
        this.hush(false);
        if (once('ko') && fresh) {
          if (st.timer <= 0) { this.hud.announce('Time up', '', 'var(--warn)', 1400); a.sfx('duelTimeUp', 0.8); }
          else { this.hud.announce('K.O.', '', '#ff2d46', 1500); a.sfx('duelKo', 0.9); a.musicStinger('ko'); }
        }
        break;
      case 'roundEnd':
        this.hush(false);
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
        {
          const w = st.roundWinner, his = (w === 0 || w === 1) && FIGHTERS[this.plan.fighters[w]]?.id === 'thunderhead', t = his ? st.fighters[w as 0 | 1].stateTicks : -1;
          if (t >= 10 && once('roll')) a.sfx('duelStorm', 0.55);
          if (t >= RUNG && once('rung')) { a.sfx('duelThunder', 0.55); a.sfx('duelChimes', 0.7); }
        }
        break;
      case 'matchEnd':
        if (!this.matchEndShown && st.phaseTicks >= 60) { this.showMatchEnd(st); if (once('victory')) a.musicStinger('victory'); }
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
      onChange: this.plan.practice ? undefined : () => { this.changeFighters(); },
      onLobby: () => this.ctx.returnToLobby(),
    });
  }

  /** Host: same fighters, same stage, fresh match, after a short sting. */
  private rematch() {
    if (!this.ctx.net.isHost() || this.at !== 'fight') return;
    void this.launch({ ...this.plan, serial: (this.plan.serial + 1) & 255 }, 'sting');
  }

  // ------------------------------------------------------------------ networking

  /** Host: [header][sim.save()]. Header: version, plan, tick, the two inputs used last. */
  serializeState(): Uint8Array | null {
    if (!this.sim || !this.guestId || this.at !== 'fight') return null;
    const p = this.plan;
    const w = new BinWriter(SNAP_HEADER);
    w.u8(SNAP_VERSION).u8(p.serial)
      .u8(p.fighters[0]).u8(p.fighters[1]).u8(p.outfits[0]).u8(p.outfits[1])
      .u8(p.stage).u8(p.roundsToWin).u8(p.roundSeconds)
      .u8((p.cpu[0] ? 1 : 0) | (p.cpu[1] ? 2 : 0) | (p.practice ? 4 : 0)).u8(p.guestSide)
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
    if (this.ctx.net.isHost() || this.disposed) return;
    const bytes = toBytes(data);
    if (!bytes || bytes.length < SNAP_HEADER) return;
    if (!this.ready) { this.heard = bytes; return; } // still loading
    if (this.at !== 'fight') {
      // Our own introduction of this very match is about to end, or this is still the match before.
      const n = bytes[1], have = this.at === 'select' ? this.flow!.serial : this.coming?.serial ?? -1;
      if (this.at === 'show' && (n === have || have < 0)) return;
      if (n !== have && !newer(n, have)) return;
    }
    const r = new BinReader(bytes);
    if (r.u8() !== SNAP_VERSION) return;
    const plan: MatchPlan = {
      serial: r.u8(), fighters: [r.u8(), r.u8()], outfits: [r.u8(), r.u8()], stage: r.u8(),
      roundsToWin: r.u8(), roundSeconds: r.u8(), cpu: [false, false], practice: false, guestSide: 0,
    };
    const flags = r.u8();
    plan.cpu = [!!(flags & 1), !!(flags & 2)];
    plan.practice = !!(flags & 4);
    plan.guestSide = r.u8();
    const snapTick = r.u32();
    const used = [r.u8(), r.u8()];
    if (plan.guestSide !== 0 && plan.guestSide !== 1) return; // the host does not count us in (yet)
    if (plan.fighters.some((f) => f >= FIGHTERS.length)) return;

    if (this.at !== 'fight') {
      // The host is fighting already: straight to it.
      this.run++; this.waits = [];
      this.mySide = plan.guestSide; this.newMatch(plan); this.begin();
    }
    // A different match (rematch, someone joined): start it fresh.
    const old = this.plan;
    const same = !!old && old.serial === plan.serial && old.fighters[0] === plan.fighters[0] && old.fighters[1] === plan.fighters[1]
      && old.outfits[0] === plan.outfits[0] && old.outfits[1] === plan.outfits[1] && old.stage === plan.stage
      && old.roundsToWin === plan.roundsToWin && old.roundSeconds === plan.roundSeconds && old.practice === plan.practice && this.mySide === plan.guestSide;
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
    if (!net.isHost() || p.id === net.selfId || !this.ready) return; // (still loading: init looks who is here)
    if (this.guestId && net.players().some((q) => q.id === this.guestId)) return; // two players already
    // A new opponent: they take the other side with their own pick, and a new match starts.
    this.guestId = p.id;
    this.mode = 'online';
    if (this.at === 'select' && this.flow) {
      this.menu!.couch = false;
      this.flow.join(p, unpackPick(p.look, mix(this.ctx.seed, 2 - this.mySide) % FIGHTERS.length));
      return;
    }
    if (!this.plan) return;
    const humans: [PlayerInfo | null, PlayerInfo | null] = [null, null];
    humans[this.mySide] = net.self();
    humans[1 - this.mySide] = p;
    const plan = this.makePlan((this.plan.serial + 1) & 255, humans, 'online', { side: this.mySide, fighter: this.plan.fighters[this.mySide], outfit: this.plan.outfits[this.mySide] });
    plan.stage = this.plan.stage;
    // The same player again after a short break in the connection: with the fighter they had chosen here.
    if (p.token && p.token === this.rivalToken) { const s = 1 - this.mySide; plan.fighters[s] = this.plan.fighters[s]; plan.outfits[s] = this.plan.outfits[s]; tellApart(plan); }
    this.rivalToken = p.token;
    this.ctx.toast(`${p.name} joined. New match!`);
    void this.launch(plan, 'sting');
  }

  onPlayerLeave(p: PlayerInfo) {
    const net = this.ctx.net;
    if (!net.isHost() || p.id !== this.guestId) return;
    this.handOverToCpu(`${p.name} left. The computer takes over.`);
  }

  /** The host left and we are the host now: carry on from our own state, the computer plays their side. */
  onHostChanged() {
    if (!this.ctx.net.isHost() || !this.ready) return;
    this.started = true;
    this.handOverToCpu('The host left. You are playing the computer now.');
  }

  /** The other side's player is gone: the computer plays that side from here on. */
  private handOverToCpu(msg: string) {
    const other = (1 - this.mySide) as 0 | 1;
    this.guestId = null;
    this.mode = 'cpu';
    if (this.at === 'select') { this.flow?.leave(); this.ctx.toast(msg); return; }
    if (this.at === 'show' && this.coming && this.plan?.serial !== this.coming.serial) {
      // The match is not built yet: change its plan instead.
      const cpu: [boolean, boolean] = [...this.coming.cpu]; cpu[other] = true;
      this.coming = { ...this.coming, cpu, guestSide: NO_GUEST };
      this.ctx.toast(msg);
      return;
    }
    if (!this.plan) return;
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
    if (this.disposed) return;
    const dt = Math.min(0.1, Math.max(0, frameDt));
    if (this.at !== 'fight') {
      const still = !this.input.enabled() && this.alone ? 0 : dt;
      if (this.onStage) { if (this.view && this.sim) this.view.update(this.sim.state, [], still); }
      else if (this.at === 'select' && this.flow) this.flow.draw(still);
      else this.set?.update(still);
      return;
    }
    if (!this.view || !this.sim) return;
    // The "Touch buttons" setting can change from the pause menu; check now and then.
    if (++this.touchCheck % 30 === 0) this.applyTouch();
    if (this.touchCheck % 30 === 1) { const r = this.practice?.root.getBoundingClientRect(), w = Math.max(1, innerWidth); this.view.insetLeft = r && r.width < w * 0.5 ? r.right / w : 0; this.hud.plus.left = this.view.insetLeft * w; }
    const st = this.sim.state;
    this.watchPhase(st);
    const events = this.pendingEvents;
    this.pendingEvents = [];
    this.view.update(st, events, dt);
    this.ctx.audio.setMusicIntensity(this.view.heat);
    this.watchThrow(st);
    this.watchState(st, dt);
    this.refreshKeys();
    this.practice?.frame();
    this.hud.events(events, st);
    this.hud.frame(st, dt, (x, y) => this.view!.project(x, y));
    this.hud.setMovesOpen(this.input.movesHeld);
  }

  dispose() {
    this.disposed = true;
    this.run++; this.waits = [];
    this.flow?.dispose(); this.menu?.dispose(); this.vs?.dispose(); this.set?.dispose();
    this.flow = null; this.set = null; this.picture = null;
    this.hush(false);
    this.practice?.dispose();
    this.input.dispose();
    this.view?.dispose();
    this.view = null;
    this.hud?.dispose();
    this.ctx.input.setTouchLayout(null);
    this.pendingEvents = [];
    this.played = [];
  }
}

/** What a strike lands with. Anything not listed is a fist. */
const MADE_OF: Partial<Record<AnimId, string>> = {
  kick: 'duelKick', sweep: 'duelKick', airkick: 'duelKick', dive: 'duelKick', frontkick: 'duelKick', roundhouse: 'duelKick', spinkick: 'duelKick', axekick: 'duelKick', slide: 'duelKick', spin: 'duelKick',
  elbow: 'duelKnock', knee: 'duelKnock', flyknee: 'duelKnock', headbutt: 'duelKnock',
  palm: 'duelBody', shoulder: 'duelBody', strike: 'duelBody', overhead: 'duelBody', slam: 'duelBody', lunge: 'duelBody', uppercut: 'duelBody', leap: 'duelBody',
  butt: 'duelKnock', arc: 'duelBody', arcback: 'duelBody', scoop: 'duelBody', crossram: 'duelBody', polevault: 'duelBody', vaultkick: 'duelKick',
};
/** Strikes done with the blade by those who carry one; their kicks and elbows sound like anyone's. */
const STEEL = new Set<AnimId>(['jab', 'cross', 'hook', 'backfist', 'strike', 'slash', 'stab', 'lunge', 'uppercut', 'overhead', 'flurry', 'dive', 'spin', 'leap', 'arc', 'arcback', 'scoop', 'polevault']);
/** Each step of a string sits lower than the one before. */
const STEP_PITCH: Partial<Record<MoveSlot, number>> = { light: 1.18, light2: 1, light3: 0.82, heavy: 1, heavy2: 0.84, forwardLight: 1.05, forwardHeavy: 0.78, crouchLight: 1.25, crouchHeavy: 0.9, airLight: 1.12, airHeavy: 0.92, dashAttack: 0.95 };

/** What each projectile sounds like when it is made, and when it breaks: recipe name and loudness. */
const SHOT_SFX: Record<ProjectileKind, [string, number]> = {
  boulder: ['duelBoulderFall', 0.8], spike: ['duelSpike', 0.6], knife: ['duelKnife', 0.75], beam: ['duelBeam', 0.8], tether: ['duelTether', 0.8],
  swarm: ['duelTiles', 0.7], hive: ['duelTiles', 1], blast: ['duelCannon', 0.75], rocket: ['duelRocket', 0.55],
  bolt: ['duelCharge', 0.7], storm: ['duelStorm', 1],
};
const IMPACT_SFX: Partial<Record<ProjectileKind, [string, number]>> = {
  boulder: ['duelBoulder', 0.9], spike: ['duelCrumble', 0.35], knife: ['duelTing', 0.6], blast: ['duelBlast', 0.4], rocket: ['duelBlast', 0.65], bolt: ['duelThunder', 0.95],
};

/** What a hazard sounds like while it warns, and when it fires. */
const HAZARD_SFX: Partial<Record<PropSkin, [string, string]>> = { steamvent: ['duelWarnSteam', 'duelSteam'], coil: ['duelWarnCoil', 'duelCoil'], sparkjet: ['duelWarnSparks', 'duelSparks'] };

/** Stable key of an event, for de-duplication after re-simulation. */
function eventKey(e: DuelEvent): string {
  switch (e.type) {
    case 'hit': return `hit${e.by}${e.heavy ? 1 : 0}${e.blocked ? 1 : 0}${e.projectile ? 1 : 0}`;
    case 'swing': return `sw${e.by}${e.slot}`;
    // A counter is still the same hit, so `counter` is left out above: a corrected guess must not play it twice.
    case 'parry': return `parry${e.by}`;
    case 'guardBreak': case 'dodge': return `${e.type}${e.who}`;
    case 'special': return `sp${e.by}${e.slot}`;
    case 'crownArt': return `ca${e.by}`;
    case 'throw': return `th${e.by}`;
    case 'projectile': return `pr${e.owner}${e.kind}`;
    case 'jump': case 'land': case 'dash': case 'knockdown': case 'wallBounce': case 'groundBounce': return `${e.type}${e.who}`;
    case 'impact': return `im${e.kind}`;
    case 'round': return `round${e.n}`;
    case 'clash': return 'clash';
    // Who won may be corrected; that it ended is still one event.
    case 'clashEnd': return 'clashEnd';
    case 'burst': case 'throwEscape': return `${e.type}${e.who}`;
    case 'taunt': return `taunt${e.who}${e.done ? 1 : 0}`;
    case 'notReady': return `nr${e.who}${e.slot}`;
    case 'propGrab': case 'propThrow': case 'propKick': case 'propBreak': return `${e.type}${e.id}`;
    case 'hazard': return `hz${e.id}${e.stage}`;
    case 'finale': return 'finale';
    case 'finisher': return `fin${e.by}`;
    case 'ko': return `ko${e.loser}`;
    case 'roundEnd': case 'matchEnd': return `${e.type}${e.winner}`;
    default: return e.type;
  }
}

/** The same fighter in the same clothes on both sides: dress side 1 differently. */
function tellApart(p: { fighters: [number, number]; outfits: [number, number] }) {
  if (p.fighters[0] === p.fighters[1] && p.outfits[0] === p.outfits[1] && p.outfits[1] !== 3) p.outfits[1] = p.outfits[1] === 0 ? 1 : 0;
}

/** Is match serial `a` after `b`? They wrap at 256. */
const newer = (a: number, b: number) => { const d = (a - b) & 255; return d > 0 && d < 128; };

const validPlan = (p: MatchPlan) => !!p && Array.isArray(p.fighters) && p.fighters.length === 2 && p.fighters.every((f) => Number.isInteger(f) && f >= 0 && f < FIGHTERS.length)
  && Array.isArray(p.outfits) && Array.isArray(p.cpu) && Number.isInteger(p.stage) && p.stage >= 0 && p.stage < STAGES.length && (p.guestSide === 0 || p.guestSide === 1);

const spot = (fighter: number): Spot => ({ fighter, outfit: 0, colour: '', locked: false, light: '#ffffff' });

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
