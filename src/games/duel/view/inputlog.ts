/** Training: the last few inputs exactly as the game read them, as key caps, with how long each was held and the move it became. */
import { h } from '../../../platform/ui/dom';
import { unpackInput } from '../sim/types';
import { dirKey, key, type SideKeys } from './hudkeys';

const ROWS = 7;
/** Pressing two buttons "together" may take a tick or two: changes this close go on one line. */
const JOIN = 2;
const BUTTONS = ['light', 'heavy', 'special', 'block'] as const;

export const INPUTLOG_CSS = `
.dl-log { position:absolute; right:var(--er); top:118px; width:172px; display:flex; flex-direction:column; gap:3px; pointer-events:none; font-family:var(--display); font-size:14px; color:#fff; }
.dl-log > div { display:flex; align-items:center; gap:4px; min-height:27px; padding:2px 7px 2px 5px; border-radius:3px; background:rgba(10,12,16,.72); }
.dl-log > div:not(:first-child) { opacity:.72; } .dl-log .dl-key { font-size:13px; }
.dl-log em { flex:1; min-width:0; padding-left:3px; font-style:normal; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } .dl-log u { text-decoration:none; color:#c5ccd6; font-size:12.5px; font-variant-numeric:tabular-nums; }
@media (max-width:700px) { .dl-log { top:auto; bottom:236px; width:150px; } .dl-log > div:nth-child(n+4) { display:none; } }
@media (max-height:520px) and (min-width:560px) { .dl-log { top:66px; width:150px; } .dl-log > div:nth-child(n+4) { display:none; } }
`;

export class InputLog {
  private root = h('div', { class: 'dl-log', 'aria-hidden': 'true' });
  private was = 0; private age = 0; private bits = 0;
  private name: HTMLElement | null = null; private count: HTMLElement | null = null;
  constructor(parent: HTMLElement) { parent.append(this.root); }

  /** One tick of input, packed. */
  tick(now: number, keys: SideKeys | null) {
    this.age++;
    if (this.count && this.bits && this.age % 4 === 0 && this.age < 600) this.count.textContent = String(this.age);
    if (now === this.was) return;
    const more = now & ~this.was;
    this.was = now;
    if (!more) { if (!now) { if (this.count) this.count.textContent = String(this.age); this.bits = 0; } return; }
    const join = this.age <= JOIN && this.bits && this.root.firstElementChild;
    const all = join ? this.bits | now : now;
    const row = h('div', {}, ...this.caps(all, keys), this.name = h('em'), this.count = h('u', {}, '1'));
    if (join) join.replaceWith(row); else { this.root.prepend(row); this.age = 0; }
    this.bits = all;
    while (this.root.childElementCount > ROWS) this.root.lastElementChild!.remove();
  }
  /** What came of it. */
  note(move: string) { if (this.name) this.name.textContent = move; }

  private caps(bits: number, k: SideKeys | null) {
    const i = unpackInput(bits), out: HTMLElement[] = [];
    if (i.x) out.push(dirKey(i.x < 0 ? 'left' : 'right', k));
    if (i.up) out.push(dirKey('up', k)); if (i.down) out.push(dirKey('down', k));
    for (const b of BUTTONS) if (i[b]) out.push(key(b, k ? k.keys[b] : b));
    return out;
  }
  dispose() { this.root.remove(); }
}
