import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTone, toneToMML, dutyOptions, ENVELOPES, fillLine, resize } from '../ui/tone.js';
import { BUILTIN } from '../ui/presets.js';
import { CHANNELS } from '../src/chips.js';

test('楽器の中身を読んで値にし、MML に戻すと同じ設定になる（用意した楽器ぜんぶ）', () => {
  for (const p of BUILTIN) {
    for (const ch of p.for) {
      const a = parseTone(p.body, ch);
      assert.deepEqual(a.errors, [], `${p.name} ${ch}`);
      const b = parseTone(toneToMML(a.tone), ch);
      assert.deepEqual(b.tone, a.tone, `${p.name} ${ch}：${toneToMML(a.tone)}`);
    }
  }
});

test('値 → MML：並び順（@0 が @d{} より前）、負の数、使っていないものは出さない', () => {
  const t = parseTone('@d{2 1} @2 @p{-6 -3 0} @a{0 4 7} @m20,15,9 @r3 V10', 'p1').tone;
  assert.equal(toneToMML(t), '@2 @p{-6 -3 0} @a{0 4 7} @r3 @m20,15,9 V10');       // @2 が @d{} を解除するので @d は残らない
  assert.equal(toneToMML(parseTone('@1 @d{2 1}', 'e1').tone), '@1 @d{2 1}');
  assert.equal(toneToMML({}), '');
  assert.equal(toneToMML({ vib: [0, 0, 8], venv: [], arp: [0] }), '@a{0}');
});

test('読めないもの（マクロ・音符）はエラーとして知らせる', () => {
  assert.ok(parseTone('$lead @1', 'p1').errors.length > 0);
  assert.ok(parseTone('@1 c d e', 'p1').errors.some(e => /音符/.test(e)));
});

test('チャンネルごとの @0〜 の意味：音源ごとの数、無いチャンネルは null', () => {
  assert.equal(dutyOptions('p1').length, 4);
  assert.equal(dutyOptions('e2').length, 8);
  assert.equal(dutyOptions('noi').length, 2);
  assert.equal(dutyOptions('f3').length, 16);
  assert.equal(dutyOptions('s1').length, 4);
  assert.equal(dutyOptions('smp').length, 5);
  for (const ch of ['tri', 'saw', 'w1', 'w8']) assert.equal(dutyOptions(ch), null, ch);
  for (const ch of CHANNELS) {
    const o = dutyOptions(ch);
    if (o) assert.ok(o.every(([v, l], i) => v === i && l), ch);
  }
});

test('よく使う形は範囲に収まる。線を引く・長さを変える', () => {
  for (const [k, e] of Object.entries(ENVELOPES)) {
    for (const [name, vals] of Object.entries(e.shapes)) assert.ok(vals.every(v => v >= e.min && v <= e.max), `${k} ${name}`);
  }
  assert.deepEqual(fillLine([0, 0, 0, 0, 0], 0, -24, 4, 24, -24, 24), [-24, -12, 0, 12, 24]);
  assert.deepEqual(fillLine([5, 5, 5], 2, 99, 2, 99, 0, 15), [5, 5, 15]);
  assert.deepEqual(resize([15, 10, 5], 5), [15, 10, 5, 5, 5]);
  assert.deepEqual(resize([15, 10, 5], 2), [15, 10]);
  assert.deepEqual(resize([], 3), [0, 0, 0]);
});
