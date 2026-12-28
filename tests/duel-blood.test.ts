import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Blood } from '../src/games/duel/view/blood';
import { Bin } from '../src/games/duel/view/bin';
import { Damage } from '../src/games/duel/view/damage';

const makeDamage = () => new Damage('strait', new THREE.Color(), {
  shoulderX: 0.2, elbowX: 0.5, wristX: 0.7, chestY: 1.3, chinY: 1.58, eyeY: 1.7, faceZ: 0.1, emblemY: 1.4, chestFrontZ: 0.16,
});

describe('impact effects', () => {
  it.each([false, true])('keeps the cut on the mesh and emits drips from the moving contact (low = %s)', (low) => {
    const bin = new Bin();
    const geo = bin.add(new THREE.PlaneGeometry(0.12, 0.12));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(16), 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
    const skin = new THREE.SkinnedMesh(geo, bin.add(new THREE.MeshBasicMaterial()));
    skin.name = 'Body';
    const bone = new THREE.Bone();
    skin.add(bone);
    skin.bind(bin.add(new THREE.Skeleton([bone])));
    skin.position.y = 1.5;
    skin.updateMatrixWorld(true);
    const blood = new Blood(bin, low), damage = makeDamage();
    const at = skin.getVertexPosition(0, new THREE.Vector3()).applyMatrix4(skin.matrixWorld);
    const hit = damage.hit([skin], at, { cut: true, heavy: true }, 12);
    expect(hit?.index).toBe(0);
    damage.update(0, 0.9);
    const centre = damage.uniforms.uDmgP.value[0] as THREE.Vector4;
    expect(centre.x).toBeCloseTo(at.x);
    expect(centre.y).toBeCloseTo(at.y - skin.position.y);
    blood.hit(hit, at, 1, true, true);
    blood.update(0);
    const m = new THREE.Matrix4();
    blood.mesh.getMatrixAt(0, m);
    expect(m.elements[12]).toBeCloseTo(at.x);
    const start = blood.mesh.count;
    const kinds = blood.mesh.geometry.getAttribute('aK');
    let firstDrip = 0;
    while (firstDrip < start && kinds.getX(firstDrip) === 0) firstDrip++;
    bone.position.x += 0.45;
    skin.updateMatrixWorld(true);
    blood.update(0.1);
    // The first drip follows the moving vertex while the original spray flies free.
    blood.mesh.getMatrixAt(firstDrip, m);
    expect(Math.abs(m.elements[12] - (at.x + 0.45))).toBeLessThan(0.013);
    expect(m.elements[13]).toBeCloseTo(at.y - 0.057);
    damage.update(0.1, 0.9);
    expect(centre.x).toBeCloseTo(at.x);
    expect(blood.mesh.count).toBeGreaterThan(start);
    for (let i = 0; i < 90; i++) blood.update(1 / 60);
    blood.mesh.getMatrixAt(2, m);
    expect(m.elements[13]).toBeCloseTo(0.007);
    // No camera-facing wound sprites survive once the floor clears.
    for (let i = 0; i < 110 * 60; i++) blood.update(1 / 60);
    expect(blood.mesh.count).toBe(0);
    expect(damage.uniforms.uDmgW.value.y).toBe(1);
    damage.rewind(11);
    expect(damage.uniforms.uDmgW.value.y).toBe(0);
    damage.rewind(12);
    expect(damage.uniforms.uDmgW.value.y).toBe(1);
    damage.clear();
    expect(damage.uniforms.uDmgW.value.y).toBe(0);
    for (let i = 0; i < 30; i++) blood.hit(hit, at, 1, true, true);
    blood.update(0.05);
    expect(blood.mesh.count).toBeLessThanOrEqual(blood.mesh.instanceMatrix.count);
    expect(blood.mesh.instanceMatrix.array.every(Number.isFinite)).toBe(true);
    blood.clear();
    expect(blood.mesh.count).toBe(0);
    bin.dispose();
  });

  it('deepens a cut without sliding it or merging hits on opposite sides of a wrist', () => {
    const damage = makeDamage(), blow = { cut: true, heavy: false };
    const origin = new THREE.Vector3(0.6, 1.4, 0.03), normal = new THREE.Vector3(0, 0, 1);
    damage.mark(origin, normal, blow);
    damage.mark(origin.clone().addScalar(0.015), normal, blow);
    damage.mark(new THREE.Vector3(0.6, 1.4, -0.03), normal.negate(), blow);
    damage.update(0, 0.9);
    expect(damage.uniforms.uDmgW.value.y).toBe(2);
    expect(damage.uniforms.uDmgP.value[0].x).toBe(origin.x);
    expect(damage.uniforms.uDmgK.value[0].x).toBeGreaterThan(damage.uniforms.uDmgK.value[1].x);
  });
});
