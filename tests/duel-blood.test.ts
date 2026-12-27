import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Blood } from '../src/games/duel/view/blood';
import { Bin } from '../src/games/duel/view/bin';

describe('impact effects', () => {
  it('ties a cut to a moving skinned surface, and all that fell dries away', () => {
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
    const blood = new Blood(bin, false);
    blood.hit({ meshes: [skin] }, 0, 1.5, 1, true, true);
    blood.update(0);
    const m = new THREE.Matrix4();
    blood.mesh.getMatrixAt(0, m);
    const x = m.elements[12], start = blood.mesh.count;
    bone.position.x += 0.45;
    skin.updateMatrixWorld(true);
    blood.update(0.1);
    blood.mesh.getMatrixAt(0, m);
    expect(m.elements[12] - x).toBeCloseTo(0.45);
    expect(blood.mesh.count).toBeGreaterThan(start);
    for (let i = 0; i < 90; i++) blood.update(1 / 60);
    blood.mesh.getMatrixAt(2, m);
    expect(m.elements[13]).toBeCloseTo(0.007);
    // What lies on the floor is gone within two minutes of the last drip; the wound itself stays on the body for the round.
    for (let i = 0; i < 110 * 60; i++) blood.update(1 / 60);
    expect(blood.mesh.count).toBe(2);
    for (let i = 0; i < 30; i++) blood.hit({ meshes: [skin] }, 0, 1.5, 1, true, true);
    blood.update(0.05);
    expect(blood.mesh.count).toBeLessThanOrEqual(blood.mesh.instanceMatrix.count);
    expect(blood.mesh.instanceMatrix.array.every(Number.isFinite)).toBe(true);
    blood.clear();
    expect(blood.mesh.count).toBe(0);
    bin.dispose();
  });
});
