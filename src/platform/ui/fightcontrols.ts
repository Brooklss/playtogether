/** Crownbreakers in the settings dialog: every player's keys, the gamepad, presets and the easier ways to press things. */
import { h } from './dom';
import type { Input } from '../input/input';
import { codeName, MAX_BINDS } from '../input/bindings';
import { applyPreset, bindFight, canBindFight, FIGHT_ACTIONS, fightBound, ghostsOf, presetOf, unbindFight, type FightAction, type FightSet, type FightSettings, type Preset } from '../input/fightbinds';
import { connectedPads, padButtonName, padFamily } from '../input/pads';

type Code = string | number;
const SETS: [FightSet, string][] = [['solo', 'One player'], ['p1', 'Player 1'], ['p2', 'Player 2'], ['pad', 'Gamepad']];
const PRESETS: [Preset, string][] = [['standard', 'Standard'], ['left', 'Left hand only'], ['right', 'Right hand only']];

export function fightControls(input: Input, f: FightSettings, commit: () => void): { el: HTMLElement; stop(): void } {
  let set: FightSet = input.lastDevice === 'gamepad' ? 'pad' : 'solo';
  let cancel: (() => void) | null = null;
  let waiting: { id: FightAction; old: Code | null } | null = null;
  const note = h('div', { class: 'note', role: 'status' }), warn = h('div', { class: 'note bind-warn' }), list = h('div', { class: 'binds' }), tabs = h('div', { class: 'seg' }), presets = h('div', { class: 'seg' });
  const presetRow = h('div', { class: 'setting' }, h('label', {}, 'Layout'), presets), help = h('div', {});
  const el = h('div', { class: 'binds-box' }, h('div', { class: 'binds-top' }, tabs,
    h('button', { class: 'small', type: 'button', onclick: () => { stop(); delete f.binds[set]; commit(); render('Back to the standard controls.'); } }, 'Reset to defaults')), presetRow, list, note, warn, help);

  const stop = () => { cancel?.(); cancel = null; waiting = null; };
  const name = (c: Code) => { if (typeof c === 'string') return codeName(c); const p = connectedPads()[0]; return padButtonName(c, p ? padFamily(p.id) : 'xbox'); };
  const label = (id: FightAction) => FIGHT_ACTIONS.find((a) => a.id === id)!.label;
  const player = (s: FightSet) => (s === set ? '' : `${SETS.find(([k]) => k === s)![1]}'s `);
  const usual = () => (set === 'pad' ? 'Click a button to change it, or + to add another. The stick and the d-pad always move, and Start opens the menu.'
    : set === 'solo' ? 'Click a key to change it, or + to add another. Esc always opens the menu.' : 'Two players, one keyboard: a key belongs to one of them. Click a key to change it, or + to add another.');

  const listen = (id: FightAction, old: Code | null) => {
    stop();
    waiting = { id, old };
    cancel = input.capture(set === 'pad' ? 'pads' : 'keys', (code) => {
      if (code === null) { stop(); render(); return; }
      if (!canBindFight(code)) { note.textContent = 'That one is needed by the game or the browser. Try another.'; return; }
      stop();
      const from = bindFight(f, set, id, old, code);
      commit();
      const left = from && fightBound(f, from.set, from.id).length;
      render(from ? `${name(code)} was used for ${player(from.set)}“${label(from.id)}”${old !== null ? `, which now uses ${name(old)}` : left ? ' too; it is only here now' : ', which now has nothing set'}.` : undefined);
    });
    render(`Press the new ${set === 'pad' ? 'gamepad button' : 'key'} for “${label(id)}”. Esc cancels.`);
  };

  const render = (message = usual()) => {
    note.textContent = message;
    const g = ghostsOf(f, set);
    warn.textContent = g ? `Many keyboards cannot read ${name(g[0])}, ${name(g[1])} and ${name(g[2])} at the same time. If a move does not come out, change one of them.` : '';
    warn.style.display = g ? '' : 'none';
    tabs.replaceChildren(...SETS.map(([s, text]) => h('button', { type: 'button', class: s === set ? 'on' : '', onclick: () => { stop(); set = s; render(); } }, text)));
    presetRow.style.display = set === 'solo' ? '' : 'none';
    const p = presetOf(f);
    presets.replaceChildren(...PRESETS.map(([id, text]) => h('button', { type: 'button', class: id === p ? 'on' : '', onclick: () => { stop(); applyPreset(f, id); commit(); renderHelp(); render(id === 'standard' ? 'The standard keys, with both helps off.' : 'Everything under one hand. Block is a switch now, and holding a button is enough in a clash; change that below if you like.'); } }, text)));
    list.replaceChildren(...FIGHT_ACTIONS.filter((a) => set !== 'pad' || !['left', 'right', 'down'].includes(a.id)).map(({ id, label: text }) => {
      const codes = fightBound(f, set, id);
      const chip = (code: Code | null) => {
        const on = waiting?.id === id && waiting.old === code;
        if (on && code !== null) return h('span', { class: 'bind-edit' }, h('button', { type: 'button', class: 'bind on' }, 'Press…'),
          h('button', { type: 'button', class: 'bind', onclick: () => { stop(); unbindFight(f, set, id, code); commit(); render(); } }, 'Remove'));
        return h('button', { type: 'button', class: `bind${on ? ' on' : ''}`, 'aria-label': code === null ? `Add to ${text}` : `${text}: ${name(code)}, change`, onclick: () => listen(id, code) }, on ? 'Press…' : code === null ? '+' : name(code));
      };
      return h('div', { class: 'bind-row' }, h('span', {}, text), h('div', { class: 'bind-keys' }, codes.length ? null : h('span', { class: 'note' }, 'Not set'), ...codes.map(chip), codes.length < MAX_BINDS ? chip(null) : null));
    }));
  };

  const flag = (key: 'blockToggle' | 'holdClash' | 'rumble' | 'showInputs', text: string, off: string, on: string, about: string) => {
    const seg = h('div', { class: 'seg' }), draw = () => seg.replaceChildren(...([[false, off], [true, on]] as [boolean, string][]).map(([v, t]) => h('button', { type: 'button', class: f[key] === v ? 'on' : '', onclick: () => { f[key] = v; commit(); draw(); } }, t)));
    draw();
    return h('div', {}, h('div', { class: 'setting' }, h('label', {}, text), seg), h('div', { class: 'note' }, about));
  };
  const renderHelp = () => help.replaceChildren(
    flag('blockToggle', 'Block', 'Hold', 'Switch', 'Switch: press once to raise the guard and again to lower it. Attacking or jumping lowers it too.'),
    flag('holdClash', 'In a clash', 'Press fast', 'Hold', 'Hold: keep Light or Heavy down instead of hammering it. It shoves about as fast as the hard computer.'),
    flag('rumble', 'Gamepad rumble', 'Off', 'On', 'Heavy hits, parries and broken guards. Never with reduced screen effects.'),
    flag('showInputs', 'Inputs in training', 'Hide', 'Show', 'Lists the last things you pressed and the move they became.'));
  renderHelp();
  render();
  return { el, stop };
}
