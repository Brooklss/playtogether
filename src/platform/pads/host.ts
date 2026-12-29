/** The screen's side of phones as controllers: opens a room for them, gives each a seat, and tells them which buttons to show. */
import type { Transport } from '../net/transport';
import { addPhone, removePhone, type VirtualPad } from './virtual';
import { MENU_LAYOUT, makeScreenCode, padRoom, readState, type PhoneLayout } from './wire';

export const MAX_PHONES = 4;
interface Phone { key: string; name: string; seat: number; pad: VirtualPad }

export class PadHost {
  readonly code: string;
  /** By connection. */
  private phones = new Map<string, Phone>();
  /** Seats stay with a phone that comes back. */
  private seats = new Map<string, number>();
  private layout: PhoneLayout = MENU_LAYOUT;
  private sent = JSON.stringify(MENU_LAYOUT);
  onChange: () => void = () => {};
  onJoin: (name: string, n: number) => void = () => {};
  onLeave: (name: string) => void = () => {};

  constructor(private net: Transport, code?: string) {
    this.code = code ?? makeScreenCode();
    net.onMessage('sys', (m, from) => this.hear(m, from));
    net.onMessage('bin', (m, from) => { const s = readState(m); if (s) this.phones.get(from)?.pad.receive(s); });
    net.onPeerLeave((id) => this.drop(id, true));
  }

  open() { return this.net.join(padRoom(this.code)); }
  list() { return [...this.phones.values()].sort((a, b) => a.seat - b.seat).map((p) => ({ name: p.name, n: p.seat + 1 })); }

  private hear(m: unknown, from: string) {
    const o = (m && typeof m === 'object' ? m : {}) as { t?: unknown; key?: unknown; name?: unknown };
    if (o.t !== 'hello' || typeof o.key !== 'string' || !o.key || o.key.length > 40) return;
    const key = o.key, name = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 16) : 'Phone';
    const known = this.phones.get(from);
    if (known) { this.seatOf(from, known.seat); return; }
    // The same phone again after a refresh: its old connection may not have been missed yet.
    for (const [id, p] of this.phones) if (p.key === key) this.drop(id, false);
    const taken = new Set([...this.phones.values()].map((p) => p.seat)), old = this.seats.get(key);
    const seat = old !== undefined && !taken.has(old) ? old : [...Array(MAX_PHONES).keys()].find((i) => !taken.has(i));
    if (seat === undefined) { this.net.send('sys', { t: 'full' }, from); return; }
    this.seats.set(key, seat);
    const pad = addPhone(key, seat, (s, ms) => { if (ms > 0) this.net.send('bin', { buzz: [Math.round(s * 100) / 100, Math.min(600, Math.round(ms))] }, from); });
    this.phones.set(from, { key, name, seat, pad });
    this.seatOf(from, seat);
    if (old === undefined) this.onJoin(name, seat + 1);
    this.onChange();
  }

  private seatOf(id: string, seat: number) { this.net.send('sys', { t: 'seat', n: seat + 1, layout: this.layout }, id); }

  private drop(id: string, say: boolean) {
    const p = this.phones.get(id);
    if (!p) return;
    this.phones.delete(id);
    removePhone(p.key);
    if (say) this.onLeave(p.name);
    this.onChange();
  }

  /** The buttons that make sense now. Cheap to call with the same ones again. */
  show(layout: PhoneLayout) {
    const text = JSON.stringify(layout);
    if (text === this.sent) return;
    this.sent = text; this.layout = layout;
    for (const [id, p] of this.phones) this.seatOf(id, p.seat);
  }

  async close() { for (const id of [...this.phones.keys()]) this.drop(id, false); await this.net.leave(); }
}
