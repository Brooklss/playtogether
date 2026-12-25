/** Seven-segment read-out, like the clock over a court: unlit segments stay faintly visible. */
const NS = 'http://www.w3.org/2000/svg';
const SEG = [
  '2.5,1 17.5,1 14,4.8 6,4.8', '18.5,2 18.5,17 16.8,18 15,16 15,5.6', '18.5,34 18.5,19 16.8,18 15,20 15,30.4', '2.5,35 17.5,35 14,31.2 6,31.2',
  '1.5,34 1.5,19 3.2,18 5,20 5,30.4', '1.5,2 1.5,17 3.2,18 5,16 5,5.6', '4,18 6,16.1 14,16.1 16,18 14,19.9 6,19.9',
];
/** Which segments make a character (bit 0 = the first of SEG). */
const GLYPH: Record<string, number> = { 0: 63, 1: 6, 2: 91, 3: 79, 4: 102, 5: 109, 6: 125, 7: 7, 8: 127, 9: 111, '-': 64, ' ': 0 };

export class Led {
  readonly el = document.createElement('div');
  private lamps: SVGElement[][] = [];
  private on: number[] = [];

  constructor(digits: number, cls = '') {
    this.el.className = `dl-led ${cls}`;
    for (let d = 0; d < digits; d++) {
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 20 36');
      this.lamps.push(SEG.map((points) => { const p = document.createElementNS(NS, 'polygon'); p.setAttribute('points', points); svg.appendChild(p); return p; }));
      this.on.push(0);
      this.el.appendChild(svg);
    }
  }

  /** Right-aligned; only the lamps that change are touched. */
  set(text: string) {
    const t = text.slice(-this.on.length).padStart(this.on.length, ' ');
    for (let d = 0; d < this.on.length; d++) {
      const want = GLYPH[t[d]] ?? 0, diff = want ^ this.on[d];
      if (!diff) continue;
      for (let s = 0; s < 7; s++) if (diff & (1 << s)) this.lamps[d][s].setAttribute('class', want & (1 << s) ? 'on' : '');
      this.on[d] = want;
    }
  }
}
