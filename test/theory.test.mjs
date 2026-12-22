import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMML, ticksPerBar as W } from '../src/mml.js';
import { analyze, detectKey, chordPlan, checkVoiceLeading, checkDissonance, findCadences, BEAT } from '../ui/theory.js';

// 音符を書きやすくする：[開始拍, 長さ拍, 音の高さ]
const v = (...rows) => rows.map(([b, l, m]) => ({ tick: b * BEAT, end: (b + l) * BEAT, midi: m }));
const songVoices = name => {
  const s = JSON.parse(readFileSync(new URL(`../songs/${name}.json`, import.meta.url), 'utf8'));
  const r = parseMML(s.channels);
  return { voices: Object.values(r.notes).filter(x => x.length).map(x => x.map(n => ({ tick: n.tick, end: n.end, midi: n.midi }))), length: r.length };
};

test('調を当てる：ハ長調の音階と、作った曲', () => {
  const scale = v([0, 1, 60], [1, 1, 62], [2, 1, 64], [3, 1, 65], [4, 1, 67], [5, 1, 69], [6, 1, 71], [7, 1, 72]);
  const bass = v([0, 4, 48], [4, 4, 43], [8, 4, 48]);
  assert.equal(detectKey([scale, bass]).name, 'C major');
  for (const [song, key] of [['インベンション ニ短調', 'D minor'], ['インベンション ト長調', 'G major'], ['バッハ風インベンション', 'A minor']]) {
    const { voices } = songVoices(song);
    assert.equal(detectKey(voices).name, key, song);
  }
});

test('拍ごとに和音と機能を当てる（I → IV → V7 → I）', () => {
  const key = { tonic: 0, mode: 'major' };
  const top = v([0, 1, 64], [1, 1, 65], [2, 1, 65], [3, 1, 64]);        // e f f e
  const low = v([0, 1, 48], [1, 1, 53], [2, 1, 55], [3, 1, 48]);        // C F G C
  const mid = v([0, 1, 55], [1, 1, 57], [2, 1, 62], [3, 1, 55]);        // g a d g
  const plan = chordPlan([top, mid, low], key, 4 * BEAT);
  assert.deepEqual(plan.map(c => c.roman), ['I', 'IV', 'V7', 'I']);
  assert.deepEqual(plan.map(c => c.func), ['T', 'S', 'D', 'T']);
  assert.equal(findCadences(plan, key).length, 0);                      // 小節の頭ではないので終止とは言わない
});

test('平行 5 度・8 度を見つけ、反対向きなら言わない', () => {
  const key = { tonic: 0, mode: 'major' };
  const p5 = checkVoiceLeading(v([0, 1, 67], [1, 1, 69]), v([0, 1, 60], [1, 1, 62]), key);
  assert.equal(p5.filter(f => f.kind === 'parallel').length, 1);
  assert.match(p5.find(f => f.kind === 'parallel').text, /平行5度/);
  const p8 = checkVoiceLeading(v([0, 1, 72], [1, 1, 74]), v([0, 1, 60], [1, 1, 62]), key);
  assert.match(p8.find(f => f.kind === 'parallel').text, /平行8度/);
  const contrary = checkVoiceLeading(v([0, 1, 67], [1, 1, 65]), v([0, 1, 60], [1, 1, 62]), key);
  assert.equal(contrary.filter(f => f.kind === 'parallel').length, 0);
});

test('かくれ 5 度・声部の交差・大きすぎる跳躍', () => {
  const key = { tonic: 0, mode: 'major' };
  const hidden = checkVoiceLeading(v([0, 1, 64], [1, 1, 69]), v([0, 1, 48], [1, 1, 50]), key);   // 3 度 → 5 度へ、同じ向きで上が跳ぶ
  assert.ok(hidden.some(f => f.kind === 'hidden'));
  const crossed = checkVoiceLeading(v([0, 1, 60], [1, 1, 55]), v([0, 1, 48], [1, 1, 60]), key);
  assert.ok(crossed.some(f => f.kind === 'crossing'));
  const leap = checkVoiceLeading(v([0, 1, 60], [1, 1, 79]), v([0, 1, 48], [1, 1, 48]), key);
  assert.ok(leap.some(f => f.kind === 'bigleap'));
});

test('不協和は、経過音・刺繍音・掛留・倚音なら通す', () => {
  const pass = checkDissonance(v([0, 1, 64], [1, 1, 62], [2, 1, 60]), v([0, 3, 48]));   // e d c：d が経過音
  assert.equal(pass.found.length, 0);
  assert.equal(pass.kinds.経過音, 1);
  const neighbour = checkDissonance(v([0, 1, 64], [1, 1, 62], [2, 1, 64]), v([0, 3, 48]));
  assert.equal(neighbour.kinds.刺繍音, 1);
  const bad = checkDissonance(v([0, 1, 62], [1, 1, 69]), v([0, 2, 48]));                // d のあと跳ぶので説明できない
  assert.equal(bad.found.length, 1);
  assert.equal(bad.found[0].severity, 'error');
});

test('終止の形を見つける（完全終止・半終止）', () => {
  const key = { tonic: 0, mode: 'major' };
  const top = v([0, 4, 71], [4, 4, 72]);
  const low = v([0, 4, 55], [4, 4, 48]);
  const plan = chordPlan([top, low], key, 8 * BEAT);
  const cad = findCadences(plan, key);
  assert.equal(cad[0].kind, '完全終止');
  assert.equal(cad[0].bar, 2);
  const half = findCadences(chordPlan([v([0, 4, 72], [4, 4, 71]), v([0, 4, 48], [4, 4, 55])], key, 8 * BEAT), key);
  assert.equal(half[0].kind, '半終止');
});

test('曲をまとめて調べる：形と、声部が 1 つのときの断り', () => {
  const { voices, length } = songVoices('インベンション ト長調');
  const a = analyze(voices, { length });
  assert.equal(a.key.name, 'G major');
  assert.equal(a.summary.bars, length / W);
  assert.ok(a.plan.length > 0 && a.plan.every(c => ['T', 'S', 'D'].includes(c.func)));
  assert.ok(a.findings.every(f => f.bar >= 1 && f.bar <= a.summary.bars));
  assert.ok(a.cadences.length > 0);
  assert.equal(analyze([voices[0]]).error, '2 つ以上の声部が要ります');
});
