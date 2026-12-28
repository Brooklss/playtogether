/**
 * Garage: every choice a game offers for your look, with the game's own live
 * preview behind it (the 3D canvas shows through this screen).
 */
import { h } from './dom';
import { icon } from './icons';
import { getPart, setMain, setPart } from './looks';
import { PLAYER_COLORS, saveProfile, type Profile } from '../storage';
import { portrait, putOnAir } from './broadcast';
import type { GameModule } from '../types';

export interface GarageActions {
  /** Called with the look and colour whenever either changes. */
  change(look: number, color: string): void;
  done(): void;
}

export function renderGarage(root: HTMLElement, profile: Profile, game: GameModule, a: GarageActions): HTMLElement {
  const groups = game.looks!.groups;
  putOnAir(game);
  let look = profile.looks?.[game.id] ?? -1;
  if (!(look >= 0)) look = 0;
  // Opening a fighter link previews the classic suit without changing the saved look.
  if (import.meta.env.DEV && game.id === 'duel') {
    const search = new URLSearchParams(location.search);
    const fighter = search.get('fighter')?.toLowerCase();
    if (search.get('crownbreakers') === 'models' && fighter) {
      const index = groups[0].choices.findIndex(c => c.name.toLowerCase() === fighter);
      if (index >= 0) look = setPart(0, groups, 0, index);
    }
  }
  const title = h('h1');
  const banner = game.id === 'duel' ? h('div', { class: 'crown-banner', 'aria-hidden': 'true' }) : null;
  const blurb = h('p', { class: 'garage-blurb' });
  const stats = h('div', { class: 'garage-stats' });
  const body = h('div', { class: 'garage-groups' });

  const commit = () => {
    profile.looks = { ...profile.looks, [game.id]: look };
    saveProfile(profile);
    a.change(look, profile.color);
    draw();
  };

  const draw = () => {
    const fighter = getPart(look, groups, 0);
    const main = groups[0].choices[fighter];
    if (banner) {
      const face = portrait(game.id, fighter);
      if (face) banner.replaceChildren(face);
      screen.style.setProperty('--fighter-ink', main.swatch ?? 'var(--game)');
    }
    title.textContent = main.name;
    screen.style.setProperty('--me', profile.color);
    blurb.textContent = main.blurb ?? '';
    // Kept between draws, so the bars slide from one car to the next.
    (main.stats ?? []).forEach((s, i) => {
      const row = stats.children[i] ?? stats.appendChild(h('div', { class: 'stat' }, h('span'), h('div', { class: 'stat-bar' }, h('i')), h('b')));
      row.children[0].textContent = s.label;
      (row.children[1].firstElementChild as HTMLElement).style.transform = `scaleX(${s.value})`;
      row.children[2].textContent = s.text;
    });
    body.replaceChildren(
      h('div', { class: 'field' }, h('span', {}, 'Colour'),
        h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Colour' }, ...PLAYER_COLORS.map((c) => h('button', {
          class: `swatch${c === profile.color ? ' sel' : ''}`, style: `--c:${c}`, role: 'radio', 'aria-checked': String(c === profile.color), 'aria-label': `Colour ${c}`,
          onclick: () => { profile.color = c; commit(); },
        })))),
      ...groups.map((g, gi) => {
        const cur = getPart(look, groups, gi);
        const note = g.choices[cur].blurb && gi > 0 ? g.choices[cur].blurb : '';
        // (what is worn already stays on, earned or not)
        const why = g.choices.map((_, ci) => (ci === cur ? null : game.looks!.locked?.(look, gi, ci) ?? null)), how = why.filter(Boolean).join('. ');
        const reason = how ? h('p', { class: 'look-why' }, `${how}.`) : null;
        const pick = (ci: number) => {
          if (why[ci]) { reason?.classList.remove('shake'); void reason?.offsetWidth; reason?.classList.add('shake'); return; }
          look = gi ? setPart(look, groups, gi, ci) : setMain(look, game.looks!, ci);
          commit();
        };
        return h('div', { class: 'field' },
          h('div', { class: 'looks-head' }, h('span', {}, g.label), h('span', { class: 'looks-note' }, note)),
          h('div', { class: 'looks', role: 'radiogroup', 'aria-label': g.label }, ...g.choices.map((c, ci) => h('button', {
            class: `look${ci === cur ? ' on' : ''}${why[ci] ? ' locked' : ''}`, role: 'radio', 'aria-checked': String(ci === cur), 'aria-disabled': why[ci] ? 'true' : undefined, title: why[ci] ?? undefined,
            onclick: () => pick(ci),
          }, game.id === 'duel' && gi === 0 ? h('span', { class: 'crown-thumb' }, portrait(game.id, ci)) : c.swatch ? h('span', { class: 'look-dot', style: `--c:${c.swatch}` }) : null, c.name, why[ci] ? h('span', { class: 'look-new' }, 'Locked') : c.fresh ? h('span', { class: 'look-new' }, 'New') : null))),
          reason);
      }),
    );
  };

  const reset = () => { look = setPart(0, groups, 0, getPart(look, groups, 0)); commit(); };
  const screen = h('div', { class: 'screen garage' },
    h('header', { class: 'topbar' },
      h('button', { class: 'ghost', onclick: () => a.done() }, icon('back'), 'Back'),
      h('div', { class: 'grow' }),
      h('span', { class: 'garage-tag' }, game.looks!.screen ?? 'Customise'),
    ),
    h('main', { class: 'garage-main' },
      h('section', { class: 'garage-panel panel' },
        h('div', { class: 'vents', 'aria-hidden': 'true' }),
        h('div', { class: 'garage-head' }, banner, title, blurb),
        stats,
        body,
        game.looks!.note ? h('div', { class: 'note' }, game.looks!.note) : null,
        h('div', { class: 'garage-actions' },
          h('button', { class: 'primary big', onclick: () => a.done() }, 'Done'),
          groups.length > 1 ? h('button', { class: 'big', onclick: reset }, 'Reset') : null,
        ),
      ),
      h('div', { class: 'garage-stage', 'aria-hidden': game.id === 'duel' ? 'false' : 'true' }, h('span', { class: 'garage-hint' }, game.looks!.hint ?? 'Drag to turn')),
    ),
  );
  const onKey = (e: KeyboardEvent) => {
    if (!screen.isConnected) return removeEventListener('keydown', onKey);
    if (e.key === 'Escape' && !document.querySelector('.modal-back')) a.done();
  };
  addEventListener('keydown', onKey);
  draw();
  root.appendChild(screen);
  a.change(look, profile.color);
  return screen;
}
