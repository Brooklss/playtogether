/** Turns the drawn rooms of a level into one big tile grid plus a list of machines. */
import { T, type ChamberDef, type EntDef, type LevelDef } from './defs';

const TILE: Record<string, number> = { '#': T.ROCK, '=': T.METAL, '-': T.BRANCH, '^': T.THORN_UP, v: T.THORN_DOWN, '>': T.THORN_RIGHT, '<': T.THORN_LEFT, H: T.IVY, '%': T.BARK };

export interface Box { x: number; y: number; w: number; h: number }
export interface Placed { key: string; def: EntDef; box: Box }

export interface Chamber {
  def: ChamberDef;
  /** Room rectangle in tiles, y up. */
  box: Box;
  placed: Placed[];
  waters: Box[];
  hooks: { x: number; y: number }[];
  seeds: { x: number; y: number }[];
  /** Where digits stand in the drawing (used by the automatic play-through). */
  marks: Map<string, { x: number; y: number }>;
  /** Exit gate (closed door) and the floor in front of it. */
  gate: Box;
  exit: Box;
  /** Entry opening. */
  entry: { x: number; y: number };
}

export interface Level {
  def: LevelDef;
  w: number;
  h: number;
  tiles: Uint8Array;
  chambers: Chamber[];
}

/** Rock around the rooms, so the camera never sees the edge of the world. */
const PAD = 14;

export function buildLevel(def: LevelDef): Level {
  const maps = def.chambers.map((c, i) => {
    const rows = c.map.split('\n').filter((r) => r.trim().length);
    const w = rows[0].length, odd = rows.findIndex((r) => r.length !== w);
    if (odd >= 0) throw new Error(`${def.id} room ${i + 1}: row ${odd} is ${rows[odd].length} wide, the others ${w}`);
    return rows;
  });
  // Line the rooms up: the floor of an exit meets the floor of the next entry.
  const place: { x: number; y: number; w: number; h: number }[] = [];
  let x = PAD, floor = 0;
  maps.forEach((rows, i) => {
    const h = rows.length, w = rows[0].length;
    const inRow = lastRow(rows, '['), outRow = lastRow(rows, '|');
    if (inRow < 0 || outRow < 0) throw new Error(`${def.id} room ${i + 1}: needs an entry "[" and an exit "|"`);
    const y = floor - (h - 1 - inRow);
    place.push({ x, y, w, h });
    floor = y + (h - 1 - outRow);
    x += w;
  });
  const lowest = Math.min(...place.map((p) => p.y)), highest = Math.max(...place.map((p) => p.y + p.h));
  const W = x + PAD, H = highest - lowest + PAD * 2, oy = PAD - lowest;
  const tiles = new Uint8Array(W * H).fill(T.ROCK);
  const chambers = maps.map((rows, i) => readChamber(def, i, rows, { ...place[i], y: place[i].y + oy }, tiles, W));
  return { def, w: W, h: H, tiles, chambers };
}

function lastRow(rows: string[], ch: string) {
  for (let r = rows.length - 1; r >= 0; r--) if (rows[r].includes(ch)) return r;
  return -1;
}

function readChamber(level: LevelDef, i: number, rows: string[], box: Box, tiles: Uint8Array, W: number): Chamber {
  const def = level.chambers[i], ents = def.ents ?? {};
  const h = rows.length;
  const found = new Map<string, Box>();
  const marks = new Map<string, { x: number; y: number }>();
  const hooks: { x: number; y: number }[] = [], seeds: { x: number; y: number }[] = [];
  const wet: boolean[][] = rows.map((r) => [...r].map((c) => c === '~'));
  const grow = (k: string, x: number, y: number) => {
    const b = found.get(k);
    if (!b) return void found.set(k, { x, y, w: 1, h: 1 });
    const x1 = Math.max(b.x + b.w, x + 1), y1 = Math.max(b.y + b.h, y + 1);
    b.x = Math.min(b.x, x); b.y = Math.min(b.y, y); b.w = x1 - b.x; b.h = y1 - b.y;
  };
  for (let r = 0; r < h; r++) for (let c = 0; c < rows[r].length; c++) {
    const ch = rows[r][c], x = box.x + c, y = box.y + h - 1 - r;
    tiles[y * W + x] = TILE[ch] ?? T.EMPTY;
    if (ch in TILE || ch === '.' || ch === ' ' || ch === '~') continue;
    if (ch === '*') seeds.push({ x: x + 0.5, y: y + 0.5 });
    else if (ch === 'o') hooks.push({ x: x + 0.5, y: y + 0.5 });
    else if (ch >= '0' && ch <= '9') marks.set(ch, { x: x + 0.5, y });
    else if (ch === '[' || ch === '|') grow(ch, x, y);
    else if (ents[ch] || def.say?.[ch]) grow(ch, x, y);
    else throw new Error(`${level.id} room ${i + 1}: unknown letter "${ch}" at column ${c}, row ${r}`);
  }
  const placed: Placed[] = [];
  for (const [key, d] of Object.entries(ents)) {
    const b = found.get(key);
    if (!b) throw new Error(`${level.id} room ${i + 1}: "${key}" is described but not in the drawing`);
    placed.push({ key, def: d, box: b });
  }
  for (const [key, b] of found) if (!ents[key]) placed.push({ key, def: { t: 'point' }, box: b });
  for (const d of def.logic ?? []) placed.push({ key: '', def: d, box: { ...box } });
  const door = found.get('|')!, open = found.get('[')!;
  return {
    def, box, placed, hooks, seeds, marks, waters: waterBodies(wet, box),
    gate: door, exit: { x: door.x - 5, y: door.y - 0.5, w: 5, h: door.h + 1 },
    entry: { x: open.x, y: open.y },
  };
}

/** Every connected patch of "~" becomes one rectangular body of water. */
function waterBodies(wet: boolean[][], box: Box): Box[] {
  const out: Box[] = [], h = wet.length;
  for (let r = 0; r < h; r++) for (let c = 0; c < wet[r].length; c++) {
    if (!wet[r][c]) continue;
    let r0 = r, r1 = r, c0 = c, c1 = c;
    const todo = [[r, c]];
    wet[r][c] = false;
    while (todo.length) {
      const [a, b] = todo.pop()!;
      r0 = Math.min(r0, a); r1 = Math.max(r1, a); c0 = Math.min(c0, b); c1 = Math.max(c1, b);
      for (const [p, q] of [[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]]) if (wet[p]?.[q]) { wet[p][q] = false; todo.push([p, q]); }
    }
    out.push({ x: box.x + c0, y: box.y + h - 1 - r1, w: c1 - c0 + 1, h: r1 - r0 + 1 });
  }
  return out;
}
