/**
 * Full screen for the whole app: a button for the top bar and the pause menu,
 * and Alt+Enter. Browsers only allow it from a click or a key press, and some
 * (iPhone Safari) not at all, in which case the button is left out.
 */
import { h } from './dom';
import { ICONS } from './icons';

type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void>; webkitFullscreenEnabled?: boolean };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };

const doc = () => document as FsDoc;

export function canFullscreen(): boolean {
  return !!(doc().fullscreenEnabled ?? doc().webkitFullscreenEnabled);
}

export function isFullscreen(): boolean {
  return !!(doc().fullscreenElement ?? doc().webkitFullscreenElement);
}

/** Enter or leave full screen. Returns false if the browser refused. */
export async function toggleFullscreen(): Promise<boolean> {
  try {
    if (isFullscreen()) await (doc().exitFullscreen?.() ?? doc().webkitExitFullscreen?.());
    else {
      const el = document.documentElement as FsEl;
      await (el.requestFullscreen?.({ navigationUI: 'hide' }) ?? el.webkitRequestFullscreen?.());
    }
    return true;
  } catch {
    return false;
  }
}

/** Run `fn` whenever full screen starts or ends; returns a function that stops it. */
export function onFullscreenChange(fn: () => void): () => void {
  document.addEventListener('fullscreenchange', fn);
  document.addEventListener('webkitfullscreenchange', fn);
  return () => {
    document.removeEventListener('fullscreenchange', fn);
    document.removeEventListener('webkitfullscreenchange', fn);
  };
}

/**
 * A button that toggles full screen and always shows what it will do. `wide`
 * gives it a text label (pause menu); otherwise it is an icon for the top bar.
 * Returns null where full screen is not possible.
 */
export function fullscreenButton(onRefused: () => void, wide = false): HTMLButtonElement | null {
  if (!canFullscreen()) return null;
  const btn = h('button', { class: wide ? '' : 'icon-btn', onclick: async () => { if (!(await toggleFullscreen())) onRefused(); } });
  const draw = () => {
    if (!btn.isConnected && drawn) return stop();
    drawn = true;
    const on = isFullscreen(), label = on ? 'Exit full screen' : 'Full screen';
    btn.innerHTML = `<span class="ic" aria-hidden="true">${on ? ICONS.shrink : ICONS.expand}</span>${wide ? `<span>${label}</span>` : ''}`;
    btn.title = `${label} (Alt+Enter)`;
    btn.setAttribute('aria-label', label);
  };
  let drawn = false;
  const stop = onFullscreenChange(draw);
  draw();
  drawn = false; // not in the page yet: the first change after it is added must still redraw
  return btn;
}
