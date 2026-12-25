/** Lobby screen: invite friends, see who is here, pick options, start. */
import { copyText, h } from './dom';
import { backdrop, gamePicture } from './background';
import { hasShareSheet, inviteQr, shareInvite, whatsappLink } from './invite';
import { icon } from './icons';
import { fullscreenButton } from './fullscreen';
import { getPart } from './looks';
import type { ChatMessage, LobbyState, RoomSession } from '../net/session';
import type { TransportStatus } from '../net/transport';
import type { GameModule, GameOptionDef, GameOptions } from '../types';

export interface LobbyActions {
  leave(): void;
  settings(): void;
  toast(msg: string): void;
}

export class LobbyScreen {
  readonly el: HTMLElement;
  private playersEl = h('div', { class: 'player-list' });
  private gameEl = h('div', { class: 'col' });
  private chatLog = h('div', { class: 'chat-log' });
  private actionsEl = h('div', { class: 'lobby-actions' });
  private statusEl = h('span', { class: 'net-chip' });
  private bg: ReturnType<typeof backdrop>;
  private pingTimer: ReturnType<typeof setInterval>;

  constructor(root: HTMLElement, private session: RoomSession, private games: GameModule[], a: LobbyActions, private solo: boolean) {
    const code = session.code;
    this.bg = backdrop(games, session.state.gameId);
    const chatInput = h('input', { type: 'text', placeholder: 'Message', 'aria-label': 'Chat message', maxLength: 200, autocomplete: 'off' });
    const sendChat = () => { session.chat(chatInput.value); chatInput.value = ''; };
    chatInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChat(); });

    const qr = h('div', { class: 'qr-slot' });
    if (!solo) void inviteQr(code).then((el) => qr.replaceChildren(el), () => {});
    const copy = async (text: string, done: string) => a.toast((await copyText(text)) ? done : text);

    this.el = h('div', { class: `screen lobby-screen${solo ? ' solo' : ''}` },
      this.bg.el,
      h('header', { class: 'topbar' },
        h('button', { class: 'ghost', onclick: () => a.leave() }, icon('back'), solo ? 'Back' : 'Leave'),
        h('div', { class: 'grow' }),
        solo ? null : this.statusEl,
        fullscreenButton(() => a.toast('Your browser would not go full screen. Try Fn + F11.')),
        h('button', { class: 'icon-btn', title: 'Settings', 'aria-label': 'Settings', onclick: () => a.settings() }, icon('gear')),
      ),
      h('div', { class: 'lobby' },
        solo ? null : h('section', { class: 'panel invite' },
          h('div', { class: 'invite-main' },
            h('h2', {}, 'Invite your friends'),
            h('p', { class: 'muted' }, 'They open the link and land right here.'),
            h('div', { class: 'invite-buttons' },
              h('button', { class: 'primary', onclick: () => void shareInvite(code, a.toast) }, icon(hasShareSheet() ? 'share' : 'link'), hasShareSheet() ? 'Share link' : 'Copy link'),
              h('a', { class: 'btn', href: whatsappLink(code), target: '_blank', rel: 'noopener' }, icon('chat'), 'WhatsApp'),
            ),
            h('button', { class: 'code-line', title: 'Copy the code', onclick: () => void copy(code, 'Code copied') },
              h('span', {}, 'or tell them the code'), h('b', { class: 'room-code' }, code)),
          ),
          qr,
        ),
        h('section', { class: 'panel players' }, h('h3', {}, solo ? 'You' : 'Players'), this.playersEl),
        h('section', { class: 'panel setup' }, this.gameEl, this.actionsEl),
        solo ? null : h('section', { class: 'panel chat' }, h('h3', {}, 'Chat'), this.chatLog, h('div', { class: 'chat-form' }, chatInput, h('button', { onclick: sendChat }, 'Send'))),
      ),
    );
    root.appendChild(this.el);
    for (const m of session.chatLog) this.addChat(m);
    this.setStatus(session.transport.status?.() ?? { state: 'online', relays: 1, peers: 0 });
    this.update(session.state);
    this.pingTimer = setInterval(() => {
      if (this.el.isConnected) void this.showPings();
      else clearInterval(this.pingTimer);
    }, 1500);
  }

  setStatus(s: TransportStatus) {
    this.statusEl.className = `net-chip ${s.state}`;
    this.statusEl.textContent = s.state === 'online' ? 'Online' : s.state === 'offline' ? 'No connection, retrying' : 'Connecting';
  }

  addChat(m: ChatMessage) {
    const line = m.system
      ? h('div', { class: 'sys' }, m.text)
      : h('div', {}, h('b', { style: `color:${m.color}` }, `${m.name}: `), m.text);
    this.chatLog.appendChild(line);
    this.chatLog.scrollTop = this.chatLog.scrollHeight;
  }

  /** Small connection label behind each player's name. */
  private async showPings() {
    const t = this.session.transport;
    for (const el of this.playersEl.querySelectorAll<HTMLElement>('[data-ping]')) {
      const ms = await t.ping(el.dataset.ping!);
      if (ms < 0) continue;
      el.textContent = `${Math.round(ms)} ms`;
      el.title = t.pathOf?.(el.dataset.ping!) === 'relay' ? 'Connected through a relay' : 'Connected directly';
      el.className = `ping ${ms < 90 ? 'good' : ms < 220 ? 'ok' : 'slow'}`;
    }
  }

  update(s: LobbyState) {
    const ses = this.session;
    const isHost = ses.isHost;
    const game = this.games.find((g) => g.id === s.gameId) ?? this.games[0];
    this.bg.show(game.id);

    // Players
    const free = Math.max(0, game.maxPlayers - s.players.length);
    this.playersEl.replaceChildren(
      ...[...s.players].sort((a, b) => a.joinOrder - b.joinOrder).map((p) =>
        h('div', { class: 'player' },
          h('span', { class: 'dot', style: `--c:${p.color}` }),
          h('span', { class: 'name' }, p.name, p.id === ses.selfId ? h('span', { class: 'muted' }, ' (you)') : null),
          game.looks && (p.look ?? -1) >= 0 ? h('span', { class: 'look-name' }, game.looks.groups[0].choices[getPart(p.look!, game.looks.groups, 0)].name) : null,
          p.id !== ses.selfId ? h('span', { class: 'ping', 'data-ping': p.id }) : null,
          p.isHost && !this.solo ? h('span', { class: 'badge' }, 'Host') : null,
          isHost && p.id !== ses.selfId ? h('button', { class: 'small ghost', title: `Remove ${p.name}`, 'aria-label': `Remove ${p.name}`, onclick: () => ses.kick(p.id) }, '✕') : null,
        )),
      free && !this.solo ? h('div', { class: 'player empty' }, `${free} open ${free === 1 ? 'seat' : 'seats'}`) : '',
    );
    void this.showPings();

    // Game + options
    const opts = { ...defaultsFor(game), ...s.options };
    this.gameEl.replaceChildren(
      h('div', { class: 'game-tabs', role: 'radiogroup', 'aria-label': 'Game' }, ...this.games.map((g) =>
        h('button', {
          class: `game-card small${g === game ? ' on' : ''}`, role: 'radio', 'aria-checked': String(g === game), disabled: !isHost && g !== game,
          onclick: () => { if (isHost && g !== game) ses.configure(g.id, defaultsFor(g)); },
        }, gamePicture(g, true), h('span', { class: 'game-card-text' }, h('b', {}, g.name))))),
      h('div', { class: 'options' }, ...game.options.map((o) => optionControl(o, opts, isHost, (v) => ses.configure(game.id, { ...opts, [o.key]: v })))),
    );

    // Start
    const host = s.players.find((p) => p.isHost);
    this.actionsEl.replaceChildren(isHost
      ? h('button', { class: 'primary big', onclick: () => ses.startGame() }, icon('play'), s.players.length > 1 || this.solo ? 'Start' : 'Start now, friends can join later')
      : h('div', { class: 'waiting' }, `Waiting for ${host?.name ?? 'the host'} to start`));
  }
}

export function defaultsFor(game: GameModule): GameOptions {
  const o: GameOptions = {};
  for (const d of game.options) o[d.key] = d.default;
  return o;
}

function optionControl(def: GameOptionDef, opts: GameOptions, editable: boolean, set: (v: string | number | boolean) => void) {
  const value = opts[def.key];
  let choices: [string, string][];
  let parse: (v: string) => string | number | boolean = (v) => v;
  if (def.type === 'select') {
    choices = def.choices.map((c) => [String(c.value), c.label]);
    const numeric = def.choices.every((c) => typeof c.value === 'number');
    if (numeric) parse = Number;
  } else if (def.type === 'number') {
    choices = [];
    for (let v = def.min; v <= def.max; v += def.step ?? 1) choices.push([String(v), String(v)]);
    parse = Number;
  } else {
    choices = [['true', 'On'], ['false', 'Off']];
    parse = (v) => v === 'true';
  }
  const sel = h('select', { disabled: !editable, onchange: () => set(parse(sel.value)) },
    ...choices.map(([v, label]) => h('option', { value: v, selected: v === String(value) }, label)));
  return h('label', { class: 'field' }, h('span', {}, def.label), sel);
}
