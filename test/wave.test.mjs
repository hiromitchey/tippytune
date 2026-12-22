import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WAVE_LEN, WAVE_MAX, SHAPES, resample, drawLine, waveToMML, waveFromMML } from '../ui/wave.js';
import { parseMML } from '../src/mml.js';

test('ひな形：どれも 64 段・0〜63。正弦は山と谷、矩形は前半が最大・後半が最小', () => {
  for (const [key, s] of Object.entries(SHAPES)) {
    assert.equal(s.wave.length, WAVE_LEN, key);
    assert.ok(s.wave.every(v => Number.isInteger(v) && v >= 0 && v <= WAVE_MAX), key);
    assert.ok(s.label, key);
  }
  assert.equal(SHAPES.sine.wave[16], 63);
  assert.equal(SHAPES.sine.wave[48], 0);
  assert.deepEqual([SHAPES.square.wave[0], SHAPES.square.wave[31], SHAPES.square.wave[32]], [63, 63, 0]);
  assert.equal(SHAPES.saw.wave[0], 0);
  assert.equal(SHAPES.saw.wave[63], 62);
});

test('線を引く：間を埋める（逆向きでも）。範囲の外は端に収める。元の波形は変えない', () => {
  const flat = new Array(WAVE_LEN).fill(10);
  const a = drawLine(flat, 2, 0, 6, 40);
  assert.deepEqual(a.slice(1, 8), [10, 0, 10, 20, 30, 40, 10]);
  assert.deepEqual(drawLine(flat, 6, 40, 2, 0).slice(2, 7), [0, 10, 20, 30, 40]);
  const b = drawLine(flat, -5, 100, -5, 100);
  assert.equal(b[0], 63);
  assert.equal(flat[0], 10);
});

test('MML との往復：@w{…} に書いて読むと同じ。短い並びは引き伸ばす。無ければ null', () => {
  const w = SHAPES.triangle.wave;
  assert.deepEqual(waveFromMML(`$w = ${waveToMML(w)} V12`), w);
  assert.deepEqual(waveFromMML('@W{0, 63}'), [...new Array(32).fill(0), ...new Array(32).fill(63)]);
  assert.equal(waveFromMML('@v{15 0}'), null);
  assert.equal(waveFromMML('@w{a b}'), null);
  // 書いた MML は wd でそのまま読める
  assert.deepEqual(parseMML({ wd: `${waveToMML(w)} c` }).errors, []);
});

test('WaveMem の形式：ひな形を好きな長さ・0〜15 で作る。読み込みは長さそのまま、WD-1 の波形は縮める', () => {
  const w = SHAPES.square.make(16, 15);
  assert.equal(w.length, 16);
  assert.deepEqual([w[0], w[7], w[8], w[15]], [15, 15, 0, 0]);
  assert.deepEqual(waveFromMML('@w{0 5 15 3}', { len: null, max: 15 }), [0, 5, 15, 3]);
  assert.deepEqual(waveFromMML('@w{0 63 31}', { len: null, max: 15 }), [0, 15, 7]);
  assert.deepEqual(resample([1, 2, 3, 4], 2), [1, 3]);
  assert.deepEqual(drawLine(new Array(8).fill(0), 0, 0, 7, 99, 15)[7], 15);
});
