/** Everything about inviting friends: link, share sheet, WhatsApp, QR code. */
import { copyText, h } from './dom';
import { lanInfo } from '../net/lanTransport';

export function inviteLink(code: string): string {
  const url = new URL(lanInfo()?.url ?? location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', code);
  const net = new URLSearchParams(location.search).get('net');
  if (net) url.searchParams.set('net', net);
  return url.toString();
}

const TEXT = 'Come play with me! Open this and you are in:';

export function whatsappLink(code: string): string {
  return `https://wa.me/?text=${encodeURIComponent(`${TEXT} ${inviteLink(code)}`)}`;
}

/** Phones have a system share sheet; computers mostly don't, or a poor one. */
export function hasShareSheet(): boolean {
  return typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;
}

export async function shareInvite(code: string, toast: (m: string) => void) {
  const url = inviteLink(code);
  if (hasShareSheet()) {
    try {
      await navigator.share({ title: 'PlayTogether', text: TEXT, url });
      return;
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return; // closed the sheet
    }
  }
  toast((await copyText(url)) ? 'Link copied. Paste it to your friends!' : url);
}

export const inviteQr = (code: string) => qrOf(inviteLink(code), 'QR code of the invite link');

/** A QR code, drawn as one SVG path. */
export async function qrOf(text: string, label: string): Promise<HTMLElement> {
  const { default: qrcode } = await import('qrcode-generator');
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  const el = h('div', { class: 'qr', role: 'img', 'aria-label': label });
  el.innerHTML = `<svg viewBox="-2 -2 ${n + 4} ${n + 4}" shape-rendering="crispEdges"><rect x="-2" y="-2" width="${n + 4}" height="${n + 4}" fill="#fff"/><path d="${d}" fill="#0a0d14"/></svg>`;
  return el;
}
