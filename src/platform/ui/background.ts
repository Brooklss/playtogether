/** Pictures of the games, and the logo. */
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

const LOGO_MARK = '<svg viewBox="0 0 32 32" width="28" height="28"><rect width="32" height="32" rx="8" class="logo-tile"/><path d="M12 9.2v13.6L23 16z" class="logo-play"/></svg>';

export function logo(): HTMLElement {
  const mark = h('span', { class: 'logo-mark' });
  mark.innerHTML = LOGO_MARK;
  return h('div', { class: 'logo' }, mark, h('span', { class: 'logo-text' }, 'Play', h('b', {}, 'Together')));
}
