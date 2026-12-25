/** Puts the pictures of one level together and draws them. */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import { BURR, type HeroId } from '../sim/defs';
import { BOW_Y, BURST_R, DRAW, aimed, arrowG } from '../sim/combat';
import { COIL_LIGHT, FILO_LIGHT, firm, type World } from '../sim/world';
import type { BiomeId } from './biomes';
import { Cam } from './camera';
import { burstMaterial } from './foes';
import { Fx } from './fx';
import { LAYER, col, dropPlanes, makeShared, plane, propMaterial } from './gfx';
import { HeroView, type HeroLook } from './heroes';
import { LightMap } from './light';
import { RoomView } from './machines';
import { Scenery } from './scenery';
import { WaterView } from './water';

const PALE = new THREE.Color('#fff3d2'), GREEN = new THREE.Color('#c4e86a'), DULL = new THREE.Color('#b9ab90');
const AMBER = new THREE.Color('#ffb258'), MINT = new THREE.Color('#9dffa0'), WARM = new THREE.Color('#ff9d55');
interface Flight { x0: number; y0: number; to: () => { x: number; y: number }; t: number; time: number }

export class Stage {
  readonly scene = new THREE.Scene();
  readonly shared = makeShared();
  readonly cam = new Cam();
  readonly heroes: [HeroView, HeroView];
  readonly fx: Fx;
  /** Dots that show where the arrow will fly. */
  private guide: Fx;
  light: LightMap;
  scenery: Scenery | null = null;
  rooms: RoomView[] = [];
  water: WaterView | null = null;
  private world: World | null = null;
  private dark = 0;
  private bossK = 0;
  private veil: THREE.Mesh;
  private safe = Array.from({ length: 12 }, () => new THREE.Vector3(0, 0, 0));
  private veilU = { uSafe: { value: this.safe }, uDark: { value: 0 } };
  private flight: Flight | null = null;
  private px: number;
  private burstU = { uGrow: { value: 0 }, uA1: { value: 0 } };
  private burst: THREE.Mesh;

  constructor(private core: RenderCore) {
    const p = core.preset, low = p.name === 'low';
    this.light = new LightMap(this.shared, low ? 200 : p.name === 'medium' ? 300 : 400, low ? 8 : p.name === 'medium' ? 12 : 16);
    const px = this.px = low ? 70 : p.name === 'medium' ? 88 : p.name === 'ultra' ? 140 : 110;
    this.heroes = [new HeroView(this.shared, 0, px, low), new HeroView(this.shared, 1, px, low)];
    this.fx = new Fx(this.shared, Math.min(1400, p.particleBudget));
    this.guide = new Fx(this.shared, 32);
    // The Hush: darkness with a skin. It keeps away from every light that is safe to stand in.
    this.veil = new THREE.Mesh(plane(1, 1), propMaterial(this.shared, `void draw(vec2 q){ vec2 p = vP; float n = texture2D(uNoise, p*.045+vec2(uTime*.011,-uTime*.017)).r, n2 = texture2D(uNoise, p*.13-vec2(uTime*.02,uTime*.03)).g; float d = 99.;
  for (int i=0;i<12;i++) if (uSafe[i].z > .05) d = smin(d, length(p-uSafe[i].xy)-uSafe[i].z, .5);
  float e = d + (n2-.5)*.35; float a = smoothstep(-.12,.45,e); float thick = mix(.5,.93,smoothstep(0.,3.5,e+(n-.5)*4.)); C = vec4(${col('#0a0410')}*(.5+n), a*thick*uDark);
  float rim = exp(-abs(e-.02)*7.); glow(rim*uDark*(.12+.34*n2)*step(d,50.), ${col('#ff3f60')}); glow(smoothstep(.0,.6,e)*exp(-max(e,0.)*.9)*uDark*smoothstep(.5,.75,n)*.10, ${col('#a01a55')}); }`, this.veilU));
    this.veil.renderOrder = LAYER.front; this.veil.frustumCulled = false; this.veil.visible = false;
    this.burst = new THREE.Mesh(plane(18, 18), burstMaterial(this.shared, this.burstU)); this.burst.renderOrder = LAYER.creature - 1; this.burst.frustumCulled = false; this.burst.visible = false;
    this.scene.add(this.burst, this.veil, this.heroes[0].group, this.heroes[1].group, this.fx.mesh, this.guide.mesh);
  }

  load(world: World, biome: BiomeId) {
    this.clear();
    this.world = world;
    this.scenery = new Scenery(this.shared, world.level, biome, this.core.preset);
    this.rooms = world.rooms.map((r, i) => new RoomView(this.shared, world, r, i, this.scenery!.biome, this.px));
    this.water = new WaterView(this.shared, world, world.rooms, this.scenery.biome);
    this.fx.solid = (x, y) => { const t = world.tile(Math.floor(x), Math.floor(y)); return firm(t); };
    this.scene.add(this.scenery.group, this.water.group, ...this.rooms.map((r) => r.group));
    this.core.finish = { ...this.scenery.biome.finish };
    this.dark = world.room.dark ? 1 : 0;
    this.cut = true;
  }
  /** Jump instead of gliding on the next picture. */
  cut = true;

  /** The spark flies between Filo and a machine. */
  sparkTo(x0: number, y0: number, to: () => { x: number; y: number }) { this.flight = { x0, y0, to, t: 0, time: 0.2 }; }
  get sparkHome() { return !this.flight; }

  draw(dt: number, looks: [HeroLook, HeroLook], mine: HeroId[]) {
    const w = this.world, sc = this.scenery;
    if (!w || !sc) return;
    const s = this.shared, room = w.room, box = room.ch.box, cam = this.cam;
    s.uTime.value = (s.uTime.value + dt) % 3600;
    const boss = room.wardens[0];
    if (boss) { const want = boss.phase === 9 ? 0 : 0.85; this.bossK += (want - this.bossK) * (1 - Math.exp(-dt * 1.5)); cam.focus = { x: boss.x + (looks[0].x + looks[1].x - boss.x * 2) * 0.12, y: boss.y + 6.2, h: 17.5, k: this.bossK }; } else { cam.focus = null; this.bossK = 0; }
    const alive = looks.filter((l) => !l.dead), pts = alive.length ? alive : looks;
    cam.update(dt, mine.map((i) => looks[i]), pts, box, this.cut);
    this.cut = false;
    const asp = cam.cam.aspect, h = cam.h + 4, wd = cam.h * asp + 4;
    s.uView.value.set(cam.x - wd / 2, cam.y - h / 2, wd, h);
    looks.forEach((l, i) => s.uHeroes.value[i].set(l.x, l.y, l.dead ? 0 : l.vx, l.dead ? 0 : 1));

    this.dark += ((room.dark ? 1 : 0) - this.dark) * (1 - Math.exp(-dt * 1.6));
    sc.update(dt, cam.x, cam.y, asp, box.y + box.h / 2, this.dark);
    for (const r of this.rooms) {
      const b = r.r.ch.box, near = b.x < cam.x + wd / 2 + 3 && b.x + b.w > cam.x - wd / 2 - 3 && b.y < cam.y + h / 2 + 12 && b.y + b.h > cam.y - h / 2 - 12;
      r.group.visible = near;
      if (near) r.update(dt);
    }
    this.water!.update(dt);
    this.veil.visible = this.dark > 0.01;
    if (this.veil.visible) {
      const grow = 1 - Math.exp(-dt * 9), want: [number, number, number][] = [[looks[1].x, looks[1].y + 0.8, looks[1].lit && !looks[1].dead ? FILO_LIGHT : 0]];
      for (const c of room.coils) want.push([c.x, c.y, c.spark || c.left > 0 ? COIL_LIGHT : 0]);
      for (const l of room.lamps) want.push([l.x, l.y, l.on ? l.r : 0]);
      for (const l of room.torches) want.push([l.x, l.y, l.on ? l.r : 0]);
      want.push([w.bx, w.by, w.burst > 0 ? BURST_R : 0]);
      this.safe.forEach((s2, i) => { const g = want[i] ?? [0, 0, 0]; s2.x = g[0]; s2.y = g[1]; s2.z += (g[2] - s2.z) * grow; });
      this.veilU.uDark.value = this.dark; this.veil.position.set(cam.x, cam.y, 0); this.veil.scale.set(wd, h, 1);
    }
    this.heroes.forEach((v, i) => v.update(dt, looks[i]));
    this.fx.update(dt);
    this.aim(w, looks[BURR], mine.includes(BURR));
    this.burst.visible = w.burst > 0;
    if (w.burst > 0) { const k = Math.min(1, (300 - w.burst) / 16); this.burst.position.set(w.bx, w.by, 0); this.burstU.uGrow.value = 1 - (1 - k) * (1 - k) * (1 - k); this.burstU.uA1.value = Math.min(1, w.burst / 70); }

    // Light.
    const L = this.light, t = s.uTime.value, flick = 0.95 + 0.04 * Math.sin(t * 7.3) + 0.03 * Math.sin(t * 17.1);
    L.begin();
    const filo = looks[1], fv = this.heroes[1];
    if (!filo.dead && filo.lit) L.add(fv.head.x, fv.head.y, FILO_LIGHT * 1.32, AMBER, 1.5 * flick);
    if (this.flight) {
      const f = this.flight; f.t += dt / f.time;
      const k = Math.min(1, f.t), e = k * k * (3 - 2 * k), q = f.to(), x = f.x0 + (q.x - f.x0) * e, y = f.y0 + (q.y - f.y0) * e + Math.sin(k * Math.PI) * 0.7;
      for (let i = 0; i < 2; i++) this.fx.add(0, x, y, AMBER, { size: 0.42, life: 0.16, grow: -1.4, power: 1.6 });
      this.fx.add(2, x, y, AMBER, { vx: (Math.random() - 0.5) * 6, vy: (Math.random() - 0.5) * 6, life: 0.25, size: 0.03, power: 2 });
      L.add(x, y, 5.5, AMBER, 1.4);
      if (k >= 1) this.flight = null;
    }
    if (w.burst > 0) L.add(w.bx, w.by, 11, AMBER, 1.3 * Math.min(1, w.burst / 60));
    const burr = looks[0], bv = this.heroes[0];
    if (!burr.dead) L.add(bv.head.x + burr.face * 0.3, bv.head.y, 2.6, MINT, 0.34);
    if (this.dark > 0.01) for (const g of this.safe) if (g.z > 0.3) L.add(g.x, g.y, g.z * 1.9, AMBER, 0.75 * this.dark);
    for (const r of this.rooms) if (r.group.visible) r.lights(L);
    this.water!.lights(L);
    if (this.dark < 0.98) for (const m of sc.moods) L.add(m.x, m.y, m.r, WARM, 0.55 * (1 - this.dark));
    L.draw(this.core.renderer);
  }

  private aim(w: World, look: HeroLook, own: boolean) {
    const g = this.guide, h = w.burr;
    g.clear();
    if (own && !h.dead && h.draw > 3) {
      const full = h.draw >= DRAW, a = aimed(w, h), dt = 1 / 120, fall = arrowG(full) * dt, k = (h.draw - 3) / (DRAW - 3);
      let x = look.x + h.ax * 0.45, y = look.y + BOW_Y + h.ay * 0.45, vy = a.vy, d = 0, next = 1.1;
      for (let i = 0, n = 0; i < 110 && n < 3 + 13 * k; i++) {
        vy -= fall; const sx = a.vx * dt, sy = vy * dt; x += sx; y += sy; d += Math.hypot(sx, sy);
        if (firm(w.tile(Math.floor(x), Math.floor(y))) || w.solids.some((s) => !s.one && x > s.x0 && x < s.x1 && y > s.y0 && y < s.y1)) { g.add(4, x, y, full ? PALE : DULL, { size: 0.2, life: 1 }); break; }
        if (a.at && Math.hypot(a.at.x - x, a.at.y - y) < 0.4) break;
        if (d > next) { next += 0.62; n++; g.add(5, x, y, full ? PALE : DULL, { size: 0.092 - n * 0.0034, life: 1 }); }
      }
      if (a.at && full) g.add(4, a.at.x, a.at.y, GREEN, { size: 0.62 + 0.05 * Math.sin(this.shared.uTime.value * 9), life: 1 });
    }
    g.update(0);
  }

  clear() {
    this.scenery?.dispose(); this.scenery = null;
    for (const r of this.rooms) r.dispose();
    this.rooms = [];
    this.water?.dispose(); this.water = null;
    this.fx.clear(); this.flight = null;
    dropPlanes();
    for (const h of this.heroes) h.remesh();
    this.veil.geometry = plane(1, 1); this.burst.geometry = plane(18, 18);
  }
  dispose() {
    this.clear();
    for (const h of this.heroes) h.dispose();
    (this.veil.material as THREE.Material).dispose(); (this.burst.material as THREE.Material).dispose(); this.fx.dispose(); this.guide.dispose(); this.light.dispose(); this.shared.uNoise.value.dispose();
  }
}
