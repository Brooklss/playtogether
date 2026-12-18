/**
 * Kindred Skies – a two-hero co-op adventure.
 *
 * Ways to play:
 *  - online:  two devices, one hero each. Each player moves their own hero
 *             (instant controls); the host runs the world's rules.
 *  - couch:   two players on one device, split-screen.
 *  - solo:    one player swaps between both heroes.
 */
import * as THREE from 'three';
import type { GameContext, GameInstance, PlayerInfo } from '../../platform/types';
import { BinReader, BinWriter, toBytes } from '../../platform/net/codec';
import { CHAPTER1 } from './sim/chapter1';
import { Hero, NO_INPUT, type HeroEvent, type HeroInput } from './sim/hero';
import { World, inBox, onPad, type BossPhase, type HeroPose } from './sim/world';
import type { HeroId } from './sim/types';
import { HeroView, HERO_COLORS, type HeroLook } from './view/heroes';
import { LevelView } from './view/level';
import { BossView } from './view/boss';
import { FollowCam } from './view/camera';
import { Fx } from './view/fx';
import { SkiesHud } from './view/hud';
import { SkiesInput, wantsTouch, type PlayerControls } from './input';

type Mode = 'choose' | 'solo' | 'couch' | 'online';
const MODES: Mode[] = ['choose', 'solo', 'couch', 'online'];
const PHASES: BossPhase[] = ['idle', 'sweep', 'slam', 'hurt', 'down'];
const SEND_RATE = 1 / 30;

interface Remote { buf: { t: number; s: HeroLook }[]; last: HeroLook | null; pulse: number; pound: number }

export class SkiesGame implements GameInstance {
  private scene = new THREE.Scene();
  private world = new World(CHAPTER1);
  private heroes: [Hero, Hero] = [new Hero(0), new Hero(1)];
  private prev: { x: number; y: number; z: number }[] = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }];
  private heroViews!: [HeroView, HeroView];
  private level!: LevelView;
  private bossView: BossView | null = null;
  private fx!: Fx;
  private hud!: SkiesHud;
  private input = new SkiesInput();
  private cams: FollowCam[] = [new FollowCam(), new FollowCam()];
  private sun!: THREE.DirectionalLight;
  private mode: Mode = 'choose';
  private owners: [string, string] = ['', ''];
  private active: HeroId = 0;
  /** Which hero each local screen shows. */
  private views: HeroId[] = [0];
  private controls: (PlayerControls | null)[] = [null, null];
  private pending = [{ j: false, d: false, a: false, s: false }, { j: false, d: false, a: false, s: false }];
  private remote = new Map<HeroId, Remote>();
  private sendAcc = 0;
  private seq = { pulse: 0, pound: 0 };
  private zonesDone = new Set<number>();
  private falls = 0;
  private endShown = false;
  private bossMusic = false;
  private finishTime = 0;
  private lastShards = 0;
  private lastCheckpoint = 0;
  private lastBroken = 0;
  private lastBossHp = 3;
  private disposed = false;

  constructor(private ctx: GameContext) {}

  // ------------------------------------------------------------------ setup

  async init() {
    const { render, net } = this.ctx;
    render.setMaterialHook(null);
    render.bloomStrength = 0.12;
    render.speedEffect = 0;
    this.scene.fog = new THREE.Fog('#b9d3ff', 160, 650);
    const env = render.skyEnvironment('#4f7dff', '#9ec9ff', '#ffd6e8');
    if (env) {
      this.scene.environment = env;
      this.scene.environmentIntensity = 0.45;
    }
    this.scene.add(new THREE.HemisphereLight('#d6e8ff', '#7a5a5a', 1.0));
    this.sun = new THREE.DirectionalLight('#fff1d6', 2.2);
    const p = render.preset;
    if (p.shadows !== 'none') {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(p.shadowMapSize, p.shadowMapSize);
      const c = this.sun.shadow.camera;
      c.left = -45; c.right = 45; c.top = 45; c.bottom = -45; c.near = 1; c.far = 300;
      this.sun.shadow.bias = -0.0005;
      this.sun.shadow.normalBias = 0.04;
    }
    this.scene.add(this.sun, this.sun.target);
    this.ctx.loading.progress(0.3, 'Building the sky islands');
    await nextFrame();
    this.level = new LevelView(render, this.world, this.scene);
    this.ctx.loading.progress(0.7, 'Waking up the heroes');
    await nextFrame();
    this.heroViews = [new HeroView(render, 0, this.scene), new HeroView(render, 1, this.scene)];
    if (this.world.boss) this.bossView = new BossView(render, this.scene, this.world.boss);
    this.fx = new Fx(this.scene);
    this.hud = new SkiesHud(this.ctx.hud);
    this.input.enabled = () => this.ctx.input.enabled;
    this.ctx.input.setTouchLayout(null);
    this.spawnAll();

    net.on('hs', (data: unknown, from: string) => this.onHeroState(data, from));
    net.on('act', (d: { t: string; x: number; y: number; z: number; g?: number; id?: string }, from: string) => {
      if (!net.isHost() || !d) return;
      const hero = this.owners[0] === from ? this.heroes[0] : this.heroes[1];
      if (d.t === 'freeze') this.world.freezeAt(+d.x, +d.y, +d.z);
      else if (d.t === 'pound') this.doPound(+d.x, +d.y, +d.z, Number(d.g ?? -1));
      else if (d.t === 'lever' && typeof d.id === 'string') this.world.toggleLever(d.id);
      void hero;
    });
    net.on('launch', (d: { h: number; p: number }) => {
      const h = this.heroes[d?.h === 1 ? 1 : 0];
      if (this.isLocal(h.id)) h.launch(Number(d.p) || 18);
    });
    net.on('restart', () => {
      if (!net.isHost()) this.restart();
    });

    this.ctx.audio.playMusic('skies');
    this.applyViews();
    if (net.isHost()) {
      if (net.players().length >= 2) this.goOnline();
      else this.hud.showChooser(this.input.padCount(), (two) => this.setMode(two ? 'couch' : 'solo'));
    }
  }

  private spawnAll() {
    const cp = this.world.level.checkpoints[this.world.checkpoint];
    for (const h of this.heroes) {
      h.place(cp.spawn[h.id], cp.yaw);
      this.prev[h.id] = { x: h.x, y: h.y, z: h.z };
    }
    for (const c of this.cams) c.snap(cp.yaw);
  }

  private isLocal(id: HeroId) {
    return this.mode === 'solo' || this.mode === 'couch' || this.mode === 'choose' || this.owners[id] === this.ctx.net.selfId;
  }

  private myHero(): HeroId {
    return this.owners[1] === this.ctx.net.selfId && this.owners[0] !== this.ctx.net.selfId ? 1 : 0;
  }

  private setMode(mode: Mode) {
    const self = this.ctx.net.selfId;
    this.mode = mode;
    if (mode !== 'online') this.owners = [self, self];
    if (mode === 'solo' || mode === 'couch') {
      this.world.time = 0;
      if (mode === 'couch') this.hud.showHint('Player 1 is Rook (orange). Player 2 is Wren (teal). Work together!', 8);
      else this.hud.showHint('Swap between Rook and Wren any time with Tab / Q (gamepad LB).', 8);
    }
    this.applyViews();
  }

  private goOnline() {
    const net = this.ctx.net;
    const players = net.players();
    const hostHero = String(this.ctx.options.hostHero ?? '0') === '1' ? 1 : 0;
    const other = players.find((p) => p.id !== net.selfId);
    const owners: [string, string] = [net.selfId, net.selfId];
    if (other) owners[hostHero === 0 ? 1 : 0] = other.id;
    this.owners = owners;
    this.mode = other ? 'online' : 'solo';
    this.hud.closePanel();
    this.applyViews();
  }

  /** Set up screens, cameras and HUD for the current mode. */
  private applyViews() {
    if (this.mode === 'couch') this.views = [0, 1];
    else if (this.mode === 'online') this.views = [this.myHero()];
    else this.views = [this.active];
    const split = this.views.length > 1;
    this.ctx.render.setView(this.scene, this.cams[0].camera, split ? [this.cams[0].camera, this.cams[1].camera] : null);
    this.hud.setViews(this.views.length);
    this.layoutHud();
    this.input.touchRoot?.remove();
    if (!split && wantsTouch()) this.input.buildTouch(this.ctx.hud, this.mode === 'solo');
    this.refreshHudText();
  }

  private layoutHud() {
    const rects = this.ctx.render.splitRects();
    this.hud.layout(rects, this.ctx.render.splitWide);
  }

  private refreshHudText() {
    const got = this.world.shards.filter(Boolean).length;
    const total = this.world.shards.length;
    const pads = this.input.padCount() ? ' · 🎮 ready' : '';
    this.views.forEach((id, i) => {
      const keys = this.mode === 'couch'
        ? i === 0 ? 'P1: WASD move · Space jump · L-Shift dash · E power · Q/R camera' : 'P2: Arrows move · Enter jump · R-Shift dash · / power · , . camera'
        : `WASD move · Space jump${id === 1 ? ' (hold: glide)' : ''} · Shift dash · E power${this.mode === 'solo' ? ' · Tab swap' : ''} · Mouse: camera`;
      this.hud.views[i]?.setHero(id, got, total, keys + pads);
    });
  }

  // ------------------------------------------------------------------ simulation

  update(dt: number) {
    if (this.disposed) return;
    const net = this.ctx.net;
    this.world.advance(dt);
    if (this.mode === 'choose') return;

    // Swap (solo).
    if (this.mode === 'solo' && this.takePressed(0, 's')) {
      this.active = this.active === 0 ? 1 : 0;
      this.views = [this.active];
      this.refreshHudText();
      this.ctx.audio.sfx('click', 0.5);
    }

    const poses: HeroPose[] = [];
    for (const h of this.heroes) {
      if (!this.isLocal(h.id)) {
        const r = this.remote.get(h.id)?.last;
        if (r) poses.push({ id: h.id, x: r.x, y: r.y, z: r.z, alive: !r.dead });
        continue;
      }
      const inp = this.heroInput(h.id);
      this.prev[h.id] = { x: h.x, y: h.y, z: h.z };
      h.plane = this.sideZone(h.x, h.y, h.z)?.z ?? null;
      h.step(dt, inp, this.world, () => {
        const cp = this.world.level.checkpoints[this.world.checkpoint];
        return { p: cp.spawn[h.id], yaw: cp.yaw };
      });
      this.handleHeroEvents(h);
      poses.push({ id: h.id, x: h.x, y: h.y, z: h.z, alive: h.alive });
    }

    // Story triggers (every peer shows them).
    this.world.level.zones.forEach((z, i) => {
      if (this.zonesDone.has(i) || (!z.say && !z.hint)) return;
      if (poses.some((p) => inBox(p, z.pos, z.size))) {
        this.zonesDone.add(i);
        if (z.say) this.hud.speak(z.say);
        if (z.hint) this.hud.showHint(z.hint, 9);
      }
    });

    if (net.isHost()) {
      this.world.rules(dt, poses);
      this.handleWorldEvents();
    } else {
      this.world.events.length = 0;
    }
    this.watchChanges();

    // Online: share my hero.
    if (this.mode === 'online' && (this.sendAcc += dt) >= SEND_RATE) {
      this.sendAcc = 0;
      net.send('hs', this.packHero(this.heroes[this.myHero()]));
    }
    if (this.world.finished && !this.endShown) this.showEnd();
  }

  private heroInput(id: HeroId): HeroInput {
    let slot = 0;
    if (this.mode === 'couch') slot = id;
    else if (this.mode === 'solo' && id !== this.active) return NO_INPUT;
    const c = this.controls[slot];
    if (!c) return NO_INPUT;
    const viewIdx = this.mode === 'couch' ? id : 0;
    const [mx, mz] = this.cams[viewIdx].toWorld(c.mx, c.my);
    return {
      mx, mz,
      jump: c.jump,
      jumpPressed: this.takePressed(slot, 'j'),
      dashPressed: this.takePressed(slot, 'd'),
      abilityPressed: this.takePressed(slot, 'a'),
    };
  }

  private takePressed(slot: number, k: 'j' | 'd' | 'a' | 's') {
    const v = this.pending[slot][k];
    this.pending[slot][k] = false;
    return v;
  }

  private sideZone(x: number, y: number, z: number): { z: number; dist: number } | null {
    for (const zone of this.world.level.zones) if (zone.side && inBox({ x, y, z }, zone.pos, zone.size)) return zone.side;
    return null;
  }

  private handleHeroEvents(h: Hero) {
    const { audio, net } = this.ctx;
    const host = net.isHost();
    const color = HERO_COLORS[h.id];
    for (const e of h.events as HeroEvent[]) {
      switch (e.type) {
        case 'jump': audio.sfx('jump', 0.5, h.id === 0 ? 0.85 : 1.15); break;
        case 'airjump':
          audio.sfx('djump', 0.5, h.id === 0 ? 0.85 : 1.15);
          this.fx.ring(h.x, h.y, h.z, color, 1.2, 0.3, 0.08);
          break;
        case 'dash': audio.sfx('dash', 0.5); this.fx.burst(h.x, h.y + 0.8, h.z, color, 8, 2, 0.25, 0.5); break;
        case 'land': this.fx.burst(h.x, h.y + 0.1, h.z, '#ffffff', 5, 2, 0.22, 0.6); break;
        case 'glide': audio.sfx('glide', 0.35); break;
        case 'bounce': audio.sfx('boing', 0.6); break;
        case 'poundStart': audio.sfx('dash', 0.4, 0.6); break;
        case 'death': audio.sfx('fall', 0.6); this.falls++; this.fx.burst(h.x, h.y + 0.8, h.z, color, 16, 5, 0.4, 3); break;
        case 'respawn': audio.sfx('join', 0.5); this.fx.burst(h.x, h.y + 0.8, h.z, '#ffffff', 14, 3, 0.35, 2); break;
        case 'pound':
          audio.sfx('pound', 0.8);
          this.fx.ring(e.x, e.y + 0.1, e.z, '#ffd166', 4, 0.45, 0.2);
          this.fx.burst(e.x, e.y + 0.2, e.z, '#f3e2c0', 14, 6, 0.4, 1.5);
          this.seq.pound = (this.seq.pound + 1) & 255;
          if (host) this.doPound(e.x, e.y, e.z, e.ground);
          else net.sendToHost('act', { t: 'pound', x: e.x, y: e.y, z: e.z, g: e.ground });
          break;
        case 'freeze':
          audio.sfx('freeze', 0.7);
          this.fx.ring(e.x, e.y, e.z, '#9ff3ff', 11, 0.6, 0.25);
          this.seq.pulse = (this.seq.pulse + 1) & 255;
          this.world.freezeAt(e.x, e.y, e.z);
          if (!host) net.sendToHost('act', { t: 'freeze', x: e.x, y: e.y, z: e.z });
          break;
        case 'lever':
          audio.sfx('lever', 0.6);
          if (host) this.world.toggleLever(e.id);
          else net.sendToHost('act', { t: 'lever', id: e.id });
          break;
      }
    }
    h.events.length = 0;
  }

  /** Host: a ground pound landed. Launch anyone standing on a linked pad. */
  private doPound(x: number, y: number, z: number, ground: number) {
    const launches = this.world.pound(x, y, z, ground);
    for (const l of launches) {
      for (const h of this.heroes) {
        const pose = this.isLocal(h.id) ? h : this.remote.get(h.id)?.last;
        if (!pose || !onPad(pose, l.target, 1.5)) continue;
        if (this.isLocal(h.id)) h.launch(l.power);
        else this.ctx.net.send('launch', { h: h.id, p: l.power }, this.owners[h.id]);
        this.ctx.audio.sfx('boing', 0.7);
        this.fx.ring(l.target[0], l.target[1] + 0.3, l.target[2], '#2ee6c8', 2.5, 0.4, 0.15);
      }
    }
  }

  private handleWorldEvents() {
    const { audio } = this.ctx;
    for (const e of this.world.events) {
      if (e.type === 'signal') audio.sfx('click', 0.3, 0.7);
      else if (e.type === 'slam') {
        audio.sfx('shockwave', 0.8);
      }
    }
    this.world.events.length = 0;
  }

  /** Effects for things that changed (works the same on host and clients). */
  private watchChanges() {
    const { audio } = this.ctx;
    const w = this.world;
    const got = w.shards.filter(Boolean).length;
    if (got > this.lastShards) {
      w.level.shards.forEach((s, i) => {
        if (w.shards[i]) this.fx.burst(s[0], s[1], s[2], '#ffd84d', 4, 3, 0.25, 2);
      });
      audio.sfx('pickup', 0.6);
      this.refreshHudText();
    }
    this.lastShards = got;
    if (w.checkpoint > this.lastCheckpoint) {
      audio.sfx('lap', 0.5);
      const cp = w.level.checkpoints[w.checkpoint];
      this.fx.burst(cp.spawn[0][0], cp.spawn[0][1] + 1.5, cp.spawn[0][2], '#ffcf6b', 14, 3, 0.25, 2);
      this.hud.showHint('Checkpoint!', 1.5);
    }
    this.lastCheckpoint = w.checkpoint;
    const broken = w.cracks.filter((b) => b.broken).length;
    if (broken > this.lastBroken) {
      for (const b of w.cracks) if (b.broken) this.fx.burst(b.x, b.top, b.z, '#c2b8a3', 40, 9, 0.6, 2);
      audio.sfx('explosion', 0.6);
    }
    this.lastBroken = broken;
    const boss = w.boss;
    if (boss) {
      if (boss.started && !this.bossMusic) {
        this.bossMusic = true;
        audio.playMusic('boss');
      }
      if (boss.hp < this.lastBossHp) {
        audio.sfx(boss.hp <= 0 ? 'finish' : 'hit', 0.9);
        this.fx.burst(boss.x, boss.top + 0.5, boss.z, '#7ff6ff', 30, 8, 0.5, 5);
        this.fx.ring(boss.x, boss.top, boss.z, '#ffffff', 8, 0.5, 0.3);
        if (boss.hp === 2) this.hud.speak([[1, 'It worked! Again!']]);
        if (boss.hp === 1) this.hud.speak([[0, "It's getting angry... one more!"]]);
        if (boss.hp === 0) this.hud.speak([[1, 'Listen... tick, tock!'], [0, "The Clock's running again!"]]);
      }
      this.lastBossHp = boss.hp;
    }
  }

  private showEnd() {
    this.endShown = true;
    this.finishTime = this.world.time;
    this.level.clockRunning = true;
    this.ctx.audio.playMusic('skies');
    const t = Math.floor(this.finishTime);
    const time = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    const isHost = this.ctx.net.isHost();
    this.hud.showEnd({ time, shards: this.world.shards.filter(Boolean).length, total: this.world.shards.length, falls: this.falls }, isHost, () => {
      this.ctx.net.send('restart', 1);
      this.restart();
    }, () => this.ctx.returnToLobby());
  }

  private restart() {
    this.world.reset();
    this.bossView?.dispose();
    this.bossView = this.world.boss ? new BossView(this.ctx.render, this.scene, this.world.boss) : null;
    this.zonesDone.clear();
    this.endShown = false;
    this.bossMusic = false;
    this.falls = 0;
    this.lastShards = this.lastCheckpoint = this.lastBroken = 0;
    this.lastBossHp = 3;
    this.level.clockRunning = false;
    this.hud.closePanel();
    this.spawnAll();
    this.ctx.audio.playMusic('skies');
    this.refreshHudText();
  }

  // ------------------------------------------------------------------ networking

  private packHero(h: Hero) {
    const w = new BinWriter(48);
    w.u8(h.id).f32(h.x).f32(h.y).f32(h.z).f32(h.vx).f32(h.vy).f32(h.vz).f32(h.yaw);
    w.u8((h.grounded ? 1 : 0) | (h.gliding ? 2 : 0) | (h.pounding > 0 ? 4 : 0) | (h.dashT > 0 ? 8 : 0) | (!h.alive ? 16 : 0));
    w.u8(Math.round(h.landT * 100)).u8(this.seq.pulse).u8(this.seq.pound);
    return w.finish();
  }

  private onHeroState(data: unknown, from: string) {
    const bytes = toBytes(data);
    if (!bytes || bytes.length < 33) return;
    const r = new BinReader(bytes);
    const id = (r.u8() === 1 ? 1 : 0) as HeroId;
    if (this.owners[id] !== from) return;
    const look: HeroLook = { x: r.f32(), y: r.f32(), z: r.f32(), vx: r.f32(), vy: r.f32(), vz: r.f32(), yaw: r.f32(), grounded: false, gliding: false, pounding: false, dashing: false, dead: false, landT: 0 };
    const f = r.u8();
    look.grounded = !!(f & 1); look.gliding = !!(f & 2); look.pounding = !!(f & 4); look.dashing = !!(f & 8); look.dead = !!(f & 16);
    look.landT = r.u8() / 100;
    const pulse = r.u8(), pound = r.u8();
    let rem = this.remote.get(id);
    if (!rem) {
      rem = { buf: [], last: null, pulse, pound };
      this.remote.set(id, rem);
    }
    if (pulse !== rem.pulse) {
      this.fx.ring(look.x, look.y + 0.8, look.z, '#9ff3ff', 11, 0.6, 0.25);
      this.ctx.audio.sfx('freeze', 0.4);
    }
    if (pound !== rem.pound) {
      this.fx.ring(look.x, look.y + 0.1, look.z, '#ffd166', 4, 0.45, 0.2);
      this.ctx.audio.sfx('pound', 0.5);
    }
    rem.pulse = pulse;
    rem.pound = pound;
    rem.last = look;
    rem.buf.push({ t: performance.now(), s: look });
    if (rem.buf.length > 20) rem.buf.shift();
    // Keep the hero object roughly in sync (for checks that use it).
    const h = this.heroes[id];
    h.x = look.x; h.y = look.y; h.z = look.z;
  }

  serializeState(): Uint8Array | null {
    const w = this.world;
    const out = new BinWriter(256);
    out.u8(MODES.indexOf(this.mode)).str(this.owners[0]).str(this.owners[1]);
    out.f32(w.time).u8(w.checkpoint);
    out.u32(bits(w.signalNames.map((n) => !!w.signals.get(n))));
    out.u32(bits(w.bodies.filter((b) => b.def.door).map((b) => w.latched.has(b.index))));
    out.u32(bits(w.cracks.map((b) => b.broken)));
    out.u32(bits(w.shards));
    out.u8(w.motion.length);
    for (const b of w.motion) out.f32(b.t).f32(b.frozen);
    const boss = w.boss;
    out.u8(boss ? 1 : 0);
    if (boss) out.u8(boss.hp).u8(PHASES.indexOf(boss.phase)).f32(boss.phaseT).f32(boss.angle).f32(boss.frozen).f32(boss.wave).u8(boss.started ? 1 : 0);
    out.u8(w.finished ? 1 : 0);
    return out.finish();
  }

  applyState(data: Uint8Array) {
    const bytes = toBytes(data);
    if (!bytes) return;
    const r = new BinReader(bytes);
    const w = this.world;
    const mode = MODES[r.u8()] ?? 'online';
    const owners: [string, string] = [r.str(), r.str()];
    const ownersChanged = owners[0] !== this.owners[0] || owners[1] !== this.owners[1];
    this.owners = owners;
    if (mode === 'online' && (this.mode !== 'online' || ownersChanged)) {
      this.mode = 'online';
      this.hud.closePanel();
      this.applyViews();
    }
    const time = r.f32();
    if (Math.abs(time - w.time) > 0.5) w.time = time;
    w.checkpoint = r.u8();
    const sig = r.u32();
    w.signalNames.forEach((n, i) => w.signals.set(n, !!(sig & (1 << i))));
    const latched = r.u32();
    w.bodies.filter((b) => b.def.door).forEach((b, i) => {
      if (latched & (1 << i)) w.latched.add(b.index);
    });
    const broken = r.u32();
    w.cracks.forEach((b, i) => { b.broken = !!(broken & (1 << i)); });
    const shards = r.u32();
    w.shards.forEach((_, i) => { w.shards[i] = !!(shards & (1 << i)); });
    const n = r.u8();
    for (let i = 0; i < n; i++) {
      const t = r.f32(), frozen = r.f32();
      const b = w.motion[i];
      if (!b) continue;
      if (Math.abs(b.t - t) > 0.25) b.t = t;
      else b.t += (t - b.t) * 0.2;
      b.frozen = frozen;
    }
    if (r.u8() && w.boss) {
      const b = w.boss;
      b.hp = r.u8();
      b.phase = PHASES[r.u8()] ?? 'sweep';
      b.phaseT = r.f32();
      const angle = r.f32();
      b.angle = Math.abs(angle - b.angle) > 0.5 ? angle : b.angle + (angle - b.angle) * 0.3;
      b.frozen = r.f32();
      b.wave = r.f32();
      b.started = !!r.u8();
    }
    w.finished = !!r.u8();
  }

  onPlayerJoin(p: PlayerInfo) {
    const net = this.ctx.net;
    if (!net.isHost() || p.id === net.selfId) return;
    if (this.mode !== 'online') {
      this.ctx.toast(`${p.name} joined! They play ${this.active === 0 ? 'Wren' : 'Rook'}.`);
      const self = net.selfId;
      this.owners = this.active === 0 ? [self, p.id] : [p.id, self];
      this.mode = 'online';
      this.hud.closePanel();
      this.applyViews();
    }
  }

  onPlayerLeave(p: PlayerInfo) {
    const net = this.ctx.net;
    if (!net.isHost()) return;
    const id = this.owners.indexOf(p.id);
    if (id >= 0) this.toSolo(`${p.name} left. You can swap between both heroes now (Tab / Q).`);
  }

  onHostChanged() {
    if (this.ctx.net.isHost()) this.toSolo('Your partner left. You can swap between both heroes now (Tab / Q).');
  }

  private toSolo(msg: string) {
    this.active = this.mode === 'online' ? this.myHero() : this.active;
    this.remote.clear();
    this.mode = 'solo';
    this.owners = [this.ctx.net.selfId, this.ctx.net.selfId];
    this.ctx.toast(msg);
    this.applyViews();
  }

  // ------------------------------------------------------------------ drawing

  render(frameDt: number, alpha: number) {
    if (this.disposed) return;
    const dt = Math.min(0.1, frameDt);
    // Read controls once per frame; remember presses for the next sim step.
    const slots = this.mode === 'couch' ? (['p1', 'p2'] as const) : (['solo'] as const);
    slots.forEach((slot, i) => {
      const c = this.input.read(slot, dt, i === 0);
      this.controls[i] = c;
      const p = this.pending[i];
      p.j ||= c.jumpPressed; p.d ||= c.dashPressed; p.a ||= c.abilityPressed; p.s ||= c.swapPressed;
      const cam = this.cams[i];
      cam.turn(-c.camX, c.camY);
    });
    if (this.mode === 'solo' && this.views[0] !== this.active) this.views = [this.active];

    // Heroes.
    const now = performance.now();
    for (const h of this.heroes) {
      let look: HeroLook;
      if (this.isLocal(h.id)) {
        const pr = this.prev[h.id];
        look = {
          x: pr.x + (h.x - pr.x) * alpha, y: pr.y + (h.y - pr.y) * alpha, z: pr.z + (h.z - pr.z) * alpha,
          yaw: h.yaw, vx: h.vx, vy: h.vy, vz: h.vz, grounded: h.grounded, gliding: h.gliding,
          pounding: h.pounding > 0, dashing: h.dashT > 0, dead: !h.alive, landT: h.landT,
        };
        if (Math.hypot(h.x - pr.x, h.z - pr.z) > 3) { look.x = h.x; look.y = h.y; look.z = h.z; }
      } else {
        look = this.interpRemote(h.id, now) ?? this.lookOf(h);
      }
      const g = groundBelow(this.world, look.x, look.y, look.z, h.spec.radius);
      this.heroViews[h.id].update(dt, look, g);
      (h as unknown as { look: HeroLook }).look = look;
    }

    // Cameras.
    this.views.forEach((id, i) => {
      const h = this.heroes[id];
      const look = (h as unknown as { look: HeroLook }).look;
      const side = this.sideZone(look.x, look.y, look.z);
      this.cams[i].update(dt, look.x, look.y, look.z, h.yaw, Math.hypot(h.vx, h.vz), side, this.world);
    });

    // Light follows the action.
    const focus = new THREE.Vector3();
    for (const id of this.views) focus.add(new THREE.Vector3(this.heroes[id].x, this.heroes[id].y, this.heroes[id].z));
    focus.divideScalar(this.views.length);
    const sd = new THREE.Vector3(-0.5, 0.8, -0.35).normalize();
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(sd, 120);

    const time = this.world.time;
    this.level.update(dt, time);
    this.level.centerSky(this.cams[0].camera.position.x, this.cams[0].camera.position.y, this.cams[0].camera.position.z);
    this.bossView?.update(dt);
    this.fx.update(dt);
    this.hud.update(dt);
    this.layoutHud();
    this.updatePrompts();
  }

  private lookOf(h: Hero): HeroLook {
    return { x: h.x, y: h.y, z: h.z, yaw: h.yaw, vx: 0, vy: 0, vz: 0, grounded: true, gliding: false, pounding: false, dashing: false, dead: false, landT: 0 };
  }

  private interpRemote(id: HeroId, now: number): HeroLook | null {
    const rem = this.remote.get(id);
    if (!rem || !rem.buf.length) return null;
    const t = now - 100;
    const buf = rem.buf;
    let a = buf[0], b = buf[buf.length - 1];
    for (let i = 0; i < buf.length - 1; i++) {
      if (buf[i].t <= t && buf[i + 1].t >= t) { a = buf[i]; b = buf[i + 1]; break; }
    }
    if (t >= b.t) {
      // Extrapolate a little past the newest sample.
      const e = Math.min(0.1, (t - b.t) / 1000);
      return { ...b.s, x: b.s.x + b.s.vx * e, y: b.s.y + (b.s.grounded ? 0 : b.s.vy * e), z: b.s.z + b.s.vz * e };
    }
    const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1;
    let dy = b.s.yaw - a.s.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    return { ...b.s, x: a.s.x + (b.s.x - a.s.x) * k, y: a.s.y + (b.s.y - a.s.y) * k, z: a.s.z + (b.s.z - a.s.z) * k, yaw: a.s.yaw + dy * k };
  }

  private updatePrompts() {
    const w = this.world;
    this.views.forEach((id, i) => {
      const hud = this.hud.views[i];
      if (!hud) return;
      const h = this.heroes[id];
      if (hud.heroId !== id) this.refreshHudText();
      hud.setDead(!h.alive);
      const key = this.mode === 'couch' ? (i === 0 ? 'E' : '/') : 'E';
      let text = '';
      if (w.level.levers.some((l) => Math.hypot(l.pos[0] - h.x, l.pos[2] - h.z) < 1.9 && Math.abs(l.pos[1] - h.y) < 1.3)) text = `<kbd>${key}</kbd>Pull the lever`;
      else if (id === 0 && w.level.launches.some((l) => Math.hypot(l.stomp[0] - h.x, l.stomp[2] - h.z) < 1.6 && Math.abs(l.stomp[1] - h.y) < 0.6)) text = `Jump, then <kbd>${key}</kbd> to pound the pad`;
      else if (id === 1 && w.level.launches.some((l) => Math.hypot(l.target[0] - h.x, l.target[2] - h.z) < 1.4 && Math.abs(l.target[1] - h.y) < 0.6)) text = 'Wait here for Rook to pound the orange pad';
      else if (id === 0 && w.level.plates.some((p) => p.heavy && onPad(h, p.pos, 1.3))) text = 'Holding the heavy plate down';
      hud.setPrompt(text);
    });
  }

  dispose() {
    this.disposed = true;
    this.input.dispose();
    this.level.dispose();
    this.bossView?.dispose();
    for (const v of this.heroViews ?? []) v.dispose();
    this.fx?.dispose();
    this.hud?.dispose();
    this.ctx.render.setView(null, null);
    this.scene.environment = null;
  }
}

function bits(list: boolean[]) {
  let v = 0;
  list.forEach((b, i) => { if (b && i < 32) v |= 1 << i; });
  return v >>> 0;
}

/** Height of the surface under a point (for shadows), or null. */
function groundBelow(world: World, x: number, y: number, z: number, r: number): number | null {
  let best: number | null = null;
  for (const b of world.bodies) {
    if (!b.solid || b.def.hazard) continue;
    const top = b.top;
    if (top > y + 0.1 || (best !== null && top <= best)) continue;
    let inside: boolean;
    if (b.def.shape === 'cyl') inside = Math.hypot(x - b.x, z - b.z) < b.radius + r * 0.5;
    else {
      const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
      const dx = x - b.x, dz = z - b.z;
      inside = Math.abs(c * dx - s * dz) < b.half[0] + r * 0.5 && Math.abs(s * dx + c * dz) < b.half[2] + r * 0.5;
    }
    if (inside) best = top;
  }
  const boss = world.boss;
  if (boss && boss.phase !== 'down' && Math.hypot(x - boss.x, z - boss.z) < 3.2 && y >= boss.top - 0.1) best = Math.max(best ?? -1e9, boss.top);
  return best;
}

function nextFrame() {
  return new Promise<void>((r) => setTimeout(r, 0));
}
