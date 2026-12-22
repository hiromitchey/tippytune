// 波形（WD-1：64 段・各 0〜63 ／ WaveMem：4〜64 段・各 0〜15）を描く。計算の部分は DOM を使わない関数、画面は WaveEditor
export const WAVE_LEN = 64;
export const WAVE_MAX = 63;

const clampTo = (v, max) => Math.max(0, Math.min(max, Math.round(v)));

// ひな形（x は 0〜1 の位置、戻り値は -1〜1）。make(長さ, 最大) でその形式の波形を作る。wave は WD-1 の形式
const shape = (label, fn) => {
  const make = (len = WAVE_LEN, max = WAVE_MAX) => Array.from({ length: len }, (_, i) => clampTo(max / 2 + max / 2 * fn(i / len), max));
  return { label, make, wave: make() };
};
export const SHAPES = {
  sine: shape('正弦', x => Math.sin(2 * Math.PI * x)),
  triangle: shape('三角', x => x < 0.25 ? 4 * x : x < 0.75 ? 2 - 4 * x : 4 * x - 4),
  saw: shape('のこぎり', x => 2 * x - 1),
  square: shape('矩形', x => x < 0.5 ? 1 : -1),
};

// 波形を len 段に引き伸ばす・縮める（近い段の値）
export const resample = (wave, len) => Array.from({ length: len }, (_, i) => wave[Math.floor(i * wave.length / len)]);

// (i0, v0) から (i1, v1) まで線を引いた波形を返す（マウスを速く動かしても間が抜けないように）
export function drawLine(wave, i0, v0, i1, v1, max = WAVE_MAX) {
  const out = wave.slice(), last = wave.length - 1;
  const a = Math.max(0, Math.min(last, Math.round(i0)));
  const b = Math.max(0, Math.min(last, Math.round(i1)));
  if (a === b) { out[a] = clampTo(v1, max); return out; }
  const step = a < b ? 1 : -1;
  for (let i = a; i !== b + step; i += step) out[i] = clampTo(v0 + (v1 - v0) * (i - a) / (b - a), max);
  return out;
}

export const waveToMML = wave => `@w{${wave.join(' ')}}`;

// MML の中の最初の @w{…} を波形にする。無ければ null。
// len：その長さに引き伸ばす（null なら書いてある長さのまま）。max：値の上限。上限を超える値があれば、WD-1（0〜63）の波形とみなして縮める
export function waveFromMML(text, { len = WAVE_LEN, max = WAVE_MAX } = {}) {
  const m = /@w\{([^}]*)\}/i.exec(text ?? '');
  if (!m) return null;
  let nums = m[1].split(/[\s,]+/).filter(Boolean).map(Number);
  if (!nums.length || nums.some(Number.isNaN)) return null;
  if (max < WAVE_MAX && nums.some(v => v > max)) nums = nums.map(v => v * max / WAVE_MAX);
  return (len ? resample(nums, len) : nums).map(v => clampTo(v, max));
}

// 波形を canvas に描き、マウス（ペン・タッチ）のドラッグで書き換える。変えるたびに onChange(wave)
export class WaveEditor {
  constructor(canvas, onChange) {
    this.canvas = canvas;
    this.onChange = onChange;
    this.max = WAVE_MAX;
    this.wave = SHAPES.sine.wave.slice();
    this.last = null;
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); this.last = null; this.paintAt(e); });
    canvas.addEventListener('pointermove', e => { if (canvas.hasPointerCapture(e.pointerId)) this.paintAt(e); });
    canvas.addEventListener('pointerup', () => { this.last = null; });
    this.draw();
  }

  set(wave, max = this.max) {
    this.wave = wave.slice();
    this.max = max;
    this.draw();
  }

  paintAt(e) {
    const r = this.canvas.getBoundingClientRect();
    const i = (e.clientX - r.left) / r.width * this.wave.length - 0.5;
    const v = (1 - (e.clientY - r.top) / r.height) * (this.max + 1) - 0.5;
    const from = this.last ?? [i, v];
    this.wave = drawLine(this.wave, from[0], from[1], i, v, this.max);
    this.last = [i, v];
    this.draw();
    this.onChange?.(this.wave);
  }

  draw() {
    const c = this.canvas, dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth || 192, h = c.clientHeight || 96;
    if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#14141c';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,.12)';
    g.beginPath();
    g.moveTo(0, h / 2); g.lineTo(w, h / 2);
    g.stroke();
    const n = this.wave.length, bw = w / n, rowH = h / (this.max + 1);
    for (let i = 0; i < n; i++) {
      const y = h - (this.wave[i] + 1) * rowH;
      g.fillStyle = 'rgba(198,255,0,.18)';
      g.fillRect(i * bw, Math.min(y, h / 2), Math.max(1, bw - 0.5), Math.abs(y - h / 2));
      g.fillStyle = '#c6ff00';
      g.fillRect(i * bw, y, Math.max(1, bw - 0.5), Math.max(2, Math.min(rowH, 4)));
    }
  }
}
