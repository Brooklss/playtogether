/** Full-screen picture of a game (rendered by our own engine) and the logo. */
import { h } from './dom';
import type { GameModule } from '../types';

const base = import.meta.env.BASE_URL;

/** `public/hero/<game id>.webp`; games without one show their drawn cover. */
const HERO_IDS = new Set(['racing', 'rootlight', 'skies']);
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

/** Backdrop used by the menu and the lobby. `show()` cross-fades to a game. */
export function backdrop(games: GameModule[], first: string) {
  const layers = new Map<string, HTMLElement>();
  const el = h('div', { class: 'backdrop', 'aria-hidden': 'true' });
  const show = (id: string) => {
    const g = games.find((x) => x.id === id) ?? games[0];
    if (!layers.has(g.id)) {
      const pic = gamePicture(g);
      layers.set(g.id, pic);
      el.appendChild(pic);
    }
    requestAnimationFrame(() => {
      for (const [k, pic] of layers) pic.classList.toggle('on', k === g.id);
    });
  };
  show(first);
  layers.get(games.find((x) => x.id === first)?.id ?? games[0].id)?.classList.add('on');
  return { el, show };
}

const LOGO_MARK = '<svg viewBox="0 0 40 40" width="32" height="32"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff3d6e"/><stop offset="1" stop-color="#ff9a3d"/></linearGradient></defs><rect x="2" y="2" width="36" height="36" rx="11" fill="url(#lg)"/><path d="M15 12.5v15l12-7.5z" fill="#fff"/></svg>';

export function logo(): HTMLElement {
  const mark = h('span', { class: 'logo-mark' });
  mark.innerHTML = LOGO_MARK;
  return h('div', { class: 'logo' }, mark, h('span', { class: 'logo-text' }, 'PlayTogether'));
}
