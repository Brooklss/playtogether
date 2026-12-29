/** Dialog: scan the code with a phone, and the phone is a controller. */
import { h } from './dom';
import { qrOf } from './invite';
import { lanInfo } from '../net/lanTransport';
import type { PadHost } from '../pads/host';
import { PAD_COLORS } from '../pads/wire';

/** The address a phone opens. */
export function padLink(code: string): string {
  const url = new URL('pad.html', lanInfo()?.url ?? new URL(import.meta.env.BASE_URL, location.href));
  url.searchParams.set('s', code);
  const net = new URLSearchParams(location.search).get('net');
  if (net) url.searchParams.set('net', net);
  return url.toString();
}

export function openPads(root: HTMLElement, host: PadHost, ready: Promise<unknown>) {
  if (root.querySelector('.pads')) return;
  const back = h('div', { class: 'modal-back' }), list = h('div', { class: 'pads-list' }), note = h('div', { class: 'note', role: 'status' });
  const qr = h('div', { class: 'qr-slot' }), link = padLink(host.code);
  void qrOf(link, 'QR code: open the controller on your phone').then((el) => qr.replaceChildren(el), () => {});
  const draw = () => {
    if (!back.isConnected && drawn) return;
    drawn = true;
    list.replaceChildren(...host.list().map((p) => h('div', { class: 'player', style: `--c:${PAD_COLORS[p.n - 1]}` }, h('span', { class: 'dot' }, String(p.n)), h('span', { class: 'name' }, p.name), h('span', { class: 'lamp lit' }))));
  };
  let drawn = false;
  host.onChange = draw;
  const close = () => back.remove();
  // A page on this computer only (npm run dev) gives an address no phone can open.
  const alone = !lanInfo() && /^(localhost|127\.|\[::1\])/.test(location.hostname);
  if (alone) note.textContent = 'This page only exists on this computer, so a phone cannot open it. Start the Wi-Fi version (npm run lan) and open the address it prints.';
  ready.catch(() => { note.textContent = 'Could not open a connection for phones. Check your network and try again.'; });
  back.append(h('div', { class: 'panel modal pads' },
    h('div', { class: 'modal-head' }, h('h2', {}, 'Use a phone as your controller'), h('button', { class: 'icon-btn', 'aria-label': 'Close', title: 'Close', onclick: close }, '\u2715')),
    h('div', { class: 'pads-main' }, qr,
      h('ol', {},
        h('li', {}, 'Scan the code with the phone’s camera. No app needed.'),
        h('li', {}, 'Hold the phone sideways.'),
        h('li', {}, 'Up to four phones can join. Two phones can fight on this one screen.'))),
    h('div', { class: 'note' }, 'Or open this on the phone:'), h('div', { class: 'pads-url' }, link),
    list, note));
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  root.append(back);
  draw();
}
