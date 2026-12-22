/** The "change your controls" list in the settings dialog. */
import { h } from './dom';
import type { Input } from '../input/input';
import { ACTIONS, MAX_BINDS, bind, boundTo, canBind, codeName, unbind, type BindAction, type Binds, type Device } from '../input/bindings';

export function controlsEditor(input: Input, binds: Binds, commit: () => void): { el: HTMLElement; stop(): void } {
  let device: Device = input.lastDevice === 'gamepad' ? 'pads' : 'keys';
  let cancel: (() => void) | null = null;
  let waiting: { id: BindAction; old: string | number | null } | null = null;
  const note = h('div', { class: 'note', role: 'status' });
  const list = h('div', { class: 'binds' });
  const tabs = h('div', { class: 'seg' });
  const el = h('div', { class: 'binds-box' }, h('div', { class: 'binds-top' }, tabs,
    h('button', { class: 'small', type: 'button', onclick: () => { stop(); delete binds[device]; commit(); render('Back to the standard controls.'); } }, 'Reset to defaults')), list, note);

  const stop = () => { cancel?.(); cancel = null; waiting = null; };
  const label = (id: BindAction) => ACTIONS.find((a) => a.id === id)!.label;
  const help = () => (device === 'keys'
    ? 'Click a key to change it, or + to add another. Esc always opens the menu.'
    : 'Click a button to change it, or + to add another. The stick or d-pad steers, RT accelerates, LT brakes and Start opens the menu.');

  const listen = (id: BindAction, old: string | number | null) => {
    stop();
    waiting = { id, old };
    cancel = input.capture(device, (code) => {
      if (code === null) { stop(); render(); return; }
      if (!canBind(code)) { note.textContent = 'That one is already used by the game or the browser. Try another.'; return; }
      stop();
      const from = bind(binds, device, id, old, code);
      commit();
      const left = from && boundTo(binds, device, from).length;
      render(from ? `${codeName(code)} was used for “${label(from)}”${old !== null ? `, which now uses ${codeName(old)}` : left ? '' : ', which now has nothing set'}.` : undefined);
    });
    render(device === 'keys' ? `Press the new key for “${label(id)}”. Esc cancels.` : `Press the new gamepad button for “${label(id)}”. Esc cancels.`);
  };

  const render = (message = help()) => {
    note.textContent = message;
    tabs.replaceChildren(...([['keys', 'Keyboard'], ['pads', 'Gamepad']] as [Device, string][]).map(([d, text]) =>
      h('button', { type: 'button', class: d === device ? 'on' : '', onclick: () => { stop(); device = d; render(); } }, text)));
    list.replaceChildren(...ACTIONS.filter((a) => a[device]).map(({ id, label: name }) => {
      const codes = boundTo(binds, device, id);
      const chip = (code: string | number | null) => {
        const on = waiting?.id === id && waiting.old === code;
        if (on && code !== null) return h('span', { class: 'bind-edit' }, h('button', { type: 'button', class: 'bind on' }, 'Press…'),
          h('button', { type: 'button', class: 'bind', onclick: () => { stop(); unbind(binds, device, id, code); commit(); render(); } }, 'Remove'));
        return h('button', { type: 'button', class: `bind${on ? ' on' : ''}`, 'aria-label': code === null ? `Add to ${name}` : `${name}: ${codeName(code)}, change`, onclick: () => listen(id, code) },
          on ? 'Press…' : code === null ? '+' : codeName(code));
      };
      return h('div', { class: 'bind-row' }, h('span', {}, name), h('div', { class: 'bind-keys' },
        codes.length ? null : h('span', { class: 'note' }, 'Not set'), ...codes.map(chip), codes.length < MAX_BINDS ? chip(null) : null));
    }));
  };
  render();
  return { el, stop };
}
