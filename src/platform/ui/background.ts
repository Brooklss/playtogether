/** Shared animated synthwave backdrop (pure CSS, composited) and the logo. */
import { h } from './dom';

export function neonBackground(): HTMLElement {
  return h('div', { class: 'neon-bg', 'aria-hidden': 'true' },
    h('div', { class: 'nb-stars' }),
    h('div', { class: 'nb-glow a' }),
    h('div', { class: 'nb-glow b' }),
    h('div', { class: 'nb-sun' }),
    h('div', { class: 'nb-city' }),
    h('div', { class: 'nb-floor' }, h('div', { class: 'nb-grid' })),
    h('div', { class: 'nb-fade' }),
  );
}

const LOGO_MARK = '<svg viewBox="0 0 40 40" width="34" height="34"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff3d9a"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs><rect x="2" y="2" width="36" height="36" rx="11" fill="url(#lg)"/><path d="M15 12.5v15l12-7.5z" fill="#fff"/></svg>';

export function logo(): HTMLElement {
  const mark = h('span', { class: 'logo-mark' });
  mark.innerHTML = LOGO_MARK;
  return h('div', { class: 'logo' }, mark, h('span', { class: 'logo-text' }, 'Play', h('span', {}, 'Together')));
}
