import { h } from '../../../platform/ui/dom';

/** The mark of a hero who has broken the crown: a small crown with a crack in it. */
export function championMark(): HTMLElement {
  const el = h('i', { class: 'hl-mark', role: 'img', 'aria-label': 'Champion of the Crown Circuit', title: 'Champion of the Crown Circuit' });
  el.innerHTML = '<svg viewBox="0 0 26 20" aria-hidden="true"><path d="M1.5 4.5l5.6 5L12 1.2l-1 8 2.6 2-2 3 1.3 4.8H4z"/><path d="M14 1.2l5 8.3 5.5-5L22 19h-7.4l-1-4.3 2.2-3.3-2.7-2.2z"/></svg>';
  return el;
}

/** Style of the mark alone, for the screens that show it without a card (see select.ts and hudcards.ts). */
export const MARK_CSS = '.hl-mark { display:inline-block; flex:none; width:.86em; height:.66em; margin-left:.22em; vertical-align:baseline; } .hl-mark svg { display:block; width:100%; height:100%; fill:#d58a00; }';
