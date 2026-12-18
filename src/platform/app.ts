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
import { FIXED_DT, type GameContext, type GameInstance, type GameModule, type GameNet, type PlayerInfo } from './types';
import { RoomSession, makeRoomCode, normalizeRoomCode } from './net/session';
import type { Transport } from './net/transport';
import { MemoryTransport } from './net/memoryTransport';
import { BroadcastTransport } from './net/broadcastTransport';
import { TrysteroTransport } from './net/trysteroTransport';
import { renderMenu } from './ui/menu';
import { LobbyScreen, defaultsFor } from './ui/lobby';
import { LoadingScreen, Toasts, pauseMenu } from './ui/overlays';
import { openSettings } from './ui/settings';
import { h } from './ui/dom';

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
  private pauseEl: HTMLElement | null = null;
  private warnedP2P = false;

  private acc = 0;
  private stateAcc = 0;
  private lastTime = performance.now();

  constructor(private root: HTMLElement, private games: GameModule[]) {
    this.lastGameId = games[0].id;
    this.core = new RenderCore(root, this.settings);
    saveSettings(this.settings); // persist auto-detected quality
    this.ui = h('div', { id: 'ui' });
    this.hud = h('div', { id: 'hud' });
    root.append(this.hud, this.ui);
    this.input = new Input(root);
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
    this.core.onPresetChange((p) =>
      this.toast(`Graphics quality set to ${p.name}${this.game ? ' (fully applies from the next race)' : ''}`, 'info'));
    addEventListener('beforeunload', () => void this.session?.leave());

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

  /** Entry point: join from an invite link or show the menu. */
  start() {
    document.getElementById('boot')?.remove();
    const code = normalizeRoomCode(new URLSearchParams(location.search).get('room') ?? '');
    if (code.length === 6) void this.enterRoom('join', code, this.lastGameId);
    else this.showMenu();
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
      solo: (id) => void this.enterRoom('solo', 'SOLO' + Math.floor(Math.random() * 1e6), id),
      join: (code) => void this.enterRoom('join', code, this.lastGameId),
      settings: () => this.openSettings(),
    }));
  }

  private openSettings() {
    openSettings(this.root, {
      settings: this.settings,
      gpu: this.core.gpu,
      detected: this.settings.autoDetected ?? 'medium',
      onChange: () => {
        this.core.applySettings();
        this.audio.applyVolumes();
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
    return new TrysteroTransport({ url: this.settings.turnUrl, username: this.settings.turnUsername, credential: this.settings.turnCredential });
  }

  // ------------------------------------------------------------------ rooms

  private async enterRoom(mode: 'create' | 'join' | 'solo', code: string, gameId: string) {
    this.lastGameId = gameId;
    this.solo = mode === 'solo';
    const session = new RoomSession(this.makeTransport(this.solo), this.profile, gameId);
    this.session = session;
    this.loading.show(mode === 'join' ? `Joining room ${code}` : mode === 'solo' ? 'Getting ready' : 'Creating room');
    this.loading.progress(0.3, mode === 'join' ? 'Looking for the host… (this can take up to 20 seconds)' : 'Connecting…');
    this.wireSession(session);
    try {
      const game = this.games.find((g) => g.id === gameId) ?? this.games[0];
      if (mode === 'join') await session.join(code);
      else await session.create(code, game.id, defaultsFor(game));
    } catch (e) {
      this.loading.hide();
      this.session = null;
      void session.leave();
      this.toast(e instanceof Error ? e.message : 'Could not join the room', 'error');
      this.showMenu();
      return;
    }
    this.loading.hide();
    if (!this.solo) history.replaceState(null, '', `?room=${code}${this.netParam() ? `&net=${this.netParam()}` : ''}`);
    if (session.state.phase === 'ingame') void this.startGame();
    else this.showLobby();
  }

  private wireSession(s: RoomSession) {
    s.onState.on(() => { if (s === this.session) this.lobby?.update(s.state); });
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
    s.onGameStart.on(() => { if (s === this.session) void this.startGame(); });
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
    s.onNetError.on((e) => {
      if (s !== this.session || this.warnedP2P) return;
      if (e.code === 'peer-connect-failed') {
        this.warnedP2P = true;
        this.toast(e.turnConfigured
          ? 'Could not connect to a player even through your TURN relay. Check the relay settings.'
          : "Couldn't connect directly to a player. Your network (or theirs) may block peer-to-peer. Try Settings → Network → Test, or add a TURN relay.", 'error');
      } else if (e.code === 'relay-failed') {
        this.toast('Matchmaking relays are unreachable right now. Check your internet connection.', 'warn');
      }
    });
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
  }

  private async leaveRoom() {
    this.stopGame();
    const s = this.session;
    this.session = null;
    this.warnedP2P = false;
    await s?.leave();
    this.showMenu();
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
    if (!s || this.gameStarting) return;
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
    try {
      const factory = await module.load();
      if (s !== this.session) return;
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
      console.error(e);
      this.toast(`The game failed to start: ${e instanceof Error ? e.message : e}`, 'error');
      this.stopGame();
      if (s.isHost) s.endGame();
      else this.showLobby();
    } finally {
      this.gameStarting = false;
      this.loading.hide();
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
    this.tick(now, true);
  };

  /** One loop iteration. `draw` is false for background ticks (tab hidden). */
  private tick(now: number, draw: boolean) {
    const dt = Math.min(0.25, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.input.update();
    const game = this.game;
    if (game && !this.gameStarting) {
      if (this.pauseEl && !this.pauseEl.isConnected) this.pauseEl = null;
      // Read Esc directly: input.consume() returns false while the menu disables input.
      if (this.input.enabled ? this.input.consume('pause') : this.consumePauseWhileDisabled()) this.togglePause();
      this.acc += dt;
      let steps = 0;
      while (this.acc >= FIXED_DT && steps < 8) {
        game.update(FIXED_DT);
        this.acc -= FIXED_DT;
        steps++;
      }
      if (steps === 8) this.acc = 0; // too slow: drop time instead of spiralling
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
      if (draw) game.render(dt, this.acc / FIXED_DT);
      if (s && draw) {
        const st = s.transport.stats();
        this.core.stats.set('net', `${s.transport.kind} · ${s.isHost ? 'host' : `ping ${Math.round(s.rtt)} ms`} · ↑${(st.sent / 1024).toFixed(0)} KB ↓${(st.received / 1024).toFixed(0)} KB`);
      }
    } else {
      // Keep consuming presses so they don't fire later in-game.
      this.input.consume('pause');
    }
    if (draw) this.core.render(dt);
  }
}
