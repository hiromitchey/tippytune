// 時間ごとの値の棒グラフ（音量の変化・音程の変化・アルペジオ）。ドラッグでなぞって描く
import { fillLine } from './tone.js';

export class BarEditor {
  constructor(canvas, { min = 0, max = 15, color = '#7fffd4', onChange } = {}) {
    this.canvas = canvas;
    this.min = min;
    this.max = max;
    this.color = color;
    this.onChange = onChange;
    this.values = [];
    this.last = null;
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); this.last = null; this.paintAt(e); });
    canvas.addEventListener('pointermove', e => { if (canvas.hasPointerCapture(e.pointerId)) this.paintAt(e); });
    canvas.addEventListener('pointerup', () => { this.last = null; this.onChange?.(this.values, true); });
    this.draw();
  }

  set(values) {
    this.values = values.slice();
    this.draw();
  }

  paintAt(e) {
    if (!this.values.length) return;
    const r = this.canvas.getBoundingClientRect();
    const i = (e.clientX - r.left) / r.width * this.values.length - 0.5;
    const v = this.max - (e.clientY - r.top) / r.height * (this.max - this.min + 1) + 0.5;
    const from = this.last ?? [i, v];
    this.values = fillLine(this.values, from[0], from[1], i, v, this.min, this.max);
    this.last = [i, v];
    this.draw();
    this.onChange?.(this.values, false);
  }

  draw() {
    const c = this.canvas, dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth || 300, h = c.clientHeight || 90;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#14141c';
    g.fillRect(0, 0, w, h);
    const rows = this.max - this.min + 1, rowH = h / rows;
    const y = v => (this.max - v) * rowH;                 // 値 v の段の上端
    const zero = this.min < 0 ? y(0) + rowH : h;           // 棒の根元（負の値があるときは 0 の段の下端）
    // 目盛り：0 の線と、12 ごと（半音の並びのとき）
    g.fillStyle = 'rgba(255,255,255,.12)';
    if (this.min < 0) g.fillRect(0, Math.round(zero), w, 1);
    for (let v = this.min; v <= this.max; v++) if (v !== 0 && v % 12 === 0) g.fillRect(0, Math.round(y(v) + rowH / 2), w, 1);
    const n = this.values.length;
    if (!n) return;
    const bw = w / n;
    for (let i = 0; i < n; i++) {
      const v = this.values[i], top = y(v), x = i * bw;
      g.fillStyle = this.color + '44';
      if (v >= 0 || this.min >= 0) g.fillRect(x + 0.5, top, Math.max(1, bw - 1), zero - top);
      else g.fillRect(x + 0.5, zero, Math.max(1, bw - 1), top + rowH - zero);
      g.fillStyle = this.color;
      g.fillRect(x + 0.5, top, Math.max(1, bw - 1), Math.max(2, Math.min(rowH, 3)));
      if (bw >= 16) {
        g.fillStyle = '#e8e8f0';
        g.font = '10px ui-monospace, monospace';
        g.fillText(String(v), x + 2, v >= 0 ? Math.max(10, top - 2) : Math.min(h - 2, top + rowH + 10));
      }
    }
  }
}
