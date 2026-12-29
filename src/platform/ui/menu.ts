/**
 * Home page. The picked game fills the screen; on the left what it is and the
 * ways to start, on the right you (name, colour, look), below the other games.
 */
import { h } from './dom';
import { PLAYER_COLORS, saveProfile, type Profile } from '../storage';
import type { GameModule } from '../types';
import { normalizeRoomCode } from '../net/session';
import { gamePicture, logo } from './background';
import { ICONS, icon } from './icons';
import { fullscreenButton } from './fullscreen';
import { extras, getPart, setMain } from './looks';
import { Scene, mainLook, portrait, putOnAir, rivalOf } from './broadcast';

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
  /** Pair phones as controllers. */
  pads(): void;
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
    oninput: () => { profile.name = nameInput.value.trim().slice(0, 16) || 'Player'; saveProfile(profile); },
  });
  const swatches = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Your colour' });
  const drawSwatches = () => swatches.replaceChildren(...PLAYER_COLORS.map((c) =>
    h('button', {
      class: `swatch${c === profile.color ? ' sel' : ''}`, style: `--c:${c}`, role: 'radio', 'aria-checked': String(c === profile.color), 'aria-label': `Colour ${c}`,
      onclick: () => { profile.color = c; saveProfile(profile); drawSwatches(); drawYou(); },
    })));
  drawSwatches();

  // ------------------------------------------------------------ look (car, character…)
  const looks = h('div', { class: 'looks', role: 'radiogroup' });
  const looksLabel = h('span');
  const looksNote = h('p', { class: 'looks-note' });
  const looksMore = h('div', { class: 'looks-more' });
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
  const looksField = h('div', { class: 'field looks-field' }, looksLabel, looks, looksNote, looksMore);
  const drawLooks = () => {
    const def = game.looks;
    looksField.classList.toggle('hidden', !def);
    if (!def) return;
    const groups = def.groups, main = groups[0];
    const look = profile.looks?.[game.id] ?? -1;
    const cur = look >= 0 ? getPart(look, groups, 0) : -1;
    const fitted = look >= 0 ? extras(look, groups) : 0;
    looksLabel.textContent = def.label;
    looksNote.replaceChildren(h('b', {}, cur < 0 ? 'Random' : main.choices[cur].name), cur < 0 ? 'A different one every time.' : `${main.choices[cur].blurb ?? ''}${fitted ? ` (${fitted} custom ${fitted === 1 ? 'choice' : 'choices'})` : ''}`);
    looks.setAttribute('aria-label', def.label);
    const pick = (i: number) => { profile.looks = { ...profile.looks, [game.id]: i < 0 ? -1 : setMain(look, def, i) }; saveProfile(profile); drawLooks(); drawScene(); };
    // With pictures of the choices: a wall of faces. Without: their names.
    const faces = !!portrait(game.id, 0);
    looks.classList.toggle('faces', faces);
    looks.replaceChildren(...main.choices.map((c, i) => h('button', {
      class: `look${i === cur ? ' on' : ''}`, role: 'radio', 'aria-checked': String(i === cur), 'aria-label': c.name, title: c.name, onclick: () => pick(i),
    }, faces ? portrait(game.id, i) : null, h('span', { class: 'look-text' }, c.name), c.fresh ? h('span', { class: 'look-new' }, 'New') : null)));
    looksMore.replaceChildren(
      h('button', { class: `small${cur < 0 ? ' on' : ''}`, 'aria-pressed': String(cur < 0), onclick: () => pick(-1) }, icon('dice'), 'Random'),
      ...(groups.length > 1 ? [h('button', { class: 'small', onclick: () => a.garage(game.id) }, icon('gear'), def.screen ?? 'Customise')] : []));
    // On phones the choices are one sliding line: keep the picked one in sight.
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
  const tagline = h('p', { class: 'tagline' });
  const scene = new Scene();
  const photo = h('div', { class: 'you-photo', 'aria-hidden': 'true' });
  const cards = games.map((g) => h('button', {
    class: 'game-card', role: 'radio', 'aria-label': g.name, onclick: () => select(g),
  }, gamePicture(g, true), h('b', {}, g.name)));

  const screen = h('div', { class: 'screen home' },
    scene.el,
    h('header', { class: 'topbar' },
      logo(),
      h('div', { class: 'grow' }),
      h('button', { class: 'pads-btn', title: 'Use phones as controllers', onclick: () => a.pads() }, icon('pad'), h('span', {}, 'Phone controller')),
      fullscreenButton(() => a.fullscreenRefused()),
      h('button', { class: 'icon-btn', title: 'Settings', 'aria-label': 'Settings', onclick: () => a.settings() }, icon('gear')),
    ),
    h('main', { class: 'home-main' },
      h('section', { class: 'pitch' },
        tags, title, tagline,
        h('div', { class: 'cta' },
          h('button', { class: 'primary big', onclick: () => a.create(game.id) }, icon('users'), 'Play with friends'),
          h('button', { class: 'big', onclick: () => a.solo(game.id) }, icon('play'), 'Play solo'),
          entries,
        ),
        h('div', { class: 'join-row' }, h('span', {}, 'Got a code?'), codeInput, h('button', { onclick: doJoin }, 'Join')),
      ),
      h('section', { class: 'you panel' },
        h('div', { class: 'you-id' }, photo, h('label', { class: 'field' }, h('span', {}, 'Your name'), nameInput)),
        swatches,
        looksField,
      ),
      h('div', { class: 'games', role: 'radiogroup', 'aria-label': 'Choose a game' }, ...cards),
    ),
  );

  function select(g: GameModule) {
    game = g;
    a.select(g.id);
    drawTraining();
    draw();
  }
  function drawYou() {
    const n = mainLook(game, profile.looks?.[game.id]);
    screen.style.setProperty('--me', profile.color);
    photo.replaceChildren(portrait(game.id, n) ?? gamePicture(game, true));
  }
  function drawScene() {
    const n = mainLook(game, profile.looks?.[game.id]);
    putOnAir(game, n < 0 ? null : n);
    // Nobody picked yet: somebody has to stand there.
    scene.show(game, [n < 0 ? rivalOf(-1) : n]);
    drawYou();
  }
  function draw() {
    drawScene();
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
