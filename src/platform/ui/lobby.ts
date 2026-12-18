/** Lobby screen: room code/link, players, game + options, chat, ready/start. */
import { h, copyText } from './dom';
import { neonBackground } from './background';
import type { ChatMessage, LobbyState, RoomSession } from '../net/session';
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
  private headStatus = h('span', { class: 'muted' });

  constructor(root: HTMLElement, private session: RoomSession, private games: GameModule[], a: LobbyActions, private solo: boolean) {
    const link = inviteLink(session.code);
    const chatInput = h('input', { type: 'text', placeholder: 'Say something…', maxLength: 200 });
    const sendChat = () => { session.chat(chatInput.value); chatInput.value = ''; };
    chatInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChat(); });

    this.el = h('div', { class: 'screen lobby-screen' },
      neonBackground(),
      h('div', { class: 'lobby' },
        h('div', { class: 'panel lobby-head' },
          solo ? h('b', { style: 'font-size:22px' }, 'Solo practice') : h('div', {}, h('div', { class: 'muted', style: 'font-size:12px' }, 'ROOM CODE'), h('div', { class: 'room-code' }, session.code)),
          solo ? null : h('button', { class: 'blue', onclick: async () => a.toast((await copyText(link)) ? 'Invite link copied! Send it to your friends.' : link) }, '🔗 Copy invite link'),
          solo ? null : h('button', { onclick: async () => a.toast((await copyText(session.code)) ? 'Code copied' : session.code) }, 'Copy code'),
          h('div', { class: 'grow' }), this.headStatus,
          h('button', { onclick: () => a.settings() }, '⚙'),
          h('button', { class: 'ghost', onclick: () => a.leave() }, solo ? 'Back' : 'Leave'),
        ),
        h('div', { class: 'panel' }, h('h3', {}, 'Players'), this.playersEl),
        h('div', { class: 'panel' }, this.gameEl, this.actionsEl),
        h('div', { class: 'panel chat' }, h('h3', {}, 'Chat'), this.chatLog, h('div', { class: 'chat-form' }, chatInput, h('button', { onclick: sendChat }, 'Send'))),
      ),
    );
    root.appendChild(this.el);
    for (const m of session.chatLog) this.addChat(m);
    this.update(session.state);
  }

  addChat(m: ChatMessage) {
    const line = m.system
      ? h('div', { class: 'sys' }, m.text)
      : h('div', {}, h('b', { style: `color:${m.color}` }, `${m.name}: `), m.text);
    this.chatLog.appendChild(line);
    this.chatLog.scrollTop = this.chatLog.scrollHeight;
  }

  update(s: LobbyState) {
    const ses = this.session;
    const isHost = ses.isHost;
    const game = this.games.find((g) => g.id === s.gameId) ?? this.games[0];
    this.headStatus.textContent = isHost ? (this.solo ? '' : 'You are the host') : '';

    // Players
    this.playersEl.replaceChildren(...[...s.players].sort((a, b) => a.joinOrder - b.joinOrder).map((p) =>
      h('div', { class: 'player' },
        h('span', { class: 'dot', style: `background:${p.color}` }),
        h('span', { class: 'name' }, p.name, p.id === ses.selfId ? h('span', { class: 'muted' }, ' (you)') : null),
        p.isHost ? h('span', { class: 'badge host' }, 'HOST') : h('span', { class: `badge${p.ready ? ' ready' : ''}` }, p.ready ? 'READY' : 'NOT READY'),
        isHost && p.id !== ses.selfId ? h('button', { class: 'small ghost', title: 'Remove player', onclick: () => ses.kick(p.id) }, '✕') : null,
      )),
    h('div', { class: 'muted', style: 'font-size:12px;margin-top:6px' }, `${s.players.length}/${game.maxPlayers} players${this.solo ? '' : ' · empty slots can be filled with bots'}`));

    // Game + options
    const gameSelect = h('select', { disabled: !isHost, onchange: () => ses.configure(gameSelect.value, defaultsFor(this.games.find((g) => g.id === gameSelect.value)!)) },
      ...this.games.map((g) => h('option', { value: g.id, selected: g.id === game.id }, g.name)));
    const opts = { ...defaultsFor(game), ...s.options };
    const thumb = h('div', { class: 'game-thumb', style: `background:${game.thumbnail}` });
    if (game.art) thumb.innerHTML = game.art;
    this.gameEl.replaceChildren(
      thumb,
      h('div', { class: 'row' }, h('h2', { class: 'grow', style: 'margin:0' }, game.name), gameSelect),
      h('div', { class: 'muted' }, game.tagline),
      h('div', { class: 'options' }, ...game.options.map((o) => optionControl(o, opts, isHost, (v) => ses.configure(game.id, { ...opts, [o.key]: v })))),
      ...(isHost ? [] : [h('div', { class: 'note' }, 'The host chooses the game and options.')]),
    );

    // Actions
    const others = s.players.filter((p) => !p.isHost);
    const readyCount = others.filter((p) => p.ready).length;
    const me = ses.self;
    if (isHost) {
      const allReady = readyCount === others.length;
      this.actionsEl.replaceChildren(h('button', { class: 'primary big', onclick: () => ses.startGame() },
        allReady ? 'Start game' : `Start anyway (${readyCount}/${others.length} ready)`));
    } else {
      this.actionsEl.replaceChildren(h('button', { class: me?.ready ? 'big' : 'primary big', onclick: () => ses.setReady(!me?.ready) }, me?.ready ? 'Not ready' : "I'm ready!"));
    }
  }
}

export function defaultsFor(game: GameModule): GameOptions {
  const o: GameOptions = {};
  for (const d of game.options) o[d.key] = d.default;
  return o;
}

function optionControl(def: GameOptionDef, opts: GameOptions, editable: boolean, set: (v: string | number | boolean) => void) {
  const value = opts[def.key];
  let control: HTMLElement;
  if (def.type === 'select') {
    const sel = h('select', { disabled: !editable, onchange: () => set(sel.value) }, ...def.choices.map((c) => h('option', { value: c.value, selected: c.value === value }, c.label)));
    control = sel;
  } else if (def.type === 'number') {
    const sel = h('select', { disabled: !editable, onchange: () => set(Number(sel.value)) });
    for (let v = def.min; v <= def.max; v += def.step ?? 1) sel.appendChild(h('option', { value: v, selected: v === value }, String(v)));
    control = sel;
  } else {
    const sel = h('select', { disabled: !editable, onchange: () => set(sel.value === 'true') }, h('option', { value: 'true', selected: value === true }, 'On'), h('option', { value: 'false', selected: value === false }, 'Off'));
    control = sel;
  }
  return h('div', { class: 'opt' }, h('label', {}, def.label), control);
}

export function inviteLink(code: string): string {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', code);
  const net = new URLSearchParams(location.search).get('net');
  if (net) url.searchParams.set('net', net);
  return url.toString();
}
