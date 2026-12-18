/**
 * Neon line icons for the power-ups (inline SVG, drawn in the power-up's
 * colour with a glow). Unknown ids fall back to the emoji in powerups.ts.
 */
const PATHS: Record<string, string> = {
  // Twin chevrons + flame tail
  nitro: '<path d="M6 7l7 9-7 9M14 7l7 9-7 9"/><path d="M24 10c4 3 4 9 0 12" opacity=".7"/>',
  // Lightning bolt with "x3" ticks
  'triple-nitro': '<path d="M18 3L7 18h8l-2 11 11-15h-8z"/>',
  // Rocket
  missile: '<path d="M16 3c5 4 7 10 5 17h-10c-2-7 0-13 5-17z"/><circle cx="16" cy="12" r="2.4"/><path d="M11 20l-4 4 1 3 4-3M21 20l4 4-1 3-4-3M14 24l2 5 2-5"/>',
  // Shield
  shield: '<path d="M16 3l10 4v8c0 7-4.5 11.5-10 14-5.5-2.5-10-7-10-14V7z"/><path d="M16 8v16" opacity=".6"/>',
  // Oil drop + puddle
  oil: '<path d="M16 4c4 6 7 9.5 7 13a7 7 0 0 1-14 0c0-3.5 3-7 7-13z"/><path d="M5 27c4-2 18-2 22 0" opacity=".7"/>',
  // Burst
  shockwave: '<circle cx="16" cy="16" r="4"/><path d="M16 3v5M16 24v5M3 16h5M24 16h5M7 7l3.5 3.5M21.5 21.5L25 25M25 7l-3.5 3.5M10.5 21.5L7 25"/>',
  // Comet
  comet: '<circle cx="21" cy="11" r="5"/><path d="M17 15L5 27M15 11L6 20M21 17l-9 9"/>',
};

export function powerupIcon(id: string, color: string, fallback: string): HTMLElement {
  const span = document.createElement('span');
  span.className = 'rc-ic';
  const p = PATHS[id];
  if (!p) {
    span.textContent = fallback;
    return span;
  }
  span.style.setProperty('--ic', color);
  span.innerHTML = `<svg viewBox="0 0 32 32" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  return span;
}
