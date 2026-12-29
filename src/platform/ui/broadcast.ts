/**
 * What is "on air": the game that is up, its accent colour, and the picture that
 * fills the screen behind the home page, the lobby and the loading screen, so
 * that all of them show the same bout.
 */
import { h } from './dom';
import { gamePicture } from './background';
import { getPart } from './looks';
import type { GameModule } from '../types';

const base = import.meta.env.BASE_URL;

/**
 * Games with a cut-out of their main looks in `public/hero/<id>-<n>.webp`, and
 * how many there are (scripts/duel-pictures.mjs keeps the number right). All
 * are framed alike: the head in the middle, its top HEAD down the picture. A
 * look without a picture yet appears as a dark figure.
 */
const CUTOUTS: Record<string, number> = { duel: 12 };
export const HEAD = 0.15;

/** Which main look a player picked, or -1 when the game decides. */
export const mainLook = (g: GameModule, look: number | undefined) =>
  g.looks && look !== undefined && look >= 0 ? getPart(look, g.looks.groups, 0) : -1;

export function cutoutSrc(gameId: string, n: number): string | null {
  return n >= 0 && n < (CUTOUTS[gameId] ?? 0) ? `${base}hero/${gameId}-${n}.webp` : null;
}

const hasCutouts = (gameId: string) => gameId in CUTOUTS;

/** A look that makes a good opponent for `n` on a poster; for -1 (not picked), one to show on their own. */
export const rivalOf = (n: number) => (n < 0 ? 5 : n === 0 ? 2 : n === 2 ? 5 : 0);

/** A look's cut-out, or `stand`'s as a dark figure when `n` is not known (or has no picture yet). */
function cutout(gameId: string, n: number | null, stand: number, cls: string): HTMLImageElement {
  const known = n === null ? null : cutoutSrc(gameId, n);
  const img = h('img', { class: `${cls}${known ? '' : ' unknown'}`, src: known ?? cutoutSrc(gameId, stand)!, alt: '', decoding: 'async', draggable: false, style: `--head:${HEAD}` });
  img.addEventListener('error', () => { img.classList.add('unknown'); if (known) img.src = cutoutSrc(gameId, stand)!; }, { once: true });
  return img;
}

/** Head and shoulders of a look; a dark figure for -1 (the game decides). Null without cut-outs. */
export function portrait(gameId: string, n: number): HTMLImageElement | null {
  // Always the picture taken of the real model (scripts/duel-pictures.mjs), never a painting of it.
  return hasCutouts(gameId) ? cutout(gameId, n, 0, 'portrait') : null;
}

/** Dark or white lettering, whichever reads better on `hex`. */
export function inkOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lin = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const l = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return l > 0.19 ? '#0b0d11' : '#ffffff';
}

export interface Bout {
  game: GameModule;
  /** Main look of the first two players; null = not known. */
  a: number | null;
  b: number | null;
}
let bout: Bout | null = null;
export const onAir = () => bout;

/** Puts a game on air: its accent colour now lights every screen. */
export function putOnAir(game: GameModule, a: number | null = null, b: number | null = null) {
  bout = { game, a, b };
  document.documentElement.dataset.game = game.id;
  const accent = game.accent ?? '#ff8a1f', st = document.documentElement.style;
  st.setProperty('--game', accent);
  st.setProperty('--game-ink', inkOn(accent));
}

/**
 * A picture, far out of focus, on a small canvas. A CSS blur would be worked out again for every frame in which
 * anything moves on the page; this is done once.
 */
function outOfFocus(src: string): HTMLElement {
  const c = h('canvas', { class: 'scene-pic far', width: 256, height: 144 }) as HTMLCanvasElement, img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    const g = c.getContext('2d');
    if (!g) return;
    const small = document.createElement('canvas'), s = small.getContext('2d')!;
    small.width = 256; small.height = 144;
    s.imageSmoothingQuality = 'high'; g.imageSmoothingQuality = 'high';
    s.drawImage(img, 0, 0, 256, 144);
    // Many faint copies side by side make a soft blur, in every browser (Safari has no canvas filter).
    let n = 0;
    for (let y = -4; y <= 4; y += 1) for (let x = -4; x <= 4; x += 1) { if (x * x + y * y > 18) continue; g.globalAlpha = 1 / ++n; g.drawImage(small, x * 1.1 - 6, y * 1.1 - 4, 268, 152); }
    g.globalAlpha = 0.2; g.fillStyle = '#000'; g.fillRect(0, 0, 256, 144);
  };
  img.src = src;
  return c;
}

/** Stage pictures per game (`public/hero/<id>-stage-<n>.webp`), for games that stand their cut-outs in one. */
const STAGES: Record<string, number> = { duel: 6 };

/**
 * The picture behind a screen: the game's own, or, where there are cut-outs of
 * the players, one or two of them standing in one of its stages. `show` changes
 * it; the new picture fades in over the old one.
 */
export class Scene {
  readonly el = h('div', { class: 'scene', 'aria-hidden': 'true' });
  private key = '';
  constructor(cls = '') { if (cls) this.el.classList.add(cls); }

  /** `who`: main looks to show, null for a dark figure. */
  show(game: GameModule, who: (number | null)[]) {
    const key = `${game.id}|${who.join()}`;
    if (key === this.key) return;
    this.key = key;
    const first = who.find((n): n is number => n !== null && n >= 0) ?? 3, stages = STAGES[game.id];
    const figures = !hasCutouts(game.id) ? [] : who.map((n, i) => cutout(game.id, n, i ? 5 : 0, `fig fig-${who.length > 1 ? 'ab'[i] : 'one'}`));
    const layer = h('div', { class: 'scene-layer' },
      stages ? outOfFocus(`${base}hero/${game.id}-stage-${first % stages}.webp`) : h('div', { class: 'scene-pic' }, gamePicture(game)),
      ...figures);
    const old = [...this.el.children];
    this.el.append(layer);
    setTimeout(() => old.forEach((e) => e.remove()), 450);
  }
}

const GENERAL_TIPS = [
  'Quality is on Auto by default: it adapts to your computer while you play.',
  'Share the room link with friends: they join straight into your lobby.',
  'Press Alt + Enter for full screen, from anywhere.',
  'Music, effects and graphics are in Settings, also in the middle of a game.',
];
const GAME_TIPS: Record<string, string[]> = {
  racing: [
    'Hold drift while turning, then let go for a mini-turbo. Longer drifts = bigger boost.',
    'Item boxes give better items to players further behind.',
    'Look for shortcuts: they are narrower but faster.',
    'A shield blocks one hit from a missile, oil slick or shockwave.',
    'Fell off the track? The respawn key puts you back. You can change every key in Settings.',
  ],
  duel: [
    'Toward + Heavy is slow, but it breaks a guard.',
    'A guard does not stop a throw: step in close, then Toward + Heavy.',
    'Tap Block just before a hit lands to parry it.',
    'Your Crown Art needs a full Crown meter: Down + Special.',
    'New here? Set "Playing alone" to Practice and learn the moves one at a time.',
  ],
};
/** Tips for the loading ticker, the ones about the game first. */
export function tipsFor(gameId?: string): string[] {
  const own = (gameId && GAME_TIPS[gameId]) || [];
  const mix = (a: string[]) => a.map((t) => [Math.random(), t] as const).sort((x, y) => x[0] - y[0]).map(([, t]) => t);
  return [...mix(own), ...mix(GENERAL_TIPS)];
}
