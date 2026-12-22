import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES, DEFAULT_TEMPLATE } from '../ui/templates.js';
import { parseMML, ticksPerBar } from '../src/mml.js';
import { chipChannels, normalizeChips, resolveChips } from '../src/chips.js';

test('ひな形：名前は重ならず、既定のひな形がある', () => {
  assert.equal(new Set(TEMPLATES.map(t => t.id)).size, TEMPLATES.length);
  assert.ok(TEMPLATES.some(t => t.id === DEFAULT_TEMPLATE));
  for (const t of TEMPLATES) assert.ok(t.label && t.desc, t.id);
});

test('ひな形：MML にエラーが無く、書いてあるチャンネルはすべて選んだ音源のもの', () => {
  for (const t of TEMPLATES) {
    const r = parseMML(t.channels);
    assert.deepEqual(r.errors, [], t.id);
    assert.deepEqual(resolveChips(t.channels, t.chips), normalizeChips(t.chips), `${t.id}：チップが足りない`);
    const use = chipChannels(t.chips);
    for (const ch of Object.keys(t.channels)) assert.ok(use.includes(ch), `${t.id} ${ch}`);
  }
});

test('ひな形：「空っぽ」以外は鳴る音があり、小節の区切りで終わる', () => {
  for (const t of TEMPLATES.filter(t => t.id !== 'empty')) {
    const r = parseMML(t.channels);
    assert.ok(r.length > 0, t.id);
    assert.equal(r.length % ticksPerBar, 0, `${t.id}：${r.length / ticksPerBar} 小節`);
  }
  assert.equal(parseMML(TEMPLATES.find(t => t.id === 'empty').channels).length, 0);
});
