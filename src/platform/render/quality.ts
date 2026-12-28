/**
 * Quality presets and hardware auto-detection.
 *
 * Games read `core.preset` to decide view distance, scenery density, particle
 * budget etc. The platform uses it for resolution, shadows and post effects.
 */
import type { QualityName } from '../storage';

export interface QualityPreset {
  name: QualityName;
  /** Upper bound for devicePixelRatio. */
  maxPixelRatio: number;
  /** Dynamic resolution never goes below this fraction. */
  minScale: number;
  shadows: 'none' | 'simple' | 'csm';
  shadowMapSize: number;
  cascades: number;
  /** Physically based materials (Standard) vs cheap Lambert. */
  pbr: boolean;
  bloom: boolean;
  ao: boolean;
  /** Radial speed blur + vignette pass. */
  speedBlur: boolean;
  /** MSAA samples (0 = none). */
  msaa: number;
  envReflections: boolean;
  /** World units visible (fog end / streaming radius). */
  viewDistance: number;
  /** 0..1 multiplier on scenery instance counts. */
  sceneryDensity: number;
  particleBudget: number;
  /** 0 = coarse terrain, 2 = fine. */
  terrainDetail: number;
}

export const PRESETS: Record<QualityName, QualityPreset> = {
  low: {
    name: 'low', maxPixelRatio: 1, minScale: 0.5, shadows: 'none', shadowMapSize: 0, cascades: 0,
    pbr: false, bloom: false, ao: false, speedBlur: false, msaa: 0, envReflections: false,
    viewDistance: 650, sceneryDensity: 0.45, particleBudget: 300, terrainDetail: 0,
  },
  medium: {
    name: 'medium', maxPixelRatio: 1.25, minScale: 0.6, shadows: 'simple', shadowMapSize: 1024, cascades: 1,
    pbr: true, bloom: false, ao: false, speedBlur: false, msaa: 0, envReflections: true,
    viewDistance: 1000, sceneryDensity: 0.7, particleBudget: 900, terrainDetail: 1,
  },
  high: {
    name: 'high', maxPixelRatio: 1.5, minScale: 0.65, shadows: 'csm', shadowMapSize: 2048, cascades: 3,
    pbr: true, bloom: true, ao: false, speedBlur: true, msaa: 4, envReflections: true,
    viewDistance: 1500, sceneryDensity: 1, particleBudget: 2000, terrainDetail: 2,
  },
  ultra: {
    name: 'ultra', maxPixelRatio: 2, minScale: 0.7, shadows: 'csm', shadowMapSize: 2048, cascades: 4,
    pbr: true, bloom: true, ao: true, speedBlur: true, msaa: 4, envReflections: true,
    viewDistance: 2200, sceneryDensity: 1.25, particleBudget: 3500, terrainDetail: 2,
  },
};

export const QUALITY_ORDER: QualityName[] = ['low', 'medium', 'high', 'ultra'];

export function lowerQuality(q: QualityName): QualityName | null {
  const i = QUALITY_ORDER.indexOf(q);
  return i > 0 ? QUALITY_ORDER[i - 1] : null;
}

/** Read the GPU name (where the browser allows it). */
export function gpuName(gl: WebGL2RenderingContext | null): string {
  if (!gl) return 'unknown';
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  return String(name ?? 'unknown');
}

/**
 * Guess a starting preset from the GPU name, CPU cores and device type.
 * Dynamic resolution then fine-tunes during play.
 */
/**
 * A phone or a tablet (an iPad calls itself a Mac, but has a touch screen). Their graphics chips get hot and
 * slow down within minutes, and their browsers handle less: games leave out their dearest effects there,
 * whatever the preset.
 */
export function isMobile(): boolean {
  return typeof navigator !== 'undefined' && (/android|iphone|ipad|mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /mac/i.test(navigator.userAgent)));
}

export function detectQuality(gpu: string): QualityName {
  const g = gpu.toLowerCase();
  const mobile = isMobile();
  const cores = navigator.hardwareConcurrency || 4;
  if (/swiftshader|llvmpipe|software|basic render/.test(g)) return 'low';
  if (mobile) return /apple gpu|adreno \(tm\) 7|mali-g7[1-9]|xclipse/.test(g) ? 'medium' : 'low';
  if (/rtx|radeon rx [5-9]|rx [67]\d{3}|arc a7|apple m[2-9]/.test(g)) return cores >= 8 ? 'ultra' : 'high';
  if (/gtx 1[0-9]{3}|gtx 9[6-8]0|radeon rx|apple m1|radeon pro/.test(g)) return 'high';
  // (the small laptop cards, a GeForce MX or a GTX 1050 and below, are nearer a built-in chip than a desktop card)
  if (/iris xe|iris\(r\) xe|radeon\(tm\) graphics|radeon graphics|vega|arc|geforce mx|\bmx ?\d{3}\b|gt ?\d{3,4}m?\b/.test(g)) return 'medium';
  if (/intel|uhd|hd graphics|mali|adreno|powervr/.test(g)) return 'low';
  return cores >= 8 ? 'high' : 'medium';
}
