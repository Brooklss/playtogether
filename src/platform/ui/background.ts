/** Pictures of the games, the place every screen is set in, and the logo. */
import { h } from './dom';
import type { GameModule } from '../types';

const base = import.meta.env.BASE_URL;

/** `public/hero/<game id>.webp`; games without one show their drawn cover. */
const HERO_IDS = new Set(['racing', 'rootlight', 'skies', 'duel']);
export const heroSrc = (id: string, small = false) => `${base}hero/${id}${small ? '-s' : ''}.webp`;

export function gamePicture(g: GameModule, small = false): HTMLElement {
  const box = h('div', { class: 'game-pic', style: `background:${g.thumbnail}` });
  const drawn = () => { if (g.art) box.innerHTML = g.art; };
  if (!HERO_IDS.has(g.id)) {
    drawn();
    return box;
  }
  const img = h('img', { alt: '', decoding: 'async', draggable: false, onerror: drawn });
  img.src = heroSrc(g.id, small);
  box.appendChild(img);
  return box;
}

/**
 * The place a screen is set in: the arena (home) or the tunnel that leads to it
 * (lobby, loading). A still picture, plus a second plate with only the coloured
 * lights in it, which takes the colour of the game that is on.
 */
export function backdrop(place: 'arena' | 'tunnel' = 'arena'): HTMLElement {
  return h('div', { class: `backdrop ${place}`, 'aria-hidden': 'true' }, h('i', { class: 'bd-pic' }), h('i', { class: 'bd-light' }), h('i', { class: 'bd-sweep' }), h('i', { class: 'bd-shade' }));
}

const LOGO_MARK = '<svg viewBox="0 0 40 40" width="34" height="34"><defs><linearGradient id="lg" x2="0" y2="1"><stop offset="0" stop-color="#f4f6f8"/><stop offset=".5" stop-color="#aab2bc"/><stop offset=".52" stop-color="#8b94a0"/><stop offset="1" stop-color="#d5dae0"/></linearGradient><linearGradient id="lg2" x2="0" y2="1"><stop offset="0" stop-color="#2a2f38"/><stop offset="1" stop-color="#0c0e12"/></linearGradient></defs><path d="M9 2h22l7 7v22l-7 7H9l-7-7V9z" fill="url(#lg)"/><path d="M10.6 5h18.8L35 10.6V29.4L29.4 35H10.6L5 29.4V10.6z" fill="url(#lg2)"/><path d="M14.5 11.5v17l15-8.5z" class="logo-play"/></svg>';

export function logo(): HTMLElement {
  const mark = h('span', { class: 'logo-mark' });
  mark.innerHTML = LOGO_MARK;
  return h('div', { class: 'logo' }, mark, h('span', { class: 'logo-text' }, 'Play', h('b', {}, 'Together')));
}
