/**
 * Home page: neon hero, a fanned carousel of game cards, and a dock with the
 * player's profile and the create / solo / join actions.
 */
import { h } from './dom';
import { PLAYER_COLORS, saveProfile, type Profile } from '../storage';
import type { GameModule } from '../types';
import { normalizeRoomCode } from '../net/session';
import { neonBackground, logo } from './background';

export interface MenuActions {
  create(gameId: string): void;
  solo(gameId: string): void;
  join(code: string): void;
  settings(): void;
}

const ICONS = {
  gear: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  left: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  right: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>',
  users: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  link: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L3 14h9l-1 8 10-12h-9z"/></svg>',
  phone: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/></svg>',
  heart: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/></svg>',
};

const svg = (markup: string, cls = 'ic') => {
  const s = h('span', { class: cls });
  s.innerHTML = markup;
  return s;
};

export function renderMenu(root: HTMLElement, profile: Profile, games: GameModule[], selected: string, a: MenuActions): HTMLElement {
  let index = Math.max(0, games.findIndex((g) => g.id === selected));
  const game = () => games[index];

  // ------------------------------------------------------------ profile
  const avatar = h('div', { class: 'avatar' });
  const drawAvatar = () => {
    avatar.textContent = (profile.name || 'P').slice(0, 1).toUpperCase();
    avatar.style.setProperty('--c', profile.color);
    chipName.textContent = profile.name;
    chipDot.style.background = profile.color;
  };
  const chipDot = h('span', { class: 'dot' });
  const chipName = h('span', {});
  const nameInput = h('input', {
    type: 'text', value: profile.name, maxLength: 16, placeholder: 'Your name', 'aria-label': 'Your name',
    oninput: () => { profile.name = nameInput.value.trim().slice(0, 16) || 'Player'; saveProfile(profile); drawAvatar(); },
  });
  const swatches = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Car colour' });
  const drawSwatches = () => swatches.replaceChildren(...PLAYER_COLORS.map((c) =>
    h('button', {
      class: `swatch${c === profile.color ? ' sel' : ''}`, style: `--c:${c}`, title: c, 'aria-label': `Colour ${c}`,
      onclick: () => { profile.color = c; saveProfile(profile); drawSwatches(); drawAvatar(); },
    })));
  drawSwatches();

  // ------------------------------------------------------------ carousel
  const fan = h('div', { class: 'fan', role: 'listbox', 'aria-label': 'Games' });
  const dots = h('div', { class: 'fan-dots' });
  const titleEl = h('div', { class: 'sel-title' });
  const metaEl = h('div', { class: 'sel-meta' });

  const cards = games.map((g, i) => {
    const art = h('div', { class: 'card-art', style: `background:${g.thumbnail}` });
    if (g.art) art.innerHTML = g.art;
    const card = h('button', {
      class: 'gcard', style: `--accent:${g.accent ?? '#ff3d9a'}`, role: 'option', 'aria-label': g.name,
      onclick: () => { if (i === index) a.solo(g.id); else select(i); },
    },
      art,
      h('div', { class: 'card-shine' }),
      h('div', { class: 'card-top' }, h('span', { class: 'pill' }, svg(ICONS.users), `${g.minPlayers === g.maxPlayers ? g.maxPlayers : `${g.minPlayers}–${g.maxPlayers}`}`)),
      h('div', { class: 'card-body' },
        h('div', { class: 'card-tags' }, ...(g.tags ?? []).slice(0, 3).map((t) => h('span', {}, t))),
        h('b', {}, g.name),
        h('span', { class: 'card-tag' }, g.tagline),
      ),
    );
    // Gentle 3D tilt that follows the pointer on the front card.
    card.addEventListener('pointermove', (e) => {
      if (i !== index || e.pointerType !== 'mouse') return;
      const r = card.getBoundingClientRect();
      card.style.setProperty('--tx', `${((e.clientY - r.top) / r.height - 0.5) * -10}deg`);
      card.style.setProperty('--ty', `${((e.clientX - r.left) / r.width - 0.5) * 12}deg`);
      card.style.setProperty('--mx', `${((e.clientX - r.left) / r.width) * 100}%`);
      card.style.setProperty('--my', `${((e.clientY - r.top) / r.height) * 100}%`);
    });
    card.addEventListener('pointerleave', () => { card.style.setProperty('--tx', '0deg'); card.style.setProperty('--ty', '0deg'); });
    return card;
  });
  const soon = h('div', { class: 'gcard soon', 'aria-hidden': 'true' },
    h('div', { class: 'soon-inner' }, h('div', { class: 'soon-plus' }, '+'), h('b', {}, 'More games'), h('span', {}, 'coming soon')));
  fan.append(...cards, soon);
  // Swipe left/right on touch screens.
  let swipeX = 0;
  fan.addEventListener('pointerdown', (e) => { swipeX = e.clientX; });
  fan.addEventListener('pointerup', (e) => {
    const dx = e.clientX - swipeX;
    if (e.pointerType !== 'mouse' && Math.abs(dx) > 40) select(index + (dx < 0 ? 1 : -1));
  });

  const layout = () => {
    const all = [...cards, soon];
    all.forEach((c, i) => {
      const d = i - index;
      const ad = Math.abs(d);
      c.style.setProperty('--d', String(d));
      c.style.setProperty('--ad', String(ad));
      c.style.zIndex = String(20 - ad);
      c.classList.toggle('front', d === 0);
      c.classList.toggle('far', ad > 2);
      c.setAttribute('aria-selected', String(d === 0));
      c.tabIndex = d === 0 ? 0 : -1;
    });
    dots.replaceChildren(...games.map((g, i) => h('button', { class: `fdot${i === index ? ' on' : ''}`, 'aria-label': g.name, onclick: () => select(i) })));
    const g = game();
    titleEl.textContent = g.name;
    metaEl.textContent = `${g.minPlayers}–${g.maxPlayers} players · ${g.tagline}`;
  };
  const select = (i: number) => {
    index = (i + games.length) % games.length;
    layout();
  };

  // ------------------------------------------------------------ actions
  const codeInput = h('input', {
    type: 'text', placeholder: 'ROOM CODE', maxLength: 6, 'aria-label': 'Room code', class: 'code-input',
    oninput: () => { codeInput.value = normalizeRoomCode(codeInput.value); },
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') doJoin(); },
  });
  const doJoin = () => {
    const code = normalizeRoomCode(codeInput.value);
    if (code.length === 6) a.join(code);
    else {
      codeInput.focus();
      codeInput.classList.remove('shake');
      void codeInput.offsetWidth;
      codeInput.classList.add('shake');
    }
  };
  const playLabel = h('span', {}, 'Play solo');

  const onKey = (e: KeyboardEvent) => {
    if (!screen.isConnected) { removeEventListener('keydown', onKey); return; }
    if ((e.target as HTMLElement)?.tagName === 'INPUT' || document.querySelector('.modal-back')) return;
    if (e.key === 'ArrowLeft') select(index - 1);
    else if (e.key === 'ArrowRight') select(index + 1);
  };
  addEventListener('keydown', onKey);

  const feature = (icon: string, title: string, text: string) =>
    h('div', { class: 'feature' }, svg(icon, 'f-ic'), h('div', {}, h('b', {}, title), h('span', {}, text)));

  const screen = h('div', { class: 'screen home' },
    neonBackground(),
    h('header', { class: 'topbar' },
      logo(),
      h('nav', { class: 'nav' }, h('a', { class: 'on', href: '#games' }, 'Games'), h('a', { href: '#how' }, 'How it works')),
      h('div', { class: 'grow' }),
      h('div', { class: 'live-chip' }, h('i', {}), 'Free · No downloads'),
      h('div', { class: 'me-chip', title: 'Your racer' }, chipDot, chipName),
      h('button', { class: 'icon-btn', title: 'Settings', 'aria-label': 'Settings', onclick: () => a.settings() }, svg(ICONS.gear)),
    ),
    h('main', { class: 'home-main', id: 'games' },
      h('section', { class: 'hero' },
        h('div', { class: 'eyebrow' }, h('span', {}, 'NEW'), 'Neon Bay night track is live'),
        h('h1', {}, 'Play together.', h('br'), h('span', { class: 'grad' }, 'Right in your browser.')),
        h('p', {}, 'Pick a game, share a link, and you\u2019re racing your friends in seconds. No installs, no accounts, free forever.'),
      ),
      h('section', { class: 'stage' },
        h('button', { class: 'fan-arrow l', 'aria-label': 'Previous game', onclick: () => select(index - 1) }, svg(ICONS.left)),
        fan,
        h('button', { class: 'fan-arrow r', 'aria-label': 'Next game', onclick: () => select(index + 1) }, svg(ICONS.right)),
      ),
      dots,
      h('section', { class: 'dock glass' },
        h('div', { class: 'dock-col dock-profile' },
          avatar,
          h('div', { class: 'col tight' }, h('label', {}, 'Your name'), nameInput, swatches),
        ),
        h('div', { class: 'dock-col dock-play' },
          h('div', { class: 'sel-wrap' }, titleEl, metaEl),
          h('div', { class: 'row wrap' },
            h('button', { class: 'primary big', onclick: () => a.create(game().id) }, svg(ICONS.plus), 'Create room'),
            h('button', { class: 'blue big', onclick: () => a.solo(game().id) }, svg(ICONS.play), playLabel),
          ),
        ),
        h('div', { class: 'dock-col dock-join' },
          h('label', {}, 'Got a code from a friend?'),
          h('div', { class: 'join-box' }, codeInput, h('button', { class: 'big', onclick: doJoin }, 'Join')),
        ),
      ),
      h('section', { class: 'features', id: 'how' },
        feature(ICONS.link, 'Share a link', 'Create a room and send the link. Friends click it and they\u2019re in.'),
        feature(ICONS.users, 'Up to 8 players', 'Empty seats fill with AI racers, so the grid is never empty.'),
        feature(ICONS.phone, 'Any device', 'Keyboard, gamepad or touch. Graphics adapt to your computer.'),
        feature(ICONS.heart, '100% free', 'No ads, no sign-up, open source. Peer-to-peer, no servers.'),
      ),
      h('footer', { class: 'footer-note' }, 'PlayTogether · free & open source · friends connect directly to each other'),
    ),
  );
  layout();
  drawAvatar();
  root.appendChild(screen);
  return screen;
}
