/**
 * Home page: tonight's card. The picked game is the main event on the arena's
 * video board, the others are the monitors under it. Beside them hang your
 * pass (name, colour, look) and the console with the ways to start playing.
 */
import { h } from './dom';
import { PLAYER_COLORS, saveProfile, type Profile } from '../storage';
import type { GameModule } from '../types';
import { normalizeRoomCode } from '../net/session';
import { backdrop, gamePicture, logo } from './background';
import { ICONS, icon } from './icons';
import { fullscreenButton } from './fullscreen';
import { extras, getPart, setMain } from './looks';
import { faceOff, liveBug, mainLook, portrait, putOnAir, rivalOf } from './broadcast';

export interface MenuActions {
  create(gameId: string): void;
  solo(gameId: string): void;
  /** Start the game's guided training (only for games that have one). */
  training(gameId: string): void;
  /** Start one of the game's other ways to play alone (see `GameModule.soloEntries`). */
  soloEntry(gameId: string, index: number): void;
  join(code: string): void;
  select(gameId: string): void;
  settings(): void;
  /** The browser would not go full screen. */
  fullscreenRefused(): void;
  /** Open the garage for a game that offers looks. */
  garage(gameId: string): void;
}

export function renderMenu(root: HTMLElement, profile: Profile, games: GameModule[], selected: string, a: MenuActions): HTMLElement {
  let game = games.find((g) => g.id === selected) ?? games[0];

  // ------------------------------------------------------------ you
  const nameInput = h('input', {
    type: 'text', value: profile.name, maxLength: 16, placeholder: 'Your name', 'aria-label': 'Your name', autocomplete: 'off', spellcheck: false,
    oninput: () => { profile.name = nameInput.value.trim().slice(0, 16) || 'Player'; saveProfile(profile); drawCorner(); },
  });
  const swatches = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Your colour' });
  const drawSwatches = () => swatches.replaceChildren(...PLAYER_COLORS.map((c) =>
    h('button', {
      class: `swatch${c === profile.color ? ' sel' : ''}`, style: `--c:${c}`, role: 'radio', 'aria-checked': String(c === profile.color), 'aria-label': `Colour ${c}`,
      onclick: () => { profile.color = c; saveProfile(profile); drawSwatches(); drawCorner(); },
    })));
  drawSwatches();

  // ------------------------------------------------------------ look (car, character…)
  const looks = h('div', { class: 'looks', role: 'radiogroup' });
  const looksLabel = h('span');
  const looksNote = h('span', { class: 'looks-note' });
  // Only some games have a guided lesson; the button follows the selected game.
  const trainLabel = h('span', {});
  const trainBtn = h('button', { class: 'big training', onclick: () => a.training(game.id) }, icon('target'), trainLabel);
  const entries = h('div', { class: 'cta-more' }, trainBtn);
  const drawTraining = () => {
    entries.replaceChildren(...(game.soloEntries ?? []).map((e, i) => {
      const p = e.progress?.();
      return h('button', { class: `big entry${p ? ' far' : ''}`, title: p?.full, 'aria-label': p ? `${e.label}. ${p.full}` : undefined, onclick: () => a.soloEntry(game.id, i) }, icon(e.icon && e.icon in ICONS ? e.icon as keyof typeof ICONS : 'play'),
        p ? h('span', { class: 'entry-text' }, e.label, h('small', {}, h('span', { class: 'wide' }, p.text), h('span', { class: 'tight' }, p.short))) : e.label);
    }), trainBtn);
    entries.classList.toggle('hidden', !game.training && !game.soloEntries?.length);
    trainBtn.classList.toggle('hidden', !game.training); trainLabel.textContent = game.training?.label ?? 'Training';
  };
  drawTraining();
  const looksField = h('div', { class: 'field looks-field' }, h('div', { class: 'looks-head' }, looksLabel, looksNote), looks);
  const drawLooks = () => {
    const def = game.looks;
    looksField.classList.toggle('hidden', !def);
    if (!def) return;
    const groups = def.groups, main = groups[0];
    const look = profile.looks?.[game.id] ?? -1;
    const cur = look >= 0 ? getPart(look, groups, 0) : -1;
    const fitted = look >= 0 ? extras(look, groups) : 0;
    looksLabel.textContent = def.label;
    looksNote.textContent = cur < 0 ? 'A different one every time' : `${main.choices[cur].blurb ?? ''}${fitted ? ` · ${fitted} custom ${fitted === 1 ? 'choice' : 'choices'}` : ''}`;
    looks.setAttribute('aria-label', def.label);
    const pick = (i: number) => { profile.looks = { ...profile.looks, [game.id]: i < 0 ? -1 : setMain(look, def, i) }; saveProfile(profile); drawLooks(); drawBoard(false); };
    const chip = (i: number, name: string, fresh?: boolean) => h('button', {
      class: `look${i === cur ? ' on' : ''}`, role: 'radio', 'aria-checked': String(i === cur), onclick: () => pick(i),
    }, game.id === 'duel' && i >= 0 ? h('span', { class: 'crown-thumb' }, portrait(game.id, i)) : null, name, fresh ? h('span', { class: 'look-new' }, 'New') : null);
    looks.replaceChildren(chip(-1, 'Auto'), ...main.choices.map((c, i) => chip(i, c.name, c.fresh)),
      ...(groups.length > 1 ? [h('button', { class: 'look garage-open', onclick: () => a.garage(game.id) }, icon('gear'), def.screen ?? 'Customise')] : []));
    // On phones the tags are one sliding line: keep the picked one in sight.
    const on = looks.querySelector<HTMLElement>('.on');
    if (on) looks.scrollLeft = on.offsetLeft - looks.offsetLeft - (looks.clientWidth - on.offsetWidth) / 2;
  };

  // ------------------------------------------------------------ join
  const codeInput = h('input', {
    type: 'text', placeholder: 'CODE', 'aria-label': 'Room code or invite link', class: 'code-input', autocomplete: 'off', autocapitalize: 'characters', spellcheck: false,
    oninput: () => { codeInput.value = normalizeRoomCode(codeInput.value); },
    onpaste: (e: ClipboardEvent) => {
      // Pasting a whole link or code joins right away.
      const code = normalizeRoomCode(e.clipboardData?.getData('text') ?? '');
      if (code.length !== 6) return;
      e.preventDefault();
      codeInput.value = code;
      a.join(code);
    },
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') doJoin(); },
  });
  const doJoin = () => {
    const code = normalizeRoomCode(codeInput.value);
    if (code.length === 6) return a.join(code);
    codeInput.focus();
    codeInput.classList.remove('shake');
    void codeInput.offsetWidth;
    codeInput.classList.add('shake');
  };

  // ------------------------------------------------------------ games
  const tags = h('div', { class: 'tags' });
  const title = h('h1');
  const picture = h('div', { class: 'board-pic' });
  const corner = h('div', { class: 'corner' });
  const photo = h('div', { class: 'pass-photo', 'aria-hidden': 'true' });
  const tagline = h('p', { class: 'tagline' });
  const cards = games.map((g) => h('button', {
    class: 'game-card', role: 'radio', 'aria-label': g.name, onclick: () => select(g),
  },
    gamePicture(g, true),
    h('span', { class: 'game-card-text' }, h('b', {}, g.name), h('span', {}, playersText(g))),
  ));
  const lower = h('div', { class: 'lower-third' },
    h('div', { class: 'lt-top' }, h('span', { class: 'lt-tab' }, 'Main event'), tags),
    h('div', { class: 'lt-title' }, title),
    tagline,
  );

  const screen = h('div', { class: 'screen home' },
    backdrop('arena'),
    h('header', { class: 'topbar' },
      logo(),
      liveBug(),
      h('div', { class: 'grow' }),
      fullscreenButton(() => a.fullscreenRefused()),
      h('button', { class: 'icon-btn', title: 'Settings', 'aria-label': 'Settings', onclick: () => a.settings() }, icon('gear')),
    ),
    h('main', { class: 'home-main' },
      h('section', { class: 'show' },
        h('div', { class: 'board' }, h('div', { class: 'board-screen' }, picture, h('i', { class: 'led' }), corner, lower)),
        h('div', { class: 'undercard' },
          h('span', { class: 'engraved' }, 'Tonight’s card'),
          h('div', { class: 'games', role: 'radiogroup', 'aria-label': 'Choose a game' }, ...cards),
        ),
      ),
      h('section', { class: 'side' },
        h('div', { class: 'pass' },
          h('div', { class: 'pass-head' }, h('i', { class: 'pass-slot' }), h('b', {}, 'Competitor'), h('span', {}, 'All areas')),
          h('div', { class: 'pass-id' },
            photo,
            h('div', { class: 'you' },
              h('label', { class: 'field' }, h('span', {}, 'Your name'), nameInput),
              h('div', { class: 'field' }, h('span', { class: 'sr' }, 'Your colour'), swatches),
            ),
          ),
          looksField,
        ),
        h('div', { class: 'console' },
          h('div', { class: 'cta' },
            h('button', { class: 'primary big', onclick: () => a.create(game.id) }, icon('users'), 'Play with friends'),
            h('button', { class: 'big', onclick: () => a.solo(game.id) }, icon('play'), 'Play solo'),
            entries,
          ),
          h('div', { class: 'join-row' },
            h('span', {}, 'Got a code?'),
            codeInput,
            h('button', { onclick: doJoin }, 'Join'),
          ),
        ),
      ),
    ),
  );

  function select(g: GameModule) {
    game = g;
    a.select(g.id);
    drawTraining();
    draw();
  }
  /** Your name and look, as a small strap on the board and the photo on your pass. */
  function drawCorner() {
    const n = mainLook(game, profile.looks?.[game.id]);
    screen.style.setProperty('--me', profile.color);
    corner.replaceChildren(h('b', {}, profile.name || 'Player'), n >= 0 ? h('span', {}, game.looks!.groups[0].choices[n].name) : h('span', {}, 'Ready to play'));
  }
  /** What the board shows. `cut` plays the change of picture. */
  function drawBoard(cut: boolean) {
    const n = mainLook(game, profile.looks?.[game.id]);
    putOnAir(game, n < 0 ? null : n);
    // Preview the two featured fighters until a player picks their own.
    const pair = n < 0 ? (game.id === 'duel' ? faceOff('duel', 5, 6) : null) : faceOff(game.id, n, rivalOf(n));
    picture.replaceChildren(pair ?? gamePicture(game));
    picture.classList.toggle('with-pair', !!pair);
    photo.replaceChildren(portrait(game.id, n) ?? gamePicture(game, true));
    drawCorner();
    if (!cut) return;
    for (const el of [lower, picture]) { el.classList.remove('cut'); void el.offsetWidth; el.classList.add('cut'); }
  }
  function draw() {
    drawBoard(true);
    tags.replaceChildren(...[...(game.tags ?? []).slice(0, 2), playersText(game)].map((t) => h('span', {}, t)));
    drawLooks();
    title.textContent = game.name;
    title.classList.toggle('long', game.name.length > 12);
    tagline.textContent = game.tagline;
    cards.forEach((c, i) => {
      c.classList.toggle('on', games[i] === game);
      c.setAttribute('aria-checked', String(games[i] === game));
    });
  }

  const onKey = (e: KeyboardEvent) => {
    if (!screen.isConnected) return removeEventListener('keydown', onKey);
    if ((e.target as HTMLElement)?.tagName === 'INPUT' || document.querySelector('.modal-back')) return;
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (step) select(games[(games.indexOf(game) + step + games.length) % games.length]);
  };
  addEventListener('keydown', onKey);

  draw();
  root.appendChild(screen);
  return screen;
}

function playersText(g: GameModule) {
  return g.maxPlayers === 1 ? '1 player' : `${g.minPlayers === g.maxPlayers ? '' : `${g.minPlayers}–`}${g.maxPlayers} players`;
}
