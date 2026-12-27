/** A fighter's face for a name strap or a card: the cut-out picture, or their initial on a plate when there is none. */
import { h } from '../../../platform/ui/dom';
import { cutoutSrc, HEAD, portrait } from '../../../platform/ui/broadcast';
import { ROSTER as FIGHTERS } from '../config/fighters';

const initials = (n: number) => h('b', { class: 'dl-initial' }, (FIGHTERS[n]?.name ?? '?').slice(0, 1));

/** Head and shoulders, cropped by its parent. */
export function face(n: number): HTMLElement {
  const img = n >= 0 && n < FIGHTERS.length ? portrait('duel', n) : null;
  if (!img) return initials(n);
  img.addEventListener('error', () => img.replaceWith(initials(n)), { once: true });
  return img;
}

/** The whole figure, cropped by its parent. */
export function figure(n: number): HTMLElement {
  const src = n >= 0 ? cutoutSrc('duel', n) : null;
  if (!src) return initials(n);
  const img = h('img', { class: 'dl-figure', src, alt: '', draggable: false, style: `--head:${HEAD}` });
  img.addEventListener('error', () => img.replaceWith(initials(n)), { once: true });
  return img;
}
