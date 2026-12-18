/** Main menu: profile (name + colour), game picker, create/join/solo. */
import { h } from './dom';
import { PLAYER_COLORS, saveProfile, type Profile } from '../storage';
import type { GameModule } from '../types';
import { normalizeRoomCode } from '../net/session';

export interface MenuActions {
  create(gameId: string): void;
  solo(gameId: string): void;
  join(code: string): void;
  settings(): void;
}

export function renderMenu(root: HTMLElement, profile: Profile, games: GameModule[], selected: string, a: MenuActions): HTMLElement {
  let gameId = games.some((g) => g.id === selected) ? selected : games[0].id;

  const nameInput = h('input', {
    type: 'text', value: profile.name, maxLength: 16, placeholder: 'Your name', style: 'width: 180px',
    oninput: () => { profile.name = nameInput.value.trim().slice(0, 16) || 'Player'; saveProfile(profile); },
  });
  const swatches = h('div', { class: 'swatches' });
  const drawSwatches = () => swatches.replaceChildren(...PLAYER_COLORS.map((c) =>
    h('button', { class: `swatch${c === profile.color ? ' sel' : ''}`, style: `background:${c}`, title: c, onclick: () => { profile.color = c; saveProfile(profile); drawSwatches(); } })));
  drawSwatches();

  const cards = h('div', { class: 'games' });
  const drawCards = () => cards.replaceChildren(...games.map((g) =>
    h('div', { class: `panel game-card${g.id === gameId ? ' sel' : ''}`, onclick: () => { gameId = g.id; drawCards(); } },
      h('div', { class: 'game-thumb', style: `background:${g.thumbnail}` }),
      h('div', { class: 'game-info' }, h('b', {}, g.name), h('span', { class: 'muted' }, g.tagline), h('div', { class: 'muted', style: 'font-size:12px;margin-top:4px' }, `${g.minPlayers}–${g.maxPlayers} players`)),
    )));
  drawCards();

  const codeInput = h('input', { type: 'text', placeholder: 'ROOM CODE', maxLength: 6, oninput: () => { codeInput.value = normalizeRoomCode(codeInput.value); }, onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') doJoin(); } });
  const doJoin = () => {
    const code = normalizeRoomCode(codeInput.value);
    if (code.length === 6) a.join(code);
    else codeInput.focus();
  };

  const screen = h('div', { class: 'screen menu-bg' },
    h('div', { class: 'menu' },
      h('div', { class: 'menu-top' },
        h('div', { class: 'logo' }, 'Play', h('span', {}, 'Together')),
        h('button', { onclick: () => a.settings() }, '⚙ Settings'),
      ),
      h('div', { class: 'panel profile' }, h('label', {}, 'Name'), nameInput, h('label', {}, 'Colour'), swatches),
      h('div', {}, h('h3', {}, 'Choose a game'), cards),
      h('div', { class: 'panel play-actions' },
        h('button', { class: 'primary big', onclick: () => a.create(gameId) }, 'Create room'),
        h('button', { class: 'blue big', onclick: () => a.solo(gameId) }, 'Play solo'),
        h('div', { class: 'join-box' }, codeInput, h('button', { class: 'big', onclick: doJoin }, 'Join')),
      ),
      h('div', { class: 'footer-note' }, 'Free & open source · runs in your browser · peer-to-peer multiplayer (your friends connect directly to you)'),
    ),
  );
  root.appendChild(screen);
  return screen;
}
