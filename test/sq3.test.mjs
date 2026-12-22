import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sq3, SQ3_AMP } from '../src/channels.js';
import { CPU_HZ } from '../src/tables.js';
import { parseMML } from '../src/mml.js';

// 1 秒ぶん進めて、立ち上がりの回数（音程）や、エンベロープが 0 に戻った回数を数える
function countOver(step, get, seconds = 1) {
  let count = 0, last = get();
  for (let n = 0; n < CPU_HZ * seconds; n += 10) {
    step(10);
    const v = get();
    if (v !== last && v === 1) count++;
    last = v;
  }
  return count / seconds;
}

test('SQ-3 の音程：周波数 = CPU_HZ / (32 × 周期)。A4 は 440Hz 付近', () => {
  const chip = new Sq3(), c = chip.channels[0];
  c.setNote(69);
  assert.equal(c.period, Math.round(CPU_HZ / (32 * 440)));
  c.keyOn();
  const hz = countOver(n => chip.advance(n), () => c.bit);
  assert.ok(Math.abs(hz - 440) <= 2, `${hz}`);
});

test('SQ-3 の音量：1 段 3dB の対数、0 は無音。ミキサー @0〜@3', () => {
  const chip = new Sq3(), c = chip.channels[0];
  c.keyOn();
  c.bit = 1;
  c.setVolume(15);
  assert.equal(c.output(), 1);
  c.setVolume(13);
  assert.ok(Math.abs(c.output() - Math.pow(2, -1)) < 1e-9);       // 2 段で 6dB（半分）
  c.setVolume(0);
  assert.equal(c.output(), 0);
  c.setVolume(15);
  c.bit = 0;
  c.setDuty(0); assert.equal(c.output(), 0);                        // 矩形波の低い側
  c.setDuty(3); assert.equal(c.output(), 1);                        // どちらも切る → 常に出る
  c.setDuty(1); chip.noiseBit = 0; assert.equal(c.output(), 0);     // ノイズだけ
  chip.noiseBit = 1; assert.equal(c.output(), 1);
  assert.equal(SQ3_AMP.length, 32);
});

test('SQ-3 のエンベロープ：形ごとの動き（下がって 0 で止まる／三角でくり返す／下がって 31 で止まる）', () => {
  const levels = (shape, steps) => {
    const chip = new Sq3();
    chip.setEnvShape(shape);
    const out = [chip.envLevel];
    for (let k = 0; k < steps; k++) { chip.clockEnv(); out.push(chip.envLevel); }
    return out;
  };
  const d = levels(0, 40);
  assert.deepEqual(d.slice(0, 3), [31, 30, 29]);
  assert.deepEqual(d.slice(31), new Array(10).fill(0));
  const tri = levels(10, 70);
  assert.deepEqual([tri[0], tri[31], tri[32], tri[63], tri[64]], [31, 0, 0, 31, 31]);
  const holdHigh = levels(11, 40);
  assert.deepEqual(holdHigh.slice(32), new Array(9).fill(31));
  const saw = levels(12, 70);
  assert.deepEqual([saw[0], saw[31], saw[32], saw[33]], [0, 31, 0, 1]);
});

test('SQ-3 のブザー：エンベロープの周期が音の高さについていく（のこぎりの 1 周 ≒ 音の周波数、オクターブ指定で倍）', () => {
  for (const [oct, mul] of [[0, 1], [1, 2]]) {
    const chip = new Sq3(), c = chip.channels[0];
    c.setBuzzer([8, oct]);
    c.setNote(45);                            // A2 = 110Hz
    c.keyOn();
    const hz = countOver(n => chip.advance(n), () => (chip.envLevel === 31 ? 1 : 0));
    assert.ok(Math.abs(hz - 110 * mul) <= 3, `oct ${oct}: ${hz}`);
  }
});

test('@b・@n は s1〜s3 だけ。書き方の誤りを知らせる', () => {
  const r = parseMML({ s2: '@3 @b10,1 @n12 c' });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.events.find(e => e.type === 'buzz').value, [10, 1]);
  assert.equal(r.events.find(e => e.type === 'sqnoise').value, 12);
  assert.match(parseMML({ p1: '@b8 c' }).errors.join(), /s1〜s3/);
  assert.match(parseMML({ s1: '@b c' }).errors.join(), /@b の後/);
  assert.match(parseMML({ s1: '@n c' }).errors.join(), /@n の後/);
});
