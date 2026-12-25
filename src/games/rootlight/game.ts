/**
 * Rootlight: the last Grower and the last Lamplighter, two players, one light.
 *
 *  - online: two devices. Both run the whole game and only exchange key
 *            presses (net/rollback.ts). The host picks levels.
 *  - couch:  two players, one screen.
 *  - solo:   one player switches between both heroes.
 */
import * as THREE from 'three';
import type { GameContext, GameInstance, PlayerInfo } from '../../platform/types';
import { songLoop } from '../../platform/audio/soundtrack';
import { toBytes } from '../../platform/net/codec';
import { BURR, FILO, type Ev, type HeroId, type Line } from './sim/defs';
import { BOND, alive, CUTS, DRAW, INVUL, HP } from './sim/combat';
import { World } from './sim/world';
import { LEVELS, missionOf } from './levels';
import { Rollback, stateToText, textToState } from './net/rollback';
import { KEY_NAMES, PAD_NAMES, RootInput, TOUCH_NAMES, wantsTouch, type Slot } from './input';
import { Ambience } from './view/ambience';
import type { HeroLook } from './view/heroes';
import { HERO_NAME, Hud, type Prompt } from './view/hud';
import { Menus, loadSave, writeSave, type Save } from './view/menus';
import { Stage } from './view/stage';

type Mode = 'solo' | 'couch' | 'online';
type Phase = 'menu' | 'play' | 'result';
/** Everything needed to begin somewhere; the host sends the same to a friend. */
interface Start { e: number; l: number; c: number; seeds: number; time: number; falls: number; burr: string; state?: string }

const C = (h: string) => new THREE.Color(h);
const LEAF = C('#a3c95a'), BARK = C('#a8683a'), GOLD = C('#ffb84a'), PALE = C('#fff0c8'), INKY = C('#4c2a48'), BONE = C('#ecdcc0'), DUST = C('#a9a08c'), FOAM = C('#bdf0ff'), RED = C('#ff3a58'), VIOLET = C('#c79bff'), PINK = C('#ff9ac0'), ROSE = C('#d8527a');

export class RootlightGame implements GameInstance {
  private stage!: Stage;
  private hud!: Hud;
  private menus!: Menus;
  private input = new RootInput();
  private air: Ambience;
  private save = loadSave();
  private mode: Mode = 'solo';
  private phase: Phase = 'menu';
  private world: World | null = null;
  private rb: Rollback | null = null;
  private level = 0;
  private epoch = 1;
  private base = { time: 0, falls: 0 };
  /** Solo: who is being moved. Couch: which hero player 1 has. */
  private active: HeroId = BURR;
  private mate = '';
  /** Peer who plays Burr (online). */
  private burrIs = '';
  private busy = false;
  private disposed = false;
  private heard = false;
  private helloT = 0;
  private said = new Set<string>();
  private hintsDone = new Set<number>();
  private roomT = 0;
  private resultIn = 0;
  /** Heroes in the next frame. Pictures lie between now and then, so nothing you press is shown late. */
  private next = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
  /** Sudden small moves (a ledge, a correction from the network) fade out here. */
  private off = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
  private impact = [0, 0];
  private movers: { o: Record<string, number>; k: string }[] = [];
  private was = new Float64Array(0);
  private now = new Float64Array(0);
  private stepAcc = [0, 0];
  private zipT = 0;
  private beat = 0;
  private lastRoom = -1;
  private toldWind = 0;

  constructor(private ctx: GameContext) { this.air = new Ambience(ctx.audio); }

  // ------------------------------------------------------------------ setup

  async init() {
    const { render, net, loading } = this.ctx;
    render.setMaterialHook(null);
    render.bloomStrength = 0.3; render.speedEffect = 0;
    loading.progress(0.2, 'Waking the garden');
    await nextFrame();
    this.stage = new Stage(render);
    this.hud = new Hud(this.ctx.hud);
    this.menus = new Menus(this.ctx.hud);
    this.hud.onVoice = (who) => this.ctx.audio.sfx(who === 'burr' ? 'rlVoiceB' : who === 'filo' ? 'rlVoiceF' : 'rlVoiceE', 0.8, 0.88 + Math.random() * 0.3);
    this.input.onAny = (c) => { if (c === 'KeyM' && this.phase === 'play' && this.leads()) this.openMap(); if (c === 'KeyH' && this.phase === 'play') this.showHint(); };
    this.input.aim = (x, y, slot) => {
      const w = this.world, h = w?.heroes[slot === 'solo' ? this.me : this.active];
      if (!w || !h || this.phase !== 'play' || h.dead) return null;
      const at = this.stage.cam.screen(h.x, h.y + 0.75), r = this.ctx.render.renderer.domElement.getBoundingClientRect();
      return { x: x - r.left - at.x * r.width, y: r.top + at.y * r.height - y };
    };
    this.ctx.input.setTouchLayout(null);
    this.buttons();
    this.burrIs = String(this.ctx.options.hostHero ?? '0') === '1' ? '' : net.selfId;

    net.on('hi', (_d: unknown, from: string) => { if (net.isHost()) this.welcome(from); });
    net.on('go', (d: Start, from: string) => { if (!net.isHost() && from === net.hostId()) { this.heard = true; this.mate = from; this.mode = 'online'; void this.begin(d); } });
    net.on('map', (d: { open: number; best: Save['best']; burr: string }, from: string) => { if (net.isHost() || from !== net.hostId()) return; this.heard = true; this.mate = from; this.mode = 'online'; this.burrIs = String(d?.burr ?? ''); this.toMenu(); this.menus.map({ save: { ...this.save, open: Math.min(LEVELS.length - 1, Number(d?.open) || 0), best: d?.best ?? {}, at: null }, play: null, crew: this.crew(), swap: null, waitFor: this.nameOf(from) }); });
    net.on('story', (d: { m: number; end: boolean }, from: string) => { if (net.isHost() || from !== net.hostId()) return; this.heard = true; this.toMenu(); this.showStory(Number(d?.m) || 0, !!d?.end, null); });
    net.on('k', (d: unknown, from: string) => { const b = toBytes(d); if (b && from === this.mate) this.rb?.receive(b, net.ping()); });
    net.on('resync', (_d: unknown, from: string) => { if (net.isHost() && from === this.mate && this.phase !== 'menu') this.shareState(); });

    loading.progress(0.6, 'Lighting the lamps');
    // Something to look at behind the menus.
    this.build(this.save.at?.level ?? this.save.open, 0);
    this.phase = 'menu'; this.hud.playing(false);
    await render.compile(this.stage.scene, this.stage.cam.cam).catch(() => {});
    if (this.disposed) return;
    if (!net.isHost()) { this.mode = 'online'; this.mate = net.hostId(); this.hud.wait(`Waiting for ${this.nameOf(this.mate)}`); net.send('hi', 1, this.mate); return; }
    const other = net.players().find((p) => p.id !== net.selfId);
    if (other) { this.mode = 'online'; this.mate = other.id; this.openMap(); }
    else this.menus.who((two) => { this.click(); this.mode = two ? 'couch' : 'solo'; this.active = BURR; if (this.fresh()) this.play(0, 0); else this.openMap(); });
  }

  private fresh() { return this.save.open === 0 && !this.save.at && !Object.keys(this.save.best).length; }
  private leads() { return this.mode !== 'online' || this.ctx.net.isHost(); }
  private nameOf(id: string) { return this.ctx.net.players().find((p) => p.id === id)?.name ?? 'your friend'; }
  private click() { this.ctx.audio.sfx('rlPage', 1, 0.9 + Math.random() * 0.2); }
  private get me(): HeroId { return this.mode === 'online' ? (this.burrIs === this.ctx.net.selfId || (this.burrIs === '' && !this.ctx.net.isHost()) ? BURR : FILO) : this.active; }
  /** Heroes moved on this device. */
  private mine(): HeroId[] { return this.mode === 'couch' ? [0, 1] : [this.me]; }
  private slotOf(h: HeroId): Slot { return this.mode === 'couch' ? (h === this.active ? 'p1' : 'p2') : 'solo'; }
  private crew(): string[] {
    if (this.mode === 'solo') return ['You', 'You'];
    const own = this.mode === 'couch' ? 'Player 1' : 'You', other = this.mode === 'couch' ? 'Player 2' : this.nameOf(this.mate);
    return this.me === BURR ? [own, other] : [other, own];
  }

  private buttons() {
    const add = (text: string, fn: () => void) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.onclick = () => { b.blur(); fn(); }; this.hud.buttons.appendChild(b); return b; };
    add('Hint', () => this.showHint());
    if (this.ctx.net.isHost()) add('Map', () => { if (this.phase === 'play') this.openMap(); });
  }
  private showHint() { const h = this.world?.room.ch.def.hint; if (h) { this.hud.hint(h, 10); this.click(); } }

  // ------------------------------------------------------------------ menus and moving between levels

  private toMenu() { this.phase = 'menu'; this.rb = null; this.resultIn = 0; this.hud.playing(false); this.hud.wait(null); this.hud.hush(); this.input.touchRoot?.remove(); this.input.touchRoot = null; }

  private openMap() {
    this.toMenu();
    this.ctx.audio.playMusic(missionOf(this.level).mission.music);
    if (this.mode === 'online') this.ctx.net.send('map', { open: this.save.open, best: this.save.best, burr: this.burrIs });
    this.menus.map({
      save: this.save, crew: this.crew(),
      play: (l, c) => { this.click(); this.play(l, c); },
      swap: this.mode === 'solo' ? null : () => { this.click(); if (this.mode === 'online') this.burrIs = this.burrIs === this.ctx.net.selfId ? '' : this.ctx.net.selfId; else this.active = this.active === BURR ? FILO : BURR; this.openMap(); },
    });
  }

  private play(level: number, chamber: number) {
    const at = this.save.at, resume = at && at.level === level && at.chamber === chamber && chamber > 0;
    const go = () => this.launch({ e: 0, l: level, c: chamber, seeds: resume ? at.seeds : 0, time: resume ? at.time : 0, falls: resume ? at.falls : 0, burr: this.burrIs });
    const { index, inMission } = missionOf(level);
    if (inMission === 0 && chamber === 0) {
      if (this.mode === 'online') this.ctx.net.send('story', { m: index, end: false });
      this.showStory(index, false, go);
    } else go();
  }

  private showStory(mission: number, end: boolean, done: (() => void) | null) {
    let n = 0;
    for (let i = 0; i < mission; i++) n += missionLevels(i);
    const { mission: m } = missionOf(n);
    this.ctx.audio.playMusic(end ? 'rootlight1' : m.music);
    this.click();
    this.menus.story(end ? 'They are speaking again' : m.name, end ? 'The end' : `Mission ${mission + 1}`, end ? m.ending ?? [] : m.story, done && (() => { this.click(); done(); }), end ? 'Back to the garden' : 'Begin');
  }

  private launch(s: Start) {
    if (this.mode === 'online') { this.epoch = (this.epoch % 250) + 1; s.e = this.epoch; this.ctx.net.send('go', s); }
    void this.begin(s);
  }

  /** Build a level and start playing. */
  private async begin(s: Start) {
    if (!LEVELS[s.l]?.chambers[s.c]) return;
    this.rb = null; this.busy = true; this.phase = 'menu';
    this.menus.close(); this.hud.wait(null);
    const same = this.world && this.level === s.l && this.stage.scenery;
    this.hud.fade(true);
    await wait(same ? 120 : 340);
    if (this.disposed) return;
    this.burrIs = String(s.burr ?? '');
    this.build(s.l, s.c);
    const w = this.world!;
    if (!same) await this.ctx.render.compile(this.stage.scene, this.stage.cam.cam).catch(() => {});
    if (this.disposed || this.world !== w) return;
    w.seeds = s.seeds | 0;
    if (s.state) w.load(textToState(s.state));
    w.solo = this.mode === 'solo'; w.active = this.active;
    this.base = { time: s.time, falls: s.falls };
    if (this.mode === 'online') {
      this.epoch = s.e;
      this.rb = new Rollback(w, this.me, s.e, (b) => this.ctx.net.send('k', b, this.mate));
      this.rb.onMismatch = () => { if (!this.ctx.net.isHost()) this.ctx.net.send('resync', 1, this.mate); else this.shareState(); this.rb && (this.rb.onMismatch = null); };
    }
    this.snap();
    this.phase = 'play'; this.busy = false;
    this.hud.playing(true); this.hud.fade(false);
    const l = LEVELS[s.l];
    if (!s.state) this.hud.title(l.name, missionOf(s.l).mission.name);
    if (this.save.open < s.l) this.save.open = s.l;
    this.checkpoint();
    if (wantsTouch(this.ctx.settings.touchControls) && this.mode !== 'couch') this.input.buildTouch(this.ctx.hud, this.mode === 'solo', { attack: 'Weapon', skill: 'Skill', power: 'Power' });
    this.touchNames();
    if (s.l === 0 || !this.hintsDone.size) this.showKeys(s.l === 0 ? 40 : 14);
    this.arrive();
  }

  private build(level: number, chamber: number) {
    const w = new World(LEVELS[level], chamber), b = missionOf(level).mission;
    this.world = w; this.level = level;
    this.stage.load(w, b.biome);
    this.ctx.render.setView(this.stage.scene, this.stage.cam.cam, null);
    this.ctx.render.cut();
    this.ctx.audio.playMusic(b.music);
    this.air.set(b.biome);
    this.hud.level(LEVELS[level].id, LEVELS[level].name, w.rooms.length, w.level.chambers.reduce((n, c) => n + c.seeds.length, 0));
    this.said.clear(); this.lastRoom = -1;
    this.listMovers(); this.snap();
  }

  /** Online: give the friend my world as it is (they joined late, or we drifted apart). */
  private shareState() {
    const w = this.world!, s: Start = { e: 0, l: this.level, c: w.ci, seeds: w.seeds, time: this.base.time, falls: this.base.falls, burr: this.burrIs, state: stateToText(w.save()) };
    this.epoch = (this.epoch % 250) + 1; s.e = this.epoch;
    this.ctx.net.send('go', s);
    this.rb = new Rollback(w, this.me, s.e, (b) => this.ctx.net.send('k', b, this.mate));
    this.rb.onMismatch = () => { this.rb && (this.rb.onMismatch = null); this.shareState(); };
    w.solo = false;
  }

  private welcome(from: string) {
    this.mate = from; const first = this.mode !== 'online'; this.mode = 'online';
    if (this.world) this.world.solo = false;
    if (this.phase === 'play' && !this.busy) { if (first) this.ctx.toast(`${this.nameOf(from)} is here. You play ${HERO_NAME[this.me]}.`); this.shareState(); this.touchNames(); this.input.touchRoot?.remove(); if (wantsTouch(this.ctx.settings.touchControls)) { this.input.buildTouch(this.ctx.hud, false, { attack: 'Weapon', skill: 'Skill', power: 'Power' }); this.touchNames(); } }
    else if (this.phase !== 'result' && !this.busy) this.openMap();
    else this.ctx.net.send('map', { open: this.save.open, best: this.save.best, burr: this.burrIs });
  }

  private alone() {
    if (this.mode !== 'online') return;
    this.active = this.me; this.mode = 'solo'; this.mate = ''; this.rb = null;
    this.hud.wait(null);
    if (this.world) { this.world.solo = true; this.world.active = this.active; }
    if (this.phase !== 'play') this.openMap();
    else { this.ctx.toast('You now play both heroes. Q switches between them.'); this.input.touchRoot?.remove(); if (wantsTouch(this.ctx.settings.touchControls)) this.input.buildTouch(this.ctx.hud, true, { attack: 'Weapon', skill: 'Skill', power: 'Power' }); this.touchNames(); }
  }

  private touchNames() { const h = this.mine()[0]; this.input.setTouchNames(h === BURR ? 'Bow' : 'Sword', h === BURR ? 'Vine' : 'Dash', 'Power', h); }

  private names(h: HeroId) { return this.input.device === 'pad' && (this.mode !== 'couch' || this.slotOf(h) === 'p2') ? PAD_NAMES : this.input.device === 'touch' ? TOUCH_NAMES : KEY_NAMES[this.slotOf(h)]; }
  private toldPull = false;
  private showKeys(sec: number) {
    if (this.input.touchRoot) return;
    const rows = (this.mode === 'solo' ? ([this.active] as HeroId[]) : this.mine()).map((h) => { const n = this.names(h), mouse = this.input.device === 'keys' && this.slotOf(h) !== 'p2'; return { hero: h, items: [[n.move, 'move'], [n.jump, 'jump'], [mouse ? `${n.attack} or mouse` : n.attack, h === BURR ? 'bow: hold, aim, let go' : 'sword'], [n.skill, h === BURR ? 'vine' : 'dash (any direction)'], [n.power, h === BURR ? 'wake a plant' : 'leave your spark']] as [string, string][] }; });
    if (this.mode === 'solo') rows[0].items.push(['Q', 'switch hero']);
    this.hud.keys(rows, sec);
  }

  private checkpoint() {
    const w = this.world!;
    this.save.at = { level: this.level, chamber: w.ci, seeds: w.seeds, time: this.time(), falls: this.falls() };
    writeSave(this.save);
  }
  private time() { return this.base.time + (this.world?.tick ?? 0) / 60; }
  private falls() { return this.base.falls + (this.world ? this.world.burr.falls + this.world.filo.falls : 0); }

  /** First steps into a room: words, hint. */
  private arrive() {
    const w = this.world!;
    if (this.lastRoom === w.ci) return;
    this.lastRoom = w.ci; this.roomT = 0;
    this.hud.progress(w.ci, w.seeds); this.listMovers();
    this.speak('[');
    const next = w.rooms[w.ci + 1] ?? w.room;
    if (w.room.tides.length || w.room.wardens.length || next.tides.length || next.wardens.length) void songLoop('rootlightRun').catch(() => {});
    if (w.room.wardens.length) this.ctx.audio.playMusic('rootlightRun');
  }
  private speak(key: string) {
    const w = this.world!, k = `${this.level}/${w.ci}/${key}`, lines = w.room.ch.def.say?.[key] as Line[] | undefined;
    if (!lines || this.said.has(k)) return;
    this.said.add(k); this.hud.say(lines);
  }

  private finish() {
    const w = this.world!, l = LEVELS[this.level], old = this.save.best[l.id] ?? null, time = this.time(), falls = this.falls(), last = this.level === LEVELS.length - 1;
    const total = w.level.chambers.reduce((n, c) => n + c.seeds.length, 0);
    this.save.best[l.id] = { t: old ? Math.min(old.t, time) : time, seeds: (old?.seeds ?? 0) | w.seeds, falls: old ? Math.min(old.falls, falls) : falls };
    this.save.open = Math.max(this.save.open, Math.min(LEVELS.length - 1, this.level + 1));
    this.save.at = last ? null : { level: this.level + 1, chamber: 0, seeds: 0, time: 0, falls: 0 };
    writeSave(this.save);
    this.hud.playing(false); this.hud.hush();
    this.input.touchRoot?.remove(); this.input.touchRoot = null;
    const lead = this.leads(), next = () => { this.click(); if (last) { if (this.mode === 'online') this.ctx.net.send('story', { m: missionOf(this.level).index, end: true }); this.toMenu(); this.showStory(missionOf(this.level).index, true, () => this.openMap()); } else { this.toMenu(); this.play(this.level + 1, 0); } };
    this.menus.results({ name: l.name, time, best: old?.t ?? null, seeds: w.seeds, total, falls, last, next: lead ? next : null, again: lead ? () => { this.click(); this.toMenu(); this.launch({ e: 0, l: this.level, c: 0, seeds: 0, time: 0, falls: 0, burr: this.burrIs }); } : null, map: lead ? () => { this.click(); this.openMap(); } : null });
  }

  // ------------------------------------------------------------------ playing

  private upJumps(h: HeroId) {
    const w = this.world!, p = w.heroes[h];
    if (p.climb || p.hook >= 0 || p.zip >= 0) return false;
    return p.swim || w.vineAt(p.x, p.y + 0.6) < 0;
  }

  update(dt: number) {
    if (this.disposed) return;
    if (!this.heard && !this.ctx.net.isHost()) { this.helloT += dt; if (this.helloT > 1.5) { this.helloT = 0; this.ctx.net.send('hi', 1, this.ctx.net.hostId()); } }
    const w = this.world;
    if (!w || this.busy || this.phase === 'menu') { this.input.next(); return; }
    const on = this.ctx.input.enabled && this.phase === 'play';
    if (this.mode !== 'online' && !this.ctx.input.enabled) { this.input.next(); this.snap(); return; }
    if (this.mode === 'solo' && on && this.input.swap()) this.swap();
    const keys = [0, 0];
    for (const h of this.mine()) keys[h] = on ? this.input.read(this.slotOf(h), this.upJumps(h), h === BURR) : 0;
    this.input.next();

    const room = w.ci;
    let ev: Ev[];
    if (this.rb) ev = this.rb.update(keys[this.me]); else { w.step(keys[0], keys[1]); ev = w.events.slice(); }
    if (w.ci !== room) this.listMovers();
    w.heroes.forEach((h, i) => {
      const n = this.next[i], o = this.off[i], ex = n.x - h.x, ey = n.y - h.y, far = Math.abs(ex) + Math.abs(ey);
      if (far > 3 || h.dead) o.x = o.y = 0;
      // My friend's hero did something else than expected: glide over to where they really are.
      else if (this.rb && i !== this.me && far > 0.12) { o.x += ex; o.y += ey; } else { o.x -= h.popX; o.y -= h.popY; }
      o.x *= 0.82; o.y *= 0.82;
      this.impact[i] = Math.max(this.impact[i], h.impact);
    });
    this.foresee(keys);
    for (const e of ev) this.tell(e);
    this.hud.wait(this.rb && this.rb.waiting > 45 ? (this.rb.sure === 0 ? `Waiting for ${this.nameOf(this.mate)}` : `The line to ${this.nameOf(this.mate)} is slow`) : null);
    this.life(dt);
    if (this.resultIn > 0 && (this.resultIn -= dt) <= 0) this.finish();
  }

  /** Look one frame into the future. */
  private foresee(keys: number[]) {
    const w = this.world!, ci = w.ci;
    this.read(this.was);
    const look = () => {
      const same = w.ci === ci;
      w.heroes.forEach((h, i) => { this.next[i] = { x: h.x - h.popX, y: h.y - h.popY }; });
      if (same) this.read(this.now); else this.now.set(this.was);
    };
    if (this.rb) this.rb.peek(look); else { const s = w.save(); w.step(keys[0], keys[1]); look(); w.load(s); w.events.length = 0; }
    w.heroes.forEach((h, i) => { const n = this.next[i]; if (h.dead || Math.hypot(n.x - h.x, n.y - h.y) > 1.5) this.next[i] = { x: h.x, y: h.y }; });
  }

  private swap() {
    const w = this.world!;
    this.active = this.active === BURR ? FILO : BURR; w.active = this.active;
    const h = w.heroes[this.active];
    this.ctx.audio.sfx(this.active === BURR ? 'rlCallB' : 'rlCallF', 0.7);
    this.stage.fx.ring(h.x, h.y + 0.8, this.active === BURR ? LEAF : GOLD, 1.6, 0.35);
    this.stage.heroes[this.active].kick(5); this.touchNames();
  }

  /** Small things that go on all the time: steps, dust, words, warnings. */
  private life(dt: number) {
    const w = this.world!, fx = this.stage.fx, a = this.ctx.audio;
    this.roomT += dt;
    if (this.input.touchRoot && !this.toldPull && this.world!.burr.draw > 0 && this.mine().includes(BURR)) { this.toldPull = true; this.hud.hint('Hold Bow and pull to aim. Let go to shoot.', 7); }
    w.heroes.forEach((h, i) => {
      if (h.dead) return;
      const v = Math.abs(h.vx);
      if (h.ground && v > 1.5) {
        this.stepAcc[i] += v * dt;
        if (this.stepAcc[i] > (i ? 1.5 : 1.15)) {
          this.stepAcc[i] = 0; a.sfx(i ? 'rlTap' : 'rlStep', this.near(h.x, h.y) * (0.6 + Math.random() * 0.4), 0.85 + Math.random() * 0.3);
          if (v > 5) fx.add(6, h.x - h.face * 0.25, h.y + 0.08, DUST, { vx: -h.vx * 0.12, vy: 0.5, life: 0.4, size: 0.13, grow: 0.5 });
        }
      } else if (!h.ground) this.stepAcc[i] = 1;
      if (h.wall && h.vy < -1 && Math.random() < 0.5) fx.add(3, h.x + h.wall * 0.4, h.y + 0.5 + Math.random() * 0.6, DUST, { vx: -h.wall * (1 + Math.random() * 2), vy: 1, g: 18, life: 0.4, size: 0.04 });
      if (h.dash > 0) for (let k = 0; k < 2; k++) fx.add(0, h.x + (Math.random() - 0.5) * 0.5, h.y + 0.3 + Math.random(), GOLD, { vx: -h.dvx * 0.05, vy: -h.dvy * 0.05, life: 0.35, size: 0.11 });
      if (h.zip >= 0) { for (let k = 0; k < 2; k++) fx.add(2, h.x, h.y + 1.5, GOLD, { vx: -h.vx * 0.25 + (Math.random() - 0.5) * 6, vy: -Math.random() * 6, g: 14, life: 0.4, size: 0.026, power: 2 }); if ((this.zipT -= dt) < 0) { this.zipT = 0.09; a.sfx('rlHum', this.near(h.x, h.y), 0.9 + Math.random() * 0.25); } }
      if (h.swim && Math.random() < 0.12) fx.add(5, h.x, h.y + 0.9, FOAM, { vy: 1.6, vx: (Math.random() - 0.5) * 0.6, life: 0.7, size: 0.05, power: 0.5 });
      if (h.glide && Math.random() < 0.1) fx.add(1, h.x + (Math.random() - 0.5), h.y + 1.8, LEAF, { vy: -0.6, vx: (Math.random() - 0.5) * 2, life: 1, size: 0.07, spin: 3 });
      if (h.lit && Math.random() < 0.05) fx.add(0, h.x + (Math.random() - 0.5) * 0.5, h.y + 1.3, GOLD, { vy: 0.9, vx: (Math.random() - 0.5) * 0.6, life: 0.9, size: 0.05 });
      // Words that wait at a place.
      const say = w.room.ch.def.say;
      if (say && this.phase === 'play') for (const k in say) { if (k === '[' || this.said.has(`${this.level}/${w.ci}/${k}`)) continue; const m = this.spot(k); if (m && Math.abs(m.x - h.x) < 4.5 && Math.abs(m.y - h.y) < 3.5) this.speak(k); }
    });
    // The dark comes with a heartbeat.
    const dread = Math.max(...this.mine().map((h) => w.heroes[h].dread));
    this.hud.dread(dread * 0.95);
    this.beat -= dt * (0.6 + dread * 2.6);
    if (dread > 0.08 && this.beat < 0) { this.beat = 1; a.sfx('rlHeart', 0.5 + dread * 0.5); }
    const [b, f] = w.heroes, foes = w.room.foes.some(alive);
    this.hud.life([b.dead ? 0 : b.hp, f.dead ? 0 : f.hp], w.bond, w.bond >= BOND && !b.dead && !f.dead && Math.hypot(b.x - f.x, b.y - f.y) < 3.2, this.names(this.mine()[0]).call, foes);
    this.hud.hold(Math.max(...this.mine().map((h) => w.heroes[h].hold)) / 50);
    if (this.stage.scenery && this.stage.scenery.flash > 0.98 && this.toldWind <= 0) { this.toldWind = 2; setTimeout(() => { if (!this.disposed) a.sfx('rlThunder', 0.7, 0.8 + Math.random() * 0.4); }, 350); }
    this.toldWind -= dt;
    // New here: say how it works. Later: offer help to those who are stuck.
    if (this.phase === 'play' && !this.hud.talking) {
      const n = this.level * 10 + w.ci, hint = w.room.ch.def.hint;
      const first = this.level < 3 && !this.save.best[LEVELS[this.level].id];
      if (hint && !this.hintsDone.has(n) && this.roomT > (first ? 3 : 100)) { this.hintsDone.add(n); this.hud.hint(hint, 11); }
    }
    this.air.update(dt, this.phase === 'play' ? 1 : 0.6);
  }
  private spot(k: string) { const w = this.world!, m = w.room.ch.marks.get(k); if (m) return m; const p = w.room.ch.placed.find((q) => q.key === k); return p ? { x: p.box.x + p.box.w / 2, y: p.box.y } : null; }

  /** Loudness of something happening here. */
  private near(x: number, y: number) { const c = this.stage.cam, d = Math.hypot((x - c.x) / (c.h * c.cam.aspect * 0.5), (y - c.y) / (c.h * 0.5)); return d < 1 ? 1 : Math.max(0.08, 1 - (d - 1) * 1.4); }

  // ------------------------------------------------------------------ things that happen → picture and sound

  private tell(e: Ev) {
    const w = this.world!, S = this.stage, fx = S.fx, a = this.ctx.audio, v = this.near(e.x, e.y), r = () => 0.94 + Math.random() * 0.12, own = this.mine().includes(e.id as HeroId);
    const shake = (p: number, t = 0.25) => S.cam.shake(p * v, t);
    switch (e.type) {
      case 'jump': a.sfx(e.id ? 'rlJumpF' : 'rlJump', v * 0.9, r()); fx.burst(6, 4, e.x, e.y + 0.1, DUST, 1.6, { up: 0.5, life: 0.4, size: 0.14 }); break;
      case 'walljump': a.sfx('rlJump', v, 1.12 * r()); fx.burst(3, 6, e.x, e.y + 0.3, DUST, 4, { g: 20, life: 0.5, size: 0.05 }); break;
      case 'land': if (e.a > 7) { a.sfx('rlLand', v * Math.min(1, e.a / 17), (e.id ? 1.3 : 1) * r()); fx.burst(6, Math.min(9, 3 + e.a * 0.4), e.x, e.y + 0.08, DUST, 2.8, { up: 0.6, life: 0.5, size: 0.16 }); if (e.a > 16) shake(0.05); } break;
      case 'dash': a.sfx('rlDash', v, r()); fx.ring(e.x, e.y, GOLD, 1.1, 0.25, 0.9); fx.burst(2, 9, e.x, e.y, GOLD, 9, { life: 0.3, size: 0.035, power: 1.6 }); if (own) shake(0.045, 0.12); break;
      case 'hook': a.sfx('rlHook', v, r()); fx.burst(1, 4, e.x, e.y, LEAF, 2.5, { g: 3, life: 0.9, size: 0.08 }); break;
      case 'unhook': a.sfx('rlLeaf', v * 0.8, 1.3); break;
      case 'whip': a.sfx('rlWhip', v, r()); S.heroes[0].whipTo = { x: e.x, y: e.y, t: 0.24 }; if (e.id >= 0) { fx.burst(3, 5, e.x, e.y, BARK, 3, { g: 16, life: 0.4, size: 0.05 }); } break;
      case 'glide': a.sfx('rlLeaf', v, r()); break;
      case 'zip': a.sfx('rlZip', v, r()); fx.ring(e.x, e.y, GOLD, 1.2, 0.3); break;
      case 'zipend': a.sfx('rlJumpF', v, 1.2); fx.burst(2, 8, e.x, e.y + 0.7, GOLD, 7, { life: 0.3, size: 0.03, power: 1.8 }); break;
      case 'splash': a.sfx('rlSplash', v * Math.min(1, e.a / 13), (e.id ? 1.2 : 1) * r()); S.water?.splash(e.x, e.y, Math.min(9, e.a * 0.65)); fx.burst(5, 16, e.x, e.y + 0.1, FOAM, 5, { angle: Math.PI / 2, spread: 1.7, g: 22, drag: 0.6, life: 0.8, size: 0.06, power: 0.7 }); break;
      case 'stroke': a.sfx('rlStroke', v, r()); fx.burst(5, 4, e.x, e.y + 0.2, FOAM, 1.6, { up: 1, life: 0.6, size: 0.05, power: 0.5 }); break;
      case 'bounce': a.sfx('rlBounce', v, r()); fx.burst(1, 9, e.x, e.y, PINK, 5, { up: 4, g: 8, life: 1, size: 0.09 }); fx.ring(e.x, e.y, PINK, 1.5, 0.35); break;
      case 'grow': a.sfx('rlGrow', v, r()); fx.burst(1, 10, e.x, e.y, LEAF, 4, { up: 2, g: 5, life: 1, size: 0.08 }); fx.ring(e.x, e.y, LEAF, 1.8, 0.5); fx.burst(0, 8, e.x, e.y, LEAF, 3, { life: 0.8, size: 0.1 }); break;
      case 'wither': a.sfx('rlWither', v, r()); fx.burst(1, 7, e.x, e.y, BARK, 2, { g: 4, life: 1.1, size: 0.08 }); break;
      case 'asleep': a.sfx('rlNo', v); fx.burst(0, 3, e.x, e.y + 0.4, VIOLET, 0.8, { up: 0.6, life: 0.8, size: 0.06 }); break;
      case 'spark': { const f = w.filo; a.sfx('rlSpark', v, r()); S.sparkTo(f.x, f.y + 1.2, () => ({ x: e.x, y: e.y + 0.55 })); fx.burst(2, 12, e.x, e.y + 0.5, GOLD, 8, { life: 0.4, size: 0.035, power: 1.8 }); fx.ring(e.x, e.y + 0.5, GOLD, 2.4, 0.5, 0.8); shake(0.04, 0.15); break; }
      case 'recall': a.sfx('rlRecall', Math.max(v, 0.5), r()); S.sparkTo(e.x, e.y + 0.5, () => ({ x: w.filo.x, y: w.filo.y + 1.2 })); break;
      case 'fizz': if (e.id === 1) a.sfx('rlFallF', v * 0.6, 0.7); else { a.sfx('rlArc', v, 0.7); fx.burst(2, 14, e.x, e.y, VIOLET, 9, { life: 0.35, size: 0.03, power: 1.6 }); } break;
      case 'lever': a.sfx('rlLever', Math.max(0.3, v), e.a ? 1.08 : 0.92); fx.burst(2, 5, e.x, e.y, PALE, 4, { life: 0.25, size: 0.025, power: 1.4 }); break;
      case 'plate': a.sfx(e.a ? 'rlPlate' : 'rlPlateUp', v, r()); break;
      case 'door': a.sfx('rlDoor', Math.max(0.35, v), r()); for (let k = 0; k < 5; k++) fx.add(6, e.x + (Math.random() - 0.5), e.y + 0.1, DUST, { vx: (Math.random() - 0.5) * 2, vy: 0.4, life: 0.8, size: 0.16, grow: 0.35 }); break;
      case 'gate': a.sfx('rlGate', 1); shake(0.05, 0.5); fx.burst(0, 14, e.x + 0.5, e.y + 1.5, GOLD, 3, { life: 1.2, size: 0.11 }); fx.burst(1, 12, e.x + 0.5, e.y + 2, LEAF, 3, { g: 3, life: 1.5, size: 0.08 }); break;
      case 'chamber': this.arrive(); this.checkpoint(); if (!w.room.wardens.length) a.playMusic(missionOf(this.level).mission.music); break;
      case 'done': if (this.phase === 'play') { this.phase = 'result'; this.resultIn = 1.5; a.sfx('rlDone', 1); a.playMusic(missionOf(this.level).mission.music); fx.burst(0, 40, e.x, e.y + 1.5, GOLD, 6, { life: 1.6, size: 0.12 }); } break;
      case 'seed': a.sfx('rlSeed', 1); this.hud.progress(w.ci, w.seeds | (1 << e.id)); fx.burst(0, 14, e.x, e.y, GOLD, 4, { life: 0.9, size: 0.1 }); fx.burst(2, 10, e.x, e.y, PALE, 8, { life: 0.4, size: 0.03 }); fx.ring(e.x, e.y, GOLD, 1.8, 0.5); break;
      case 'flip': a.sfx('rlFlip', v, r()); fx.burst(3, 8, e.x, e.y, ROSE, 5, { g: 16, life: 0.5, size: 0.05 }); fx.ring(e.x, e.y, PINK, 1, 0.25); shake(0.05, 0.12); break;
      case 'death':
        a.sfx(e.id ? 'rlFallF' : 'rlFallB', own ? 1 : v * 0.8, r()); shake(own ? 0.16 : 0.08, 0.3);
        if (e.id) { fx.burst(2, 22, e.x, e.y, GOLD, 13, { g: 12, life: 0.6, size: 0.035, power: 1.8 }); fx.burst(3, 9, e.x, e.y + 0.3, PALE, 6, { up: 3, g: 22, life: 0.9, size: 0.05 }); fx.ring(e.x, e.y, GOLD, 2.4, 0.4); }
        else { fx.burst(1, 16, e.x, e.y, LEAF, 6, { up: 3, g: 7, life: 1.2, size: 0.1 }); fx.burst(3, 12, e.x, e.y, BARK, 7, { up: 3, g: 24, life: 0.8, size: 0.06 }); fx.ring(e.x, e.y, LEAF, 2, 0.4); }
        break;
      case 'respawn': a.sfx('rlBack', own ? 1 : 0.5); fx.ring(e.x, e.y, e.id ? GOLD : LEAF, 1.8, 0.45); fx.burst(0, 12, e.x, e.y, e.id ? GOLD : LEAF, 3, { life: 0.7, size: 0.1 }); break;
      case 'reset': S.cut = false; a.sfx('rlBack', 0.9, 0.8); this.hud.fade(true); setTimeout(() => { if (!this.disposed && !this.busy) this.hud.fade(false); }, 180); if (!w.room.wardens.length) a.playMusic(missionOf(this.level).mission.music); break;
      case 'crumble': if (e.a) { a.sfx('rlRubble', v, r()); fx.burst(3, 14, e.x, e.y, DUST, 4, { g: 26, life: 0.9, size: 0.09 }); fx.burst(6, 6, e.x, e.y, DUST, 2, { life: 0.9, size: 0.3 }); } else { a.sfx('rlCrack', v, r()); fx.burst(3, 4, e.x, e.y - 0.6, DUST, 1.5, { g: 22, life: 0.6, size: 0.05 }); } break;
      case 'thud': a.sfx('rlThud', v * Math.min(1, e.a / 12), r()); fx.burst(6, 7, e.x, e.y + 0.1, DUST, 2.6, { life: 0.6, size: 0.2 }); shake(Math.min(0.09, e.a * 0.007), 0.18); break;
      case 'call': a.sfx(e.id ? 'rlCallF' : 'rlCallB', 1, r()); fx.ring(e.x, e.y - 0.4, e.id ? GOLD : LEAF, 3.2, 0.6); fx.ring(e.x, e.y - 0.4, e.id ? GOLD : LEAF, 1.9, 0.45); S.heroes[e.id].kick(6); break;
      case 'arc': a.sfx('rlArc', v, r()); fx.burst(2, 12, e.x, e.y, VIOLET, 10, { life: 0.3, size: 0.03, power: 1.7 }); break;
      case 'slam': a.sfx('rlSlam', 1, r()); S.cam.shake(0.42, 0.5); fx.burst(3, 26, e.x, e.y + 0.2, DUST, 9, { angle: Math.PI / 2, spread: 2.6, g: 26, life: 1, size: 0.1 }); for (const s of [-1, 1]) for (let k = 0; k < 8; k++) fx.add(6, e.x + s * 1.6, e.y + 0.3, DUST, { vx: s * (3 + Math.random() * 7), vy: Math.random() * 2, life: 0.9, size: 0.3, grow: 0.6, drag: 3 }); break;
      case 'bound': a.sfx('rlGrow', 1, 0.8); fx.burst(1, 20, e.x, e.y, LEAF, 6, { up: 2, g: 6, life: 1, size: 0.1 }); break;
      case 'freed': a.sfx('rlWither', 1, 0.8); break;
      case 'crack': a.sfx('rlHurt', 1, 1 - e.a * 0.08); a.sfx('rlArc', 1); S.cam.shake(0.36, 0.6); fx.burst(2, 40, e.x, e.y, GOLD, 16, { life: 0.6, size: 0.045, power: 2.2 }); fx.ring(e.x, e.y, GOLD, 5, 0.6, 1.4); fx.ring(e.x, e.y, RED, 3.4, 0.5); break;
      // Fighting.
      case 'slash': {
        const f = w.heroes[e.id].face; a.sfx(e.a === 3 ? 'rlSlash3' : 'rlSlash', v, (e.a === 2 ? 1.12 : e.a === 4 ? 1.2 : 1) * r());
        fx.burst(2, 4, e.x + f * 0.7, e.y + (e.a === 5 ? -1 : e.a === 4 ? 0.8 : 0), w.filo.spark ? PALE : GOLD, 8, { angle: e.a === 5 ? -Math.PI / 2 : e.a === 4 ? Math.PI / 2 : f > 0 ? 0 : Math.PI, spread: 1.8, life: 0.2, size: 0.028 }); break;
      }
      case 'drawn': a.sfx(e.id ? 'rlCharged' : 'rlDrawn', own ? 1 : v * 0.6, r()); fx.ring(e.x, e.y, e.id ? GOLD : LEAF, 0.8, 0.25, 0.8); break;
      case 'shoot': a.sfx('rlShoot', v, 0.9 + e.a * 0.2); fx.burst(1, 2, e.x, e.y, LEAF, 2, { g: 4, life: 0.7, size: 0.07 }); if (own && e.a >= 1) shake(0.03, 0.1); S.heroes[0].kick(-3); break;
      case 'wave': a.sfx('rlWave', v, r()); fx.burst(0, 8, e.x, e.y, GOLD, 5, { life: 0.4, size: 0.1 }); if (own) shake(0.06, 0.16); break;
      case 'stick': a.sfx('rlStick', v, r()); fx.burst(3, 3, e.x, e.y, DUST, 3, { g: 18, life: 0.4, size: 0.035 }); if (e.id) fx.burst(0, 5, e.x, e.y, GOLD, 3, { life: 0.4, size: 0.08 }); break;
      case 'splat': a.sfx('rlSplat', v * 0.8, r()); fx.burst(5, 7, e.x, e.y, e.id === 1 ? GOLD : INKY, 4, { g: 14, life: 0.5, size: 0.07 }); break;
      case 'perch': a.sfx('rlStick', v, 0.8); a.sfx('rlGrow', v * 0.5, 1.4); fx.burst(1, 7, e.x - e.a * 0.5, e.y, LEAF, 3, { g: 5, life: 0.8, size: 0.08 }); break;
      case 'unperch': a.sfx('rlLeaf', v, 0.8); fx.burst(3, 4, e.x, e.y, BARK, 2, { g: 18, life: 0.6, size: 0.05 }); fx.burst(1, 3, e.x, e.y, LEAF, 1.5, { g: 4, life: 0.9, size: 0.07 }); break;
      case 'fire': a.sfx('rlFire', v, r()); fx.ring(e.x, e.y, GOLD, 1, 0.25); fx.burst(0, 6, e.x, e.y, GOLD, 4, { life: 0.4, size: 0.1 }); break;
      case 'hit': a.sfx('rlHit', v, (e.a > 2 ? 0.86 : 1) * r()); fx.burst(5, 8, e.x, e.y, INKY, 6, { g: 16, life: 0.5, size: 0.08 }); fx.burst(2, 6, e.x, e.y, PALE, 11, { life: 0.22, size: 0.035 }); fx.ring(e.x, e.y, PALE, 0.9 + e.a * 0.15, 0.2); shake(0.05 + e.a * 0.012, 0.13); break;
      case 'block': a.sfx('rlBlock', v, r()); fx.burst(2, 9, e.x, e.y, GOLD, 9, { g: 10, life: 0.3, size: 0.03 }); shake(0.05, 0.12); break;
      case 'kill': a.sfx('rlKill', v, r()); fx.burst(5, 18, e.x, e.y, INKY, 8, { up: 2, g: 20, life: 0.9, size: 0.11 }); fx.burst(6, 6, e.x, e.y, INKY, 2.6, { up: 1, life: 0.7, size: 0.3 }); fx.burst(3, 5, e.x, e.y, BONE, 6, { up: 4, g: 24, life: 1.1, size: 0.09 }); fx.ring(e.x, e.y, BONE, 2, 0.35); shake(0.1, 0.2); break;
      case 'hurt': a.sfx('rlOuch', own ? 1 : v * 0.7, e.id ? 1.15 : 0.95); fx.burst(2, 8, e.x, e.y, RED, 9, { life: 0.3, size: 0.035 }); fx.burst(e.id ? 0 : 1, 6, e.x, e.y, e.id ? GOLD : LEAF, 4, { up: 2, g: 6, life: 0.8, size: 0.08 }); shake(own ? 0.17 : 0.07, 0.25); S.heroes[e.id].kick(-6); this.hud.sting(); break;
      case 'heal': a.sfx('rlHeal', own ? 1 : v * 0.6, r()); fx.burst(0, 7, e.x, e.y, e.id ? GOLD : LEAF, 2, { up: 1.5, life: 0.8, size: 0.09 }); break;
      case 'rise': a.sfx('rlRise', v, r()); fx.burst(5, 10, e.x, e.y + 0.1, INKY, 5, { angle: Math.PI / 2, spread: 1.6, g: 14, life: 0.7, size: 0.09 }); fx.burst(6, 5, e.x, e.y + 0.1, INKY, 2, { life: 0.8, size: 0.28 }); break;
      case 'wary': a.sfx('rlWary', v, r()); fx.burst(2, 3, e.x, e.y + 0.25, RED, 3, { angle: Math.PI / 2, spread: 1.5, life: 0.3, size: 0.04 }); break;
      case 'leap': a.sfx('rlLeap', v, r()); fx.burst(5, 5, e.x, e.y + 0.1, INKY, 3, { up: 1, g: 12, life: 0.4, size: 0.07 }); break;
      case 'spit': a.sfx('rlSpit', v, r()); fx.burst(5, 5, e.x, e.y, INKY, 3, { g: 8, life: 0.35, size: 0.06 }); break;
      case 'reflect': a.sfx('rlBlock', v, 1.35); a.sfx('rlWave', v * 0.7, 1.3); fx.ring(e.x, e.y, GOLD, 1.8, 0.3); fx.burst(2, 12, e.x, e.y, GOLD, 12, { life: 0.3, size: 0.035 }); shake(0.08, 0.15); break;
      case 'target': a.sfx('rlTarget', Math.max(v, 0.5), r()); fx.ring(e.x, e.y, LEAF, 1.5, 0.35); fx.burst(3, 6, e.x, e.y, BARK, 4, { g: 18, life: 0.5, size: 0.05 }); break;
      case 'light': a.sfx('rlFire', Math.max(v, 0.5), 0.8); a.sfx('rlSpark', v * 0.6, 0.8); fx.ring(e.x, e.y + 0.7, GOLD, 2.6, 0.5); fx.burst(0, 12, e.x, e.y + 0.6, GOLD, 4, { up: 1, life: 0.8, size: 0.11 }); break;
      case 'burn': a.sfx('rlBurn', Math.max(v, 0.5), r()); fx.burst(0, 22, e.x, e.y, GOLD, 5, { up: 2.4, life: 0.9, size: 0.12 }); fx.burst(6, 8, e.x, e.y, INKY, 2, { up: 2, life: 1.1, size: 0.3 }); shake(0.06, 0.4); break;
      case 'cut': a.sfx('rlCut', v, e.a ? 1 : 0.85); fx.burst(1, e.a ? 7 : 16, e.x, e.y, LEAF, 5, { up: 1, g: 6, life: 0.9, size: 0.1 }); fx.burst(3, e.a ? 4 : 12, e.x, e.y, BARK, 5, { g: 20, life: 0.7, size: 0.06 }); shake(0.05, 0.12); break;
      case 'rope': a.sfx('rlCut', v, 1.4); a.sfx('rlShoot', v * 0.6, 0.6); fx.burst(3, 6, e.x, e.y, BARK, 3, { g: 16, life: 0.5, size: 0.04 }); break;
      case 'burst': a.sfx('rlBurst', 1); a.sfx('rlGrow', 1, 0.7); S.cam.shake(0.3, 0.5); fx.ring(e.x, e.y, GOLD, 9, 0.55); fx.ring(e.x, e.y, LEAF, 6.5, 0.5); fx.burst(0, 40, e.x, e.y, GOLD, 13, { life: 1.1, size: 0.14 }); fx.burst(1, 40, e.x, e.y, LEAF, 11, { up: 2, g: 5, life: 1.5, size: 0.13 }); break;
      case 'tide': a.sfx('rlHush', 1); S.cam.shake(0.1, 1.2); a.playMusic('rootlightRun'); break;
    }
  }

  // ------------------------------------------------------------------ smooth pictures between two frames

  private listMovers() {
    const r = this.world!.room, m: { o: Record<string, number>; k: string }[] = [], add = (o: object, ...ks: string[]) => { for (const k of ks) m.push({ o: o as Record<string, number>, k }); };
    for (const l of r.lifts) add(l, 'x', 'y');
    for (const c of r.crates) add(c, 'x', 'y');
    for (const h of r.husks) add(h, 'x', 'y');
    for (const f of r.foes) add(f, 'x', 'y');
    for (const t of r.tides) add(t, 'pos');
    for (const q of r.waters) add(q, 'surf');
    for (const x of r.wardens) add(x, 'hx', 'wave');
    this.movers = m; this.was = new Float64Array(m.length); this.now = new Float64Array(m.length);
    this.read(this.was); this.read(this.now);
  }
  private read(to: Float64Array) { for (let i = 0; i < this.movers.length; i++) to[i] = this.movers[i].o[this.movers[i].k]; }
  private snap() { const w = this.world!; w.heroes.forEach((h, i) => { this.next[i] = { x: h.x, y: h.y }; this.off[i] = { x: 0, y: 0 }; }); this.read(this.now); this.was.set(this.now); }

  private look(i: HeroId, k: number): HeroLook {
    const w = this.world!, h = w.heroes[i], o = w.heroes[i ? 0 : 1], n = this.next[i], x = h.x + (n.x - h.x) * k + this.off[i].x, y = h.y + (n.y - h.y) * k + this.off[i].y, impact = this.impact[i];
    this.impact[i] = 0;
    const ring = h.hook >= 0 ? w.room.ch.hooks[h.hook] : null, close = !o.dead && Math.hypot(o.x - x, o.y - y) < 7;
    return {
      x, y, vx: h.vx, vy: h.vy, face: h.face || 1, ground: h.ground, swim: h.swim, climb: h.climb, glide: h.glide, wall: h.wall, dash: h.dash > 0, zip: h.zip >= 0, push: h.push,
      hook: ring, dead: h.dead > 0, dread: h.dread, lit: i === FILO && h.lit && this.stage.sparkHome, busy: i === BURR ? w.room.buds.reduce((n, b) => n + (b.order ? 1 : 0), 0) : 0,
      act: h.act, actT: h.act ? Math.min(1, (h.actT + k) / CUTS[h.act][0]) : 0, draw: h.draw ? Math.min(1, h.draw / DRAW) : -1, aim: Math.atan2(h.ay, h.ax * (h.face || 1)),
      armed: h.cool > 0 || h.charge > 6 || w.room.foes.some((f) => alive(f) && Math.abs(f.x - x) < 11 && Math.abs(f.y - y) < 7), hurt: h.hp < HP ? h.inv / INVUL : 0,
      impact, talk: this.hud.speaker === i, look: close ? { x: o.x, y: o.y + 0.9 } : null,
    };
  }

  render(frameDt: number, alpha: number) {
    const w = this.world;
    if (this.disposed || !w || !this.stage) return;
    const dt = Math.min(0.05, frameDt), live = this.phase !== 'menu' && !this.busy, k = live ? Math.max(0, Math.min(1, alpha)) : 0;
    const looks: [HeroLook, HeroLook] = [this.look(0, k), this.look(1, k)];
    for (let i = 0; i < this.movers.length; i++) { const m = this.movers[i], d = this.now[i] - this.was[i]; m.o[m.k] = Math.abs(d) > 2 ? this.was[i] : this.was[i] + d * k; }
    const shots = w.room.shots, on = k / 60;
    for (const s of shots) { s.x += s.vx * on; s.y += s.vy * on; }
    this.stage.cam.thumbs = !!this.input.touchRoot; this.stage.draw(dt, looks, this.mine());
    for (const s of shots) { s.x -= s.vx * on; s.y -= s.vy * on; }
    const cam = this.stage.cam;
    if (live) {
      this.hud.update(dt, [cam.screen(this.stage.heroes[0].head.x, this.stage.heroes[0].head.y + 0.75), cam.screen(this.stage.heroes[1].head.x, this.stage.heroes[1].head.y + 0.7)]);
      if (this.phase === 'play') {
        const mine = this.mine();
        for (let s = 0; s < 2; s++) this.hud.prompt(s, s < mine.length ? this.promptFor(mine[s]) : null);
        const other = this.mode === 'couch' ? null : ((this.me ? 0 : 1) as HeroId);
        this.hud.friend(other ?? 0, other === null || looks[other].dead ? null : cam.screen(looks[other].x, looks[other].y + 0.7));
      }
    }
    for (let i = 0; i < this.movers.length; i++) this.movers[i].o[this.movers[i].k] = this.was[i];
  }

  private promptFor(id: HeroId): Prompt | null {
    const w = this.world!, h = w.heroes[id];
    if (h.dead || h.zip >= 0 || h.dash) return null;
    const f = w.focus(h), key = this.names(id).power, cam = this.stage.cam;
    const at = (x: number, y: number) => cam.screen(x, y);
    if (!f) return id === FILO && h.spark ? { at: at(h.x, h.y - 0.75), key, text: 'Call the spark back', ok: true, hero: id } : null;
    const r = w.room;
    switch (f.kind) {
      case 'bud': return { at: at(f.x, f.y + 1.1), key, text: r.buds[f.i].order ? 'Let it sleep' : f.ok ? 'Wake it up' : 'Needs light', ok: f.ok, hero: id };
      case 'coil': return { at: at(f.x, f.y + 1.9), key, text: r.coils[f.i].spark ? 'Take the spark' : 'Leave your spark', ok: true, hero: id };
      case 'lever': return { at: at(f.x, f.y + 1.1), key, text: 'Pull', ok: true, hero: id };
      case 'cable': return { at: at(h.x, h.y + 2.4), key, text: 'Ride', ok: true, hero: id };
      case 'fist': return { at: at(f.x, f.y + 2.2), key, text: id === BURR ? 'Tie it down' : 'Strike it', ok: true, hero: id };
    }
  }

  // ------------------------------------------------------------------ people come and go

  onPlayerJoin(_p: PlayerInfo) { /* they say hello when their game is ready */ }
  onPlayerLeave(p: PlayerInfo) { if (p.id === this.mate) this.alone(); }
  onHostChanged(id: string) { if (id === this.ctx.net.selfId && this.mode === 'online' && !this.ctx.net.players().some((p) => p.id === this.mate && p.id !== id)) this.alone(); }
  serializeState() { return null; }
  applyState() { /* key presses are enough */ }

  dispose() {
    this.disposed = true;
    this.input.dispose(); this.air.stop(); this.menus?.dispose(); this.hud?.dispose(); this.stage?.dispose();
    this.ctx.render.finish = null; this.ctx.audio.stopMusic();
  }
}

const missionLevels = (i: number) => { let n = 0; for (let l = 0; l < LEVELS.length; l++) if (missionOf(l).index === i) n++; return n; };
const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0));
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
