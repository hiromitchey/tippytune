import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMML, CHANNELS } from '../src/mml.js';
import { BUILTIN, PRESET_NAME, songMacros, insertPreset, previewSetup } from '../ui/presets.js';

const lead = BUILTIN.find(p => p.name === 'lead');

test('用意した楽器：名前の形・向いているチャンネルで読んでエラーが無い・音量の推移を持つ', () => {
  assert.equal(new Set(BUILTIN.map(p => p.name)).size, BUILTIN.length);
  for (const p of BUILTIN) {
    assert.match(p.name, PRESET_NAME, p.name);
    for (const ch of p.for) {
      assert.ok(CHANNELS.includes(ch), `${p.name} ${ch}`);
      const { setup, errors } = previewSetup(p, ch);
      assert.deepEqual(errors, [], `${p.name} ${ch}`);
      assert.ok(setup.some(e => e.type === 'venv' && !e.reset), `${p.name} ${ch} に音量の推移`);
    }
  }
});

test('曲のマクロ：コメントの行は除き、同じ名前は最後のもの', () => {
  const set = { p1: '; $x = c\n$lead = @0  V10\nc', noi: '$k = @v{15 0} n10\n$lead = @1' };
  assert.deepEqual(songMacros(set), [{ name: 'lead', body: '@1', ch: 'noi' }, { name: 'k', body: '@v{15 0} n10', ch: 'noi' }]);
});

test('楽器を入れる：定義を先頭のコメントのあとに足し、呼び出しをカーソル位置に（空白を補う）', () => {
  const set = { p1: '; メロディ\nT150 L8\nc d e' };
  const pos = set.p1.indexOf('c d');         // c の前
  const r = insertPreset(set, 'p1', lead, pos);
  assert.equal(r.defined, 'added');
  assert.equal(r.name, 'lead');
  assert.equal(r.text, `; メロディ\n$lead = ${lead.body}\nT150 L8\n$lead c d e`);
  assert.equal(r.text.slice(r.callAt, r.callAt + 5), '$lead');
  const parsed = parseMML({ p1: r.text });
  assert.deepEqual(parsed.errors, []);
  assert.ok(parsed.events.some(e => e.type === 'venv'));
});

test('楽器を入れる：同じ名前・同じ中身の定義があればそのまま使い、中身が違えば名前を変える', () => {
  const same = { p1: 'c', p2: `$lead = ${lead.body}\nd` };
  const a = insertPreset(same, 'p1', lead, 0);
  assert.deepEqual([a.defined, a.name, a.text], ['exists', 'lead', '$lead c']);
  const diff = { p1: '$lead = @0 V3\nc d' };
  const b = insertPreset(diff, 'p1', lead, null);
  assert.deepEqual([b.defined, b.name], ['renamed', 'lead2']);
  assert.equal(b.text, `$lead = @0 V3\n$lead2 = ${lead.body}\n$lead2 c d`);
  assert.deepEqual(parseMML({ p1: b.text }).errors, []);
});

test('楽器を入れる：カーソルが定義を足す場所より後ろなら、その分ずらして入れる／音楽の行が無いときは末尾', () => {
  const set = { tri: 'L8\nc d' };
  const r = insertPreset(set, 'tri', BUILTIN.find(p => p.name === 'bass'), set.tri.indexOf('d'));
  assert.equal(r.text.split('\n').slice(-1)[0], 'c $bass d');
  const empty = insertPreset({}, 'noi', BUILTIN.find(p => p.name === 'kick'), null);
  assert.equal(empty.text, `$kick = ${BUILTIN.find(p => p.name === 'kick').body}\n$kick`);
});

test('試聴用の設定：先に前の楽器の推移を解除し、テンポを除いて推移やアルペジオを含む', () => {
  const { setup } = previewSetup({ name: 'x', body: 'T200 @1 V9 @a{0 4 7} @p{2 0}' }, 'e1');
  const first = setup.findIndex(e => !e.reset);
  assert.ok(setup.slice(0, first).every(e => e.reset && e.ch === 'e1'));
  assert.deepEqual(setup.slice(0, first).map(e => e.type).sort(), ['arp', 'denv', 'penv', 'rel', 'venv', 'vib']);
  assert.ok(setup.slice(first).every(e => !e.reset));
  assert.deepEqual(setup.slice(first).map(e => e.type).sort(), ['arp', 'duty', 'penv', 'vol']);
});

test('WD-1 の変調の表は上下のつり合いがとれている（1 周でずれると音程が下や上にかたよる）', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const STEP = [0, 1, 2, 4, null, -4, -2, -1];
  const drift = table => table.reduce((s, v) => s + (STEP[v] ?? 0), 0);       // 4（リセット）が無い表だけ調べる
  const tables = text => [...text.matchAll(/@f\{([^}]*)\}/gi)].map(m => m[1].trim().split(/[\s,]+/).map(Number)).filter(t => !t.includes(4));
  for (const p of BUILTIN) for (const t of tables(p.body)) assert.equal(drift(t), 0, `楽器 ${p.name}`);
  const dir = new URL('../songs/', import.meta.url);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.json'))) {
    const song = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
    for (const text of Object.values(song.channels)) for (const t of tables(text)) assert.equal(drift(t), 0, f);
  }
});

test('チャンネルで使える楽器：どのチャンネルにも用意した楽器があり、使えないもの（@w など）は出さない', async () => {
  const { instrumentsFor } = await import('../ui/presets.js');
  const { CHANNELS } = await import('../src/chips.js');
  for (const ch of CHANNELS) assert.ok(instrumentsFor(ch).builtin.length > 0, ch);
  assert.ok(instrumentsFor('p1').builtin.every(p => p.for.includes('p1')));
  const song = [{ name: 'w', body: '@w{0 15}' }, { name: 'v', body: '@v{15 0}' }, { name: 'k', body: '@k{1 2 3 4 5 6 7 8}' }];
  assert.deepEqual(instrumentsFor('p1', { song }).song.map(p => p.name), ['v']);
  assert.deepEqual(instrumentsFor('w3', { song }).song.map(p => p.name), ['w', 'v']);
  assert.deepEqual(instrumentsFor('f2', { user: song }).user.map(p => p.name), ['v', 'k']);
});
