import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseMML, CHANNELS } from '../src/mml.js';
import { rowOf, rowLabel, rowRange, layout, noteRect, noteAt, snapFloor, snapCeil, SNAPS, resolveOverlaps } from '../ui/roll.js';
import { notesToMML, locate, replaceRange } from '../ui/mmledit.js';
import { nudge, scaleClasses, History, noteAtTextPos } from '../ui/roll.js';

test('カーソル位置の音符：音符の上ならその音、間なら後ろの一番近い音、最後より後ろなら最後の音', () => {
  const src = 'O4 c4 d4\n[e8 f8]2';
  const list = parseMML({ p1: src }).notes.p1;
  const at = pos => { const n = noteAtTextPos(list, pos); return n && `${src.slice(n.from, n.to)}@${n.tick}`; };
  assert.equal(at(3), 'c4@0');          // c4 の頭
  assert.equal(at(5), 'c4@0');          // c4 の終わり
  assert.equal(at(0), 'c4@0');          // O4 の上 → 後ろの一番近い c4
  assert.equal(at(9), 'e8@96');         // [ の上 → e8（ループの1回目）
  assert.equal(at(src.length), 'f8@168'); // 最後より後ろ → 最後の音
  assert.equal(noteAtTextPos([], 3), null);
});

test('キーボードの移動は範囲と音域の中に収まる', () => {
  const b = { t0: 192, t1: 384, lo: 60, hi: 72 };
  assert.deepEqual(nudge({ tick: 192, len: 48, midi: 60 }, { dt: -12 }, b), { tick: 192, midi: 60 });
  assert.deepEqual(nudge({ tick: 330, len: 48, midi: 70 }, { dt: 12, dm: 12 }, b), { tick: 336, midi: 72 });
  assert.deepEqual(nudge({ tick: 240, len: 24, midi: 65 }, { dm: -1 }, b), { tick: 240, midi: 64 });
});

test('スケール：メジャー・マイナー・ハーモニックマイナー（C# ハーモニックマイナーは B# を含む）', () => {
  assert.deepEqual([...scaleClasses(0, 'major')].sort((a, b) => a - b), [0, 2, 4, 5, 7, 9, 11]);
  assert.deepEqual([...scaleClasses(9, 'minor')].sort((a, b) => a - b), [0, 2, 4, 5, 7, 9, 11]);
  const cs = scaleClasses(1, 'harmonic');
  assert.ok(cs.has(0) && cs.has(1) && cs.has(8) && !cs.has(11));
  assert.equal(scaleClasses(null, 'major'), null);
});

test('履歴：戻す・やり直す・戻したあとに新しく積むと先の履歴は消える', () => {
  const h = new History('a');
  assert.equal(h.undo(), null);
  h.push('b');
  h.push('c');
  assert.equal(h.undo(), 'b');
  assert.equal(h.undo(), 'a');
  assert.equal(h.undo(), null);
  assert.equal(h.redo(), 'b');
  assert.equal(h.push('d'), 2);
  assert.equal(h.redo(), null);
  assert.deepEqual(h.states, ['a', 'b', 'd']);
});

test('入力 → 元に戻す → やり直す で MML が一致する（index.html と同じ手順）', () => {
  const set = JSON.parse(readFileSync(new URL('../songs/1面.json', import.meta.url), 'utf8')).channels;
  const original = set.p1;
  const loc0 = locate(set, 'p1', 12, 20);
  const h = new History(loc0.notes);
  const texts = [original];
  let text = original;
  const edit = notes => {
    const loc = locate({ ...set, p1: text }, 'p1', 12, 20);
    assert.equal(loc.ok, true, loc.reason);
    text = replaceRange(text, loc, notes);
    const i = h.push(notes);
    texts.length = i;
    texts[i] = text;
  };
  edit(loc0.notes.map(n => ({ ...n, midi: n.midi + 1 })));
  const afterFirst = text;
  edit(h.states[1].filter((_, i) => i !== 0));
  const afterSecond = text;
  // 戻す：覚えた文字に戻る。一番最初は手で書いた元の MML
  h.undo(); text = texts[h.index];
  assert.equal(text, afterFirst);
  h.undo(); text = texts[h.index];
  assert.equal(text, original);
  // やり直す
  h.redo(); text = texts[h.index];
  assert.equal(text, afterFirst);
  h.redo(); text = texts[h.index];
  assert.equal(text, afterSecond);
  // 覚えた文字と、履歴の音符から作り直した MML も一致する
  const loc = locate({ ...set, p1: afterSecond }, 'p1', 12, 20);
  assert.equal(replaceRange(afterSecond, loc, h.states[1]), afterFirst);
});

test('打ち込みの重なり：置いた音を優先して、手前の音は切り、中で始まる音は消す', () => {
  const a = { tick: 0, len: 72, midi: 60 };      // 手前から重なる → 48 に切る
  const b = { tick: 72, len: 24, midi: 67 };     // winner の中で始まる → 消える
  const c = { tick: 96, len: 24, midi: 64 };     // 重ならない → そのまま
  const w = { tick: 48, len: 48, midi: 72 };
  const out = resolveOverlaps([a, b, c, w], w);
  assert.deepEqual(out.map(n => [n.tick, n.len, n.midi]), [[0, 48, 60], [48, 48, 72], [96, 24, 64]]);
  // 重なりが無くなったので、MML に書き出しても音符が消えない（画面と MML が一致する）
  const { mml } = notesToMML(out, 1);
  assert.equal(mml, 'O4 c4 >c4 <e8 r4.');
});

test('スナップは範囲の頭を基準にそろえる', () => {
  assert.equal(snapFloor(250, 192, 12), 240);
  assert.equal(snapCeil(250, 192, 12), 252);
  assert.equal(snapFloor(192, 192, 16), 192);
  assert.equal(snapCeil(193, 192, 16), 208);
  // スナップの長さはすべて整数 tick（MML にそのまま書ける）
  for (const [, t] of SNAPS) assert.ok(Number.isInteger(t) && t > 0);
});

test('音程の行と名前', () => {
  assert.equal(rowOf('p1', 60), 60);
  assert.equal(rowLabel('p1', 60), 'C4');
  assert.equal(rowLabel('p1', 61), 'C#4');
  assert.equal(rowLabel('p1', 45), 'A2');
});

test('ノイズは周期を行にする（小さい周期＝高い音が上）', () => {
  assert.equal(rowOf('noi', 0), 15);
  assert.equal(rowOf('noi', 15), 0);
  assert.equal(rowLabel('noi', rowOf('noi', 5)), 'n5');
  // 音名で書いたノイズは音源（channels.js）と同じ換算：round((96 - midi) / 4)
  assert.equal(rowLabel('noi', rowOf('noi', 60)), 'n9');
});

test('表示する行の範囲は音符を含み、最低2オクターブ', () => {
  assert.deepEqual(rowRange('p1', [[]]), [48, 84]);
  const [lo, hi] = rowRange('p1', [[{ midi: 60 }, { midi: 62 }]]);
  assert.ok(lo <= 60 && hi >= 62 && hi - lo >= 24);
  const [lo2, hi2] = rowRange('p1', [[{ midi: 40 }], [{ midi: 90 }]]);
  assert.ok(lo2 <= 40 && hi2 >= 90);
  assert.deepEqual(rowRange('noi', [[{ midi: 3 }]]), [0, 15]);
});

test('音符の四角形の位置と、位置 → tick・行の逆算', () => {
  const L = layout({ zoom: 1, rowH: 8, lo: 60, hi: 72, keyW: 44, headH: 18 });
  assert.deepEqual(noteRect('p1', { tick: 192, end: 240, midi: 72 }, L), { x: 236, y: 18, w: 47, h: 7, row: 72 });
  assert.deepEqual(noteRect('p1', { tick: 0, end: 12, midi: 60 }, L), { x: 44, y: 114, w: 11, h: 7, row: 60 });
  assert.equal(L.tickAt(236), 192);
  assert.equal(L.rowAt(18), 72);
  assert.equal(L.rowAt(25), 72);
  assert.equal(L.rowAt(26), 71);
  assert.equal(L.height(), 18 + 13 * 8);
});

test('再生位置で鳴っている音符', () => {
  const list = [{ tick: 0, end: 24 }, { tick: 24, end: 48 }, { tick: 96, end: 120 }];
  assert.equal(noteAt(list, 0), list[0]);
  assert.equal(noteAt(list, 23), list[0]);
  assert.equal(noteAt(list, 24), list[1]);
  assert.equal(noteAt(list, 60), null);
  assert.equal(noteAt(list, 119), list[2]);
  assert.equal(noteAt([], 5), null);
});

test('songs/ の全曲：全チャンネルの音符が表示範囲の行に入り、曲の長さの中にあり、音程を持つ', () => {
  const dir = new URL('../songs/', import.meta.url);
  const files = readdirSync(dir).filter(f => f.endsWith('.json'));
  assert.ok(files.length > 0);
  for (const f of files) {
    const song = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
    const r = parseMML(song.channels);
    assert.deepEqual(r.errors, [], f);
    for (const ch of CHANNELS) {
      const list = r.notes[ch] || [];
      const [lo, hi] = rowRange(ch, [list]);
      for (const n of list) {
        assert.equal(typeof n.midi, 'number', `${f} ${ch}`);
        const row = rowOf(ch, n.midi);
        assert.ok(row >= lo && row <= hi, `${f} ${ch} row ${row} not in ${lo}-${hi}`);
        assert.ok(n.tick >= 0 && n.end <= r.length, `${f} ${ch} note outside song`);
      }
    }
  }
});
