/**
 * Core contracts between the platform and game modules.
 *
 * A game is a `GameModule` (cheap metadata, always loaded) whose `load()`
 * lazily imports the heavy game code and returns a factory that creates a
 * `GameInstance` for one session. The platform owns the main loop, networking,
 * rendering, input and audio; the game only uses them through `GameContext`.
 */
import type { RenderCore } from './render/renderCore';
import type { Input } from './input/input';
import type { AudioManager } from './audio/audio';
import type { AssetLoader } from './assets/loader';
import type { Settings } from './storage';
import type { PhoneLayout } from './pads/wire';

/** A human player in the room (bots are a game-level concept). */
export interface PlayerInfo {
  /** Network peer id. Changes if the player reconnects. */
  id: string;
  /** Stable per-browser token. Survives reconnects, so games can reclaim a slot. */
  token: string;
  name: string;
  color: string;
  /** Picked look for games that offer one (see `GameModule.looks`); -1 or missing = the game decides. */
  look?: number;
  ready: boolean;
  /** Order players joined the room in; used to pick the next host. */
  joinOrder: number;
  isHost: boolean;
}

/** One set of choices of a look; it owns `bits` bits of the look number (see ui/looks.ts). */
export interface LookGroup {
  key: string;
  label: string;
  bits: number;
  /** Optional extra high bit for growing a group without shifting existing saved choices. */
  extensionBit?: number;
  choices: { name: string; blurb?: string; fresh?: boolean; swatch?: string; /** Bars shown in the garage, value 0..1. */ stats?: { label: string; value: number; text: string }[] }[];
}

/** A game's 3D picture of a look, drawn on the shared canvas behind the garage. */
export interface LookPreview {
  set(look: number, color: string): void;
  update(dt: number): void;
  dispose(): void;
}
export type LookPreviewFactory = (ctx: { render: RenderCore; assets: AssetLoader; stage: HTMLElement }) => Promise<LookPreview>;

/** A lobby option the host can change (e.g. number of bots, laps). */
export type GameOptionDef =
  | { key: string; label: string; type: 'select'; choices: { value: string; label: string; /** Only offered when playing solo, never in a room others can join. */ solo?: boolean }[]; default: string }
  | { key: string; label: string; type: 'number'; min: number; max: number; step?: number; default: number }
  | { key: string; label: string; type: 'toggle'; default: boolean };

export type GameOptions = Record<string, string | number | boolean>;

/** Registry entry. Keep this light: heavy code goes behind `load()`. */
export interface GameModule {
  id: string;
  name: string;
  tagline: string;
  /** CSS background for the game card (gradient or data URL). */
  thumbnail: string;
  /** Optional SVG markup drawn on the home-page card (over `thumbnail`). */
  art?: string;
  /** Optional neon accent colour for the card glow. */
  accent?: string;
  /** Optional short tags shown on the card, e.g. ['Racing', 'Drift']. */
  tags?: string[];
  /**
   * Optional looks a player can pick (cars, characters…). The first group is
   * the main choice, shown on the home page; the others are in the garage.
   */
  looks?: {
    label: string;
    groups: LookGroup[];
    /** Name of the customise screen, e.g. 'Garage' (default 'Customise'). */
    screen?: string;
    /** A line under the choices, e.g. that they change looks only. */
    note?: string;
    /** Hint over the live preview (default 'Drag to turn'). */
    hint?: string;
    /** Why this player cannot pick a choice yet (how to earn it), or null. Only asked where they choose: whatever a look holds is always shown. */
    locked?(look: number, group: number, choice: number): string | null;
  };
  /** Optional live picture of a look for the garage; loaded on demand. */
  preview?: () => Promise<LookPreviewFactory>;
  minPlayers: number;
  maxPlayers: number;
  /** Lobby options shown to the host. */
  options: GameOptionDef[];
  /**
   * A guided way to learn the game. The home page shows a button for it, which starts a
   * match alone with these options on top of the defaults, without stopping in the lobby.
   */
  training?: { label?: string; options: GameOptions };
  /** More ways to play alone that deserve a button of their own on the home page. They start like `training`. */
  soloEntries?: { label: string; icon?: string; options: GameOptions; /** How far the player has got: for the button, for a small one, and in full. */ progress?(): { text: string; short: string; full: string } }[];
  /** The buttons for a phone that is used as a controller (pads/wire.ts), with the player's own button choices. Without it a phone shows a plain gamepad. */
  phonePad?(settings: Settings): PhoneLayout;
  /**
   * Set by a game that draws its newest simulation step as it is and ignores the `alpha` given
   * to `render`: the platform then steps it evenly on 60 Hz screens (see `App.steadySteps`).
   * Games that blend between steps with `alpha` leave it unset.
   */
  steadySteps?: boolean;
  /** How often (Hz) the host broadcasts `serializeState()`; 0 = game handles sync itself. */
  stateRate: number;
  load(): Promise<GameFactory>;
}

export type GameFactory = (ctx: GameContext) => GameInstance;

/** One running game session. All methods are called by the platform. */
export interface GameInstance {
  /** Load assets, build scenes. The platform shows a loading screen meanwhile. */
  init(): Promise<void>;
  /** Fixed-timestep simulation update (dt is always FIXED_DT seconds). */
  update(dt: number): void;
  /** Called once per animation frame. `alpha` = fraction between fixed steps. */
  render(frameDt: number, alpha: number): void;
  onPlayerJoin(player: PlayerInfo): void;
  onPlayerLeave(player: PlayerInfo): void;
  /** The host changed (host migration). `ctx.net.isHost()` already reflects it. */
  onHostChanged(newHostId: string): void;
  /** Host only: compact snapshot of the authoritative state. Return null to skip. */
  serializeState(): Uint8Array | null;
  /** Clients: apply a snapshot received from the host. */
  applyState(state: Uint8Array): void;
  /** The game shows a menu of its own that gamepads work in (phones then show OK and Back). */
  inMenu?(): boolean;
  /** Free GPU memory, remove DOM, stop sounds. */
  dispose(): void;
}

export type NetPayload = Uint8Array | object | string | number | boolean | null;

/** The networking API a game sees. Message routing to the active game only. */
export interface GameNet {
  readonly selfId: string;
  isHost(): boolean;
  hostId(): string;
  players(): PlayerInfo[];
  self(): PlayerInfo;
  /** Send a game message. target: peer id(s), or undefined = everyone else. */
  send(type: string, data: NetPayload, target?: string | string[]): void;
  /** Convenience: send to the host (or handle locally if we are the host). */
  sendToHost(type: string, data: NetPayload): void;
  on(type: string, handler: (data: any, fromId: string) => void): void;
  /** Round-trip time to the host in ms (0 for the host itself). */
  ping(): number;
}

export interface LoadingApi {
  show(title: string): void;
  progress(fraction: number, detail?: string): void;
  hide(): void;
}

export interface GameContext {
  /** DOM layer above the canvas for the game's HUD. Cleared on dispose. */
  hud: HTMLElement;
  render: RenderCore;
  input: Input;
  audio: AudioManager;
  assets: AssetLoader;
  net: GameNet;
  settings: Settings;
  options: GameOptions;
  /** Random seed agreed by all peers for this session. */
  seed: number;
  loading: LoadingApi;
  toast(message: string, kind?: 'info' | 'warn' | 'error'): void;
  /** Host only: end the session and return everyone to the lobby. */
  returnToLobby(): void;
}

export const FIXED_DT = 1 / 60;
