/** The controller's own icons: one stroke width, drawn on 24 × 24. */
import type { PadIcon } from '../platform/pads/wire';

const PATHS: Record<PadIcon, string> = {
  fist: 'M6 11V8.5a1.8 1.8 0 0 1 3.6 0V11m0-3.5a1.8 1.8 0 0 1 3.6 0V11m0-3a1.8 1.8 0 0 1 3.6 0v3.2M6 11v3.5A5.5 5.5 0 0 0 11.500 20h1a6 6 0 0 0 6-6v-2.200a1.800 1.800 0 0 0-1.800-1.800H11a2 2 0 0 0 0 4h2.500',
  hammer: 'M13.500 10.500 5 19M10 4l10 10-3 3L7 7z',
  shield: 'M12 3.500 19 6v5.500c0 4.500-3 7.500-7 9-4-1.500-7-4.500-7-9V6z',
  star: 'm12 3.500 2.500 5.600 6 .6-4.500 4 1.300 6L12 16.600 6.700 19.700l1.300-6-4.500-4 6-.6z',
  dash: 'M11 6l6 6-6 6M5 6l6 6-6 6',
  dodge: 'M19 7a8 8 0 1 0 1 6M19.500 3v4.500H15',
  jump: 'M12 16V4m-5 5 5-5 5 5M5 20h14',
  sword: 'M19.500 4.500 9 15M19.500 4.500H15L7 12.500l4.500 4.500 8-8zM5 14l5 5M7.500 16.500 4 20',
  spark: 'M13 3 5.500 13.500H12L11 21l7.500-10.500H12z',
  swap: 'M4 9h14m-4-4 4 4-4 4M20 15H6',
  gas: 'M12 19V5m-6 6 6-6 6 6',
  brake: 'M7 5v14M17 5v14',
  drift: 'M5 19c1-7 5-10 13-10m-4-5 5 5-5 5',
  item: 'M4.500 8 12 4l7.500 4v8L12 20l-7.500-4zM4.500 8l7.500 4 7.500-4M12 12v8',
  behind: 'M3 12s3.500-6 9-6 9 6 9 6-3.500 6-9 6-9-6-9-6zm9-2.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z',
  call: 'M4 10v4h4l6 4.500v-13L8 10zM17.500 9a4.500 4.500 0 0 1 0 6',
  ok: 'm5 12.500 4.500 4.500L19 7.500',
  back: 'M10 6 4 12l6 6M4 12h16',
};
export const icon = (name: PadIcon) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${PATHS[name] ?? ''}"/></svg>`;
