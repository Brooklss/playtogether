/**
 * Crownbreakers HUD (plain DOM over the canvas), built like the graphics of a
 * live title fight: the scorebug (names, faces, health with a delayed damage
 * ghost, round lamps, clock, Crown meter, powers, style), combo and call-out
 * straps, title cards, the tale of the tape, the result card, the move list
 * and a first-time controls hint. It only writes to the page when a value
 * changes, reads no layout while the fight runs, and animates with transform
 * and opacity only (see hudfx.ts).
 */
import { h } from '../../../platform/ui/dom';
import { ROSTER as FIGHTERS, STYLES } from '../config/fighters';
import { CARDS_CSS, FightStats, resultCard, resultIn, taleCard, taleIn, TitleCard, type MoveTable, type ResultInfo, type TaleExtra } from './hudcards';
import { face } from './hudface';
import { play, pop, screenSize, wipeIn } from './hudfx';
import { key as keyCap, KEY_CSS } from './hudkeys';
import { INPUTLOG_CSS } from './inputlog';
import { Led } from './hudled';
import { HudPlus, PLUS_CSS } from './hudplus';
import { HUD_CSS } from './hudstyle';
import { PRACTICE_CSS } from './practice';
import { MAX_METER, TICK_RATE, type DuelEvent, type DuelState, type MoveDef, type MoveSlot } from '../sim/types';

/** Who plays one side, for the name plates. */
export interface SideInfo extends TaleExtra {
  fighter: number;
  /** Shown in the small coloured tag: 'You', 'P2', 'CPU' or a player's name. */
  tag: string;
  /** Used in "<name> wins": the player's name, or the fighter's for the computer. */
  winnerName: string;
}

/** One column of the move list. */
export interface MoveListColumn {
  fighter: number;
  heading: string;
  moves: Record<MoveSlot, MoveDef> | null;
  /** Control labels: light, heavy, special, block, move, jump, crouch. */
  keys: Record<'move' | 'jump' | 'crouch' | 'light' | 'heavy' | 'special' | 'block', string>;
  /** Two lists side by side: names and inputs only. */
  compact?: boolean;
}

/**
 * The move list, section by section: the moves of a row (a string shows all of
 * its strikes), how it is done, and a remark. The simulation decides; keep
 * this in step with it. In the inputs, Light, Heavy, Special and Block become
 * coloured buttons.
 */
interface Row { slots: MoveSlot[]; how: string; note?: string; name?: string }
const STAGE = 'The stage and the crowd';
const LEFT: [string, Row[]][] = [
  ['Strings', [
    { slots: ['light', 'light2', 'light3'], how: 'Light , Light , Light' },
    { slots: ['heavy', 'heavy2'], how: 'Heavy , Heavy' },
    { slots: [], name: 'Air string', how: 'Up , Light , Light , Heavy', note: 'After a hit that launches the rival: jump after them.' },
  ]],
  ['Strikes', [
    { slots: ['forwardLight'], how: 'Toward + Light' },
    { slots: ['forwardHeavy'], how: 'Toward + Heavy', note: 'Slow. Breaks a guard.' },
    { slots: ['dashAttack'], how: 'Dash , Light or Heavy' },
    { slots: ['crouchLight'], how: 'Down + Light' },
    { slots: ['crouchHeavy'], how: 'Down + Heavy' },
    { slots: ['airLight'], how: 'In the air: Light' },
    { slots: ['airHeavy'], how: 'In the air: Heavy' },
  ]],
  ['Throws, up close', [
    { slots: ['throw'], how: 'Toward + Heavy' },
    { slots: ['backThrow'], how: 'Away + Heavy' },
  ]],
  [STAGE, [
    { slots: [], name: 'Pick up, throw', how: 'Light + Heavy', note: 'Next to an object. Then Light throws it straight, Heavy high.' },
    { slots: [], name: 'Set off', how: 'Light or Heavy', note: 'Strike a barrel or canister: it slides off and blows up.' },
    { slots: [], name: 'Taunt', how: 'Light + Heavy', note: 'With nothing near. Fills the meter if nobody stops you.' },
    { slots: [], name: 'Clash', how: 'Light Heavy', note: 'When two heavy blows meet: mash both to win the shove.' },
  ]],
];
const RIGHT: [string, Row[]][] = [
  ['Defence', [
    { slots: [], name: 'Parry', how: 'Block', note: 'Tap it just before a hit lands. The attacker staggers.' },
    { slots: [], name: 'Dodge', how: 'Down , Down', note: 'Slips through an attack.' },
    { slots: [], name: 'Throw escape', how: 'Heavy', note: 'As soon as you are grabbed.' },
    { slots: [], name: 'Dash', how: 'Left , Left or Right , Right' },
    { slots: [], name: 'Burst', how: 'Block + Special', note: 'While being hit. Throws the rival off. Costs half the Crown meter, once a round.' },
  ]],
  ['Powers', [
    { slots: ['special1'], how: 'Special' },
    { slots: ['special2'], how: 'Left or Right + Special' },
    { slots: ['crownArt'], how: 'Down + Special', note: 'Needs a full Crown meter.' },
  ]],
];

const HINT_KEY = 'crownbreakers.hintSeen';

interface SideUi {
  el: HTMLElement; face: HTMLElement; name: HTMLElement; title: HTMLElement; tag: HTMLElement;
  bar: HTMLElement; fill: HTMLElement; ghost: HTMLElement; lamps: HTMLElement; meter: HTMLElement; meterFill: HTMLElement;
  combo: HTMLElement; comboIn: HTMLElement; comboN: HTMLElement; comboL: HTMLElement; comboD: HTMLElement;
  call: HTMLElement; callText: HTMLElement;
  ghostV: number; ghostHold: number; comboShown: number; comboTimer: number;
  /** The rival's health just before this combo, and on the last frame; damage so far. */
  base: number; rivalHp: number; dealt: number;
  callLeft: number; next: { text: string; dim: boolean } | null;
}
/** How long a call-out stays, and how long it is safe from the next one. */
const CALL = 0.75, CALL_MIN = 0.3;
const TONE = ['', 'mid', 'low'];

export class DuelHud {
  readonly root: HTMLDivElement;
  private sides: SideUi[] = [];
  private led = new Led(2);
  private round = h('div', { class: 'rd' }, 'Round 1');
  private clock = h('div', { class: 'dl-clock' }, h('div', { class: 'win' }, this.led.el), this.round);
  private title = new TitleCard();
  private tale: HTMLElement | null = null;
  private stats = new FightStats();
  private live = h('span', {}, 'Crown Circuit');
  private rec = h('div', { class: 'dl-rec' }, h('i'), h('i'), h('i'), h('i'), h('b', {}, 'Rec'));
  private moves = h('div', { class: 'dl-moves panel console' });
  private movesPinned = false;
  private hint: HTMLElement | null = null;
  private hintWaits = false;
  private hintTimer: ReturnType<typeof setTimeout> | null = null;
  private panel: HTMLElement | null = null;
  private btns: HTMLElement;
  private fighters: [number, number] = [0, 0];
  private names: [string, string] = ['', ''];
  private extra: [TaleExtra, TaleExtra] = [{}, {}];
  private tables: [MoveTable, MoveTable] = [null, null];
  private roundsToWin = 2;
  private phase = '';
  /** Powers, style, clash, finale and object labels. */
  readonly plus: HudPlus;
  /** What is on screen now, so nothing is written to the page twice. */
  private shown: Record<string, string | number | boolean> = {};

  constructor(parent: HTMLElement, onMovesButton: () => void) {
    const top = h('div', { class: 'dl-top' });
    this.root = h('div', { class: 'dl-hud' }, h('style', {}, HUD_CSS + KEY_CSS + CARDS_CSS + PLUS_CSS + PRACTICE_CSS + INPUTLOG_CSS), this.rec, top,
      h('div', { class: 'dl-rotate', 'aria-hidden': 'true' }, h('i', {}), 'Turn your phone sideways'));
    this.plus = new HudPlus(this.root, (side, text, dim) => this.callout(side, text, dim));
    const mkSide = (i: 0 | 1) => {
      const p = `p${i + 1}`;
      const name = h('b'), title = h('small'), tag = h('span', { class: 'tag' }), pic = h('div', { class: 'dl-face' }), lamps = h('div', { class: 'dl-lamps' });
      const fill = h('div', { class: 'fill' }), ghost = h('div', { class: 'ghost' });
      const bar = h('div', { class: 'dl-bar' }, h('div', { class: 'off' }), ghost, fill, h('div', { class: 'segs' }), h('div', { class: 'pane' }));
      const meterFill = h('div', { class: 'mf' });
      const meter = h('div', { class: 'dl-meter' }, h('span', { class: 'cap' }, 'Crown'), h('div', { class: 'mb' }, meterFill, h('div', { class: 'ms' })), h('div', { class: 'rdy' }, 'Crown Art', h('span', {}, ' ready')));
      const el = h('div', { class: `dl-side ${p}` },
        h('div', { class: 'dl-con' }, pic,
          h('div', { class: 'dl-rig' }, h('div', { class: 'dl-strap' }, name, title, tag, lamps), bar, h('div', { class: 'dl-sub' }, meter, this.plus.powersOf(i))),
          h('div', { class: 'dl-warn' })),
        this.plus.styleOf(i));
      const comboN = h('b', { class: 'n' }), comboL = h('span', {}, 'Hits'), comboD = h('i');
      const comboIn = h('div', { class: 'in' }, comboN, h('div', { class: 'd' }, comboL, comboD)), combo = h('div', { class: `dl-combo ${p}` }, comboIn);
      const callText = h('u'), call = h('div', { class: `dl-call ${p}` }, h('div', { class: 'clip' }, callText));
      this.sides.push({ el, face: pic, name, title, tag, bar, fill, ghost, lamps, meter, meterFill, combo, comboIn, comboN, comboL, comboD, call, callText, callLeft: 0, next: null, ghostV: 1, ghostHold: 0, comboShown: 0, comboTimer: 0, base: 0, rivalHp: 0, dealt: 0 });
      return el;
    };
    top.append(mkSide(0), this.clock, mkSide(1));
    this.btns = h('div', { class: 'dl-btns' },
      h('button', { type: 'button', onclick: (e: MouseEvent) => { (e.currentTarget as HTMLElement).blur(); onMovesButton(); } }, 'Moves', keyCap('', 'Tab')));
    this.root.append(this.sides[0].combo, this.sides[1].combo, this.sides[0].call, this.sides[1].call, h('div', { class: 'dl-live' }, h('b', {}, 'Live'), this.live), this.title.el, this.btns, this.moves);
    parent.appendChild(this.root);
  }

  private put(key: string, value: string | number | boolean, apply: (v: any) => void) {
    if (this.shown[key] === value) return false;
    this.shown[key] = value;
    apply(value);
    return true;
  }

  /** Names, titles and lamps for a new match. */
  setup(sides: [SideInfo, SideInfo], roundsToWin: number, moves: [MoveTable, MoveTable] = [null, null]) {
    this.plus.setup(moves);
    this.tables = moves;
    this.roundsToWin = roundsToWin;
    this.fighters = [sides[0].fighter, sides[1].fighter];
    this.names = [sides[0].winnerName, sides[1].winnerName];
    this.extra = sides;
    sides.forEach((s, i) => {
      const ui = this.sides[i], f = FIGHTERS[s.fighter];
      ui.face.replaceChildren(face(s.fighter));
      ui.name.textContent = f?.name ?? '?';
      ui.title.textContent = f?.title ?? '';
      ui.tag.textContent = s.tag;
      ui.tag.style.display = s.tag ? '' : 'none';
      ui.lamps.replaceChildren(...Array.from({ length: roundsToWin }, () => h('i')));
      ui.ghostV = 1;
      ui.comboShown = ui.comboTimer = ui.rivalHp = 0;
      ui.combo.classList.remove('is-up');
      this.hush(ui);
    });
    this.live.textContent = this.endless ? 'Training' : 'Crown Circuit';
    this.shown = {};
  }

  /** Practice: the clock stands still. */
  endless = false;

  /** Refresh from the simulation state. `project` maps a stage point to screen pixels. */
  frame(state: DuelState, dt: number, project: ((x: number, y: number) => { x: number; y: number }) | null) {
    this.stats.watch(state);
    this.plus.frame(state, project);
    if (state.phase !== this.phase) this.phaseChanged(state);
    if (this.tale && state.phaseTicks > 82) this.dropTale();
    const secs = Math.max(0, Math.ceil(state.timer / TICK_RATE));
    this.put('clock', this.endless ? '--' : secs, (v) => this.led.set(String(v)));
    this.put('clockc', secs <= 0 ? 'out' : secs <= 10 && state.phase === 'fight' && !this.endless ? 'warn' : '', (c) => (this.clock.className = `dl-clock ${c}`));
    const last = this.roundsToWin - 1, final = last > 0 && state.fighters[0].wins >= last && state.fighters[1].wins >= last;
    this.put('round', this.endless ? -1 : final ? -2 : state.round, (v) => (this.round.textContent = v === -1 ? 'Training' : v === -2 ? 'Final' : `Round ${v}`));

    for (let i = 0; i < 2; i++) {
      const f = state.fighters[i], ui = this.sides[i];
      const frac = f.maxHealth > 0 ? Math.max(0, Math.min(1, f.health / f.maxHealth)) : 0;
      const fr = Math.round(frac * 500) / 500;
      this.put(i ? 'hp1' : 'hp0', fr, (v) => (ui.fill.style.transform = `scaleX(${v})`));
      this.put(i ? 'tone1' : 'tone0', frac < 0.25 ? 2 : frac < 0.5 ? 1 : 0, (v) => { ui.bar.className = `dl-bar ${TONE[v]}`; });
      this.put(i ? 'low1' : 'low0', frac > 0 && frac < 0.25, (v) => ui.el.classList.toggle('low', v));
      // The damage ghost waits a moment, then slides down to the real value.
      if (fr >= ui.ghostV) { ui.ghostV = fr; ui.ghostHold = 0.5; }
      else if ((ui.ghostHold -= dt) <= 0) ui.ghostV = Math.max(fr, ui.ghostV - dt * 0.7);
      this.put(i ? 'gh1' : 'gh0', Math.round(ui.ghostV * 500) / 500, (v) => (ui.ghost.style.transform = `scaleX(${v})`));

      this.put(i ? 'wins1' : 'wins0', f.wins, (w) => [...ui.lamps.children].forEach((p, k) => { const lit = k < w; if (lit && !p.classList.contains('on')) pop(p, 1.9, 420); p.classList.toggle('on', lit); }));
      const m = Math.max(0, Math.min(1, f.meter / MAX_METER));
      this.put(i ? 'm1' : 'm0', Math.round(m * 100) / 100, (v) => (ui.meterFill.style.transform = `scaleX(${v})`));
      this.put(i ? 'mr1' : 'mr0', m >= 1, (r) => ui.meter.classList.toggle('ready', r));
      this.combo(i, state, dt);

      if (ui.callLeft > 0) {
        ui.callLeft -= dt;
        if (ui.next && ui.callLeft < CALL - CALL_MIN) { const n = ui.next; ui.next = null; this.showCall(i, n.text, n.dim); }
        if (ui.callLeft <= 0) this.hush(ui);
        else if (project) {
          // Over the head of whoever it belongs to, reaching away from the rival so that two never cover each other.
          const p = project(f.x, f.y + 2.3), out = f.x <= state.fighters[1 - i].x ? -80 : -20, low = screenSize.w < 700 ? 150 : 126, min = Math.max(i || this.plus.left < 40 ? 0 : this.plus.left, 0) + 100;
          const x = Math.round(Math.max(min, Math.min(screenSize.w - 100, p.x)) / 2) * 2, y = Math.round(Math.max(low, p.y) / 2) * 2;
          this.put(i ? 'cc1' : 'cc0', x * 65536 + y * 2 + (out === -80 ? 1 : 0), () => (ui.call.style.transform = `translate(${x}px, ${y}px) translate(${out}%, -100%)`));
        }
      }
    }
    // Beside the training panel, not under it.
    this.put('dock', screenSize.w >= 700 ? Math.round(this.plus.left) : 0, (v) => (this.sides[0].combo.style.transform = v ? `translateX(${v}px)` : ''));
  }

  /** The combo strap under the scorebug of whoever is landing the hits; when it ends, it says what it was worth. */
  private combo(i: number, state: DuelState, dt: number) {
    const ui = this.sides[i], n = state.fighters[i].combo, hp = state.fighters[1 - i].health;
    if (n >= 1) {
      if (ui.comboShown === 0 || n < ui.comboShown) { ui.base = Math.max(ui.rivalHp, hp); ui.comboShown = n; ui.dealt = 0; }
      ui.dealt = Math.max(ui.dealt, Math.round(ui.base - hp));
      if (n >= 2) {
        ui.comboTimer = 1.1;
        if (this.put(i ? 'cn1' : 'cn0', n, (v) => (ui.comboN.textContent = String(v)))) { this.put(i ? 'cl1' : 'cl0', 'Hits', (v) => (ui.comboL.textContent = v)); pop(ui.comboN, 1.16, 130); }
        this.put(i ? 'cd1' : 'cd0', ui.dealt, (v) => (ui.comboD.textContent = `${v} damage`));
      }
      ui.comboShown = n;
    } else if (ui.comboShown > 0) {
      if (ui.comboShown >= 2) { ui.comboTimer = 1.25; this.put(i ? 'cl1' : 'cl0', 'Hit combo', (v) => (ui.comboL.textContent = v)); this.put(i ? 'cn1' : 'cn0', 0, () => { /* the next combo counts afresh */ }); }
      ui.comboShown = 0;
    } else if (ui.comboTimer > 0) ui.comboTimer -= dt;
    ui.rivalHp = hp;
    if (this.put(i ? 'cs1' : 'cs0', ui.comboTimer > 0, (v) => ui.combo.classList.toggle('is-up', v)) && ui.comboTimer > 0) play(ui.comboIn, [{ transform: `translateX(${i ? 40 : -40}px)` }, { transform: 'none' }], 160);
  }

  private phaseChanged(state: DuelState) {
    this.phase = state.phase;
    if (state.phase !== 'intro') this.dropTale();
    if (state.phase === 'fight' && this.hintWaits && this.hint) {
      this.hintWaits = false;
      this.hint.classList.remove('wait');
      this.hintTimer = setTimeout(() => this.hideHint(), 9000);
    }
    const film = state.phase === 'finale' || (state.phase === 'ko' && this.rec.classList.contains('on'));
    this.rec.classList.toggle('on', film);
  }

  private dropTale() {
    const el = this.tale;
    this.tale = null;
    if (!el) return;
    this.root.classList.remove('taping');
    const a = play(el, [{ opacity: 1 }, { opacity: 0 }], 120);
    if (a) a.onfinish = () => el.remove(); else el.remove();
  }

  /** Call-outs for what just happened, over the fighter they belong to. */
  events(list: readonly DuelEvent[], state: DuelState) {
    if (!list.length) return;
    this.stats.watch(state);
    this.plus.events(list, state);
    for (const e of list) {
      this.stats.event(e);
      if (e.type === 'hit') { if (e.counter && !e.blocked) this.callout(e.by, 'Counter'); }
      else if (e.type === 'parry') this.callout(state.fighters[e.by].state === 'stagger' && state.fighters[1 - e.by].state !== 'stagger' ? 1 - e.by : e.by, 'Parry');
      else if (e.type === 'guardBreak') this.callout(e.who, 'Guard broken');
      else if (e.type === 'round') for (const ui of this.sides) { ui.comboTimer = ui.comboShown = 0; this.hush(ui); }
    }
  }

  /** A small strap over a fighter. A new one waits until the last could be read; a third replaces the one waiting. */
  callout(side: number, text: string, dim = false) {
    const ui = this.sides[side];
    if (ui.callLeft > CALL - CALL_MIN) { if (ui.callText.textContent !== text) ui.next = { text, dim }; } else this.showCall(side, text, dim);
  }
  private showCall(side: number, text: string, dim: boolean) {
    const ui = this.sides[side];
    ui.callText.textContent = text;
    ui.call.className = `dl-call p${side + 1} is-up${dim ? ' dim' : ''}`;
    ui.callLeft = CALL;
    wipeIn(ui.callText, side ? -1 : 1, 130);
  }
  private hush(ui: SideUi) { ui.callLeft = 0; ui.next = null; ui.call.classList.remove('is-up'); }

  /** A title card. `sub` is an optional line under it. */
  announce(big: string, sub = '', color = '#fff', ms = 1400, as?: 'low' | 'champ') {
    if (this.endless) { if (big === 'Round 1') { big = 'Training'; sub = 'Take all the time you need'; } else if (big === 'Fight!') return; }
    else if (big === 'Round 1') {
      this.dropTale();
      this.tale = taleCard(this.fighters, this.tables, this.extra);
      this.root.appendChild(this.tale);
      this.root.classList.add('taping');
      taleIn(this.tale);
    }
    // One message at a time: the card takes over from whatever was being called.
    if (big !== 'Clash!') for (const ui of this.sides) this.hush(ui);
    this.title.show(big, sub, color, ms, as);
  }

  clearAnnounce() {
    this.title.stop();
    this.dropTale();
    this.phase = '';
  }

  // ------------------------------------------------------------------ move list

  buildMoves(cols: MoveListColumn[], extra: string) {
    const close = h('button', { class: 'close', type: 'button', onclick: () => this.toggleMoves(false) }, 'Close');
    const colEls = cols.map((c) => {
      const f = FIGHTERS[c.fighter], style = STYLES[f.id];
      const row = (r: Row) => {
        const info = r.slots[0] === 'special1' ? f.special1 : r.slots[0] === 'special2' ? f.special2 : r.slots[0] === 'crownArt' ? f.crownArt : null;
        const defs = r.slots.map((s) => (c.moves as Partial<Record<MoveSlot, MoveDef>> | null)?.[s]).filter((m): m is MoveDef => !!m);
        const name = r.name ?? (defs.length ? defs.map((m) => m.name).join(', ') : info?.name ?? '–');
        const again = defs[0]?.recharge ? `Recharges in ${(defs[0].recharge / TICK_RATE).toFixed(1).replace('.0', '')} s.` : '';
        const note = [info?.blurb, r.note, again].filter(Boolean).join(' '), damage = defs.reduce((a, m) => a + m.damage, 0);
        return h('tr', { class: r.slots[0] === 'crownArt' ? 'ca' : info ? 'sp' : '' },
          h('td', {}, h('b', {}, name), note ? h('small', {}, note) : null),
          h('td', { class: 'k' }, ...chips(r.how)),
          h('td', { class: 'd' }, damage ? String(damage) : ''));
      };
      // What only some heroes can do, under the powers.
      const own: Row[] = f.wallKick ? [{ slots: [], name: 'Wall kick', how: 'Up + Away', note: 'In the air against the edge of the stage: pushes off it, once per jump.' }] : [];
      const part = (secs: [string, Row[]][]) => h('div', {}, ...secs.flatMap(([title, rows]) => [h('h4', {}, title), h('table', {}, h('tbody', {}, ...(title === 'Powers' ? [...rows, ...own] : rows).map(row)))]));
      const key = (name: string, k: string) => h('span', {}, h('span', { class: `chip ${name.toLowerCase()}` }, name), ...(k === name ? [] : touch ? [k] : k.split(/ \/ | /).map((x) => keyCap('', x))));
      const touch = c.keys.light === 'Light';
      return h('div', {},
        h('div', { class: 'head' }, h('h2', {}, f.name), h('span', { class: 'style' }, h('b', {}, style?.name ?? ''), h('em', {}, c.compact ? c.heading : style?.blurb ?? ''))),
        h('div', { class: 'legend' },
          ...(touch ? [] : [key('Light', c.keys.light), key('Heavy', c.keys.heavy), key('Special', c.keys.special), key('Block', c.keys.block)]),
          key('Move', c.keys.move), key('Jump', c.keys.jump), key('Down', c.keys.crouch)),
        h('div', { class: 'secs' }, part(LEFT.filter(([t]) => t !== STAGE)), part(c.compact ? RIGHT.filter(([t]) => t === 'Powers') : [...RIGHT, ...LEFT.filter(([t]) => t === STAGE)])));
    });
    this.moves.replaceChildren(close, h('div', { class: `cols${cols.length > 1 ? ' two' : ''}` }, ...colEls),
      // Two lists side by side share one line for what everybody can do.
      cols.some((c) => c.compact) ? h('div', { class: 'both' }, ...[...RIGHT[0][1], ...(LEFT.find(([t]) => t === STAGE)?.[1] ?? [])].map((r) => h('span', {}, h('b', {}, r.name ?? ''), ...chips(r.how), r.note ? `: ${r.note}` : ''))) : '',
      extra ? h('div', { class: 'ctl' }, extra) : '');
  }

  /** The "Moves" button and Esc-free close button pin the list open. */
  toggleMoves(open = !this.movesPinned) {
    this.movesPinned = open;
  }

  /** The key that shows the list, for whatever is being played with ('' = none to name). */
  movesKey(label: string) { this.put('mkey', label, (v) => this.btns.querySelector('.dl-key')?.replaceWith(...(v ? [keyCap('', v)] : [h('span', { class: 'dl-key', style: 'display:none' })]))); }

  /** Called every frame: open while Tab is held or while pinned. */
  setMovesOpen(held: boolean) {
    this.put('moves', held || this.movesPinned, (v) => this.moves.classList.toggle('is-up', v));
  }

  // ------------------------------------------------------------------ first-time hint

  /** Show the controls once per browser (or always when `force`). */
  showHint(lines: [string, string][], title: string, force = false) {
    let seen = false;
    try { seen = localStorage.getItem(HINT_KEY) === '1'; } catch { /* private mode */ }
    if (seen && !force) return;
    try { localStorage.setItem(HINT_KEY, '1'); } catch { /* ignore */ }
    this.hideHint();
    this.hint = h('div', { class: 'dl-hint wait', onclick: () => this.hideHint() },
      h('h3', {}, title),
      h('div', { class: 'grid' }, ...lines.map(([k, v]) => h('span', {}, h('b', {}, k), v))));
    this.root.appendChild(this.hint);
    this.hintWaits = true; // shown when the fight starts, see `frame`
  }

  hideHint() {
    this.hintWaits = false;
    if (this.hintTimer) clearTimeout(this.hintTimer);
    this.hintTimer = null;
    const el = this.hint;
    this.hint = null;
    if (!el) return;
    el.classList.add('gone');
    setTimeout(() => el.remove(), 450);
  }

  // ------------------------------------------------------------------ match end

  showMatchEnd(o: ResultInfo) {
    this.hidePanel();
    this.hideHint();
    this.title.stop();
    for (const ui of this.sides) { ui.comboTimer = 0; this.hush(ui); }
    this.panel = resultCard(o, this.stats, this.names, this.fighters);
    this.root.appendChild(this.panel);
    resultIn(this.panel);
    this.btns.style.display = 'none';
  }

  hidePanel() {
    this.panel?.remove();
    this.panel = null;
    this.btns.style.display = '';
  }

  get panelOpen() {
    return !!this.panel;
  }

  dispose() {
    this.title.stop();
    if (this.hintTimer) clearTimeout(this.hintTimer);
    this.root.remove();
  }
}

/** An input written out, with its buttons as coloured chips. */
function chips(how: string): (Node | string)[] {
  return how.split(/(Light|Heavy|Special|Block)/).filter(Boolean).map((t) => (/^(Light|Heavy|Special|Block)$/.test(t) ? h('span', { class: `chip ${t.toLowerCase()}` }, t) : t.replace(/ , /g, ', ')));
}
