import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { CHIPS, CHANNELS, CHANNEL_LABEL, chipOf, parseChip, normalizeChips, chipCount, withChip, chipChannels, chipsFor, resolveChips } from '../src/chips.js';
import { CHANNELS as MML_CHANNELS } from '../src/mml.js';

test('チップの一覧：チャンネルの並びは今までどおり、名前は重ならず、どのチャンネルにも表示名とチップがある', () => {
  assert.deepEqual(CHANNELS, ['p1', 'p2', 'tri', 'noi', 'e1', 'e2', 'saw', 'wd', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8', 's1', 's2', 's3', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'smp']);
  assert.equal(MML_CHANNELS, CHANNELS);
  assert.equal(new Set(CHIPS.map(c => c.id)).size, CHIPS.length);
  for (const ch of CHANNELS) {
    assert.ok(CHANNEL_LABEL[ch], ch);
    assert.ok(chipOf(ch), ch);
  }
  assert.equal(chipOf('e1'), 'ex6');
  assert.equal(chipOf('xx'), null);
});

test('使うチップ：CORE-4 は必ず、知らないものは除き、一覧の順', () => {
  assert.deepEqual(normalizeChips(undefined), ['core']);
  assert.deepEqual(normalizeChips(['ex6', 'zzz']), ['core', 'ex6']);
  assert.deepEqual(chipChannels(['core']), ['p1', 'p2', 'tri', 'noi']);
  assert.deepEqual(chipChannels(['ex6']), ['p1', 'p2', 'tri', 'noi', 'e1', 'e2', 'saw']);
  assert.deepEqual(chipChannels(['wd1', 'core']), ['p1', 'p2', 'tri', 'noi', 'wd']);
});

test('中身から決める：空白だけのチャンネルは数えない／保存してあるチップ＋中身のあるチップ', () => {
  assert.deepEqual(chipsFor({ p1: 'c', e1: ' \n ' }), ['core']);
  assert.deepEqual(chipsFor({ saw: '; のこぎり' }), ['core', 'ex6']);
  assert.deepEqual(resolveChips({ p1: 'c' }, ['core', 'ex6']), ['core', 'ex6']);   // 空でも選んであれば使う
  assert.deepEqual(resolveChips({ e2: 'c' }, ['core']), ['core', 'ex6']);          // 中身があれば隠さない
  assert.deepEqual(resolveChips({ p1: 'c' }, undefined), ['core']);
});

test('songs/ の曲：保存してあるチップ（無ければ中身から）で、中身のあるチャンネルがすべて使える', () => {
  const dir = new URL('../songs/', import.meta.url);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.json'))) {
    const song = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
    const use = chipChannels(resolveChips(song.channels, song.chips));
    for (const [ch, text] of Object.entries(song.channels)) {
      if (text.trim()) assert.ok(use.includes(ch), `${f} ${ch}`);
    }
  }
});

test('チャンネル数を選ぶチップ（WaveMem）：数を 1〜8 に収め、数の無いものは 8、同じチップは大きいほう', () => {
  assert.deepEqual(parseChip('wm8:4'), { id: 'wm8', count: 4 });
  assert.deepEqual(parseChip('ex6'), { id: 'ex6', count: null });
  assert.deepEqual(normalizeChips(['wm8:3', 'wd1']), ['core', 'wd1', 'wm8:3']);
  assert.deepEqual(normalizeChips(['wm8']), ['core', 'wm8:8']);
  assert.deepEqual(normalizeChips(['wm8:0', 'wm8:99']), ['core', 'wm8:8']);
  assert.deepEqual(normalizeChips(['wm8:2', 'wm8:5']), ['core', 'wm8:5']);
  assert.deepEqual(chipChannels(['wm8:3']), ['p1', 'p2', 'tri', 'noi', 'w1', 'w2', 'w3']);
  assert.equal(chipCount(['core', 'wm8:3'], 'wm8'), 3);
  assert.equal(chipCount(['core', 'ex6'], 'ex6'), 3);
  assert.equal(chipCount(['core'], 'ex6'), 0);
  assert.deepEqual(withChip(['core', 'ex6'], 'wm8', 4), ['core', 'ex6', 'wm8:4']);
  assert.deepEqual(withChip(['core', 'wm8:4'], 'wm8', 2), ['core', 'wm8:2']);
  assert.deepEqual(withChip(['core', 'ex6', 'wm8:4'], 'ex6', 0), ['core', 'wm8:4']);
  assert.deepEqual(withChip(['core'], 'core', 0), ['core']);                      // 必ず使うチップは外れない
  // 中身から決める：書いてある一番後ろのチャンネルまで
  assert.deepEqual(chipsFor({ w3: 'c', w1: 'c' }), ['core', 'wm8:3']);
  assert.deepEqual(resolveChips({ w5: 'c' }, ['core', 'wm8:2']), ['core', 'wm8:5']);
});
