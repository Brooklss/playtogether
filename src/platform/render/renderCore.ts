/**
 * RenderCore: owns the WebGL renderer, post-processing, quality presets,
 * dynamic resolution and the stats overlay. Games give it a scene + camera
 * with `setView()` and it does the rest every frame.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { PRESETS, detectQuality, gpuName, lowerQuality, type QualityPreset } from './quality';
import { SpeedBlurShader } from './speedBlurShader';
import { FilmPipeline, type FinishLook, type MovingBody } from './film';
import { StatsOverlay } from './stats';
import type { QualityName, Settings } from '../storage';

export interface MaterialOptions {
  color?: THREE.ColorRepresentation;
  vertexColors?: boolean;
  flat?: boolean;
  roughness?: number;
  metalness?: number;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
  depthWrite?: boolean;
  /** Glossy car-paint layer (MeshPhysicalMaterial on High/Ultra). */
  clearcoat?: number;
}

/** Anything that needs to patch materials (e.g. cascaded shadow maps). */
export interface MaterialHook {
  setupMaterial(m: THREE.Material): void;
}

export class RenderCore {
  readonly renderer: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  readonly stats: StatsOverlay;
  readonly gpu: string;
  preset: QualityPreset;
  /** Current dynamic-resolution scale (0.5..1). */
  scale = 1;
  /** Speed effect strength 0..1 (set by games every frame). */
  speedEffect = 0;
  bloomStrength = 0.45;
  /** Film look (motion blur, grading…). Set before `setView`; null = plain. */
  finish: FinishLook | null = null;
  /** What motion blur should keep sharp. */
  movingBodies: MovingBody[] = [];

  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  /** Split-screen: several cameras, each drawn into its own part of the screen. */
  private split: THREE.PerspectiveCamera[] | null = null;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private blurPass: ShaderPass | null = null;
  private film: FilmPipeline | null = null;
  private materialHook: MaterialHook | null = null;
  private envCache = new Map<string, THREE.Texture>();
  private pmrem: THREE.PMREMGenerator;

  // Dynamic resolution bookkeeping
  private frameTimes: number[] = [];
  private lastAdjust = 0;
  private lowStreak = 0;
  private lastDecrease = -1e9;
  /** Milliseconds of our own work in the last frame (set by the main loop). */
  frameWork = 0;
  private workTimes: number[] = [];
  /** Frame rate and scale before the last step down, to see if the step helped. */
  private trial: { fps: number; scale: number } | null = null;
  /** Until then the browser sets the pace and resolution stays put. */
  private paced = 0;
  private readonly listeners: ((p: QualityPreset) => void)[] = [];

  constructor(container: HTMLElement, private settings: Settings) {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'game-canvas';
    container.appendChild(this.canvas);

    // Probe the GPU before choosing antialiasing (it can't change later).
    const probe = document.createElement('canvas').getContext('webgl2');
    this.gpu = gpuName(probe);
    probe?.getExtension('WEBGL_lose_context')?.loseContext();
    if (!settings.autoDetected) settings.autoDetected = detectQuality(this.gpu);
    this.preset = PRESETS[this.resolveQualityName()];

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: this.preset.name !== 'low' && this.preset.msaa === 0,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    // A frame is many draws (shadows, mirrors, glow): count them all, not the last.
    this.renderer.info.autoReset = false;

    this.stats = new StatsOverlay(container);
    this.stats.visible = settings.showFps;
    this.stats.counter = settings.fpsCounter;

    addEventListener('resize', () => this.resize());
    this.applyPreset();
  }

  resolveQualityName(): QualityName {
    return this.settings.quality === 'auto' ? (this.settings.autoDetected ?? 'medium') : this.settings.quality;
  }

  onPresetChange(fn: (p: QualityPreset) => void) {
    this.listeners.push(fn);
  }

  /** Re-read settings (quality/fps) and rebuild what depends on them. */
  applySettings() {
    const name = this.resolveQualityName();
    if (name !== this.preset.name) {
      this.preset = PRESETS[name];
      this.scale = 1;
      this.applyPreset();
      for (const l of this.listeners) l(this.preset);
    }
    this.stats.visible = this.settings.showFps;
    this.stats.counter = this.settings.fpsCounter;
  }

  private applyPreset() {
    this.renderer.shadowMap.enabled = this.preset.shadows !== 'none';
    this.buildComposer();
    this.resize();
  }

  /** Material factory: Lambert on Low (cheap), Standard PBR otherwise. */
  material(o: MaterialOptions = {}): THREE.Material {
    const common = {
      color: o.color ?? 0xffffff,
      vertexColors: !!o.vertexColors,
      flatShading: o.flat ?? true,
      transparent: o.transparent ?? false,
      opacity: o.opacity ?? 1,
      side: o.side ?? THREE.FrontSide,
      depthWrite: o.depthWrite ?? true,
      emissive: o.emissive ?? 0x000000,
      emissiveIntensity: o.emissiveIntensity ?? 1,
    };
    const pbr = { ...common, roughness: o.roughness ?? 0.85, metalness: o.metalness ?? 0 };
    const m = !this.preset.pbr
      ? new THREE.MeshLambertMaterial(common)
      : o.clearcoat && this.preset.bloom
        ? new THREE.MeshPhysicalMaterial({ ...pbr, clearcoat: o.clearcoat, clearcoatRoughness: 0.08 })
        : new THREE.MeshStandardMaterial(pbr);
    this.materialHook?.setupMaterial(m);
    return m;
  }

  /** Lighting systems that patch shaders (CSM) register here. */
  setMaterialHook(hook: MaterialHook | null) {
    this.materialHook = hook;
  }

  /** Apply the active lighting hook (e.g. CSM) to externally loaded materials. */
  patchMaterial(m: THREE.Material) {
    this.materialHook?.setupMaterial(m);
  }

  setView(scene: THREE.Scene | null, camera: THREE.PerspectiveCamera | null, split: THREE.PerspectiveCamera[] | null = null) {
    this.scene = scene;
    this.stats.playing = !!scene;
    this.camera = camera;
    this.split = split && split.length > 1 ? split : null;
    this.buildComposer();
    this.resize();
  }

  /**
   * Image-based lighting from a simple sky gradient, cached per colour pair.
   * Gives cheap, believable reflections on car paint.
   */
  skyEnvironment(top: string, horizon: string, ground: string, accents?: string[]): THREE.Texture | null {
    if (!this.preset.envReflections) return null;
    const key = `${top}|${horizon}|${ground}|${accents?.join(',') ?? ''}`;
    const cached = this.envCache.get(key);
    if (cached) return cached;
    const scene = new THREE.Scene();
    const geo = new THREE.SphereGeometry(10, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { top: { value: new THREE.Color(top) }, horizon: { value: new THREE.Color(horizon) }, ground: { value: new THREE.Color(ground) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 ground; varying vec3 vP;
        void main(){ float h = normalize(vP).y; vec3 c = h > 0.0 ? mix(horizon, top, pow(h, 0.6)) : mix(horizon, ground, pow(-h, 0.4));
        gl_FragColor = vec4(c, 1.0); }`,
    });
    scene.add(new THREE.Mesh(geo, mat));
    // Bright light panels (e.g. neon signs) that show up as reflections on car paint.
    const extra: THREE.Mesh[] = [];
    accents?.forEach((c, i) => {
      for (let k = 0; k < 3; k++) {
        const a = (i * 3 + k) * 2.4;
        const m = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.7 + (k % 2) * 0.8), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(3), side: THREE.DoubleSide }));
        m.position.set(Math.cos(a) * 8, 0.6 + k * 1.1, Math.sin(a) * 8);
        m.lookAt(0, m.position.y, 0);
        scene.add(m);
        extra.push(m);
      }
    });
    const tex = this.pmrem.fromScene(scene, 0.02).texture;
    geo.dispose();
    mat.dispose();
    for (const m of extra) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.envCache.set(key, tex);
    return tex;
  }

  /** Pre-filtered IBL environment map from a loaded equirectangular HDR texture. */
  hdriEnvironment(hdr: THREE.Texture, key: string): THREE.Texture | null {
    if (!this.preset.envReflections) return null;
    const cacheKey = `hdr:${key}`;
    const cached = this.envCache.get(cacheKey);
    if (cached) return cached;
    const tex = this.pmrem.fromEquirectangular(hdr).texture;
    this.envCache.set(cacheKey, tex);
    return tex;
  }

  private buildComposer() {
    this.composer?.dispose();
    this.composer = null;
    this.bloomPass = null;
    this.blurPass = null;
    this.film?.dispose();
    this.film = null;
    const p = this.preset;
    // Without the film pass (Low) the picture goes straight to the screen.
    this.renderer.toneMapping = this.finish?.paint ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    if (this.finish && this.scene && this.camera && !this.split && p.name !== 'low') {
      this.film = new FilmPipeline(p.speedBlur ? this.finish : { ...this.finish, motionBlur: 0 }, { samples: Math.max(2, p.msaa), bloom: true });
      return;
    }
    const usePost = p.bloom || p.ao || p.speedBlur || p.msaa > 0;
    if (!usePost || !this.scene || !this.camera) return;

    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
      type: THREE.HalfFloatType,
      samples: p.msaa,
    });
    const composer = new EffectComposer(this.renderer, rt);
    if (this.split) composer.addPass(new SplitRenderPass(this.scene, this.split, () => this.splitRects()));
    else composer.addPass(new RenderPass(this.scene, this.camera));
    if (p.ao && !this.split) {
      const ao = new GTAOPass(this.scene, this.camera, size.x, size.y);
      ao.blendIntensity = 0.8;
      composer.addPass(ao);
    }
    if (p.bloom) {
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), this.bloomStrength, 0.5, 0.85);
      // The sun mirrored in chrome is brighter than the image format can hold;
      // unclamped, one such pixel would turn the whole picture black.
      const bright = this.bloomPass.materialHighPassFilter;
      bright.fragmentShader = bright.fragmentShader.replace('texture2D( tDiffuse, vUv );', 'clamp( texture2D( tDiffuse, vUv ), 0.0, 40.0 );');
      composer.addPass(this.bloomPass);
    }
    if (p.speedBlur) {
      this.blurPass = new ShaderPass(SpeedBlurShader);
      composer.addPass(this.blurPass);
    }
    composer.addPass(new OutputPass());
    this.composer = composer;
  }

  resize() {
    const w = Math.max(1, innerWidth);
    const h = Math.max(1, innerHeight);
    const dpr = Math.min(devicePixelRatio || 1, this.preset.maxPixelRatio) * this.scale;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, true);
    if (this.film) {
      const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      this.film.setSize(s.x, s.y);
    }
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
    }
    if (this.camera) {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    if (this.split) {
      this.splitRects().forEach((r, i) => {
        const cam = this.split![i];
        cam.aspect = (r.w * w) / Math.max(1, r.h * h);
        cam.updateProjectionMatrix();
      });
    }
  }

  /**
   * Screen parts for split-screen, as fractions of the screen (y from the
   * bottom). Side by side on wide screens, stacked on tall ones.
   */
  splitRects(): { x: number; y: number; w: number; h: number }[] {
    const n = this.split?.length ?? 1;
    if (n <= 1) return [{ x: 0, y: 0, w: 1, h: 1 }];
    const wide = innerWidth >= innerHeight;
    return Array.from({ length: n }, (_, i) => wide
      ? { x: i / n, y: 0, w: 1 / n, h: 1 }
      : { x: 0, y: 1 - (i + 1) / n, w: 1, h: 1 / n });
  }

  /** True when the screen is split side by side (false = stacked). */
  get splitWide() {
    return innerWidth >= innerHeight;
  }

  /**
   * Prepare all shaders in the background while a loading screen shows. They
   * must be built for the image they will draw into, or they are built twice.
   */
  async compile(scene: THREE.Scene, camera: THREE.Camera) {
    const before = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.film?.target ?? this.composer?.readBuffer ?? null);
    const ready = this.renderer.compileAsync(scene, camera);
    this.renderer.setRenderTarget(before);
    await ready;
  }

  /** Call when the camera jumps, so motion blur doesn't smear the change. */
  cut() {
    this.film?.cut();
  }

  /** Set while a loading screen covers everything: half-built scenes aren't drawn. */
  hold = false;

  /** Draw one frame. `dt` in seconds is used for dynamic resolution. */
  render(dt: number) {
    if (!this.scene || !this.camera || this.hold) return;
    // Adjust resolution / preset BEFORE drawing so resizing never clears a finished frame.
    this.trackPerformance(dt);
    if (this.blurPass) {
      this.blurPass.uniforms.strength.value = this.speedEffect;
      this.blurPass.enabled = this.speedEffect > 0.02;
    }
    if (this.bloomPass) this.bloomPass.strength = this.bloomStrength;
    if (this.film) {
      this.film.speed = this.speedEffect;
      this.film.bodies = this.movingBodies;
      this.film.render(this.renderer, this.scene, this.camera, dt);
    } else if (this.composer) this.composer.render(dt);
    else if (this.split) drawSplit(this.renderer, null, this.scene, this.split, this.splitRects());
    else this.renderer.render(this.scene, this.camera);
    const info = this.renderer.info.render;
    this.stats.frame(dt, {
      'draw calls': info.calls,
      triangles: info.triangles,
      quality: `${this.preset.name}${this.settings.quality === 'auto' ? ' (auto)' : ''}`,
      'res scale': this.scale.toFixed(2),
      gpu: this.gpu.slice(0, 40),
    });
    this.renderer.info.reset();
  }

  /**
   * Dynamic resolution: lower the render scale if we miss the target frame
   * rate, raise it slowly when there is headroom. If even the minimum scale is
   * too slow and quality is on Auto, drop to the next lower preset. A step
   * down that makes nothing faster is taken back.
   */
  private trackPerformance(dt: number) {
    // Ignore background/throttled tabs and hitches: browsers slow down pages
    // you can't see, and that must not lower the quality for when you come back.
    if (dt <= 0 || dt > 0.2 || document.hidden) {
      if (dt > 0.2) { this.frameTimes.length = 0; this.workTimes.length = 0; this.trial = null; }
      return;
    }
    this.frameTimes.push(dt);
    this.workTimes.push(this.frameWork);
    const now = performance.now();
    if (now - this.lastAdjust < 1000) return;
    this.lastAdjust = now;
    const times = this.frameTimes.splice(0), work = this.workTimes.splice(0);
    if (times.length < 10 || !this.settings.dynamicResolution) return;
    times.sort((a, b) => a - b);
    work.sort((a, b) => a - b);
    // Use the 75th percentile frame time so a single hitch doesn't react.
    const fps = 1 / times[Math.floor(times.length * 0.75)];
    const target = this.settings.targetFps;
    let next = this.scale;

    // Did the last step down buy anything? If fewer pixels made it no faster,
    // pixels are not what holds the frame rate back.
    const trial = this.trial;
    this.trial = null;
    if (trial && fps < trial.fps * 1.06) {
      // Our own work fits the frame easily, so the browser is pacing us (a
      // battery saver's 30 fps, a window in the background): stay sharp and
      // leave the quality alone. Otherwise the processor is the limit, and
      // only a simpler scene helps.
      const busy = work[work.length >> 1] > (1000 / target) * 0.6;
      if (busy) this.lowStreak += 2;
      else { this.paced = now + 30000; this.lowStreak = 0; }
      next = trial.scale;
    } else if (fps < target * 0.9) {
      if (now < this.paced) return;
      next = Math.max(this.preset.minScale, this.scale - (fps < target * 0.7 ? 0.15 : 0.08));
      this.lastDecrease = now;
      if (next < this.scale) this.trial = { fps, scale: this.scale };
      else if (fps < target * 0.75) this.lowStreak++;
    } else {
      this.lowStreak = 0;
      if (fps >= target * 0.97 && now - this.lastDecrease > 6000) next = Math.min(1, this.scale + 0.05);
    }
    if (this.lowStreak >= 4 && this.settings.quality === 'auto') {
      const lower = lowerQuality(this.preset.name);
      this.lowStreak = 0;
      if (lower) {
        this.settings.autoDetected = lower;
        console.info(`[render] auto quality → ${lower}`);
        this.applySettings();
        return;
      }
    }
    if (Math.abs(next - this.scale) > 0.001) {
      this.scale = next;
      this.resize();
    }
  }
}

type Rect = { x: number; y: number; w: number; h: number };

/** Draw each camera into its own screen part (render target or screen). */
function drawSplit(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null, scene: THREE.Scene, cams: THREE.PerspectiveCamera[], rects: Rect[]) {
  renderer.setRenderTarget(target);
  renderer.clear();
  // Render targets use pixels; the screen uses CSS pixels.
  const size = target ? new THREE.Vector2(target.width, target.height) : renderer.getSize(new THREE.Vector2());
  const set = (x: number, y: number, w: number, h: number) => {
    if (target) {
      target.viewport.set(x, y, w, h);
      target.scissor.set(x, y, w, h);
      target.scissorTest = true;
      renderer.setRenderTarget(target);
    } else {
      renderer.setViewport(x, y, w, h);
      renderer.setScissor(x, y, w, h);
      renderer.setScissorTest(true);
    }
  };
  cams.forEach((cam, i) => {
    const r = rects[i];
    set(Math.round(r.x * size.x), Math.round(r.y * size.y), Math.round(r.w * size.x), Math.round(r.h * size.y));
    renderer.render(scene, cam);
  });
  if (target) {
    target.viewport.set(0, 0, size.x, size.y);
    target.scissor.set(0, 0, size.x, size.y);
    target.scissorTest = false;
  } else {
    renderer.setViewport(0, 0, size.x, size.y);
    renderer.setScissor(0, 0, size.x, size.y);
    renderer.setScissorTest(false);
  }
}

/** Post-processing first pass that draws a split screen into the buffer. */
class SplitRenderPass extends Pass {
  constructor(private scene: THREE.Scene, private cams: THREE.PerspectiveCamera[], private rects: () => Rect[]) {
    super();
    this.needsSwap = false;
  }

  render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) {
    drawSplit(renderer, this.renderToScreen ? null : read, this.scene, this.cams, this.rects());
  }
}
