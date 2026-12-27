import * as THREE from 'three';
import type { FighterId, FighterInfo } from '../config/fighters';
import type { FighterState, MoveDef } from '../sim/types';
import type { HasAnchors } from './anchors';
import type { Bin } from './bin';
import { Arcs } from './lightning';

const TAU = 2 * Math.PI;
const hands = ['handL', 'handR'] as const;

/** Small effects tied to the drawn skeleton, shared by the studio, selection and fights.
 * Positions are world-space, just like the cape and weapon tips. */
export class Signature {
  private readonly light: THREE.InstancedMesh;
  private readonly arcs?: Arcs;
  private readonly matrix = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly energy = new Float32Array(40);
  private readonly intensity = new THREE.InstancedBufferAttribute(this.energy, 1);

  constructor(bin: Bin, world: THREE.Group, private id: FighterId, private colour: THREE.Color, private calm: boolean, private variant?: FighterInfo['variant']) {
    const plane = bin.add(new THREE.PlaneGeometry(2, 2));
    this.intensity.setUsage(THREE.DynamicDrawUsage);
    plane.setAttribute('aPower', this.intensity);
    const material = bin.add(new THREE.ShaderMaterial({
      uniforms: { tint: { value: colour } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute float aPower;
        varying float intensity;
        varying vec2 corner;
        void main() {
          intensity = aPower;
          corner = position.xy;
          vec4 center = viewMatrix * instanceMatrix[3];
          center.xy += corner * vec2(instanceMatrix[0].x, instanceMatrix[1].y);
          gl_Position = projectionMatrix * center;
        }`,
      fragmentShader: `
        varying float intensity;
        varying vec2 corner;
        uniform vec3 tint;
        void main() {
          float d = dot(corner,corner);
          float falloff = max(0.,1. - d);
          vec3 light = tint * (.33 * falloff * falloff + exp(-9. * d)) + vec3(1.) * exp(-42. * d);
          gl_FragColor = vec4(light, intensity * falloff);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.light = bin.add(new THREE.InstancedMesh(plane, material, this.energy.length));
    this.light.count = 0;
    this.light.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.light.frustumCulled = false;
    this.light.renderOrder = 8;
    world.add(this.light);
    if (id === 'thunderhead' || id === 'helia' || id === 'highwire' || id === 'tessel') {
      this.arcs = new Arcs(bin, 80);
      world.add(this.arcs.mesh);
    }
  }

  private spark(p: THREE.Vector3, width: number, height: number, intensity: number) {
    const i = this.light.count++;
    this.light.setMatrixAt(i, this.matrix.makeScale(width, height, 1).setPosition(p));
    this.energy[i] = intensity;
  }

  update(body: HasAnchors, root: THREE.Group, state: FighterState, move: MoveDef | undefined,
    time: number, power: number, studio: boolean) {
    const { light, arcs, p, q, forward, side, calm } = this;
    light.count = 0;
    arcs?.begin();
    if (!root.visible || state.state === 'ko' || state.state === 'down' || root.scale.y < 0.65) {
      arcs?.end();
      return;
    }
    forward.set(1, 0, 0).transformDirection(root.matrixWorld);
    side.set(0, 0, 1).transformDirection(root.matrixWorld);
    const t = calm ? 0 : time, phase = Math.floor(t * 9);
    const pulse = 0.76 + 0.18 * Math.sin(t * 3.5) + Math.min(0.65, power * 0.5);
    const attack = state.state === 'attack';
    const age = attack && move ? state.stateTicks - move.startup : -1;
    const live = studio && move && age >= 0 && age < move.active;
    switch (this.id) {
      case 'ironroot':
        if (this.variant === 'raze') { // light caught in the talons: cold, sharp, and it stays where it is
          for (const hand of hands) {
            body.anchor(hand, p);
            for (let i = 0; i < 5; i++) {
              const w = calm ? 0.4 : Math.pow(Math.max(0, Math.sin(t * 1.7 + i * 2.3)), 8);
              q.copy(p).addScaledVector(forward, 0.05 + 0.05 * i).addScaledVector(side, 0.05 * Math.sin(i * 4.1)); q.y += 0.06 * Math.cos(i * 2.7);
              this.spark(q, 0.012 + 0.03 * w, 0.06 * (0.3 + w), (0.25 + w) * pulse); this.spark(q, 0.07 * w, 0.007, w * pulse);
            }
          }
          break;
        }
        if (this.variant === 'kiln') { // sparks up a chimney: from the cracks in him, not from his fists
          body.anchor('chest', p);
          for (let i = 0; i < 12; i++) {
            const u = (0.083 * i + t * 0.34) % 1, a = 2.4 * i;
            q.copy(p).addScaledVector(forward, Math.sin(a) * (0.2 + u * 0.1) + Math.sin(t * 3 + i) * 0.04 * u).addScaledVector(side, Math.cos(a) * 0.24); q.y += 0.95 * u - 0.15;
            this.spark(q, 0.015 * (1 - 0.5 * u), 0.015 * (1 - 0.5 * u), (1 - u) * pulse);
          }
          break;
        }
        for (const hand of hands) {
          body.anchor(hand, p);
          for (let i = 0; i < 14; i++) {
            const u = (0.073 * i + t * 0.72) % 1, a = 2.4 * i + u * 1.7;
            q.copy(p).addScaledVector(forward, Math.sin(a) * (0.12 + u * 0.047)).addScaledVector(side, Math.cos(a) * 0.125);
            q.y += 0.42 * u - 0.095;
            this.spark(q, 0.012, 0.024 + 0.012 * power, (1 - u) * pulse);
          }
        }
        break;
      case 'zephyra':
        body.anchor('weaponTip', p);
        if (!(attack && move?.anim === 'toss' && age >= 0)) {
          if (this.variant === 'quip') { // a glint runs up the blade now and then
            const u = calm ? 0.8 : (t * 0.55) % 1, w = Math.max(0, 1 - Math.abs(u - 0.8) * 7);
            this.spark(p, 0.03 + 0.12 * w, 0.008, pulse * (0.4 + w)); this.spark(p, 0.008, 0.03 + 0.12 * w, pulse * (0.4 + w));
          } else {
            this.spark(p, 0.09, 0.014, pulse);
            this.spark(p, 0.018, 0.064, pulse);
          }
        }
        break;
      case 'helia':
        body.anchor('eyes', p);
        const shine = pulse * ((body as { eyesOpen?: number }).eyesOpen ?? 1); // none through closed lids
        for (const dir of [-1, 1]) {
          q.copy(p).addScaledVector(side, dir * 0.031).addScaledVector(forward, 0.022);
          this.spark(q, 0.066, 0.025, shine);
          this.spark(q, 0.13, 0.008, 0.46 * shine);
          if (live && move.anim === 'eyebeam') {
            arcs!.arc(q.x,q.y,q.z,q.x + 3 * forward.x,q.y - 0.12,q.z + 3 * forward.z,
              0.086,0,0,0,1.1,this.colour);
          }
        }
        break;
      case 'foldwalker':
        body.anchor('weaponTip', p);
        for (let i = 0; i < 16; i++) {
          const a = TAU * i / 16 + t * 1.5;
          q.copy(p).addScaledVector(side, Math.sin(a)*0.097).addScaledVector(forward, Math.cos(a)*0.1);
          q.y += 0.13 * Math.sin(a);
          this.spark(q, 0.016, 0.022, pulse * (i % 4 ? 0.5 : 1));
        }
        this.spark(p, 0.13, 0.13, pulse);
        break;
      case 'thunderhead':
        body.anchor('weaponTip', p);
        body.anchor('weaponButt', q);
        if (p.distanceToSquared(q) < 2.25) {
          arcs!.arc(p.x,p.y,p.z,q.x,q.y,q.z,0.034,0.22,3,phase,0.65*pulse,this.colour);
          arcs!.arc(p.x,p.y,p.z,q.x,q.y,q.z,0.02,0.38,1,phase+18,0.42*pulse,this.colour);
        }
        this.spark(p,0.125,0.125,pulse);
        if (studio && attack && move?.anim === 'summon' && age >= 9 && age < 13) arcs!.arc(p.x-0.15,p.y+3,p.z,p.x,p.y,p.z,0.14,0.14,4,phase,1,this.colour);
        break;
      case 'ramjack':
        if (this.variant === 'strait') { // wrapped hands do not glow; there is only a gleam of linen as one goes home
          if (attack && age >= -2 && age < 8) for (const hand of hands) {
            body.anchor(hand, p);
            this.spark(p, 0.075, 0.065, 0.3 * pulse);
          }
        } else if (state.state === 'hover' || state.y > 0.25 || move?.anim === 'salvo') {
          body.anchor('back',p);
          for (const dir of [-1,1]) {
            q.copy(p).addScaledVector(side,dir*0.078).addScaledVector(forward,-0.045);
            q.y -= 0.29;
            this.spark(q,0.055,0.22,pulse);
          }
        }
        if (attack && move?.anim === 'blast' && (studio || this.variant !== 'strait')) {
          body.anchor('handR',p);
          if (studio && age > 0) p.addScaledVector(forward,age * 0.18);
          this.spark(p,0.16,0.16,1.1);
        }
        break;
      case 'tessel':
      case 'highwire':
        body.anchor('handR',p);
        this.spark(p,0.052,0.034,0.38*pulse);
        if (live && (move.anim === 'anchor' || move.anim === 'tether')) {
          q.copy(p).addScaledVector(forward, Math.min(2.4,(age+1)*0.5));
          arcs!.arc(p.x,p.y,p.z,q.x,q.y,q.z,0.03,0,0,0,0.95,this.colour);
          this.spark(q,0.06,0.06,1);
        }
        if (this.id === 'tessel') {
          for (let i=0; i<6; i++) {
            const a = t * 1.9 + i * TAU / 6;
            q.copy(p).addScaledVector(forward,Math.sin(a)*0.108).addScaledVector(side,Math.cos(a)*0.09);
            q.y += Math.cos(a) * 0.092;
            this.spark(q,0.018,0.018,pulse);
          }
        }
        break;
    }
    arcs?.end();
    if (light.count) {
      light.instanceMatrix.needsUpdate = true;
      this.intensity.needsUpdate = true;
    }
  }
}

