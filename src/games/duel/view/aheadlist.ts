/**
 * Which files made by scripts/build-duel-ahead.mjs are there and up to date:
 * the names of files in public/duel/ahead, by what is in them. The real list is
 * filled in by scripts/duelAhead.ts (a Vite plugin) when the page is built or
 * served, and leaves out whatever its source code has changed under. Where the
 * plugin does not run the list is empty, and everything is worked out in the page.
 */
export interface AheadList {
  /** Costumes, by hero. */
  wear: Partial<Record<string, string>>;
  /** The animation clips worked out for both bodies. */
  poses: string | null;
  /** The light on a stage, by `stage/low` and `stage/full`. */
  light: Partial<Record<string, string>>;
}
export const AHEAD: AheadList = { wear: {}, poses: null, light: {} };
