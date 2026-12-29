/**
 * App: the platform's state machine and main loop.
 *
 *   menu ──create/join/solo──▶ lobby ──host starts──▶ in game ──host ends──▶ lobby
 *
 * It owns the shared services (renderer, input, audio, assets, network
 * session) and hands them to the active game through a `GameContext`.
 */
import { RenderCore } from './render/renderCore';
import { Input } from './input/input';
import { AudioManager } from './audio/audio';
import { AssetLoader } from './assets/loader';
import { loadProfile, loadSettings, saveSettings, type Profile, type Settings } from './storage';
import { FIXED_DT, type GameContext, type GameFactory, type GameInstance, type GameModule, type GameNet, type GameOptions, type LookPreview, type PlayerInfo } from './types';
import { RoomSession, makeRoomCode, normalizeRoomCode, type JoinStep } from './net/session';
import type { Transport } from './net/transport';
import { MemoryTransport } from './net/memoryTransport';
import { BroadcastTransport } from './net/broadcastTransport';
import { OnlineTransport } from './net/onlineTransport';
import { LanTransport, lanInfo } from './net/lanTransport';
import { renderMenu } from './ui/menu';
import { renderGarage } from './ui/garage';
import { LobbyScreen, defaultsFor } from './ui/lobby';
import { LoadingScreen, Toasts, pauseMenu } from './ui/overlays';
import { openSettings } from './ui/settings';
import { shareInvite } from './ui/invite';
import { openPads } from './ui/padhost';
import { PadHost } from './pads/host';
import { addRemote } from './pads/virtual';
import { MENU_LAYOUT, PLAIN_LAYOUT, cleanScreenCode } from './pads/wire';
import { h } from './ui/dom';
import { toggleFullscreen } from './ui/fullscreen';
import { NeedsReload, askSite, isLoadError, loadPatiently, noteReload, reloadFresh, takeResume, tidyAddress, type Resume } from './update';

const JOIN_TEXT: Record<JoinStep, [number, string]> = {
  connecting: [0.25, 'Connecting…'],
  offline: [0.25, 'Your internet seems slow or offline. Still trying…'],
  searching: [0.55, 'Looking for your friends…'],
  found: [0.85, 'Found them! Joining…'],
};

/** The room this tab opened, so a refresh brings it back as it was. */
interface MyRoom {
  code: string;
  gameId: string;
  options: GameOptions;
}
const ROOM_KEY = 'pt.room.v1';
function rememberRoom(r: MyRoom) {
  try { sessionStorage.setItem(ROOM_KEY, JSON.stringify(r)); } catch { /* storage blocked */ }
}
function forgetRoom() {
  try { sessionStorage.removeItem(ROOM_KEY); } catch { /* storage blocked */ }
}
function recallRoom(code: string): MyRoom | null {
  try {
    const r = JSON.parse(sessionStorage.getItem(ROOM_KEY) ?? 'null') as MyRoom | null;
    return r?.code === code ? r : null;
  } catch {
    return null;
  }
}

/** Phones stay paired when the page is refreshed. */
const PADS_KEY = 'pt.pads.v1';

const soloCode = () => 'SOLO' + Math.floor(Math.random() * 1e6);

export class App {
  readonly settings: Settings = loadSettings();
  readonly profile: Profile = loadProfile();
  readonly core: RenderCore;
  readonly input: Input;
  readonly audio: AudioManager;
  readonly assets: AssetLoader;
  private ui: HTMLElement;
  private hud: HTMLElement;
  private loading: LoadingScreen;
  private toasts: Toasts;

  private screen: HTMLElement | null = null;
  private lobby: LobbyScreen | null = null;
  private session: RoomSession | null = null;
  private solo = false;
  private lastGameId: string;

  private game: GameInstance | null = null;
  private gameModule: GameModule | null = null;
  private gameHandlers = new Map<string, ((data: any, from: string) => void)[]>();
  private gameStarting = false;
  /** The host started a new round while we were still loading the last one. */
  private startAgain = false;
  private entering = false;
  private pauseEl: HTMLElement | null = null;
  private preview: LookPreview | null = null;
  /** The game whose files we last fetched ahead of time. */
  private fetched = '';
  private lastSiteCheck = 0;

  private acc = 0;
  private stateAcc = 0;
  private lastTime = performance.now();

  constructor(private root: HTMLElement, private games: GameModule[]) {
    this.lastGameId = games[0].id;
    this.core = new RenderCore(root, this.settings);
    this.syncMotion();
    saveSettings(this.settings); // persist auto-detected quality
    this.ui = h('div', { id: 'ui' });
    this.hud = h('div', { id: 'hud' });
    root.append(this.hud, this.ui);
    this.input = new Input(root);
    this.input.setBinds(this.settings.binds);
    this.input.setTouchMode(this.settings.touchControls);
    this.audio = new AudioManager(this.settings);
    this.assets = new AssetLoader(this.core);
    this.loading = new LoadingScreen(root);
    this.toasts = new Toasts(root);

    const unlock = () => this.audio.unlock();
    addEventListener('pointerdown', unlock);
    addEventListener('keydown', unlock);
    const toggleStats = () => {
      this.settings.showFps = !this.settings.showFps;
      saveSettings(this.settings);
      this.core.applySettings();
    };
    this.input.onGlobalKey('F3', toggleStats);
    this.input.onGlobalKey('Backquote', toggleStats);
    // Alt+Enter: full screen, from anywhere.
    addEventListener('keydown', (e) => {
      if (e.altKey && e.key === 'Enter' && !e.repeat) {
        e.preventDefault();
        void toggleFullscreen().then((ok) => { if (!ok) this.toast('Your browser would not go full screen. Try Fn + F11.', 'warn'); });
      }
    });
    this.core.onPresetChange((p) =>
      this.toast(`Graphics quality set to ${p.name}${this.game ? ' (fully applies from the next race)' : ''}`, 'info'));
    addEventListener('beforeunload', () => void this.session?.leave());
    // Back in a tab that was left open: the site may have been updated since.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void this.refreshIfOld(); });

    requestAnimationFrame(this.frame);
    this.startBackgroundTicker();
  }

  /**
   * Browsers stop requestAnimationFrame in hidden tabs. If the host alt-tabs,
   * the game would freeze for everyone, so a tiny Web Worker (whose timers are
   * not paused) keeps the simulation and networking running at ~30 Hz without
   * rendering whenever animation frames stop arriving.
   */
  private startBackgroundTicker() {
    try {
      const src = 'setInterval(() => postMessage(0), 33);';
      const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      const worker = new Worker(url);
      worker.onmessage = () => {
        const now = performance.now();
        if (now - this.lastRaf > 150) this.tick(now, false);
      };
    } catch {
      // Workers unavailable: the game simply pauses while the tab is hidden.
    }
  }

  /** Style sheets read this class instead of the system preference, so the Screen effects setting can override it. */
  private syncMotion() {
    document.documentElement.classList.toggle('motion-reduced', this.core.reducedMotion);
  }

  /** Entry point: join from an invite link or show the menu. */
  start() {
    document.getElementById('boot')?.remove();
    tidyAddress();
    const code = normalizeRoomCode(new URLSearchParams(location.search).get('room') ?? '');
    const preview = import.meta.env.DEV && new URLSearchParams(location.search).get('crownbreakers');
    if (preview) this.lastGameId = 'duel';
    const back = takeResume();
    // On a television: straight to the code for the phones (the Wi-Fi server sends /tv here).
    const tv = new URLSearchParams(location.search).has('tv');
    let paired = '';
    try { paired = cleanScreenCode(sessionStorage.getItem(PADS_KEY) ?? ''); } catch { /* storage blocked */ }
    if (paired.length === 6) this.startPads(paired);
    if (back?.updated) this.toast('PlayTogether was updated, so the page refreshed itself.');
    if (code.length === 6) void this.enterRoom('join', code, this.lastGameId, back);
    else if (preview === 'fight') void this.enterRoom('solo', soloCode(), 'duel', null, { alone: 'cpu' });
    else if (preview === 'practice') void this.enterRoom('solo', soloCode(), 'duel', null, { alone: 'practice' });
    else if (preview === 'models') this.showGarage('duel');
    else if (preview === 'menu') this.showMenu();
    else if (back?.room?.solo) void this.enterRoom('solo', soloCode(), back.room.gameId, back);
    else this.showMenu();
    if (lanInfo()?.tv) { this.remote = addRemote(); Object.assign(window, { __remote: this.remote.key }); }
    if (tv) this.openPads();
  }

  toast(msg: string, kind: 'info' | 'warn' | 'error' = 'info') {
    this.toasts.show(msg, kind, kind === 'error' ? 7000 : 3500);
  }

  // ------------------------------------------------------------------ screens

  private setScreen(el: HTMLElement | null) {
    this.screen?.remove();
    this.screen = el;
  }

  showMenu() {
    this.lobby = null;
    this.audio.playMusic('menu');
    history.replaceState(null, '', location.pathname + (this.netParam() ? `?net=${this.netParam()}` : ''));
    this.setScreen(renderMenu(this.ui, this.profile, this.games, this.lastGameId, {
      create: (id) => void this.enterRoom('create', makeRoomCode(), id),
      solo: (id) => void this.enterRoom('solo', soloCode(), id),
      training: (id) => void this.enterRoom('solo', soloCode(), id, null, this.games.find((g) => g.id === id)?.training?.options),
      soloEntry: (id, i) => void this.enterRoom('solo', soloCode(), id, null, this.games.find((g) => g.id === id)?.soloEntries?.[i]?.options),
      join: (code) => void this.enterRoom('join', code, this.lastGameId),
      select: (id) => { this.lastGameId = id; },
      settings: () => this.openSettings(),
      pads: () => this.openPads(),
      fullscreenRefused: () => this.toast('Your browser would not go full screen. Try Fn + F11.', 'warn'),
      garage: (id) => this.showGarage(id),
    }));
  }

  /** The garage: the game draws your look on the canvas, the screen sits over it. */
  private showGarage(gameId: string) {
    const game = this.games.find((g) => g.id === gameId);
    if (!game?.looks) return;
    this.lastGameId = game.id;
    let want: { look: number; color: string } | null = null;
    let closed = false;
    const done = () => {
      closed = true;
      this.preview?.dispose();
      this.preview = null;
      this.core.setView(null, null);
      this.showMenu();
    };
    const screen = renderGarage(this.ui, this.profile, game, {
      change: (look, color) => { want = { look, color }; this.preview?.set(look, color); },
      done,
    });
    this.setScreen(screen);
    void game.preview?.().then((make) => make({ render: this.core, assets: this.assets, stage: screen.querySelector<HTMLElement>('.garage-stage')! })).then((p) => {
      if (closed) return p.dispose();
      this.preview = p;
      if (want) p.set(want.look, want.color);
      screen.classList.add('ready');
    }).catch((e) => {
      console.error(e);
      if (!closed) this.toast('The 3D preview could not load; your choices are still saved.', 'warn');
    });
  }

  // ------------------------------------------------------------------ phones as controllers

  private pads: { host: PadHost; ready: Promise<unknown> } | null = null;
  private padsLook = 0;
  private remote: ReturnType<typeof addRemote> | null = null;

  private startPads(code?: string) {
    if (this.pads) return this.pads;
    const host = new PadHost(this.makeTransport(false), code);
    host.onJoin = (name, n) => { this.toast(`${name} is controller ${n}`); this.audio.sfx('join', 0.6); };
    host.onLeave = (name) => this.toast(`Lost the phone of ${name}. It comes back by itself.`, 'warn');
    const ready = host.open();
    this.pads = { host, ready };
    ready.then(() => { try { sessionStorage.setItem(PADS_KEY, host.code); } catch { /* storage blocked */ } }, () => { if (this.pads?.host === host) this.pads = null; void host.close(); });
    addEventListener('pagehide', () => void host.close(), { once: true });
    return this.pads;
  }

  private openPads() { const p = this.startPads(); openPads(this.root, p.host, p.ready); }

  /** Which buttons the phones show: those of the game being played, or OK and Back. */
  private updatePads(now: number) {
    if (!this.pads || now - this.padsLook < 120) return;
    this.padsLook = now;
    const playing = this.game && !this.pauseEl && !this.input.inMenu && !this.game.inMenu?.();
    this.remote?.show(!playing || !this.pads.host.list().length);
    const game = this.gameModule && this.game ? this.gameModule : this.games.find((g) => g.id === this.lastGameId);
    this.pads.host.show({ ...(playing ? this.gameModule?.phonePad?.(this.settings) ?? PLAIN_LAYOUT : MENU_LAYOUT), title: game?.name, accent: game?.accent });
  }

  private openSettings() {
    openSettings(this.root, {
      settings: this.settings,
      input: this.input,
      gpu: this.core.gpu,
      detected: this.settings.autoDetected ?? 'medium',
      onChange: () => {
        this.core.applySettings();
        this.syncMotion();
        this.audio.applyVolumes();
        this.input.setBinds(this.settings.binds);
        this.input.setTouchMode(this.settings.touchControls);
      },
    });
  }

  private netParam() {
    return new URLSearchParams(location.search).get('net');
  }

  private makeTransport(solo: boolean): Transport {
    if (solo) return new MemoryTransport();
    if (this.netParam() === 'local') return new BroadcastTransport();
    // Served by `npm run lan`: everybody is on the same Wi-Fi, so the computer that serves the page carries the messages too.
    if (lanInfo()) return new LanTransport();
    return new OnlineTransport({ turn: { url: this.settings.turnUrl, username: this.settings.turnUsername, credential: this.settings.turnCredential } });
  }

  // ------------------------------------------------------------------ rooms

  private async enterRoom(mode: 'create' | 'join' | 'solo', code: string, gameId: string, back: Resume | null = null, entry: GameOptions | null = null) {
    this.solo = mode === 'solo';
    // Coming back to a room we opened ourselves (page refresh): same settings,
    // and no need to wait long for another host.
    const mine = back?.room ?? (mode === 'join' ? recallRoom(code) : null);
    const game = this.games.find((g) => g.id === (mine?.gameId ?? gameId)) ?? this.games[0];
    this.lastGameId = game.id;
    const session = new RoomSession(this.makeTransport(this.solo), this.profile, game.id);
    this.session = session;
    this.entering = true;
    // Everyone in a room must play the same version. Asked while we connect, so it costs no time.
    const site = back || this.solo ? null : askSite();
    if (mode !== 'create') {
      this.loading.show(mode === 'solo' ? 'Getting ready' : 'Joining your friends', mode === 'solo' ? undefined : () => void this.leaveRoom());
      this.loading.progress(0.15);
    }
    this.wireSession(session);
    try {
      if (mode === 'join') {
        const how = await session.join(code, {
          aloneMs: mine ? 3500 : 9000,
          options: mine?.options ?? defaultsFor(game),
          onStep: (step) => {
            const [f, text] = JOIN_TEXT[step];
            this.loading.progress(f, text);
          },
        });
        if (how === 'opened' && !mine) {
          session.systemChat('You are the first one here. Friends who open the link join you automatically.');
          this.toast('Nobody is here yet. Your friends will join you automatically.');
        }
      } else {
        await session.create(code, game.id, mine?.options ?? { ...defaultsFor(game), ...entry });
      }
    } catch (e) {
      if (session !== this.session) return; // cancelled
      this.entering = false;
      this.loading.hide();
      this.session = null;
      void session.leave();
      this.toast(e instanceof Error ? e.message : 'Could not join the room', 'error');
      this.showMenu();
      return;
    }
    if (session !== this.session) return;
    if (!this.solo) history.replaceState(null, '', `?room=${code}${this.netParam() ? `&net=${this.netParam()}` : ''}`);
    if (site && session.state.phase === 'ingame') {
      const answer = await Promise.race([site, new Promise<null>((r) => setTimeout(r, 1500, null))]);
      if (session !== this.session || (answer === 'updated' && (await this.reload(true, false)))) return;
    }
    this.entering = false;
    if (session.state.phase === 'ingame') {
      if (back?.start) session.startWithMe();
      void this.startGame();
    } else if (entry) {
      // Straight into the lesson (or whatever the home page's button was for): the lobby is where they come back to afterwards.
      session.startWithMe();
    } else {
      this.loading.hide();
      this.showLobby();
      // The page had to reload after they pressed Start: carry on from there.
      if (back?.start) void this.startWhenAllBack(session, back.room?.players ?? 1);
      else void site?.then((x) => { if (x === 'updated' && session === this.session) void this.refreshIfOld(true); });
    }
  }

  private wireSession(s: RoomSession) {
    s.onState.on(() => {
      if (s !== this.session) return;
      this.lobby?.update(s.state);
      if (this.lobby) this.fetchAhead(s.state.gameId);
      if (s.isHost && !this.solo) rememberRoom({ code: s.code, gameId: s.state.gameId, options: s.state.options });
    });
    s.transport.onStatus?.((st) => {
      if (s !== this.session) return;
      this.lobby?.setStatus(st);
      if (st.state === 'offline' && this.lobby) this.toast('No connection. Still trying…', 'warn');
    });
    s.onChat.on((m) => { if (s === this.session) this.lobby?.addChat(m); });
    s.onPlayerJoin.on((p) => {
      if (s !== this.session) return;
      this.audio.sfx('join', 0.6);
      if (this.game) this.game.onPlayerJoin(p);
    });
    s.onPlayerLeave.on((p) => {
      if (s !== this.session) return;
      this.audio.sfx('leave', 0.6);
      if (this.game) this.game.onPlayerLeave(p);
      if (this.game) this.toast(`${p.name} left`, 'warn');
    });
    s.onHostChanged.on((id) => {
      if (s !== this.session) return;
      const p = s.player(id);
      this.toast(id === s.selfId ? 'The host left — you are the new host' : `The host left — ${p?.name ?? 'someone'} is now hosting`, 'warn');
      this.game?.onHostChanged(id);
    });
    s.onGameStart.on(() => { if (s === this.session && !this.entering) void this.startGame(); });
    s.onGameEnd.on(() => {
      if (s !== this.session) return;
      this.stopGame();
      this.showLobby();
    });
    s.onKicked.on(() => {
      if (s !== this.session) return;
      this.toast('You were removed from the room (or it is full).', 'error');
      void this.leaveRoom();
    });
    s.onNetError.on((e) => { if (s === this.session) this.toast(e.message, 'warn'); });
    s.onGameMessage.on((type, data, from) => {
      if (s !== this.session) return;
      if (type === '__state') {
        if (this.game && from === s.state.hostId) this.game.applyState(data);
        return;
      }
      for (const fn of this.gameHandlers.get(type) ?? []) fn(data, from);
    });
  }

  private showLobby() {
    const s = this.session;
    if (!s) return this.showMenu();
    this.audio.playMusic('menu');
    const lobby = new LobbyScreen(this.ui, s, this.games, {
      leave: () => void this.leaveRoom(),
      settings: () => this.openSettings(),
      toast: (m) => this.toast(m),
    }, this.solo);
    this.lobby = lobby;
    this.setScreen(lobby.el);
    this.fetchAhead(s.state.gameId);
  }

  private async leaveRoom() {
    this.stopGame();
    const s = this.session;
    this.session = null;
    this.entering = false;
    this.loading.hide();
    forgetRoom();
    this.showMenu();
    await s?.leave();
  }

  // ------------------------------------------------------------------ files

  /** In the lobby: get the picked game's files already, so Start is quick and can't fail. */
  private fetchAhead(gameId: string) {
    if (gameId === this.fetched) return;
    this.fetched = gameId;
    setTimeout(() => {
      if (gameId !== this.fetched) return; // still choosing
      this.games.find((g) => g.id === gameId)?.load().catch(() => {
        if (gameId === this.fetched) this.fetched = '';
        void this.refreshIfOld(true);
      });
    }, 500);
  }

  /** Outside a game: if the site has a newer version than this page, move to it. */
  private async refreshIfOld(now = false) {
    const free = () => !this.game && !this.gameStarting && !this.entering && !this.preview;
    if (!free() || (!now && performance.now() - this.lastSiteCheck < 30_000)) return;
    this.lastSiteCheck = performance.now();
    if ((await askSite()) === 'updated' && free()) await this.reload(true, false);
  }

  /**
   * Reloads the page and comes back to the same place. An online room lives on
   * with the friends in it, and we rejoin it. False if that was just tried.
   */
  private async reload(updated: boolean, start: boolean): Promise<boolean> {
    const s = this.session;
    const room = s && { solo: this.solo, gameId: s.state.gameId, options: s.state.options, players: s.state.players.length };
    if (!noteReload({ updated, start, room })) return false;
    this.loading.show(updated ? 'Getting the newest version' : 'One moment');
    this.loading.progress(0.5, 'The page refreshes itself and brings you right back.');
    this.session = null;
    // Say goodbye first, so that friends don't wait for us.
    if (s) await Promise.race([s.leave().catch(() => {}), new Promise((r) => setTimeout(r, 800))]);
    reloadFresh();
    return true;
  }

  /** We reloaded after somebody pressed Start: start when everyone who was here is back. */
  private async startWhenAllBack(s: RoomSession, players: number) {
    for (let i = 0; i < 40; i++) {
      if (s !== this.session || s.state.phase !== 'lobby') return;
      if (s.state.players.length >= players) {
        s.startWithMe();
        return;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  // ------------------------------------------------------------------ games

  private makeNet(s: RoomSession): GameNet {
    return {
      get selfId() { return s.selfId; },
      isHost: () => s.isHost,
      hostId: () => s.state.hostId,
      players: () => s.state.players,
      self: () => s.self ?? ({ id: s.selfId, token: this.profile.token, name: this.profile.name, color: this.profile.color, ready: false, joinOrder: 0, isHost: s.isHost } as PlayerInfo),
      send: (type, data, target) => s.sendGame(type, data, target),
      sendToHost: (type, data) => {
        if (s.isHost) for (const fn of this.gameHandlers.get(type) ?? []) fn(data, s.selfId);
        else s.sendGame(type, data, s.state.hostId);
      },
      on: (type, handler) => {
        const list = this.gameHandlers.get(type) ?? [];
        list.push(handler);
        this.gameHandlers.set(type, list);
      },
      ping: () => s.rtt,
    };
  }

  private async startGame() {
    const s = this.session;
    if (!s) return;
    if (this.gameStarting) {
      this.startAgain = true;
      return;
    }
    this.startAgain = false;
    this.stopGame();
    this.gameStarting = true;
    const module = this.games.find((g) => g.id === s.state.gameId);
    if (!module) {
      this.toast(`Unknown game "${s.state.gameId}". Try refreshing the page.`, 'error');
      this.gameStarting = false;
      return;
    }
    this.lobby = null;
    this.setScreen(null);
    this.loading.show(module.name);
    const loadShow = this.loading.shows;
    const round = s.state.sessionId;
    try {
      const factory: GameFactory = await loadPatiently(() => module.load(), {
        cancelled: () => s !== this.session,
        onOffline: () => this.loading.progress(0.05, 'Your internet dropped for a moment. Still trying…'),
        onRetry: () => this.loading.progress(0.05, 'Trying again…'),
      });
      // They left, or the host ended this round or started another one meanwhile.
      if (s !== this.session || s.state.phase !== 'ingame' || s.state.sessionId !== round) return;
      this.hud.replaceChildren();
      const ctx: GameContext = {
        hud: this.hud,
        render: this.core,
        input: this.input,
        audio: this.audio,
        assets: this.assets,
        net: this.makeNet(s),
        settings: this.settings,
        options: { ...defaultsFor(module), ...s.state.options },
        seed: s.state.seed,
        loading: this.loading,
        toast: (m, k) => this.toast(m, k),
        returnToLobby: () => s.endGame(),
      };
      const game = factory(ctx);
      this.game = game;
      this.gameModule = module;
      await game.init();
      this.acc = 0;
      this.lastTime = performance.now();
    } catch (e) {
      if (s !== this.session) return; // they left while it was loading
      console.error(e);
      this.stopGame();
      const files = e instanceof NeedsReload || isLoadError(e);
      if (files && (await this.reload(e instanceof NeedsReload ? e.updated : (await askSite()) === 'updated', true))) return;
      this.toast(files
        ? 'The game could not be downloaded. Please check your internet and press Start again.'
        : `The game failed to start: ${e instanceof Error ? e.message : e}`, 'error');
      this.loading.hide();
      if (s.isHost) s.endGame();
      else this.showLobby();
    } finally {
      this.gameStarting = false;
      if (this.loading.shows === loadShow) this.loading.hide();
      if (this.startAgain && this.session?.state.phase === 'ingame') void this.startGame();
    }
  }

  private stopGame() {
    this.pauseEl?.remove();
    this.pauseEl = null;
    this.input.enabled = true;
    if (this.game) {
      try {
        this.game.dispose();
      } catch (e) {
        console.error(e);
      }
    }
    this.game = null;
    this.gameModule = null;
    this.gameHandlers.clear();
    this.input.setTouchLayout(null);
    this.hud.replaceChildren();
    this.core.setView(null, null);
    this.core.speedEffect = 0;
  }

  private togglePause() {
    if (this.pauseEl) {
      this.pauseEl.remove();
      this.pauseEl = null;
      this.input.enabled = true;
      return;
    }
    const s = this.session;
    this.input.enabled = false;
    this.pauseEl = pauseMenu(this.ui, {
      resume: () => { this.pauseEl = null; this.input.enabled = true; },
      settings: () => this.openSettings(),
      fullscreenRefused: () => this.toast('Your browser would not go full screen. Try Fn + F11.', 'warn'),
      invite: s ? () => void shareInvite(s.code, (m) => this.toast(m)) : undefined,
      leave: () => { this.pauseEl = null; void this.leaveRoom(); },
      endGame: () => { this.pauseEl = null; s?.endGame(); },
    }, !!s?.isHost, this.solo ? '' : s?.code ?? '');
  }

  private consumePauseWhileDisabled() {
    this.input.enabled = true;
    const pressed = this.input.consume('pause');
    this.input.enabled = false;
    return pressed;
  }

  // ------------------------------------------------------------------ loop

  private lastRaf = 0;

  private frame = (now: number) => {
    requestAnimationFrame(this.frame);
    this.lastRaf = performance.now();
    // Fewer frames than the screen shows (a setting, or a computer that cannot keep up): whole screen
    // frames are left out, evenly. Buttons are still read every time.
    const every = 1000 / this.core.rate;
    if (every > 17 && this.game && now - this.lastTime < every - 5) { this.input.update(); return; }
    this.tick(now, true);
  };

  /**
   * Stepping for a game that draws the newest step as it is (`GameModule.steadySteps`).
   * A 60 Hz screen never calls us exactly FIXED_DT apart, so whole steps of saved-up time give
   * one frame no step and the next two, every few seconds: a stutter such a game cannot hide.
   * When a frame is close to a whole number of steps long (60 Hz, 30 Hz), take exactly that many
   * and let the leftover drift by up to half a step early or a whole step late before correcting.
   * At any other rate (75, 90, 120, 144 Hz) the plain rule is already as even as it can be.
   */
  private steadySteps(game: GameInstance, dt: number) {
    const ratio = dt / FIXED_DT, whole = Math.round(ratio);
    let steps: number;
    if (whole >= 1 && Math.abs(ratio - whole) < 0.12) {
      steps = whole;
      const left = this.acc - steps * FIXED_DT;
      if (left >= FIXED_DT) steps += Math.floor(left / FIXED_DT);
      else if (left < -0.5 * FIXED_DT) steps--;
    } else steps = Math.max(0, Math.floor(this.acc / FIXED_DT));
    const slow = steps > 8;
    if (slow) steps = 8;
    for (let i = 0; i < steps; i++) game.update(FIXED_DT);
    this.acc = slow ? 0 : this.acc - steps * FIXED_DT; // too slow: drop time instead of spiralling
  }

  /** One loop iteration. `draw` is false for background ticks (tab hidden). */
  private tick(now: number, draw: boolean) {
    const began = performance.now();
    const dt = Math.min(0.25, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.updatePads(now);
    this.input.update();
    const game = this.game;
    if (game && !this.gameStarting) {
      if (this.pauseEl && !this.pauseEl.isConnected) this.pauseEl = null;
      // Read Esc directly: input.consume() returns false while the menu disables input.
      if (this.input.enabled ? this.input.consume('pause') : this.consumePauseWhileDisabled()) this.togglePause();
      this.acc += dt;
      if (this.gameModule?.steadySteps) this.steadySteps(game, dt);
      else {
        let steps = 0;
        while (this.acc >= FIXED_DT && steps < 8) {
          game.update(FIXED_DT);
          this.acc -= FIXED_DT;
          steps++;
        }
        if (steps === 8) this.acc = 0; // too slow: drop time instead of spiralling
      }
      // Host: broadcast snapshots at the game's state rate.
      const s = this.session;
      const rate = this.gameModule?.stateRate ?? 0;
      if (s?.isHost && rate > 0 && s.transport.peers().length > 0) {
        this.stateAcc += dt;
        if (this.stateAcc >= 1 / rate) {
          this.stateAcc %= 1 / rate;
          const bytes = game.serializeState();
          if (bytes) s.sendGame('__state', bytes);
        }
      }
      if (draw) game.render(dt, Math.max(0, Math.min(1, this.acc / FIXED_DT)));
      if (s && draw) {
        const st = s.transport.stats();
        this.core.stats.set('net', `${s.isHost ? 'host' : `${s.transport.pathOf?.(s.state.hostId) ?? s.transport.kind} · ping ${Math.round(s.rtt)} ms`} · ↑${(st.sent / 1024).toFixed(0)} KB ↓${(st.received / 1024).toFixed(0)} KB`);
      }
    } else {
      // Keep consuming presses so they don't fire later in-game.
      this.input.consume('pause');
      if (draw) this.preview?.update(dt);
    }
    if (draw) this.core.render(dt);
    // Next frame's resolution check knows how long this one kept us busy.
    if (draw) this.core.frameWork = performance.now() - began;
  }
}
