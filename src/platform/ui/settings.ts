/** Settings dialog: graphics, audio, controls and network. */
import { h } from './dom';
import { saveSettings, type QualitySetting, type Settings } from '../storage';
import { controlsEditor } from './controls';
import { fightControls } from './fightcontrols';
import type { Input } from '../input/input';
import { checkNatTraversal } from '../net/onlineTransport';

export interface SettingsDeps {
  settings: Settings;
  input: Input;
  gpu: string;
  detected: string;
  onChange(): void;
}

function seg<T extends string | number>(values: [T, string][], current: T, set: (v: T) => void) {
  const wrap = h('div', { class: 'seg' });
  const render = (cur: T) => {
    wrap.replaceChildren(...values.map(([v, label]) => h('button', { class: v === cur ? 'on' : '', onclick: () => { set(v); render(v); } }, label)));
  };
  render(current);
  return wrap;
}

function slider(value: number, set: (v: number) => void) {
  const el = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value, style: `--v:${value}`, oninput: () => {
    el.style.setProperty('--v', el.value); // lights the fader's track up to the knob
    set(Number(el.value));
  } });
  return el;
}

function setting(label: string, control: HTMLElement, note?: string) {
  return h('div', {}, h('div', { class: 'setting' }, h('label', {}, label), control), note ? h('div', { class: 'note' }, note) : null);
}

export function openSettings(root: HTMLElement, d: SettingsDeps) {
  const s = d.settings;
  const commit = () => { saveSettings(s); d.onChange(); };
  const back = h('div', { class: 'modal-back' });
  const controls = controlsEditor(d.input, s.binds, commit);
  const fight = fightControls(d.input, s.fight, commit);
  const close = () => { controls.stop(); fight.stop(); back.remove(); };

  const netResult = h('div', { class: 'note' });
  const turnUrl = h('input', { type: 'text', placeholder: 'turn:relay.example.com:443', value: s.turnUrl });
  const turnUser = h('input', { type: 'text', placeholder: 'username', value: s.turnUsername });
  const turnCred = h('input', { type: 'text', placeholder: 'credential', value: s.turnCredential });
  const saveTurn = () => {
    s.turnUrl = turnUrl.value.trim();
    s.turnUsername = turnUser.value.trim();
    s.turnCredential = turnCred.value.trim();
    commit();
  };
  for (const i of [turnUrl, turnUser, turnCred]) i.addEventListener('change', saveTurn);

  const box = h('div', { class: 'panel modal settings' },
    h('div', { class: 'modal-head' }, h('h2', {}, 'Settings'), h('button', { class: 'icon-btn', 'aria-label': 'Close settings', title: 'Close', onclick: () => { saveTurn(); close(); } }, '\u2715')),
    h('h3', {}, 'Graphics'),
    setting('Quality', seg<QualitySetting>([['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']], s.quality, (v) => { s.quality = v; commit(); }),
      `Auto picked "${d.detected}" for your GPU (${d.gpu.slice(0, 60)}). Shadows and detail changes apply from the next race.`),
    setting('Target FPS', seg<number>([[30, '30'], [60, '60']], s.targetFps, (v) => { s.targetFps = v as 30 | 60; commit(); })),
    setting('Dynamic resolution', seg<string>([['on', 'On'], ['off', 'Off']], s.dynamicResolution ? 'on' : 'off', (v) => { s.dynamicResolution = v === 'on'; commit(); }),
      'Lowers the render resolution a little when the frame rate drops.'),
    setting('FPS counter', seg<string>([['on', 'Show'], ['off', 'Hide']], s.fpsCounter ? 'on' : 'off', (v) => { s.fpsCounter = v === 'on'; commit(); })),
    setting('Detailed stats', seg<string>([['on', 'Show'], ['off', 'Hide']], s.showFps ? 'on' : 'off', (v) => { s.showFps = v === 'on'; commit(); }), 'Toggle any time with F3.'),
    setting('Screen effects', seg<string>([['auto', 'Auto'], ['full', 'Full'], ['reduced', 'Reduced']], s.screenEffects ?? 'auto', (v) => { s.screenEffects = v as Settings['screenEffects']; commit(); }),
      'Camera kicks, flashes and screen shake. Auto follows your system\'s "reduce motion" setting; Full always shows them.'),
    h('h3', {}, 'Audio'),
    setting('Master', slider(s.masterVolume, (v) => { s.masterVolume = v; commit(); })),
    setting('Music', slider(s.musicVolume, (v) => { s.musicVolume = v; commit(); })),
    setting('Effects', slider(s.sfxVolume, (v) => { s.sfxVolume = v; commit(); })),
    h('h3', {}, 'Controls'),
    setting('Touch buttons', seg<string>([['auto', 'Auto'], ['on', 'On'], ['off', 'Off']], s.touchControls, (v) => { s.touchControls = v as Settings['touchControls']; commit(); })),
    h('h4', { class: 'game-keys' }, 'Turbo Trails'),
    controls.el,
    h('div', { class: 'note' }, 'Kindred Skies has its own keys, shown when you play.'),
    h('h4', { class: 'game-keys' }, 'Crownbreakers'),
    fight.el,
    h('h3', {}, 'Network'),
    h('div', { class: 'row' },
      h('button', { class: 'small', onclick: async () => {
        netResult.textContent = 'Testing…';
        const r = await checkNatTraversal();
        netResult.textContent = r === 'ok'
          ? '✅ Your network allows direct connections: the fastest kind.'
          : r === 'blocked'
            ? '👍 Your network blocks direct connections (common on mobile data and school Wi-Fi). Games still work: they go through the internet relays instead, with slightly more delay.'
            : '❌ This browser does not support WebRTC.';
      } }, 'Test my network'),
    ),
    netResult,
    h('div', { class: 'note' }, 'Nothing to set up here: if a direct connection is not possible, the game uses internet relays by itself. If you have your own TURN server, you can add it for a faster link.'),
    setting('TURN URL', turnUrl),
    setting('Username', turnUser),
    setting('Credential', turnCred),
    h('div', { class: 'modal-foot' }, h('button', { class: 'primary', onclick: () => { saveTurn(); close(); } }, 'Done')),
  );
  back.appendChild(box);
  back.addEventListener('click', (e) => { if (e.target === back) { saveTurn(); close(); } });
  root.appendChild(back);
}
