/**
 * FPS + stats overlay (toggle with F3 or the ` key). Games and the platform
 * can add lines with `set(key, value)`.
 */
export class StatsOverlay {
  private el: HTMLDivElement;
  private extra = new Map<string, string | number>();
  private acc = 0;
  private frames = 0;
  private fps = 0;
  private worst = 0;
  private _visible = false;

  constructor(container: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'stats-overlay';
    this.el.style.display = 'none';
    container.appendChild(this.el);
  }

  get visible() { return this._visible; }
  set visible(v: boolean) {
    this._visible = v;
    this.el.style.display = v ? 'block' : 'none';
  }

  set(key: string, value: string | number) {
    this.extra.set(key, value);
  }

  frame(dt: number, info: Record<string, string | number>) {
    this.acc += dt;
    this.frames++;
    this.worst = Math.max(this.worst, dt);
    if (this.acc < 0.5) return;
    this.fps = this.frames / this.acc;
    const worstMs = this.worst * 1000;
    this.acc = 0;
    this.frames = 0;
    this.worst = 0;
    if (!this._visible) return;
    const lines = [
      `<b>${this.fps.toFixed(0)} FPS</b> · ${(1000 / Math.max(this.fps, 1)).toFixed(1)} ms (worst ${worstMs.toFixed(0)})`,
      ...Object.entries(info).map(([k, v]) => `${k}: ${typeof v === 'number' ? v.toLocaleString() : v}`),
      ...[...this.extra].map(([k, v]) => `${k}: ${v}`),
    ];
    this.el.innerHTML = lines.join('<br>');
  }
}
