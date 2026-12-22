import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WaveDisk, WD1_SINE } from '../src/channels.js';
import { CPU_HZ } from '../src/tables.js';
import { parseMML } from '../src/mml.js';

// 1 秒ぶん進めて、波形の先頭に戻った回数＝周波数
function measureHz(c, seconds = 1) {
  let wraps = 0, last = c.pos;
  for (let n = 0; n < CPU_HZ * seconds; n += 10) {
    c.advance(10);
    if (c.pos < last) wraps++;
    last = c.pos;
  }
  return wraps / seconds;
}

test('WD-1 の音程：周波数 = CPU_HZ × f / 2^22。A4 は 440Hz 付近、上限は f = 4095', () => {
  const c = new WaveDisk();
  c.setNote(69);
  assert.equal(c.freq, Math.round(440 * 4194304 / CPU_HZ));
  c.keyOn();
  assert.ok(Math.abs(measureHz(c) - 440) <= 1.5);
  c.setHz(5000);
  assert.equal(c.freq, 4095);
});

test('WD-1 の変調：実機の計算どおりに音程がずれる（例：カウンタ 10・深さ 20・f 1000 → 1219）', () => {
  const c = new WaveDisk();
  c.freq = 1000;
  assert.equal(c.pitch(), 1000);          // 深さ 0 なら変えない
  c.modDepth = 20;
  c.modCounter = 10;
  assert.equal(c.pitch(), 1219);
  c.modCounter = -10;
  assert.ok(c.pitch() < 1000);
});

test('WD-1 の変調テーブル：4 でカウンタを 0 に戻し、7bit で回り込む。発音で頭から', () => {
  const c = new WaveDisk();
  c.setMod([1, 4095]);
  c.setModTable([3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 4]);   // 32 段に引き伸ばすと最後の 2 段が 4
  c.keyOn();
  let done = 0;
  const stepTo = k => { const need = Math.ceil(k * 65536 / 4095); c.advance(need - done); done = need; };   // 変調を k 回進める
  stepTo(8);                               // +4 × 8
  assert.equal(c.modCounter, 32);
  stepTo(16);                              // +4 × 16 = 64 は -64 に回り込む
  assert.equal(c.modCounter, -64);
  stepTo(64);                              // テーブルは 32 段を 2 回ずつ読む。最後の段（4）で 0 に戻る
  assert.equal(c.modCounter, 0);
  c.modCounter = 5;
  c.keyOn();
  assert.equal(c.modCounter, 0);
});

test('WD-1 の出力：波形 × ゲイン（V15 = 32）× マスター音量。止めると 0 に向かう', () => {
  const c = new WaveDisk();
  c.setWave([63]);
  c.keyOn();
  for (let k = 0; k < 2000; k++) c.advance(10);
  assert.ok(Math.abs(c.output() - 63 * 32) < 1);
  c.setDuty(2);
  for (let k = 0; k < 2000; k++) c.advance(10);
  assert.ok(Math.abs(c.output() - 63 * 32 / 2) < 1);
  c.keyOff();
  for (let k = 0; k < 2000; k++) c.advance(10);
  assert.ok(c.output() < 1);
  assert.equal(WD1_SINE.length, 64);
  assert.ok(WD1_SINE.every(v => v >= 0 && v <= 63));
});

test('@w・@f は wd だけ。書き方の誤りを知らせる', () => {
  assert.match(parseMML({ p1: '@w{1 2} c' }).errors.join(), /wd と w1〜w8 だけ/);
  assert.match(parseMML({ wd: '@w c' }).errors.join(), /@w の後/);
  assert.match(parseMML({ wd: '@f c' }).errors.join(), /@f の後/);
  const r = parseMML({ wd: '@f5 c' });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.events.find(e => e.type === 'wdmod').value, [5, 0]);
});

test('参照 {wd 1-1} も書ける（チャンネルの一覧から作る）', () => {
  const r = parseMML({ wd: 'o4 c1', p1: '{wd 1-1}' });
  assert.deepEqual(r.errors, []);
  assert.equal(r.notes.p1.length, 1);
  assert.match(parseMML({ p1: '{xx 1-1}' }).errors.join(), /参照の書き方/);
});
