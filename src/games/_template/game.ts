/**
 * Orb Rush — the template game's logic. Read top to bottom; every section is
 * small on purpose. Replace the rules with your own.
 */
import * as THREE from 'three';
import type { GameContext, GameInstance, PlayerInfo } from '../../platform/types';
import { SunLighting } from '../../platform/render/lighting';
import { BinReader, BinWriter } from '../../platform/net/codec';

const ARENA = 30; // half size of the square arena (m)
const SPEED = 14;
const GEMS = 12;

interface Orb { token: string; name: string; color: string; x: number; z: number; vx: number; vz: number; score: number }

export class OrbRushGame implements GameInstance {
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(55, 1, 0.1, 500);
  private lighting!: SunLighting;
  private orbs = new Map<string, Orb>(); // keyed by player token
  private gems: { x: number; z: number }[] = [];
  private timeLeft: number;
  private inputs = new Map<string, { x: number; z: number }>(); // host: latest input per token
  private meshes = new Map<string, THREE.Mesh>();
  private gemMesh!: THREE.InstancedMesh;
  private hudEl!: HTMLDivElement;
  private sendAcc = 0;

  constructor(private ctx: GameContext) {
    this.timeLeft = Number(ctx.options.duration ?? 60);
  }

  // ---------------------------------------------------------------- setup

  async init() {
    const { render, net } = this.ctx;
    this.scene.background = new THREE.Color('#1d1a3a');
    this.lighting = new SunLighting(render, this.scene, this.camera, {
      direction: new THREE.Vector3(-0.4, -1, -0.3), color: '#ffffff', intensity: 2.5,
      skyColor: '#a0c4ff', groundColor: '#3a2f5a', ambientIntensity: 1,
    });
    const floor = new THREE.Mesh(new THREE.BoxGeometry(ARENA * 2, 1, ARENA * 2), render.material({ color: '#4a3f7a' }));
    floor.position.y = -0.5;
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.gemMesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.6), render.material({ color: '#ffd23f', emissive: '#ffb000', emissiveIntensity: 0.6 }), GEMS);
    this.scene.add(this.gemMesh);
    this.camera.position.set(0, 48, 38);
    this.camera.lookAt(0, 0, 0);
    render.setView(this.scene, this.camera);

    // Messages. Inputs go client → host; the host owns the truth.
    net.on('input', (d: { x: number; z: number }, from) => {
      const p = net.players().find((pl) => pl.id === from);
      if (p && net.isHost()) this.inputs.set(p.token, { x: clamp1(d?.x), z: clamp1(d?.z) });
    });

    for (const p of net.players()) this.addOrb(p);
    for (let i = 0; i < GEMS; i++) this.gems.push(randomSpot());

    this.hudEl = document.createElement('div');
    this.hudEl.style.cssText = 'position:absolute;left:16px;top:12px;font:700 20px system-ui;color:#fff;text-shadow:0 2px 4px #000';
    this.ctx.hud.appendChild(this.hudEl);
    this.ctx.input.setTouchLayout({ steer: true, buttons: [{ label: '▲', action: 'throttle', big: true }, { label: '▼', action: 'brake' }] });
    this.ctx.audio.playMusic('menu');
  }

  private addOrb(p: PlayerInfo) {
    if (this.orbs.has(p.token)) return;
    const spot = randomSpot();
    this.orbs.set(p.token, { token: p.token, name: p.name, color: p.color, x: spot.x, z: spot.z, vx: 0, vz: 0, score: 0 });
  }

  private mesh(o: Orb) {
    let m = this.meshes.get(o.token);
    if (!m) {
      m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), this.ctx.render.material({ color: o.color, roughness: 0.3 }));
      m.castShadow = true;
      this.scene.add(m);
      this.meshes.set(o.token, m);
    }
    return m;
  }

  // ---------------------------------------------------------------- simulation

  update(dt: number) {
    const { input, net } = this.ctx;
    const mine = { x: input.axis('moveX'), z: -input.axis('moveY') || input.axis('brake') - input.axis('throttle') };
    // Clients send their input ~20x per second; the host uses its own directly.
    if (net.isHost()) this.inputs.set(net.self().token, mine);
    else if ((this.sendAcc += dt) > 0.05) {
      this.sendAcc = 0;
      net.sendToHost('input', mine);
    }
    if (!net.isHost() || this.timeLeft <= 0) return;

    this.timeLeft -= dt;
    for (const o of this.orbs.values()) {
      const i = this.inputs.get(o.token) ?? { x: 0, z: 0 };
      // Screen-relative: the camera looks toward -z, so +x is right and -z is up.
      o.vx += (i.x * SPEED - o.vx) * Math.min(1, dt * 4);
      o.vz += (i.z * SPEED - o.vz) * Math.min(1, dt * 4);
      o.x = clamp(o.x + o.vx * dt, -ARENA + 1, ARENA - 1);
      o.z = clamp(o.z + o.vz * dt, -ARENA + 1, ARENA - 1);
      for (const g of this.gems) {
        if ((g.x - o.x) ** 2 + (g.z - o.z) ** 2 < 2.5) {
          o.score++;
          Object.assign(g, randomSpot());
          this.ctx.audio.sfx('pickup', 0.5);
        }
      }
    }
    if (this.timeLeft <= 0) this.ctx.toast('Round over! The host can return to the lobby from the Esc menu.');
  }

  // ---------------------------------------------------------------- networking

  /** Host → clients, 20x per second. Keep it small: binary, only what's needed. */
  serializeState(): Uint8Array | null {
    const w = new BinWriter();
    w.f32(this.timeLeft).u8(this.orbs.size);
    for (const o of this.orbs.values()) w.str(o.token).str(o.name).str(o.color).f32(o.x).f32(o.z).u16(o.score);
    w.u8(this.gems.length);
    for (const g of this.gems) w.f32(g.x).f32(g.z);
    return w.finish();
  }

  applyState(bytes: Uint8Array) {
    const r = new BinReader(bytes);
    this.timeLeft = r.f32();
    const seen = new Set<string>();
    for (let i = r.u8(); i > 0; i--) {
      const token = r.str();
      const o: Orb = this.orbs.get(token) ?? { token, name: '', color: '', x: 0, z: 0, vx: 0, vz: 0, score: 0 };
      o.name = r.str(); o.color = r.str(); o.x = r.f32(); o.z = r.f32(); o.score = r.u16();
      this.orbs.set(token, o);
      seen.add(token);
    }
    for (const t of [...this.orbs.keys()]) if (!seen.has(t)) this.removeOrb(t);
    this.gems = [];
    for (let i = r.u8(); i > 0; i--) this.gems.push({ x: r.f32(), z: r.f32() });
  }

  onPlayerJoin(p: PlayerInfo) {
    if (this.ctx.net.isHost()) this.addOrb(p);
  }

  onPlayerLeave(p: PlayerInfo) {
    if (this.ctx.net.isHost()) this.removeOrb(p.token);
  }

  /** The host left and we took over: our copy of the state is good enough to continue. */
  onHostChanged() {}

  private removeOrb(token: string) {
    this.orbs.delete(token);
    const m = this.meshes.get(token);
    if (m) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    this.meshes.delete(token);
  }

  // ---------------------------------------------------------------- drawing

  render(dt: number) {
    for (const o of this.orbs.values()) {
      const m = this.mesh(o);
      m.position.lerp(new THREE.Vector3(o.x, 1, o.z), Math.min(1, dt * 15));
      m.rotation.x += o.vz * dt;
      m.rotation.z -= o.vx * dt;
    }
    const m4 = new THREE.Matrix4();
    const t = performance.now() / 1000;
    this.gems.forEach((g, i) => this.gemMesh.setMatrixAt(i, m4.makeRotationY(t * 2 + i).setPosition(g.x, 1 + Math.sin(t * 3 + i) * 0.3, g.z)));
    this.gemMesh.instanceMatrix.needsUpdate = true;
    this.lighting.update(new THREE.Vector3());
    const ranking = [...this.orbs.values()].sort((a, b) => b.score - a.score);
    this.hudEl.innerHTML = `⏱ ${Math.max(0, Math.ceil(this.timeLeft))}s<br>` + ranking.map((o) => `<span style="color:${o.color}">●</span> ${escapeHtml(o.name)}: ${o.score}`).join('<br>');
  }

  dispose() {
    this.lighting.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose?.();
    });
    this.hudEl.remove();
  }
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const clamp1 = (v: unknown) => clamp(Number(v) || 0, -1, 1);
const randomSpot = () => ({ x: (Math.random() * 2 - 1) * (ARENA - 3), z: (Math.random() * 2 - 1) * (ARENA - 3) });
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
