// Copies the Draco and Basis (KTX2) decoders from three.js into public/decoders
// so the AssetLoader can fetch them on demand. Runs before dev and build.
import { cpSync, existsSync, mkdirSync } from 'node:fs';

const pairs = [
  ['node_modules/three/examples/jsm/libs/draco/gltf', 'public/decoders/draco'],
  ['node_modules/three/examples/jsm/libs/basis', 'public/decoders/basis'],
];
for (const [from, to] of pairs) {
  if (!existsSync(from)) continue;
  mkdirSync(to, { recursive: true });
  cpSync(from, to, { recursive: true });
}
console.log('decoders copied');
