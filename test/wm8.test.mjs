import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WaveMem, WM8_SINE } from '../src/channels.js';
import { CPU_HZ } from '../src/tables.js';
import { parseMML } from '../src/mml.js';

// 1 秒ぶん進めて、波形の先頭に戻った回数＝周波数
function measureHz(c) {
  let wraps = 0, last = c.phase;
  for (let n = 0; n < CPU_HZ; n += 15) {
    c.advance(15);
    if (c.phase < last) wraps++;
    last = c.phase;
  }
  return wraps;
}

test('WaveMem の音程：チャンネル数や波形の長さを変えても同じ高さ（f は数と長さに比例）', () => {
  for (const [count, len] of [[1, 32], [4, 32], [8, 16], [8, 64]]) {
    const chip = new WaveMem();
    chip.setCount(count);
    const c = chip.channels[0];
    c.setWave(new Array(len).fill(0));
    c.setNote(69);
    assert.equal(c.freq, Math.round(440 * 15 * 65536 * count * len / CPU_HZ), `${count}ch ${len}段`);
    c.keyOn();
    assert.ok(Math.abs(measureHz(c) - 440) <= 2, `${count}ch ${len}段`);
  }
});

test('WaveMem のチャンネル数を変えると、鳴っている音の f も数に合わせて直す', () => {
  const chip = new WaveMem();
  const c = chip.channels[0];
  chip.setCount(2);
  c.setNote(60);
  const f2 = c.freq;
  chip.setCount(4);
  assert.ok(Math.abs(c.freq - f2 * 2) <= 1);
});

test('WaveMem の出力：(波形 − 8) × 音量 を、使うチャンネル数で平均する。数の外のチャンネルは鳴らない', () => {
  const chip = new WaveMem();
  chip.setCount(4);
  const [a, b] = chip.channels;
  a.setWave([15]); a.keyOn();
  assert.equal(chip.output(), 7 * 15 / 4);
  b.setWave([0]); b.setVolume(10); b.keyOn();
  assert.equal(chip.output(), (7 * 15 - 8 * 10) / 4);
  chip.channels[5].setWave([15]); chip.channels[5].keyOn();
  assert.equal(chip.output(), (7 * 15 - 8 * 10) / 4);
  assert.equal(WM8_SINE.length, 32);
  assert.ok(WM8_SINE.every(v => v >= 0 && v <= 15));
});

test('@w：w1〜w8 は並べた長さのまま（64 個まで）、wd と w 以外はエラー', () => {
  const r = parseMML({ w2: '@w{0 5 10 15} c' });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.events.find(e => e.type === 'wave').value, [0, 5, 10, 15]);
  assert.match(parseMML({ w1: `@w{${new Array(65).fill(1).join(' ')}} c` }).errors.join(), /64 個まで/);
  assert.match(parseMML({ p1: '@w{1 2} c' }).errors.join(), /wd と w1〜w8 だけ/);
});
