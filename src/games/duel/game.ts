/**
 * Crownbreakers: the game shell. It connects the simulation (`sim/`), the
 * visuals (`view/`), the HUD and the controls to the platform.
 *
 * Ways to play:
 *  - against the computer: one player, the computer plays the other side.
 *  - practice:             one player and a sparring partner that follows a
 *                          script (see view/practice.ts).
 *  - the Crown Circuit:    one player against everybody in turn (ladder.ts is the
 *                          run, view/hudladder.ts its cards). Never online.
 *  - two on one keyboard:  both sides are read from this device.
 *  - online:               the host plays side 0 (left), the other player
 *                          side 1. See "Networking" below.
 *
 * Networking, in plain words:
 *  - Both peers run the same deterministic DuelSim, one step per update(). The
 *    host's is the real one. net/sync.ts keeps the guest's copy together with it
 *    and net/protocol.ts is the wire format; this file only connects them.
 *  - The guest sends its held buttons every tick ('di'), tagged with the tick
 *    number, repeating those the host has not confirmed.
 *  - 30 times a second the host sends a snapshot: the plan of the match, who the
 *    guest is, every event the guest does not have yet, and the whole state.
 *  - The guest runs about one round trip ahead of the host, so its buttons arrive
 *    just in time and its own fighter answers at once. What happens is presented
 *    once: early if the guest's copy foresaw it, else when the host tells. The
 *    end of a round and the like always wait for the host (`mustWait`).
 *  - Anybody else in the room watches: they get the same snapshots and send
 *    nothing. When a seat becomes free the next one in line gets it.
 *  - Before a match both choose their fighters (view/selectflow.ts) and watch the
 *    versus introduction (`launch`). That part runs on small JSON messages of
 *    type 'ds': `hi` and `rdy` (ready to fight) and `c` (cursor) from the guest,
 *    `sel` (the select screen as the host has it) and `go` (the plan of the next
 *    match) from the host. Snapshots are only sent once the fight itself is on,
 *    so somebody who comes in the middle of one goes straight to it.
 */
import type * as THREE from 'three';
import type { RenderCore } from '../../platform/render/renderCore';
import type { GameContext, GameInstance, PlayerInfo } from '../../platform/types';
import { BinReader, BinWriter, toBytes } from '../../platform/net/codec';
import { ROSTER as FIGHTERS, moveKey, unpackPick } from './config/fighters';
import { packInput, unpackInput, type CpuMemory, type DuelEvent, type DuelOptions, type DuelState, type DuelViewOptions, type FighterInput, type PropSkin } from './sim/types';
import { DuelSim } from './sim/duel';
import { GuestSync, HostSync } from './net/sync';
import { SNAP_VERSION, readInputs } from './net/protocol';
import { cpuInput, newCpuMemory } from './sim/ai';
import { MOVES } from './sim/moves';
import { STAGE_PROPS } from './sim/props';
import { DuelView, STAGES, loadStage, viewParts, type ViewParts } from './view/stage';
import { cutCostume, preloadHeroes, preloadLineUp } from './view/heroes';
import { RUNG, STRUCK } from './view/moments';
import { BlowClock, LAST_BLOW, ROUND_BLOW } from './view/lastblow';
import { DuelHud, type MoveListColumn, type SideInfo } from './view/hud';
import type { SideKeys } from './view/hudplus';
import { HudReplay } from './view/hudreplay';
import { ReplayTape, SlowClock, type ReplayFrame } from './view/replay';
import { Practice } from './view/practice';
import { MenuInput, SelectFlow, type CursorMessage, type Pick, type Seat, type SelMessage } from './view/selectflow';
import { SelectSet, type Spot } from './view/selectset';
import { DOOR, VersusGraphics, type VersusSide } from './view/versus';
import { DuelSound } from './sound';
import { RECORD_KEY, addRun, boutOf, endRun, finishBout, isChampion, newRun, newUnlocks, readRecord, retryBout, seasonOpen, tally, type CircuitRecord, type CircuitRun } from './ladder';
import { LadderCards } from './view/hudladder';
import { loadGameData, saveGameData } from '../../platform/storage';
import { DuelInput, wantsTouch, type Slot } from './input';
import { situationOf } from './feel';
import { InputLog } from './view/inputlog';
import { padButtonName, padFamily } from '../../platform/input/pads';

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
type SetupMessage = SelMessage | CursorMessage | { k: 'hi' } | { k: 'rdy'; n: number } | GoMessage;
/** Host → everybody: the next match. `who` = peer id of the guest; anybody else only watches. */
interface GoMessage { k: 'go'; plan: MatchPlan; kind: ShowKind; who: string }

/** A match's picture: the view, what it gave the renderer, and which match it was built for. */
interface Ahead { key: string; view: DuelView; picture: { scene: THREE.Scene; camera: THREE.PerspectiveCamera; finish: RenderCore['finish']; exposure: number } | null }

const NO_GUEST = 255;
/** Bytes of a snapshot before the part of net/protocol.ts: version, plan, and a mark of who the guest is. */
const SNAP_HEADER = 13;
/** Where among them the stage is. */
const STAGE_BYTE = 6;
/** Ticks after a finisher at which "K.O." is called: about when the music's sting comes (see BEAT in duelMusic.ts). */
const CALL_AFTER = 30;
/** Seconds the host waits behind the doors for a guest whose computer is slower. */
const WAIT_FOR_GUEST = 12;
const SIDE_COLORS = ['#ff2d46', '#4cc4ff'];
const CPU_COLOR = '#9aa4b5';
const SKILL: Record<string, number> = { easy: 0.25, normal: 0.6, hard: 1 };
/** The three things worth knowing first, for the controls hint. */
const TRICKS: [string, string][] = [['String', 'keep pressing Light, up to three hits'], ['Parry', 'tap Block just before a hit lands'], ['Dodge', 'tap down twice']];
const TOUCH_LABELS = { move: 'Stick ← →', jump: 'Stick ↑', crouch: 'Stick ↓', light: 'Light', heavy: 'Heavy', special: 'Special', block: 'Block', dash: 'Dash', dodge: 'Dodge' };

/** Each stage has its own score. */
const STAGE_MUSIC = ['duel-rooftops', 'duel-avenue', 'duel-reactor', 'duel-hall', 'duel-avenue', 'duel-rooftops'];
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
  /** The online guest's peer id. On the guest itself that is me; on anybody who watches it is somebody else. */
  private guestId: string | null = null;
  /** Neither side is mine: two others are fighting. */
  private watching = false;
  private skill = SKILL.normal;
  private cpuMem: [CpuMemory, CpuMemory] = [{}, {}];
  /** Events since the last render, for the view. */
  private pendingEvents: DuelEvent[] = [];
  private disposed = false;

  // The network: `host` runs the real fight, `guest` follows one. The match has one or the other.
  private host: HostSync | null = null;
  private guest: GuestSync | null = null;
  /** The next word of the host counts whatever number its match has: it is a new host, or the first we hear. */
  private newHost = true;

  /** The checklist and the partner's script, in practice only. */
  private practice: Practice | null = null;
  /** What the prompts on the HUD were last written for. */
  private keysKey = '';
  /** Turns what happens into sound. */
  private sound: DuelSound;
  /** The knockout replay: records the match, and holds it while it plays (view/replay.ts). Its graphics. */
  private tape: ReplayTape | null = null;
  private tapeHud: HudReplay | null = null;
  /** Slow motion on the biggest moments, when nobody else is in the match; online only the picture lingers. */
  private slow = new SlowClock();
  /** The same for the blow that ends a round or the match (view/lastblow.ts); while it runs the other one waits. */
  private blow = new BlowClock();
  /** A Crown Art was let go in this tick and has not connected yet, by side; an attack button was down last tick. */
  private crowned = [-999, -999]; private pressed = true;

  // The Crown Circuit: the run that is on, what was saved before it began, and its cards.
  private circuit: CircuitRun | null = null;
  private circuitBefore: CircuitRecord = readRecord(null);
  private circuitsDrawn = 0;
  private cards!: LadderCards;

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
  private heard: SelMessage | GoMessage | Uint8Array | null = null;
  private hinted = false;
  /** Who the match was made with (see PlayerInfo.token). */
  private rivalToken = '';

  constructor(private ctx: GameContext) {
    this.sound = new DuelSound(ctx.audio);
    this.sound.isLocal = (s) => this.ctrl[s] === 'local' || this.ctrl[s] === 'local2';
    this.sound.screenX = (x, y) => (this.view ? this.view.project(x, y).x / Math.max(1, innerWidth) : 0.5);
    this.sound.voice.loud = () => ctx.settings.masterVolume * ctx.settings.sfxVolume;
    this.sound.piece = () => { const v = this.view, lost = v && !v.shot ? v['models'][v['cutWho']]?.lost : null; return lost ? { cut: lost.cut, landed: lost.landed, bleed: v!['bleed'] } : null; };
  }

  // ------------------------------------------------------------------ setup

  async init() {
    const { net, loading, options } = this.ctx;
    this.skill = SKILL[String(options.cpuSkill ?? 'normal')] ?? SKILL.normal;
    this.input.enabled = () => this.ctx.input.enabled;
    this.input.settings = () => this.ctx.settings.fight;
    this.input.onPad = (what, who, pad) => {
      const whose = this.input.couch ? `Player ${who + 1}` : '';
      if (what === 'joined') { if (whose) this.ctx.toast(`Gamepad: ${whose}${this.at === 'select' ? `. ${padButtonName(8, padFamily(pad!.id))} swaps the players` : ''}`); return; }
      this.ctx.toast(`${whose ? `${whose}'s` : 'The'} gamepad is gone${this.alone ? '' : '. The keyboard works too'}`, 'warn');
      if (this.alone && this.at === 'fight') this.ctx.input.press('pause');
    };
    this.hud = new DuelHud(this.ctx.hud, () => this.hud.toggleMoves());
    this.hud.plus.onSound = (name, side, rank) => {
      // Only for whoever plays here: the rival's dials are their business.
      if (this.ctrl[side] !== 'local' && this.ctrl[side] !== 'local2') return;
      if (name === 'ready') this.ctx.audio.sfx('duelReadyTick', 0.5, rank ? 0.84 : 1); else this.ctx.audio.sfx('duelRank', 0.5, 0.8 + rank * 0.1);
    };

    this.tapeHud = new HudReplay(this.hud.root);
    this.hud.root.style.visibility = 'hidden';
    this.vs = new VersusGraphics(this.ctx.hud, () => this.skipShow());
    this.cards = new LadderCards(this.ctx.hud, () => this.ctx.audio.sfx('duelReadyTick', 0.55));
    this.menu = new MenuInput(this.input, (who, a) => {
      if (this.cards.open) this.cards.press(a);
      else if (this.at === 'select') this.flow?.press(who, a);
      else if (this.at === 'show' && a === 'ok') this.skipShow();
    });
    this.menu.choosing = () => this.at === 'select';
    net.on('di', (data: unknown, from: string) => this.onGuestInput(data, from));
    net.on('ds', (data: unknown, from: string) => this.onSetup(data as SetupMessage, from));

    const practice = net.isHost() && net.players().length < 2 && String(options.alone) === 'practice';
    // On touch screens an empty platform layout gives the pause button.
    if (wantsTouch(this.ctx.settings.touchControls)) this.ctx.input.setTouchLayout({ steer: false, buttons: [] });
    if (!practice) this.ctx.audio.playMusic('duel-select');
    loading.progress(0.15, 'Calling the fighters');
    // A guest may have walked in on a fight, or on an introduction: ask, and give the host a moment to answer.
    const listen = net.isHost() ? null : this.listen();
    if (practice) await preloadHeroes(this.ctx.assets, false); else await preloadLineUp(this.ctx.assets, (f) => loading.progress(0.15 + 0.35 * f));
    if (this.disposed) return;
    if (practice) { await this.startPractice(); if (this.disposed) return; loading.progress(0.7, 'Your sparring partner is ready'); await this.warmStage(); if (!this.disposed) this.begin(); return; }
    await listen;
    if (this.disposed) return;

    const early = this.heard;
    if (!net.isHost() && early && !(early instanceof Uint8Array) && early.k === 'go') {
      // The introduction is on already: get the stage ready and join them at the bell.
      this.mode = 'online';
      this.seatMe(early.who, early.plan.guestSide);
      loading.progress(0.6, 'They are waiting for you');
      await this.foresee(early.plan);
      if (this.disposed) return;
      this.newMatch(early.plan);
      await this.warmStage();
      if (this.disposed) return;
      if (!net.isHost()) net.send('ds', { k: 'rdy', n: early.plan.serial }, net.hostId());
      this.begin();
      return;
    }
    if (!net.isHost() && early instanceof Uint8Array) {
      this.mode = 'online';
      loading.progress(0.6, 'The fight is on already');
      await this.fetchStage(early[STAGE_BYTE]);
      if (this.disposed) return;
      this.at = 'fight'; this.ready = true;
      this.applyState(early);
      if (this.sim) { this.begin(); return; }
      this.ready = false; this.at = 'show';
    }
    // Everybody else chooses. One hero at a time, with a breath between them for the loading screen and for messages from the other player.
    this.set = new SelectSet(this.ctx.render);
    this.ctx.render.hold = true;
    try {
      const n = FIGHTERS.length;
      for (let i = 0; i < n; i++) {
        loading.progress(0.5 + 0.2 * (i / n), `${FIGHTERS[i].name} is on the way`);
        await nextFrame();
        if (this.disposed) return;
        this.set.addHero();
      }
      loading.progress(0.7, 'Lights up');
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
    // While they choose: what every stage is made of.
    void preloadHeroes(this.ctx.assets);
  }

  // ------------------------------------------------------------------ before the fight

  /** Guest: until the host says where it is (or is clearly still loading itself). */
  private listen() {
    const { net } = this.ctx;
    return new Promise<void>((done) => {
      let n = 0;
      const ask = () => {
        if (this.disposed || this.heard || net.isHost() || n++ >= 5) { clearInterval(timer); done(); return; }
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
    await this.warming(set, 0.7);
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
    try { await (this.warmed?.scene === p.scene ? this.warmed.done : this.warming(p, 0.7)); } finally { core.hold = false; }
  }

  /** Get the shaders, meshes and pictures of a scene onto the graphics chip. `from`: the loading bar goes on from here, by the shaders that are ready. */
  private async warming(p: { scene: THREE.Scene; camera: THREE.PerspectiveCamera }, from?: number): Promise<void> {
    const core = this.ctx.render;
    const timer = from === undefined ? 0 : setInterval(() => {
      const all = (core.renderer?.info.programs ?? []) as unknown as { isReady(): boolean }[];
      if (all.length) this.ctx.loading.progress(from + (0.97 - from) * all.filter((q) => q.isReady()).length / all.length);
    }, 100);
    try { await Promise.race([core.warm(p.scene, p.camera).catch(() => {}), new Promise((r) => setTimeout(r, 15000))]); } finally { clearInterval(timer); }
  }

  /** The players in this room and how they play. */
  private seatPlayers() {
    const { net, options } = this.ctx;
    if (!net.isHost()) { this.mode = 'online'; return; }
    const other = this.nextOpponent();
    this.guestId = other?.id ?? null;
    this.mode = other ? 'online' : String(options.alone ?? 'cpu') === 'couch' ? 'couch' : String(options.alone) === 'practice' ? 'practice' : 'cpu';
  }

  /** Host: who plays against me. Whoever does already, else the one who has been here longest. */
  private nextOpponent(): PlayerInfo | null {
    const net = this.ctx.net, others = net.players().filter((p) => p.id !== net.selfId).sort((a, b) => a.joinOrder - b.joinOrder);
    return others.find((p) => p.id === this.guestId) ?? others[0] ?? null;
  }

  /** Not the host: the host says `who` plays on `side` against it. That is me, or I watch from the host's end. */
  private seatMe(who: string, side: number) {
    this.guestId = who;
    this.watching = who !== this.ctx.net.selfId;
    this.mySide = (side === 0) === this.watching ? 1 : 0;
  }

  private humans(): [PlayerInfo | null, PlayerInfo | null] {
    const { net } = this.ctx, h: [PlayerInfo | null, PlayerInfo | null] = [null, null];
    h[this.mySide] = net.self();
    h[1 - this.mySide] = net.players().find((p) => (net.isHost() ? p.id === this.guestId : p.isHost && p.id !== net.selfId)) ?? null;
    return h;
  }

  /** Practice skips all of it: the player's own fighter, straight away. */
  private async startPractice() {
    this.mode = 'practice'; this.mySide = 0; this.guestId = null;
    const plan = this.makePlan(0, [this.ctx.net.self(), null], 'practice');
    this.ctx.audio.prepareMusic(musicFor(plan.stage)); this.sound.prepare(plan.stage);
    await this.foresee(plan);
    if (this.disposed) return;
    this.newMatch(plan);
  }

  inMenu() { return this.at !== 'fight'; }

  /** Start choosing (the line-up is on screen). `serial` is that of the match being prepared. */
  private openFlow(serial: number) {
    const { net, options } = this.ctx, host = net.isHost();
    if (!this.plan) this.mySide = host ? 0 : 1;
    this.seatPlayers();
    const was = this.circuit;
    this.circuit = null; this.cards.close();
    const other = (1 - this.mySide) as 0 | 1, mode = this.mode;
    const from = this.plan ?? this.makePlan(serial, this.humans(), mode);
    if (was && !this.plan) { from.fighters[this.mySide] = was.hero; from.outfits[this.mySide] = was.outfit; } // (a run nobody started yet: the cursor stays where it was)
    const seats = [0, 1].map((i): Seat => ({
      who: i === this.mySide ? 'local' : mode === 'online' ? 'remote' : mode === 'couch' ? 'local2' : mode === 'practice' || this.circuitMode ? 'none' : 'cpu',
      fighter: i === other && (mode === 'cpu' || mode === 'practice') ? -1 : from.fighters[i], outfit: from.outfits[i], locked: false,
    })) as [Seat, Seat];
    const opt = Number(options.stage), cpu = Number(options.cpuFighter);
    const fixed = options.stage !== undefined && options.stage !== 'random' && Number.isInteger(opt) ? Math.max(0, Math.min(STAGES.length - 1, opt)) : mode === 'practice' ? from.stage : -1;
    this.flow?.dispose();
    this.menu!.couch = mode === 'couch';
    this.set!.dim = 0;
    this.flow = new SelectFlow(this.ctx, this.set!, { seats, mine: this.mySide, serial, stage: fixed, cpuFighter: options.cpuFighter !== undefined && options.cpuFighter !== 'random' && Number.isInteger(cpu) ? cpu : -1, guest: () => this.guestId, names: (who) => this.menu!.names(who), note: this.circuitMode ? 'The Crown Circuit' : '' }, wantsTouch(this.ctx.settings.touchControls));
    this.flow.onStageKnown = (stage) => { if (this.circuitMode) return; this.ctx.audio.prepareMusic(musicFor(stage)); this.sound.prepare(stage); };
    if (fixed >= 0) this.flow.onStageKnown(fixed);
    this.flow.onDone = (picks, stage) => { if (this.circuitMode) this.startCircuit(serial, picks[this.mySide]); else void this.launch(this.planOf(serial, picks, stage), 'full'); };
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
    this.toLineUp = run;
    this.vs!.names(-1);
    this.vs!.close('Back to the line-up', 'Choose your fighter');
    await this.wait(DOOR + 0.06);
    if (gone()) return;
    this.hud.root.style.visibility = 'hidden';
    this.hud.hidePanel(); this.sound.leave();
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
    // (not if the host left on the way here: I am the host now, and nobody sits opposite)
    if (table && this.flow && !this.ctx.net.isHost()) this.takeTable(table);
    await this.wait(0.12);
    if (!gone()) this.vs!.open();
  }

  // ------------------------------------------------------------------ the Crown Circuit

  /** Playing alone, and the lobby or the home page asked for the Circuit. */
  private get circuitMode() { return this.mode === 'cpu' && String(this.ctx.options.alone) === 'circuit'; }

  /** The fighter is chosen: introduce their rival, let them choose a season if there are two, and show the way up. */
  private startCircuit(serial: number, pick: Pick) {
    this.run++;
    this.at = 'show'; this.coming = null;
    this.flow?.dispose(); this.flow = null;
    if (this.set) this.set.dim = 1;
    this.circuitBefore = readRecord(loadGameData('duel', RECORD_KEY));
    const seed = mix(this.ctx.seed, 101 + this.circuitsDrawn++), two = seasonOpen(this.circuitBefore), back = () => this.openFlow(serial);
    const enter = (season: 1 | 2) => {
      const c = this.circuit = newRun(pick.fighter, pick.outfit, seed, season);
      this.cards.ladder(c, [{ label: 'Start the run', primary: true, go: () => this.nextBout(serial) }, { label: 'Change fighter', go: back }]);
      this.readAhead(c, serial);
      this.sound.cue('swish');
    };
    this.circuit = newRun(pick.fighter, pick.outfit, seed);
    this.cards.rival(this.circuit, this.circuitBefore, two
      ? [{ label: 'First season', primary: true, go: () => enter(1) }, { label: 'Second season', go: () => enter(2) }, { label: 'Back', go: back }]
      : [{ label: 'See the way up', primary: true, go: () => enter(1) }, { label: 'Change fighter', go: back }]);
    // (the first bout is the same in both seasons)
    this.readAhead(this.circuit, serial);
    this.sound.cue('swish');
  }

  /** The bout the run is at, as a match. */
  private boutPlan(c: CircuitRun, serial: number): MatchPlan {
    const b = boutOf(c), me = this.mySide, plan = this.makePlan(serial, this.humans(), 'cpu');
    plan.fighters[me] = c.hero; plan.outfits[me] = c.outfit; plan.fighters[1 - me] = b.rival; plan.outfits[1 - me] = b.outfit;
    plan.stage = b.stage; plan.roundsToWin = b.rounds;
    return plan;
  }

  /** On to the bout the run is at. */
  private nextBout(serial = (this.plan.serial + 1) & 255) {
    const c = this.circuit;
    if (!c || !this.alone) return;
    const plan = this.boutPlan(c, serial);
    this.cards.close();
    this.ctx.audio.sfx('duelReady', 0.7);
    void this.launch(plan, 'full');
  }

  /** Get the next bout ready while its card is read (once the card stands still). */
  private readAhead(c: CircuitRun, serial: number) {
    setTimeout(() => { if (!this.disposed && this.circuit === c && this.cards.open && c.state === 'on') void this.foresee(this.boutPlan(c, serial)); }, 700);
  }

  /** A bout of the run is over: count it, save it, and say what comes next. */
  private boutOver(c: CircuitRun, st: DuelState, winner: 0 | 1) {
    const me = this.mySide;
    finishBout(c, winner === me, [st.fighters[me].wins, st.fighters[1 - me].wins]);
    // The card has the picture to itself.
    this.hud.hideHint(); this.hud.clearAnnounce(); this.hud.root.style.visibility = 'hidden';
    this.circuitCard(c);
  }

  private circuitCard(c: CircuitRun) {
    const { record, best } = addRun(this.circuitBefore, c), lobby = { label: 'Lobby', go: () => this.ctx.returnToLobby() };
    saveGameData('duel', RECORD_KEY, record);
    this.sound.cue('swish');
    this.readAhead(c, (this.plan.serial + 1) & 255);
    if (c.state === 'out' || c.state === 'crowned') {
      const won = newUnlocks(this.circuitBefore, record, c.hero), after = [{ label: 'New run', primary: true, go: () => { this.changeFighters(); } }, lobby];
      this.cards.end(c, record, best, won.length ? [{ label: 'See what you won', primary: true, go: () => { this.cards.unlocks(c, won, after); this.sound.cue('swish'); } }] : after);
    }
    else if (c.state === 'lost') this.cards.ladder(c, [{ label: 'Try again', primary: true, go: () => { if (retryBout(c)) this.nextBout(); } }, { label: 'End the run', go: () => { endRun(c); this.circuitCard(c); } }]);
    else if (boutOf(c).final) this.cards.ladder(c, [{ label: 'To the final', primary: true, go: () => { this.cards.final(c, [{ label: 'Break the crown', primary: true, go: () => this.nextBout() }]); this.ctx.audio.musicStinger('roundStart'); } }, lobby]);
    else this.cards.ladder(c, [{ label: 'Next bout', primary: true, go: () => this.nextBout() }, lobby]);
  }

  /** What the simulation is told of the holder's edge. */
  private boostOf(plan: MatchPlan): DuelOptions['boost'] {
    const boost = this.circuit && plan.guestSide === NO_GUEST ? boutOf(this.circuit).boost : null;
    return boost ? (this.mySide === 0 ? [null, boost] : [boost, null]) : undefined;
  }

  /** The run that is on its way back to the line-up. */
  private toLineUp = -1;

  /** Not the host: the select screen as the host has it. */
  private takeTable(m: SelMessage) {
    const flow = this.flow!;
    this.guestId = m.who; this.watching = m.who !== this.ctx.net.selfId;
    flow.serial = m.n; flow.table(m);
    this.mySide = this.watching ? ((1 - flow.mine) as 0 | 1) : flow.mine;
    this.mode = 'online'; this.newHost = false;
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
    if (this.ctx.net.isHost() && this.guestId && this.coming) this.ctx.net.send('ds', { k: 'go', plan: this.coming, kind: this.comingKind, who: this.guestId } satisfies SetupMessage);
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
    // A match I do not have yet: after mine, or the first word of a host I do not know.
    const next = (n: number) => this.newHost || have < 0 || newer(n, have);
    if (m.k === 'sel') {
      // (already choosing: the host's word goes, whatever we thought we were preparing)
      if (this.at === 'select') this.takeTable(m);
      else if (next(m.n) && !this.selecting) { this.selecting = true; this.newHost = false; void this.toSelect(m.n, m).finally(() => { this.selecting = false; }); }
      return;
    }
    if (!validPlan(m.plan)) return;
    if (next(m.plan.serial) || (this.at === 'select' && m.plan.serial === have)) { this.seatMe(m.who, m.plan.guestSide); void this.launch(m.plan, m.kind === 'sting' ? 'sting' : 'full'); }
  }
  private selecting = false;

  /** The way into a match: doors, the stage is built behind them, the introduction, the fight. */
  private async launch(plan: MatchPlan, kind: ShowKind) {
    const run = ++this.run, gone = () => run !== this.run || this.disposed;
    const { net, audio } = this.ctx, vs = this.vs!, set = this.set;
    if (!net.isHost()) { this.newHost = false; this.mode = 'online'; }
    this.at = 'show'; this.coming = plan; this.comingKind = kind;
    this.skipped = false; this.guestReady = false;
    this.sendGo();
    if (plan.guestSide !== NO_GUEST) this.rivalToken = net.players().find((p) => p.id === this.guestId)?.token ?? this.rivalToken;
    audio.prepareMusic(musicFor(plan.stage)); this.sound.prepare(plan.stage);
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

    if (fresh) { await this.foresee(plan); if (gone()) return; }
    // (the plan may have changed meanwhile: somebody left)
    this.newMatch(this.coming, false);
    const made = this.picture, warm = fresh && made ? (this.warmed?.scene === made.scene ? this.warmed.done : this.warming(made)) : Promise.resolve();
    if (full && set) {
      const colours = this.sideColors(), spotOf = (s: number): Spot => ({ fighter: plan.fighters[s], outfit: plan.outfits[s], colour: colours[s], locked: true, light: colours[s] });
      set.dim = 0;
      set.faceOff(spotOf(0), spotOf(1), plan.outfits[0] === plan.outfits[1]);
      // Shaders first: while they are being built the graphics chip stutters, so that happens behind the
      // doors, and so do the first drawings of the stage (meshes and pictures go to the chip then).
      if (fresh) {
        // (a stage whose shaders are not ready would hold the page up: then it is shown after the introduction, not before)
        const ready = await Promise.race([warm.then(() => true), this.wait(2.5).then(() => false)]);
        if (gone()) return;
        if (ready) { this.showStage(); await this.wait(0.08); if (gone()) return; }
      }
      if (this.onStage) { set.show(); this.onStage = false; }
      await this.wait(0.1);
      if (gone()) return;
      // (with reduced motion the shots only cut: the camera stands still and the names fade in)
      for (const s of [0, 1] as const) {
        if (this.skipped) break;
        set.setShot(s ? 'faceB' : 'faceA'); vs.names(s);
        if (vs.shut) vs.open();
        this.sound.cue('swish');
        await this.wait(1.15, true);
        if (gone()) return;
      }
      if (!this.skipped) {
        set.setShot('both'); vs.names('both');
        if (vs.shut) vs.open();
        audio.musicStinger('roundStart'); this.sound.cue('swish');
        await this.wait(1.6, true);
        if (gone()) return;
      }
      await warm;
      if (gone()) return;
      vs.names(-1);
      if (!vs.shut) { vs.close('Now fighting at', name, plan.stage); await this.wait(DOOR + 0.06); if (gone()) return; }
      this.showStage();
    } else if (fresh) { await warm; if (gone()) return; this.showStage(); }
    // The first drawings of a new scene are slow: they happen behind the doors.
    if (vs.shut) { await this.wait(0.12); if (gone()) return; }
    if (!net.isHost()) net.send('ds', { k: 'rdy', n: plan.serial }, net.hostId());
    else for (let i = 0; i < WAIT_FOR_GUEST * 10 && this.guestId && !this.guestReady; i++) { await this.wait(0.1); if (gone()) return; }
    if (!full) {
      if (vs.shut) vs.open();
      vs.names('both', true);
      if (fresh) audio.playMusic(musicFor(plan.stage));
      this.sound.cue('swish'); audio.musicStinger('roundStart');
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
    const net = this.ctx.net;
    if (net.isHost()) {
      // The host may have left while I was still loading or watching the introduction, and somebody may have come in.
      this.lead();
      if (!this.guestId) { const p = this.nextOpponent(); if (p) { this.at = 'show'; this.takeOn(p); return; } if (this.plan.guestSide !== NO_GUEST) this.handOverToCpu('The other player left. You are playing the computer now.'); }
    }
    if (!this.onStage) this.showStage();
    this.flow?.dispose(); this.flow = null;
    // Presses made during the introduction are not for the fight.
    for (const s of ['solo', 'p1', 'p2'] as const) this.input.read(s);
    this.ctx.audio.playMusic(musicFor(this.plan.stage)); this.sound.enter();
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
    const net = this.ctx.net;
    return [0, 1].map((s): VersusSide => {
      const mine = s === this.mySide && !this.watching, rival = this.remote(s, plan), online = plan.guestSide !== NO_GUEST;
      return { fighter: plan.fighters[s], light: SIDE_COLORS[s], who: this.mode === 'couch' ? `Player ${s + 1}` : mine ? net.self().name || 'You' : online ? rival?.name ?? 'Rival' : plan.practice ? 'Sparring partner' : this.circuit && boutOf(this.circuit).final ? 'Crownholder' : this.circuit && boutOf(this.circuit).first ? 'Your rival' : 'Computer' };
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
        if (import.meta.env.DEV && typeof location !== 'undefined' && mode === 'practice' && s === 0) {
          const search = new URLSearchParams(location.search);
          const wanted = search.get('fighter')?.toLowerCase();
          const index = FIGHTERS.findIndex(f => f.name.toLowerCase() === wanted);
          if (search.get('crownbreakers') === 'practice' && index >= 0) {
            fighters[s] = index;
            outfits[s] = 0;
          }
        }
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
    this.sim = new DuelSim({ fighters: plan.fighters, roundsToWin: plan.roundsToWin, roundSeconds: plan.roundSeconds, seed: (this.ctx.seed + plan.serial * 7919) >>> 0, stage: plan.stage, practice: plan.practice, boost: this.boostOf(plan) });
    this.tape = new ReplayTape(this.sim.options); this.slow.stop(); this.blow.stop(); this.crowned = [-999, -999];
    this.host = this.ctx.net.isHost() ? new HostSync(this.sim) : null;
    this.guest = this.host ? null : new GuestSync(this.sim, this.watching ? -1 : this.mySide, this.happen);
    this.pendingEvents = [];
    this.announced.clear();
    if (show) this.ctx.audio.playMusic(musicFor(plan.stage));
    this.matchEndShown = false;
    this.cpuMem = [newCpuMemory((this.ctx.seed ^ 0x51) + plan.serial), newCpuMemory((this.ctx.seed ^ 0xa3) + plan.serial)];
    this.updateCtrl();

    const key = this.keyOf(plan);
    if (!this.view || key !== this.viewKey) {
      this.view?.dispose();
      const made = this.next?.key === key ? this.next : { key, ...this.buildView(plan) };
      if (this.next !== made) this.forget();
      this.next = null;
      this.view = made.view; this.picture = made.picture;
      this.viewKey = key;
      if (show) this.showStage();
    } else if (show && !this.onStage) this.showStage();
    this.hud.hidePanel();
    this.hud.clearAnnounce();
    this.practice?.dispose();
    this.practice = null;
    this.sound.match(plan.fighters, plan.stage, this.lookOf(plan));
    this.hud.endless = plan.practice;
    if (plan.practice) {
      const skins: PropSkin[] = (STAGE_PROPS[plan.stage] ?? []).map((p) => p.skin);
      this.practice = new Practice(this.hud.root, this.mySide, plan.fighters[this.mySide], skins, () => this.ctx.returnToLobby());
      this.practice.onStep = (last) => this.ctx.audio.sfx(last ? 'duelTaunt' : 'duelRank', 0.7);
    }
    this.refreshSides();
  }

  private lookOf(plan: MatchPlan): DuelViewOptions { return { fighters: plan.fighters, outfits: plan.outfits, colors: this.sideColors(plan), stage: plan.stage, roundsToWin: plan.roundsToWin, blood: this.ctx.options.blood !== 'off' }; }
  private buildView(plan: MatchPlan, parts?: ViewParts): Omit<Ahead, 'key'> {
    const core = this.ctx.render, was = { finish: core.finish, exposure: core.renderer.toneMappingExposure };
    // DuelView hands its scene to the renderer as soon as it is built. While players choose, and during the
    // introduction, something else is on screen: keep what it asks for until `showStage`.
    let scene: THREE.Scene | null = null, camera: THREE.PerspectiveCamera | null = null, view: DuelView;
    core.setView = (s, c) => { scene = s; camera = c; };
    try { view = new DuelView(core, this.lookOf(plan), parts); }
    finally { delete (core as Partial<RenderCore>).setView; }
    const picture = scene && camera ? { scene, camera, finish: core.finish, exposure: core.renderer.toneMappingExposure } : null;
    core.finish = was.finish; core.renderer.toneMappingExposure = was.exposure;
    return { view, picture };
  }

  // ------------------------------------------------------------------ the next stage, ahead of time

  /** What the next match will be seen with, built and warmed up while something else is on screen. */
  private next: Ahead | null = null;
  /** The last scene whose shaders were (or are being) made ready before its match. */
  private warmed: { scene: THREE.Scene; done: Promise<void> } | null = null;
  private stages = new Map<number, Promise<void>>();
  private got = new Set<number>();
  private fetchStage(stage: number): Promise<void> {
    let p = this.stages.get(stage);
    if (!p) this.stages.set(stage, (p = loadStage(this.ctx.render, this.ctx.assets, stage).catch((e) => console.warn('[duel] stage', e)).then(() => { this.got.add(stage); })));
    return p;
  }

  /** Get everything for this match ready, unless it is already. Its shaders go on being built when this is done (`warmed`). */
  private foresee(plan: MatchPlan): Promise<void> {
    const key = this.keyOf(plan);
    if (this.next?.key === key || (this.view && this.viewKey === key)) return Promise.resolve();
    if (this.building?.key === key) return this.building.done;
    const mine = { key, done: Promise.resolve() };
    this.building = mine;
    mine.done = this.prepare(plan, key, () => this.disposed || this.building !== mine).finally(() => { if (this.building === mine) this.building = null; });
    return mine.done;
  }
  private building: { key: string; done: Promise<void> } | null = null;

  /** In steps: something else is on screen, and moving. */
  private async prepare(plan: MatchPlan, key: string, stale: () => boolean): Promise<void> {
    await this.fetchStage(plan.stage);
    for (const f of plan.fighters) { if (stale()) return; if (FIGHTERS[f]) cutCostume(FIGHTERS[f]); }
    await nextFrame();
    if (stale()) return;
    this.forget();
    const parts = await viewParts(this.ctx.render, this.lookOf(plan), stale);
    if (!parts) return;
    const made = this.buildView(plan, parts);
    this.warmed = made.picture ? { scene: made.picture.scene, done: this.warming(made.picture) } : null;
    this.next = { key, ...made };
  }

  /** The next match will be another one after all. */
  private forget() {
    const old = this.next;
    this.next = null;
    if (!old) return;
    const { view } = old;
    // (not under the hands of whoever is warming it up)
    if (this.warmed && this.warmed.scene === old.picture?.scene) { void this.warmed.done.then(() => view.dispose()); this.warmed = null; } else view.dispose();
  }

  /** While fighters are locked in and a stage is looked at: that is probably where they will fight. */
  private guess(dt: number) {
    const f = this.flow, plan = f?.likely && !this.circuitMode ? this.planOf(f.serial, f.likely.picks, f.likely.stage) : null, key = plan ? this.keyOf(plan) : '';
    if (key !== this.guessed) { this.guessed = key; this.guessT = 0; }
    if (!plan || this.guessT < 0 || (this.guessT += dt) < 0.4) return;
    this.guessT = -1;
    void this.foresee(plan);
  }
  private guessed = ''; private guessT = 0;

  /** What a view was built for: another match with the same key can use it again. */
  private keyOf(plan: MatchPlan) { return `${plan.fighters}|${plan.outfits}|${plan.stage}|${this.sideColors(plan)}|${plan.roundsToWin}`; }

  /** Who drives each side on this device, from the plan. */
  private updateCtrl() { this.ctrl = this.ctrlOf(this.plan); }
  private ctrlOf(p: MatchPlan): [Ctrl, Ctrl] {
    const net = this.ctx.net;
    const ctrl: [Ctrl, Ctrl] = ['cpu', 'cpu'];
    for (const s of [0, 1] as const) {
      if (!net.isHost() && (this.watching || s !== this.mySide)) ctrl[s] = 'remote'; // the guest only predicts the host's side
      else if (s === this.mySide) ctrl[s] = 'local';
      else if (p.guestSide === s && this.guestId) ctrl[s] = 'remote';
      else if (p.cpu[s]) ctrl[s] = 'cpu';
      else ctrl[s] = 'local2';
    }
    return ctrl;
  }

  private get couch() {
    return this.ctrl.includes('local2');
  }

  /** The player at the other end who has this side. */
  private remote(s: number, plan = this.plan): PlayerInfo | null {
    const net = this.ctx.net;
    return net.players().find((p) => (net.isHost() || s === plan.guestSide ? p.id === this.guestId : p.isHost)) ?? null;
  }

  private playerOnSide(s: number, ctrl = this.ctrl, plan = this.plan): PlayerInfo | null {
    if (ctrl[s] === 'local') return this.ctx.net.self();
    return ctrl[s] === 'remote' ? this.remote(s, plan) : null;
  }

  private sideColors(plan = this.plan): [string, string] {
    const ctrl = this.ctrlOf(plan);
    return [0, 1].map((s) => this.playerOnSide(s, ctrl, plan)?.color ?? (ctrl[s] === 'local2' ? SIDE_COLORS[s] : CPU_COLOR)) as [string, string];
  }

  /** Name plates, the move list and touch controls for the current sides. */
  private refreshSides() {
    const sides = [0, 1].map((s): SideInfo => {
      const fighter = this.plan.fighters[s];
      const first = FIGHTERS[fighter]?.name.split(' ')[0] ?? 'Fighter';
      const p = this.playerOnSide(s);
      if (this.couch) return { fighter, tag: s === 0 ? 'P1' : 'P2', winnerName: s === 0 ? (p?.name || 'Player 1') : 'Player 2' };
      if (this.ctrl[s] === 'cpu') { const holder = !!this.circuit && boutOf(this.circuit).final; return { fighter, tag: holder ? 'Holder' : 'CPU', winnerName: first, health: this.sim.options.boost?.[s]?.health }; }
      if (this.ctrl[s] === 'local') return { fighter, tag: 'You', winnerName: p?.name || first, champion: isChampion(readRecord(loadGameData('duel', RECORD_KEY)), fighter) };
      return { fighter, tag: short(p?.name || 'Rival'), winnerName: p?.name || first };
    }) as [SideInfo, SideInfo];
    const table = (s: number) => { const f = FIGHTERS[this.plan.fighters[s]]; return f ? MOVES[moveKey(f)] : null; };
    this.hud.setup(sides, this.plan.roundsToWin, [table(0), table(1)]);
    this.keysKey = '';
    this.refreshKeys();

  }

  /** What to call the controls of a side, for what its player holds right now. */
  private sideKeys(s: number): SideKeys | null {
    const slot = this.slotOf(s);
    if (!slot) return null;
    const hold = this.ctx.settings.fight.holdClash;
    if (this.input.device[slot] === 'pad') return { keys: this.input.labels(slot, 'pad'), touch: false, pad: true, hold };
    if (this.touchOn) return { keys: TOUCH_LABELS, touch: true, pad: false, hold };
    return { keys: this.input.labels(slot), touch: false, pad: false, hold };
  }

  /** The buttons to name in prompts, for whoever plays on this device and what they hold right now. */
  private refreshKeys() {
    const keys: [SideKeys | null, SideKeys | null] = [this.sideKeys(0), this.sideKeys(1)], now = JSON.stringify(keys);
    if (now === this.keysKey) return;
    this.keysKey = now;
    this.hud.plus.setKeys(keys);
    this.practice?.setKeys(keys[this.mySide]);
    const k = keys[this.mySide];
    this.hud.movesKey(k?.touch ? '' : (k ? this.input.labels(this.slotOf(this.mySide)!, k.pad ? 'pad' : 'keys').moves : '').split(' / ')[0]);
    const cols: MoveListColumn[] = [];
    for (const s of [0, 1] as const) {
      const mine = keys[s], f = FIGHTERS[this.plan.fighters[s]];
      if (mine) cols.push({ fighter: this.plan.fighters[s], heading: this.couch ? `Player ${s + 1}` : 'Your fighter', moves: f ? MOVES[moveKey(f)] : null, compact: this.couch, keys: mine.keys });
    }
    const pad = this.input.labels(this.couch ? 'p1' : 'solo', 'pad'), more = [pad.dash && `${pad.dash} dash`, pad.dodge && `${pad.dodge} dodge`].filter(Boolean).map((t) => ` · ${t}`).join('');
    this.hud.buildMoves(cols, `Gamepad${this.couch ? ' (press a button to join)' : ''}: ${pad.move} · ${pad.jump} jump · ${pad.light} light · ${pad.heavy} heavy · ${pad.special} special · ${pad.block} block${more}`);
  }

  private showControlsHint() {
    if (this.plan.practice) return; // the checklist tells it better
    if (this.couch) {
      this.hud.showHint([
        ...(['p1', 'p2'] as const).map((slot, i): [string, string] => { const l = this.input.labels(slot, this.input.device[slot] === 'pad' ? 'pad' : 'keys'), one = (t: string) => t.split(' / ')[0]; return [`Player ${i + 1}`, `${one(l.move)}, ${one(l.jump)} ${one(l.crouch)} · ${one(l.light)} light · ${one(l.heavy)} heavy · ${one(l.special)} special · ${one(l.block)} block`]; }),
        ['Moves', `Hold ${this.input.labels('p1').moves}`],
        ...TRICKS,
      ], 'Two players, one keyboard', true);
      return;
    }
    if (this.touchOn) {
      this.hud.showHint([['Stick', 'move, jump (up), crouch (down)'], ['Dash, Dodge', 'one tap each'], ['Use', 'between Light and Heavy: both at once'], ['Burst', 'between Block and Special'], ['Crown Art', 'down + Special with a full meter'], ...TRICKS], 'Controls');
      return;
    }
    const pad = this.input.device.solo === 'pad', k = this.input.labels('solo', pad ? 'pad' : 'keys');
    this.hud.showHint([
      ['Move', k.move], ['Jump', k.jump], ['Crouch', k.crouch], ['Dash', pad && k.dash ? `${k.dash} or double tap` : 'double tap'],
      ['Light', k.light], ['Heavy', k.heavy], ['Special', k.special], ['Block', k.block],
      ['Crown Art', '↓ + Special, full meter'], ['Moves', `hold ${k.moves}`],
      ...TRICKS.map(([a, b]): [string, string] => [a, a === 'Dodge' && k.dodge ? `${k.dodge} or ${b}` : b]),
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

  /**
   * Touch: the picture moves up a little, so that the fighters stand above the
   * controls (not while somebody is high in the air), or down on an upright
   * phone, away from the checklist; and whoever does end up
   * behind them is seen through them.
   */
  private clearThumbs(st: DuelState) {
    const cam = this.view!.camera;
    if (!this.touchOn) { if (this.raised) { this.raised = 0; cam.clearViewOffset(); } return; }
    const w = innerWidth, h = innerHeight, wide = w > h, high = Math.max(st.fighters[0].y, st.fighters[1].y), want = st.phase === 'finale' || st.phase === 'matchEnd' ? 0 : (wide ? (h < 520 ? 0.17 : 0) : this.practice ? -0.1 : 0) * (1 - Math.min(1, Math.max(0, high - 0.3) / 1.1));
    this.raised += (want - this.raised) * 0.09;
    if (Math.abs(this.raised) < 0.001 && !want) this.raised = 0;
    if (this.raised) cam.setViewOffset(w, h, 0, this.raised * h, w, h); else if (cam.view?.enabled) cam.clearViewOffset();
    if (this.touchCheck % 5) return;
    this.input.seeThrough(st.fighters.map((f) => {
      const a = this.view!.project(f.x, f.y), b = this.view!.project(f.x, f.y + 1.85), half = Math.abs(a.y - b.y) * 0.24;
      return { left: a.x - half, right: a.x + half, top: b.y, bottom: a.y };
    }));
  }
  private raised = 0;

  // ------------------------------------------------------------------ simulation

  update(_dt: number) {
    if (this.disposed) return;
    if (this.at !== 'fight') { this.tape?.stop(); this.before(_dt); return; }
    if (!this.sim) return;
    if (!this.ctx.net.isHost()) {
      this.guestUpdate();
      return;
    }
    if (!this.host) return;
    if (this.cards.open) this.menu?.poll();
    // Paused with nobody else playing: freeze the fight.
    if (!this.ctx.input.enabled && !this.ctrl.includes('remote')) return;
    if (this.tape?.hold(this.sim.state, this.alone && this.skipReplay())) return;
    // (whoever came in meanwhile shares the clock: no more slowing down; a press now is kept for the next step)
    if (!this.alone) this.blow.stop(); else if (!(this.blow.on ? this.blow : this.slow).step(this.sim.state.hitstop > 0)) return;
    const inputs: [FighterInput, FighterInput] = [this.inputFor(0), this.inputFor(1)];
    this.stepSim(inputs);
  }

  /** One tick of choosing fighters or of the introduction. */
  private before(dt: number) {
    if (!this.input.enabled() && this.alone) return; // paused, and nobody else is waiting
    this.menu?.poll();
    if (this.at === 'select') { this.flow?.update(dt); this.guess(dt); }
    else if (this.coming && this.guestId && !this.guestReady && (this.goBeat -= dt) <= 0) this.sendGo();
    this.passTime(dt);
  }

  /** Host / offline: the buttons for side `s` this tick. */
  private inputFor(s: 0 | 1): FighterInput {
    switch (this.ctrl[s]) {
      case 'local': return this.logged(this.input.read(this.couch ? 'p1' : 'solo', situationOf(this.sim.state, s)), s);
      case 'local2': return this.input.read('p2', situationOf(this.sim.state, s));
      case 'cpu': return this.practice ? this.practice.partner(this.sim.state) : cpuInput(this.sim.state, s, this.circuit ? boutOf(this.circuit).skill : this.skill, this.cpuMem[s]);
      case 'remote': return unpackInput(this.host!.guestInput());
    }
  }

  /** Training: list what was read, if the player wants to see it. */
  private logged(i: FighterInput, s: 0 | 1) {
    if (this.practice && this.ctx.settings.fight.showInputs) (this.log ??= new InputLog(this.hud.root)).tick(packInput(i), this.sideKeys(s));
    else if (this.log) { this.log.dispose(); this.log = null; }
    return i;
  }
  private log: InputLog | null = null;

  /** The key set (or pad) of the player on a side; null = nobody on this device. */
  private slotOf(s: number): Slot | null { return this.ctrl[s] === 'local' ? (this.couch ? 'p1' : 'solo') : this.ctrl[s] === 'local2' ? 'p2' : null; }

  /** Big hits are felt in the hands, on a gamepad. Not with reduced motion. */
  private shake(e: DuelEvent) {
    if (this.ctx.render.reducedMotion) return;
    const feel = (s: number, strong: number, weak: number, ms: number) => { const slot = this.slotOf(s); if (slot) this.input.rumble(slot, strong, weak, ms); };
    if (e.type === 'hit' && e.heavy) { if (e.blocked) feel(1 - e.by, 0.15, 0.4, 90); else { feel(1 - e.by, 0.9, 0.6, 220); feel(e.by, 0.35, 0.35, 110); } }
    else if (e.type === 'parry') feel(e.by, 0.2, 0.8, 90);
    else if (e.type === 'guardBreak') feel(e.who, 1, 0.6, 280);
    else if (e.type === 'crownArt') feel(e.by, 0.5, 0.9, 350);
    else if (e.type === 'clash') { feel(0, 0.6, 0.8, 200); feel(1, 0.6, 0.8, 200); }
    else if (e.type === 'ko') { feel(e.loser, 1, 1, 450); feel(1 - e.loser, 0.6, 0.6, 250); }
  }

  /** Host / offline: one simulation step. */
  private stepSim(inputs: [FighterInput, FighterInput]) {
    const events = this.host!.step([packInput(inputs[0]), packInput(inputs[1])]);
    for (const e of events) this.happen(e);
    if (this.circuit) tally(this.circuit, this.sim.state, events, this.mySide);
    this.practice?.tick(this.sim.state);
    this.tape?.record(this.sim);
  }

  /** While the replay runs: a fresh press of any attack button. */
  private skipReplay() {
    if (!this.tape?.playing) { this.pressed = true; return false; }
    const hands = this.couch ? [this.input.read('p1'), this.input.read('p2')] : [this.input.read('solo')], now = hands.some((i) => i.light || i.heavy || i.special), fresh = now && !this.pressed;
    this.pressed = now;
    return fresh;
  }

  /**
   * The biggest moments go by slowly: a counter that launches, a Crown Art that
   * connects, the last blow of a round. Alone (or two on one keyboard) the match
   * itself slows down; online its clock is shared, so only the picture lingers.
   * With reduced motion the end of a round is not slowed at all.
   */
  private linger(e: DuelEvent) {
    const st = this.sim.state;
    let seconds = 0, rate = 0.35, always = false;
    const calm = this.ctx.render.reducedMotion;
    if (e.type === 'crownArt') this.crowned[e.by] = st.tick;
    else if (e.type === 'ko' && st.timer > 0) { if (this.alone && !calm && !this.plan.practice) { this.slow.stop(); this.blow.start(this.decided(st) ? LAST_BLOW : ROUND_BLOW); } return; } // (online the view has it: `blowPace`)
    else if (e.type === 'finale') { if (calm) return; seconds = 0.5; rate = 0.3; always = true; }
    else if (e.type === 'hit' && !e.blocked) {
      const by = st.fighters[e.by];
      if (st.tick - this.crowned[e.by] < 200 && (by.move === 'crownArt' || e.projectile)) { this.crowned[e.by] = -999; seconds = 0.45; }
      else if (e.counter && st.fighters[1 - e.by].state === 'launched' && by.combo <= 1) seconds = 0.42;
    }
    if (!seconds || this.plan.practice) return;
    if (this.alone) this.slow.start(seconds, rate, always); else if (this.view && e.type !== 'ko' && e.type !== 'finale') this.view.hang = 0.22; // (those two have it in the view already)
  }

  /** Is the match won with this round? True from the last blow on. */
  private decided(st: DuelState) {
    const w = st.roundWinner;
    return (w === 0 || w === 1) && st.fighters[w].wins + (st.phase === 'ko' || st.phase === 'finale' ? 1 : 0) >= Math.max(1, this.plan.roundsToWin);
  }

  /** Something happened, and this is the one time it is heard and seen here: it goes to sound, the view and the HUD. */
  private happen = (e: DuelEvent, tick?: number) => {
    this.tape?.note(e, tick === undefined ? this.sim.state.tick : tick + 1); // (the guest's steps count from 0)
    this.linger(e);
    this.sound.event(e, this.sim.state);
    this.shake(e);
    if (e.type === 'swing' && this.log && this.ctrl[e.by] === 'local') { const f = FIGHTERS[this.sim.state.fighters[e.by].fighter]; this.log.note(MOVES[moveKey(f)]?.[e.slot]?.name ?? ''); }
    if (e.type === 'clash') this.hud.announce('Clash!', '', '#ffd23f', 520);
    this.pendingEvents.push(e);
    this.practice?.event(e, this.sim.state);
    // If nothing draws for a while (hidden tab), do not let events pile up.
    if (this.pendingEvents.length > 240) this.pendingEvents.splice(0, this.pendingEvents.length - 240);
  };

  /** Not the host: step my copy, and tell the host what I press. */
  private guestUpdate() {
    if (!this.guest) return;
    const net = this.ctx.net, mine = packInput(this.input.read('solo', this.guest.started ? situationOf(this.guest.shown(), this.mySide) : undefined));
    // (both copies stand still for the replay, for the same number of ticks; what I press goes on being sent)
    if (!this.guest.started || !this.tape?.hold(this.sim.state)) {
      this.guest.update(mine, Math.max(0, net.ping() || 0) / (1000 / 60));
      if (this.guest.started) this.tape?.record(this.sim, this.guest.shown());
    }
    const packet = this.guest.packet(this.plan.serial);
    if (packet) net.send('di', packet, net.hostId());
  }

  /** Host: the guest's buttons. */
  private onGuestInput(data: unknown, from: string) {
    if (!this.ctx.net.isHost() || from !== this.guestId || !this.host) return;
    const bytes = toBytes(data), p = bytes && readInputs(bytes);
    if (p && p.serial === this.plan.serial) this.host.receive(p); // (else it was meant for an older match)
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
          this.sound.cue('bell');
          a.musicStinger('roundStart');
        }
        // Thunderhead comes with the weather (the view shows the bolt on the same tick).
        if (st.phaseTicks >= STRUCK && this.plan.fighters.some((f) => FIGHTERS[f]?.id === 'thunderhead') && once('bolt') && fresh) this.sound.cue('thunder');
        break;
      case 'fight':
        if (once('fight') && fresh) {
          this.hud.announce('Fight!', '', 'var(--accent-hi)', 750);
          this.sound.cue('fight');
        }
        break;
      case 'ko':
        // The music stops on the blow; after a finisher the call waits for the beat of silence to pass.
        if (st.timer > 0 && once('hush') && fresh) a.musicStinger('ko');
        if (st.phaseTicks >= (st.timer > 0 && this.decided(st) ? CALL_AFTER : 0) && once('ko') && fresh) {
          if (st.timer <= 0) { this.hud.announce('Time up', '', 'var(--warn)', 1400); this.sound.cue('timeUp'); }
          else { this.hud.announce('K.O.', '', '#ff2d46', 1500); this.sound.cue('ko'); }
        }
        break;
      case 'roundEnd':
        if (once('roundEnd') && fresh) {
          const w = st.roundWinner;
          const won = this.decided(st);
          let big = 'Draw', sub = '', color = '#fff';
          if (w === 0 || w === 1) {
            const f = st.fighters[w];
            const perfect = f.health >= f.maxHealth;
            // The match: the name alone, as big as it goes, under the winner's pose. (The result card brings the figures.)
            big = won ? this.winnerName(w) : `${this.winnerName(w)} wins`;
            sub = won ? `${this.circuit && boutOf(this.circuit).final && w === this.mySide ? 'Breaks the crown' : 'Wins the match'}${perfect ? ' · Perfect' : ''}` : perfect ? 'Perfect' : '';
            color = SIDE_COLORS[w];
          }
          // Time ran out without a K.O. phase: say so first.
          if (st.timer <= 0 && !this.announced.has(key('ko'))) { sub = sub ? `Time up · ${sub}` : 'Time up'; this.sound.cue('timeUp'); }
          this.hud.announce(big, sub, color, won ? 3000 : 1800, won ? 'champ' : w === 0 || w === 1 ? 'low' : undefined);
          this.sound.cue(w === 2 ? 'timeUp' : 'win');
        }
        {
          const w = st.roundWinner, his = (w === 0 || w === 1) && this.decided(st) && FIGHTERS[this.plan.fighters[w]]?.id === 'thunderhead', t = his ? st.fighters[w as 0 | 1].stateTicks : -1;
          if (t >= 10 && once('roll')) this.sound.cue('storm');
          if (t >= RUNG && once('rung')) this.sound.cue('vane');
        }
        break;
      case 'matchEnd':
        if (!this.matchEndShown && st.phaseTicks >= (this.circuit ? 105 : 60)) { this.showMatchEnd(st); if (once('victory')) a.musicStinger('victory'); }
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
    if (this.circuit) { this.boutOver(this.circuit, st, w); return; }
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

  /** Host: [version, plan, who the guest is][what HostSync has to say]. */
  serializeState(): Uint8Array | null {
    if (!this.host || !this.guestId || this.at !== 'fight') return null;
    const p = this.plan;
    const w = new BinWriter(512);
    w.u8(SNAP_VERSION).u8(p.serial)
      .u8(p.fighters[0]).u8(p.fighters[1]).u8(p.outfits[0]).u8(p.outfits[1])
      .u8(p.stage).u8(p.roundsToWin).u8(p.roundSeconds)
      .u8((p.cpu[0] ? 1 : 0) | (p.cpu[1] ? 2 : 0) | (p.practice ? 4 : 0)).u8(p.guestSide)
      .u16(markOf(this.guestId));
    return this.host.snapshot(w, this.ctx.net.players().length > 2);
  }

  /** Not the host: where the host's fight stands. */
  applyState(data: Uint8Array) {
    const net = this.ctx.net;
    if (net.isHost() || this.disposed) return;
    const bytes = toBytes(data);
    if (!bytes || bytes.length <= SNAP_HEADER || bytes[0] !== SNAP_VERSION) return;
    if (!this.ready) { this.heard = bytes; return; } // still loading
    const r = new BinReader(bytes);
    r.u8();
    const plan: MatchPlan = {
      serial: r.u8(), fighters: [r.u8(), r.u8()], outfits: [r.u8(), r.u8()], stage: r.u8(),
      roundsToWin: r.u8(), roundSeconds: r.u8(), cpu: [false, false], practice: false, guestSide: 0,
    };
    const flags = r.u8();
    plan.cpu = [!!(flags & 1), !!(flags & 2)];
    plan.practice = !!(flags & 4);
    plan.guestSide = r.u8();
    const mark = r.u16(), who = net.players().find((p) => markOf(p.id) === mark);
    if (!validPlan(plan) || !who) return;
    if (this.at !== 'fight') {
      // Our own introduction of this very match is about to end, or this is still the match before.
      const n = plan.serial;
      if (this.at === 'show' && !this.newHost && (!this.coming || n === this.coming.serial || !newer(n, this.coming.serial))) return;
      if (this.at === 'select' && !this.newHost && this.plan?.serial === n) return;
    }

    const old = this.plan;
    const same = !!old && !!this.guest && old.serial === plan.serial && this.keyOf(old) === this.keyOf(plan) && old.roundSeconds === plan.roundSeconds
      && old.practice === plan.practice && old.guestSide === plan.guestSide && this.guestId === who.id;
    this.newHost = false;
    this.mode = 'online';
    if (!same || this.at !== 'fight') {
      // (they come 30 times a second: one of the next will find it there)
      if (this.keyOf(plan) !== this.viewKey && !this.got.has(plan.stage)) { void this.fetchStage(plan.stage); return; }
      // The host is fighting already, or in another match than I am: straight to it.
      this.run++; this.waits = [];
      this.seatMe(who.id, plan.guestSide);
      this.newMatch(plan);
      if (this.at !== 'fight') this.begin();
    } else if (old.cpu[0] !== plan.cpu[0] || old.cpu[1] !== plan.cpu[1]) {
      this.plan = { ...old, cpu: plan.cpu };
      this.refreshSides();
    }
    try { this.guest!.receive(r); } catch (e) { console.warn('Crownbreakers: bad snapshot', e); }
  }

  onPlayerJoin(p: PlayerInfo) {
    const net = this.ctx.net;
    if (!net.isHost() || p.id === net.selfId || !this.ready) return; // (still loading: init looks who is here)
    if (this.guestId && net.players().some((q) => q.id === this.guestId)) { this.ctx.toast(`${p.name} is watching.`); return; }
    this.takeOn(p, `${p.name} joined. New match!`);
  }

  /** Host: a new opponent. They take the other side with their own pick, and a new match starts. */
  private takeOn(p: PlayerInfo, msg = '') {
    const net = this.ctx.net;
    this.guestId = p.id;
    this.mode = 'online';
    // Somebody to play with: a run of the Circuit ends here (what it won so far is saved).
    if (this.circuit) { const waiting = this.at === 'show' && this.cards.open; this.circuit = null; this.cards.close(); if (waiting) { this.openFlow(this.plan ? (this.plan.serial + 1) & 255 : 0); return; } }
    if (this.at === 'select' && this.flow) {
      this.menu!.couch = false;
      this.flow.join(p, unpackPick(p.look, mix(this.ctx.seed, 2 - this.mySide) % FIGHTERS.length));
      return;
    }
    // On the way to the line-up: they find their seat there.
    if (!this.plan || (this.at === 'show' && this.toLineUp === this.run)) return;
    const humans: [PlayerInfo | null, PlayerInfo | null] = [null, null];
    humans[this.mySide] = net.self();
    humans[1 - this.mySide] = p;
    // (what comes next may be planned already, with other fighters than the last match)
    const now = this.at === 'show' && this.coming ? this.coming : this.plan;
    const plan = this.makePlan((now.serial + 1) & 255, humans, 'online', { side: this.mySide, fighter: now.fighters[this.mySide], outfit: now.outfits[this.mySide] });
    plan.stage = now.stage;
    // The same player again after a short break in the connection: with the fighter they had chosen here.
    if (p.token && p.token === this.rivalToken) { const s = 1 - this.mySide; plan.fighters[s] = now.fighters[s]; plan.outfits[s] = now.outfits[s]; tellApart(plan); }
    this.rivalToken = p.token;
    if (msg) this.ctx.toast(msg);
    void this.launch(plan, 'sting');
  }

  onPlayerLeave(p: PlayerInfo) {
    if (!this.ctx.net.isHost() || p.id !== this.guestId || !this.ready) return;
    this.seatEmpty(`${p.name} left.`, 'The computer takes over.');
  }

  /** Host: the guest is gone. Somebody who was watching gets the seat, else the computer. */
  private seatEmpty(gone: string, cpu: string) {
    this.guestId = null;
    const next = this.nextOpponent();
    if (next) this.takeOn(next, `${gone} ${next.name} is next!`); else this.handOverToCpu(`${gone} ${cpu}`);
  }

  /** The host left. If I am the host now I carry on from my own copy; if not, another host will tell me what to do. */
  onHostChanged() {
    if (!this.ctx.net.isHost()) {
      // (I may have been the host myself: two hosts met, and the other one keeps the room)
      this.newHost = true;
      if (this.host && this.sim) { this.guest = new GuestSync(this.sim, this.mySide, this.happen, this.host.start); this.host = null; this.guestId = null; this.updateCtrl(); }
      return;
    }
    if (!this.ready) { this.guestId = null; return; }
    const watched = this.watching;
    this.lead();
    // From the stands into the select screen: it starts over with a seat of my own.
    if (watched && this.at === 'select' && this.flow) { this.openFlow(this.flow.serial); this.ctx.toast('The host left. You play now.'); return; }
    this.seatEmpty('The host left.', 'You are playing the computer now.');
  }

  /** From guest to host: the copy becomes the real fight. */
  private lead() {
    if (this.host || !this.sim) { this.watching = false; return; }
    // (whoever watched sits on the host's side already)
    this.watching = false; this.guestId = null;
    this.host = new HostSync(this.sim, this.guest ? { start: this.guest.start, tick: this.guest.steps } : undefined);
    this.guest = null;
    this.updateCtrl();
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
    this.cpuMem[other] = newCpuMemory((this.ctx.seed ^ 0x77) + (this.host?.tick ?? 0));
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
      this.tape?.stop(); this.tapeHud?.frame(false, -1); this.slow.stop(); this.blow.stop();
      if (this.view) { this.view.shot = null; this.view.pace = 1; }
      const still = !this.input.enabled() && this.alone ? 0 : dt;
      if (this.onStage) { if (this.view && this.sim) this.view.update(this.guest ? this.guest.shown() : this.sim.state, [], still); }
      else if (this.at === 'select' && this.flow) this.flow.draw(still);
      else this.set?.update(still);
      return;
    }
    if (!this.view || !this.sim) return;
    // The "Touch buttons" setting can change from the pause menu; check now and then.
    if (++this.touchCheck % 30 === 0) this.applyTouch();
    if (this.touchCheck % 30 === 1) { const r = this.practice?.root.getBoundingClientRect(), w = Math.max(1, innerWidth); this.view.insetLeft = r && r.width < w * 0.5 ? r.right / w : 0; this.hud.plus.left = this.view.insetLeft * w; }
    const st = this.guest ? this.guest.shown() : this.sim.state;
    this.watchPhase(st);
    const events = this.pendingEvents;
    this.pendingEvents = [];
    const film = this.filmed(), paused = !this.input.enabled() && this.alone;
    this.view.shot = film?.shot ?? null; this.view.still = paused;
    this.view.pace = film ? film.pace : this.alone ? (this.blow.on ? this.blow : this.slow).pace : 1; this.view.shared = !this.alone;
    // What is on the tape goes to the picture and nowhere else.
    if (film) this.view.update(film.state, film.events, paused ? 0 : dt); else this.view.update(st, events, dt);
    this.ctx.audio.setMusicIntensity(this.view.heat);
    this.sound.frame(st, dt, this.view.heat, !this.input.enabled() && this.alone);
    this.clearThumbs(st);
    this.refreshKeys();
    this.practice?.frame();
    this.hud.events(events, st);
    this.hud.frame(st, dt, (x, y) => this.view!.project(x, y));
    this.hud.setMovesOpen(this.input.movesHeld);
  }

  /** The replay's picture for this frame, if one is on; and its graphics. */
  private filmed(): ReplayFrame | null {
    const tape = this.tape;
    if (!tape) return null;
    const film = tape.frame();
    if (tape.wipe === 0 || (film && !this.wiped)) this.sound.cue('swish');
    this.wiped = tape.wipe >= 0 || !!film;
    const w = this.sim.state.roundWinner;
    this.tapeHud?.frame(!!film, tape.wipe, film ? (film.shot.last ? 'The finish' : `Round ${this.sim.state.round}`) : '', this.alone, w === 0 || w === 1 ? SIDE_COLORS[w] : '#7a8492');
    return film;
  }
  private wiped = false;

  dispose() {
    this.disposed = true;
    this.run++; this.waits = [];
    this.cards?.close();
    this.flow?.dispose(); this.menu?.dispose(); this.vs?.dispose(); this.set?.dispose();
    this.flow = null; this.set = null; this.picture = null;
    this.sound.dispose();
    this.practice?.dispose();
    this.log?.dispose();
    this.input.dispose();
    this.view?.dispose();
    this.view = null;
    this.forget();
    // The select screen and the stages set a film look and an exposure: the next game must not inherit them.
    this.ctx.render.finish = null;
    this.ctx.render.renderer.toneMappingExposure = 1;
    this.hud?.dispose(); this.tapeHud?.dispose();
    this.ctx.input.setTouchLayout(null);
    this.pendingEvents = [];
  }
}

/** The same fighter in the same clothes on both sides: dress side 1 differently. */
function tellApart(p: { fighters: [number, number]; outfits: [number, number] }) {
  if (p.fighters[0] === p.fighters[1] && p.outfits[0] === p.outfits[1] && p.outfits[1] !== 3) p.outfits[1] = p.outfits[1] === 0 ? 1 : 0;
}

/** Is match serial `a` after `b`? They wrap at 256. */
const newer = (a: number, b: number) => { const d = (a - b) & 255; return d > 0 && d < 128; };

/** Two bytes that stand for a peer id in every snapshot. */
function markOf(id: string) {
  let n = 7;
  for (let i = 0; i < id.length; i++) n = (Math.imul(n, 31) + id.charCodeAt(i)) | 0;
  return (n ^ (n >>> 16)) & 0xffff;
}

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
