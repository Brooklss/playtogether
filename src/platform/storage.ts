/**
 * Persistent profile + settings (localStorage). Everything has a safe default
 * so a corrupt or missing store never breaks the app.
 */

import type { Binds } from './input/bindings';
import { FIGHT_DEFAULTS, readFightSettings, type FightSettings } from './input/fightbinds';

export type QualityName = 'low' | 'medium' | 'high' | 'ultra';
export type QualitySetting = QualityName | 'auto';

export interface Settings {
  quality: QualitySetting;
  /** Quality chosen by Auto detection on first launch (cached). */
  autoDetected: QualityName | null;
  /** The graphics chip that was detected for: another one (a laptop switched to its faster card) is looked at afresh. */
  autoDetectedFor?: string | null;
  targetFps: 30 | 60;
  dynamicResolution: boolean;
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  /** Detailed stats overlay (F3). */
  showFps: boolean;
  /** Small FPS counter at the top of the screen. */
  fpsCounter: boolean;
  touchControls: 'auto' | 'on' | 'off';
  /**
   * Camera kicks, flashes and screen shake: 'auto' follows the system's
   * "reduce motion" preference, 'full' always shows them, 'reduced' never does.
   */
  screenEffects: 'auto' | 'full' | 'reduced';
  /** Keys and gamepad buttons the player changed. */
  binds: Binds;
  /** Crownbreakers: its own keys and pad buttons, rumble, and the easier ways to press things. */
  fight: FightSettings;
  /** Optional TURN relay for networks that block direct P2P. */
  turnUrl: string;
  turnUsername: string;
  turnCredential: string;
}

export interface Profile {
  name: string;
  color: string;
  /** Picked look per game id (index into `GameModule.looks.choices`, -1 = let the game decide). */
  looks?: Record<string, number>;
  /** Stable random id so a reconnecting player can reclaim their slot. */
  token: string;
}

export const PLAYER_COLORS = [
  '#ff4d4d', '#ff9f1c', '#ffd23f', '#3ddc84', '#2ec4b6', '#3a86ff', '#8338ec', '#ff5fa2',
  '#f2f2f2', '#6b705c',
];

const DEFAULT_SETTINGS: Settings = {
  quality: 'auto',
  autoDetected: null,
  targetFps: 60,
  dynamicResolution: true,
  masterVolume: 0.8,
  musicVolume: 0.5,
  sfxVolume: 0.8,
  showFps: false,
  fpsCounter: true,
  touchControls: 'auto',
  screenEffects: 'auto',
  binds: {},
  fight: FIGHT_DEFAULTS,
  turnUrl: import.meta.env?.VITE_TURN_URL ?? '',
  turnUsername: import.meta.env?.VITE_TURN_USERNAME ?? '',
  turnCredential: import.meta.env?.VITE_TURN_CREDENTIAL ?? '',
};

const KEY_SETTINGS = 'pt.settings.v1';
const KEY_PROFILE = 'pt.profile.v1';
const KEY_TOKEN = 'pt.token.v1';

function readJson<T>(key: string): Partial<T> {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Partial<T>) : {};
  } catch {
    return {};
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode / quota: ignore */
  }
}

/**
 * What a game keeps for itself between visits (records and the like). It comes
 * back exactly as parsed, or null: the game checks what it gets.
 */
export function loadGameData(gameId: string, key: string): unknown {
  const at = `pt.game.${gameId}.${key}`;
  try {
    return JSON.parse(unsaved.get(at) ?? localStorage.getItem(at) ?? 'null');
  } catch {
    return null;
  }
}

export function saveGameData(gameId: string, key: string, value: unknown) {
  const at = `pt.game.${gameId}.${key}`, text = JSON.stringify(value);
  try {
    localStorage.setItem(at, text);
    unsaved.delete(at);
  } catch {
    unsaved.set(at, text);
  }
}
/** What the browser would not store (private mode, no room left): kept until the page closes. */
const unsaved = new Map<string, string>();

export function randomId(len = 12): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += chars[b % chars.length];
  return s;
}

const ADJ = ['Turbo', 'Nitro', 'Pixel', 'Rapid', 'Cosmic', 'Lucky', 'Mighty', 'Swift', 'Wild', 'Neon'];
const NOUN = ['Fox', 'Otter', 'Comet', 'Racer', 'Panda', 'Falcon', 'Badger', 'Gecko', 'Moose', 'Yeti'];

export function loadProfile(): Profile {
  const p = readJson<Profile>(KEY_PROFILE);
  // The token lives in sessionStorage: it survives a page refresh (so you can
  // rejoin a race you dropped out of) but every new tab is a distinct player.
  let token = '';
  try { token = sessionStorage.getItem(KEY_TOKEN) ?? ''; } catch { /* ignore */ }
  if (token.length < 8) {
    token = randomId(16);
    try { sessionStorage.setItem(KEY_TOKEN, token); } catch { /* ignore */ }
  }
  const profile: Profile = {
    name: typeof p.name === 'string' && p.name.trim() ? p.name.slice(0, 16)
      : `${ADJ[Math.floor(Math.random() * ADJ.length)]}${NOUN[Math.floor(Math.random() * NOUN.length)]}`,
    color: typeof p.color === 'string' ? p.color : PLAYER_COLORS[Math.floor(Math.random() * 8)],
    looks: p.looks && typeof p.looks === 'object' ? { ...p.looks } : {},
    token,
  };
  saveProfile(profile);
  return profile;
}

export function saveProfile(p: Profile) {
  writeJson(KEY_PROFILE, { name: p.name, color: p.color, looks: p.looks });
}

export function loadSettings(): Settings {
  const s = { ...DEFAULT_SETTINGS, ...readJson<Settings>(KEY_SETTINGS) };
  s.binds = s.binds && typeof s.binds === 'object' ? { ...s.binds } : {};
  s.fight = readFightSettings(s.fight);
  return s;
}

export function saveSettings(s: Settings) {
  writeJson(KEY_SETTINGS, s);
}
