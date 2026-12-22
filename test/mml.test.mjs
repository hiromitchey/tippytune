import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMML, settingsAt, ticksPerBar } from '../src/mml.js';

const Q = ticksPerBar / 4;        // 4分音符の tick
const notes = (set, ch = 'p1') => parseMML(typeof set === 'string' ? { [ch]: set } : set).notes[ch];
const simple = list => list.map(n => [n.tick, n.end - n.tick]);

test('音長・付点・休符・既定の音長', () => {
  const r = parseMML({ p1: 'L8 c d4 e4. r2 f' });
  assert.deepEqual(simple(r.notes.p1), [[0, Q / 2], [Q / 2, Q], [Q * 1.5, Q * 1.5], [Q * 5, Q / 2]]);
  assert.equal(r.length, Q * 5.5);
  assert.deepEqual(r.errors, []);
});

test('複付点', () => {
  assert.deepEqual(simple(notes('c4..')), [[0, Q * 1.75]]);
});

test('タイは1つの音符にまとまる', () => {
  assert.deepEqual(simple(notes('c4&c8 d4')), [[0, Q * 1.5], [Q * 1.5, Q]]);
});

test('オクターブ・シャープ・フラット（イベントと音符の両方に音程が入る）', () => {
  const r = parseMML({ p1: 'O4 c > c < b- c+ c#' });
  const midi = r.events.filter(e => e.type === 'note').map(e => e.value);
  assert.deepEqual(midi, [60, 72, 70, 61, 61]);
  assert.deepEqual(r.notes.p1.map(n => n.midi), [60, 72, 70, 61, 61]);
});

test('ループは入れ子でも展開される（回数省略は2回）', () => {
  assert.equal(notes('[c [d]3]2').length, 8);
  assert.equal(notes('[c d]').length, 4);
});

test('マクロは他のチャンネルで定義したものも使える', () => {
  const r = parseMML({ p1: '$m = c d\n$m $m', p2: '$m' });
  assert.equal(r.notes.p1.length, 4);
  assert.equal(r.notes.p2.length, 2);
  assert.deepEqual(r.errors, []);
});

test('未定義のマクロはエラー', () => {
  assert.match(parseMML({ p1: '$nope c' }).errors[0], /未定義のマクロ/);
});

test('ループ位置 * とずれの検出', () => {
  assert.equal(parseMML({ p1: 'c4 * d4' }).loopStart, Q);
  assert.equal(parseMML({ p1: 'c4 d4' }).loopStart, 0);
  assert.match(parseMML({ p1: 'c4 * d4', p2: '* c4 d4' }).errors[0], /ずれている/);
});

test('音符の元位置は、ループ・マクロを展開しても元の文字を指す', () => {
  const src = '$m = e8\nO4 [c d]2 $m';
  const r = parseMML({ p1: src });
  assert.deepEqual(r.notes.p1.map(n => src.slice(n.from, n.to)), ['c', 'd', 'c', 'd', '$m']);
});

test('コメントとマクロ定義の行を消しても位置はずれない', () => {
  const src = '; メモ c d e\n$x = g\nO4 a4 b8';
  const r = parseMML({ p1: src });
  assert.deepEqual(r.notes.p1.map(n => src.slice(n.from, n.to)), ['a4', 'b8']);
});

test('ゲートタイム q で off が早まる', () => {
  const r = parseMML({ p1: 'q4 c4' });
  const off = r.events.find(e => e.type === 'off');
  assert.equal(off.tick, Q / 2);
});

test('同じ tick では off が note より先に並ぶ', () => {
  const r = parseMML({ p1: 'c4 c4' });
  const at = r.events.filter(e => e.tick === Q).map(e => e.type);
  assert.deepEqual(at, ['off', 'note']);
});

test('楽器マクロのイベント', () => {
  const r = parseMML({ p1: '@v{15 10 5} @d{2 0} @r3 @m10,20,8 @e4 c' });
  const types = r.events.filter(e => e.type !== 'note' && e.type !== 'off').map(e => [e.type, e.value]);
  assert.deepEqual(types, [['venv', [15, 10, 5]], ['denv', [2, 0]], ['rel', 3], ['vib', [10, 20, 8]], ['env', 4]]);
});

test('settingsAt：その時点で効いている設定を、種類ごとに最後のものだけ、起きた順に', () => {
  const r = parseMML({ p1: 'T150 V10 @d{2 1} c4 V8 @0 d4 T120 e4', p2: 'V3 c1' });
  const at = (tick, ch) => settingsAt(r.events, tick, ch).map(e => [e.type, e.value]);
  assert.deepEqual(at(Q - 1, 'p1'), [['tempo', 150], ['vol', 10], ['denv', [2, 1]]]);
  // @0（デューティ固定）は @d{} より後なので、反映すると推移が消える順になる
  assert.deepEqual(at(Q * 2, 'p1'), [['denv', [2, 1]], ['vol', 8], ['duty', 0], ['tempo', 120]]);
  assert.deepEqual(at(0, 'p2'), [['tempo', 150], ['vol', 3]]);
});

test('ループの範囲：開始・終了・各回の開始・回数', () => {
  const r = parseMML({ p1: 'r4 [c d]3 e' });
  assert.equal(r.loops.p1.length, 1);
  const lp = r.loops.p1[0];
  assert.deepEqual([lp.pos, lp.n, lp.start, lp.end, lp.iters, lp.depth], [3, 3, Q, Q * 7, [Q, Q * 3, Q * 5], 0]);
  assert.equal(r.notes.p1.length, 7);
  assert.deepEqual(r.errors, []);
});

test('入れ子のループは内側が深さ1で、外側の回数ぶん記録される', () => {
  const r = parseMML({ p1: '[c [d]2]2' });
  const outer = r.loops.p1.filter(l => l.pos === 0), inner = r.loops.p1.filter(l => l.pos === 3);
  assert.equal(outer.length, 1);
  assert.equal(inner.length, 2);
  assert.deepEqual([outer[0].start, outer[0].end, outer[0].iters, outer[0].depth], [0, Q * 6, [0, Q * 3], 0]);
  assert.deepEqual(inner.map(l => [l.start, l.end, l.depth]), [[Q, Q * 3, 1], [Q * 4, Q * 6, 1]]);
});

test('ループの目印は、音符の元位置・行の状態・エラーの判定に影響しない', () => {
  const src = 'O4 [c d]2\ne4';
  const r = parseMML({ p1: src });
  assert.deepEqual(r.notes.p1.map(n => src.slice(n.from, n.to)), ['c', 'd', 'c', 'd', 'e4']);
  assert.equal(r.lines.p1.get(src.indexOf('\n')).tick, Q * 4);
  assert.deepEqual(r.errors, []);
});

test('参照 {p1 a-b >n}：遅らせて入れ、はみ出しは切る。音量はこのチャンネルのもの', () => {
  const r = parseMML({ p1: 'L8 c d e f g a b >c', p2: 'V5 {p1 1-1 >16}' });
  const p1 = r.notes.p1.map(n => [n.tick, n.end - n.tick, n.midi]);
  const p2 = r.notes.p2.map(n => [n.tick, n.end - n.tick, n.midi]);
  assert.deepEqual(p2, p1.map(([t, l, m], i) => [t + 12, i === 7 ? 12 : l, m]));
  assert.equal(r.length, ticksPerBar);
  assert.deepEqual(r.errors, []);
  assert.ok(r.notes.p2.every(n => n.ref === 'p1'));
  assert.deepEqual(r.events.filter(e => e.ch === 'p2' && e.type === 'vol').map(e => e.value), [5]);
});

test('参照：遅らせないコピー・途中の位置から入れる・元の位置は {…} を指す', () => {
  const src = 'r1 {p1 2-3}';
  const r = parseMML({ p1: 'c1 d1 e1', p2: src });
  assert.deepEqual(r.notes.p2.map(n => [n.tick, n.midi]), [[ticksPerBar, 62], [2 * ticksPerBar, 64]]);
  assert.deepEqual(r.notes.p2.map(n => src.slice(n.from, n.to)), ['{p1 2-3}', '{p1 2-3}']);
});

test('参照のエラー：自分自身・連鎖・書き方', () => {
  assert.match(parseMML({ p1: '{p1 1-1}' }).errors.join(), /自分自身/);
  assert.match(parseMML({ p1: 'c1', p2: '{p1 1-1}', e1: '{p2 1-1}' }).errors.join(), /連鎖/);
  assert.match(parseMML({ p1: 'c1', p2: '{p9 1-1}' }).errors.join(), /書き方/);
  assert.match(parseMML({ p1: 'c1', p2: '{p1 3-2}' }).errors.join(), /書き方/);
});

test('音程の推移 @p{} とアルペジオ @a{} のイベント（負の数も）', () => {
  const r = parseMML({ p1: '@p{12 7 0} @a{0 4 7} @p{0 -2} @a{} c' });
  const got = r.events.filter(e => e.type === 'penv' || e.type === 'arp').map(e => [e.type, e.value]);
  assert.deepEqual(got, [['penv', [12, 7, 0]], ['arp', [0, 4, 7]], ['penv', [0, -2]], ['arp', []]]);
  assert.deepEqual(r.errors, []);
  assert.match(parseMML({ p1: '@p c' }).errors.join(), /@p の後は/);
});

test('読めない文字はエラーにして読み飛ばす', () => {
  const r = parseMML({ p1: 'c hz d' });
  assert.equal(r.notes.p1.length, 2);
  assert.equal(r.errors.length, 2);
});

test('設定のイベントに、書いた位置（マクロの中なら $名前 を呼んだ位置）が入る', () => {
  const text = '$soft = @w{0 15}\n$bright = @w{15 0 15 0}\nL4 $soft c d $bright e';
  const r = parseMML({ w1: text });
  const waves = r.events.filter(e => e.type === 'wave');
  assert.deepEqual(waves.map(e => text.slice(e.from).match(/^\$\w+/)?.[0]), ['$soft', '$bright']);
  const direct = parseMML({ wd: 'V9 @w{1 2} c' }).events;
  assert.equal(direct.find(e => e.type === 'vol').from, 0);
  assert.equal(direct.find(e => e.type === 'wave').from, 3);
});

test('拍子 M3/4：小節の長さが 3 拍になり、参照 {p1 a-b} の小節もそれで数える', () => {
  const r = parseMML({ p1: 'M3/4 L4 c d e f g a', p2: 'r2. {p1 2-2}' });
  assert.deepEqual(r.errors, []);
  assert.equal(r.barTicks, Q * 3);
  assert.equal(r.meter, '3/4');
  // p2 は 1 小節休んで、p1 の 2 小節目（f g a）を 2 小節目に入れる
  assert.deepEqual(r.notes.p2.map(n => [n.tick, n.midi]), [[Q * 3, 65], [Q * 4, 67], [Q * 5, 69]]);
  assert.equal(r.length, Q * 6);
});

test('拍子：省くと 4/4。6/8 も書ける。@m（ビブラート）と smp は拍子と見なさない', () => {
  assert.equal(parseMML({ p1: 'c' }).barTicks, Q * 4);
  assert.equal(parseMML({ p1: 'c' }).meter, '4/4');
  assert.equal(parseMML({ p1: 'M6/8 c' }).barTicks, Q * 3);
  const r = parseMML({ p1: '@m10,2,3 c', smp: '' });
  assert.deepEqual([r.barTicks, r.errors], [Q * 4, []]);
  // マクロの中に書いてもよい
  assert.equal(parseMML({ p1: '$head = T120 M3/4\n$head c' }).barTicks, Q * 3);
});

test('拍子のエラー：途中に書く・チャンネルで違う・書き方', () => {
  assert.ok(parseMML({ p1: 'c M3/4 d' }).errors.some(e => e.includes('曲の頭')));
  assert.ok(parseMML({ p1: 'M3/4 c', p2: 'M4/4 c' }).errors.some(e => e.includes('違う')));
  assert.ok(parseMML({ p1: 'M3 c' }).errors.some(e => e.includes('M の後')));
  // 同じ拍子を複数のチャンネルに書くのはよい
  assert.deepEqual(parseMML({ p1: 'M3/4 c', p2: 'M3/4 e' }).errors, []);
});
