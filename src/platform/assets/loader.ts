/**
 * AssetLoader: lazy loading of glTF models (Draco or Meshopt compressed) and
 * KTX2/Basis compressed textures, with caching and progress reporting.
 *
 * Decoders are only downloaded the first time a compressed asset is loaded,
 * so they never count against the initial page load. The decoder files are
 * copied into `public/decoders/` by `scripts/copy-decoders.mjs`.
 *
 * The racing game currently generates all of its geometry in code, but any
 * game (or a future art pass) can drop .glb/.ktx2 files into `public/` and
 * load them here.
 */
import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { RenderCore } from '../render/renderCore';

const BASE = import.meta.env.BASE_URL ?? './';

export class AssetLoader {
  private cache = new Map<string, Promise<unknown>>();
  private gltfLoader: Promise<import('three/examples/jsm/loaders/GLTFLoader.js').GLTFLoader> | null = null;
  private ktx2Loader: Promise<import('three/examples/jsm/loaders/KTX2Loader.js').KTX2Loader> | null = null;
  private hdrLoader: Promise<import('three/examples/jsm/loaders/HDRLoader.js').HDRLoader> | null = null;
  private texLoader: THREE.TextureLoader | null = null;

  constructor(private core: RenderCore) {}

  private async getHdr() {
    if (!this.hdrLoader) {
      this.hdrLoader = import('three/examples/jsm/loaders/HDRLoader.js').then(({ HDRLoader }) => new HDRLoader());
    }
    return this.hdrLoader;
  }

  private async getKtx2() {
    if (!this.ktx2Loader) {
      this.ktx2Loader = import('three/examples/jsm/loaders/KTX2Loader.js').then(({ KTX2Loader }) => {
        const l = new KTX2Loader();
        l.setTranscoderPath(`${BASE}decoders/basis/`);
        l.detectSupport(this.core.renderer);
        return l;
      });
    }
    return this.ktx2Loader;
  }

  private async getGltf() {
    if (!this.gltfLoader) {
      this.gltfLoader = (async () => {
        const [{ GLTFLoader }, { DRACOLoader }, { MeshoptDecoder }] = await Promise.all([
          import('three/examples/jsm/loaders/GLTFLoader.js'),
          import('three/examples/jsm/loaders/DRACOLoader.js'),
          import('three/examples/jsm/libs/meshopt_decoder.module.js'),
        ]);
        const loader = new GLTFLoader();
        const draco = new DRACOLoader();
        draco.setDecoderPath(`${BASE}decoders/draco/`);
        loader.setDRACOLoader(draco);
        loader.setMeshoptDecoder(MeshoptDecoder);
        loader.setKTX2Loader(await this.getKtx2());
        return loader;
      })();
    }
    return this.gltfLoader;
  }

  /** Load (and cache) a glTF/GLB model. `url` is relative to the site root. */
  gltf(url: string, onProgress?: (f: number) => void): Promise<GLTF> {
    return this.cached(`gltf:${url}`, async () => {
      const loader = await this.getGltf();
      return loader.loadAsync(BASE + url, (e) => e.total && onProgress?.(e.loaded / e.total));
    });
  }

  /** Load (and cache) a KTX2 texture. */
  ktx2(url: string): Promise<THREE.Texture> {
    return this.cached(`ktx2:${url}`, async () => (await this.getKtx2()).loadAsync(BASE + url));
  }

  /** Load (and cache) an equirectangular .hdr image. */
  hdr(url: string): Promise<THREE.DataTexture> {
    return this.cached(`hdr:${url}`, async () => {
      const tex = await (await this.getHdr()).loadAsync(BASE + url);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      return tex;
    });
  }

  /** Load (and cache) a standard image texture (.jpg/.png/.webp). */
  texture(url: string, opts: { srgb?: boolean; repeat?: boolean } = {}): Promise<THREE.Texture> {
    const srgb = opts.srgb ?? true;
    const repeat = opts.repeat ?? true;
    return this.cached(`tex:${url}:${srgb}:${repeat}`, async () => {
      this.texLoader ??= new THREE.TextureLoader();
      const tex = await this.texLoader.loadAsync(BASE + url);
      if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = Math.min(8, this.core.renderer.capabilities.getMaxAnisotropy());
      tex.generateMipmaps = true;
      return tex;
    });
  }

  /** Load any JSON file from `public/`. */
  json<T>(url: string): Promise<T> {
    return this.cached(`json:${url}`, async () => {
      const r = await fetch(BASE + url);
      if (!r.ok) throw new Error(`Failed to load ${url}: ${r.status}`);
      return (await r.json()) as T;
    });
  }

  private cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
    let p = this.cache.get(key) as Promise<T> | undefined;
    if (!p) {
      p = fn();
      this.cache.set(key, p);
      p.catch(() => this.cache.delete(key));
    }
    return p;
  }
}
