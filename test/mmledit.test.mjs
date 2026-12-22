import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMML, ticksPerBar, CHANNELS } from '../src/mml.js';
import { lengthTokens, notesToMML, locate, replaceRange, bodyToMML, locateLoop, replaceLoopBody, setTempo , setMeter } from '../ui/mmledit.js';

const tempoOf = set => parseMML(set).events.find(e => e.type === 'tempo')?.value;

test('テンポ：最初の T の数字を書き換える（コメントの中・マクロ名・ほかのチャンネルは触らない）', () => {
  const set = { p1: '; T999 はメモ\n$stab = c\nT150 L8 $stab d', p2: 'T120 c' };
  const r = setTempo(set, 176);
  assert.deepEqual([r.ch, r.bpm, r.inserted], ['p1', 176, false]);
  assert.equal(r.text, '; T999 はメモ\n$stab = c\nT176 L8 $stab d');
  assert.equal(tempoOf({ ...set, p1: r.text }), 176);
});

test('テンポ：p1 に T が無ければ次のチャンネルの T、どこにも無ければ p1 の最初の音楽の行に足す', () => {
  assert.equal(setTempo({ p1: 'c d', tri: 'L8 T90 c' }, 100).ch, 'tri');
  const r = setTempo({ p1: '; メモ\n$lead = @0\n\nL8 c d', p2: '$lead e' }, 168);
  assert.deepEqual([r.ch, r.inserted], ['p1', true]);
  assert.equal(r.text, '; メモ\n$lead = @0\n\nT168 L8 c d');
  assert.equal(tempoOf({ p1: r.text }), 168);
  assert.equal(setTempo({}, 150).text, 'T150 ');
});

test('テンポ：30〜300 に収め、小数は丸める', () => {
  assert.equal(setTempo({ p1: 'T120 c' }, 10).bpm, 30);
  assert.equal(setTempo({ p1: 'T120 c' }, 999).text, 'T300 c');
  assert.equal(setTempo({ p1: 'T120 c' }, 150.6).bpm, 151);
});

test('テンポ：実際の曲で、書き換えたあとも音の並びは変わらずテンポだけ変わる', () => {
  const set = song('ボス');
  const r = setTempo(set, 180);
  const a = parseMML(set), b = parseMML({ ...set, [r.ch]: r.text });
  assert.equal(tempoOf(set), 168);
  assert.equal(tempoOf({ ...set, [r.ch]: r.text }), 180);
  for (const c of CHANNELS) assert.deepEqual(simple(b.notes[c]), simple(a.notes[c]), c);
});

const loopAtBar = (set, ch, bar) => parseMML(set).loops[ch].find(l => l.start === (bar - 1) * ticksPerBar && l.depth === 0);

test('ループの中身の MML：既定の音長を省き、オクターブを元に戻す', () => {
  // [f>f<]4 を L8 O2 で書いたときと同じ音
  const notes = [{ tick: 0, len: 24, midi: 41 }, { tick: 24, len: 24, midi: 53 }];
  assert.equal(bodyToMML(notes, 48, { oct: 2, len: 24, q: 5 }), 'f >f <');
  assert.equal(bodyToMML([], 48, { oct: 4, len: 48, q: 8 }), 'r');
  // 休符も既定の音長（ここでは 8分）なら長さを省く
  assert.equal(bodyToMML([{ tick: 12, len: 12, midi: 84 }], 48, { oct: 4, len: 24, q: 8 }), 'r16 O6 c16 r O4');
});

test('ループの中：同じ音符で書き戻しても曲が1音も変わらず、[ ] と回数は残る', () => {
  const set = song('1面');
  const loc = locateLoop(set, 'tri', loopAtBar(set, 'tri', 13));
  assert.equal(loc.ok, true, loc.reason);
  assert.deepEqual([loc.n, loc.len, loc.notes.length], [4, 48, 2]);
  const text = replaceLoopBody(set.tri, loc, loc.notes);
  assert.match(text, /\[f >f <\]4/);
  const a = parseMML(set), b = parseMML({ ...set, tri: text });
  for (const c of CHANNELS) assert.deepEqual(simple(b.notes[c]), simple(a.notes[c]), c);
});

test('ループの中を変えると、全部の回に反映され、ほかの音は変わらない', () => {
  const set = song('1面');
  const loc = locateLoop(set, 'tri', loopAtBar(set, 'tri', 13));
  const up = loc.notes.map(n => ({ ...n, midi: n.midi + 2 }));
  const b = parseMML({ ...set, tri: replaceLoopBody(set.tri, loc, up) });
  const a = parseMML(set);
  const inBar = (list, yes) => list.filter(n => (n.tick >= 12 * W && n.tick < 13 * W) === yes);
  assert.deepEqual(simple(inBar(b.notes.tri, true)), simple(inBar(a.notes.tri, true)).map(([t, l, m]) => [t, l, m + 2]));
  assert.equal(inBar(b.notes.tri, true).length, 8);
  assert.deepEqual(simple(inBar(b.notes.tri, false)), simple(inBar(a.notes.tri, false)));
  // 書き戻したあと、同じループをもう一度開ける
  const again = locateLoop({ ...set, tri: replaceLoopBody(set.tri, loc, up) }, 'tri', loopAtBar(set, 'tri', 13));
  assert.equal(again.ok, true, again.reason);
  assert.deepEqual(again.notes, up);
});

test('ループの中を開けない場合は理由を返す', () => {
  const first = set => parseMML(set).loops.p1[0];
  const tryOpen = src => locateLoop({ p1: src }, 'p1', first({ p1: src })).reason;
  assert.match(tryOpen('[c >]2'), /オクターブ/);
  assert.match(tryOpen('[V10 c]2'), /指定/);
  assert.match(tryOpen('[c [d]2]2'), /さらにループ/);
  assert.match(tryOpen('$m = [c d]2\n$m'), /マクロ/);
});

const W = ticksPerBar, Q = W / 4;
const song = name => JSON.parse(readFileSync(new URL(`../songs/${name}.json`, import.meta.url), 'utf8')).channels;
const simple = list => (list || []).map(n => [n.tick, n.end - n.tick, n.midi]);

test('音長を長さ記号にする（1つで書けないときはタイで分ける）', () => {
  assert.deepEqual(lengthTokens(Q), ['4']);
  assert.deepEqual(lengthTokens(Q * 1.5), ['4.']);
  assert.deepEqual(lengthTokens(Q * 1.75), ['4..']);
  assert.deepEqual(lengthTokens(W / 12), ['12']);
  assert.deepEqual(lengthTokens(Q + W / 16), ['4', '16']);
  for (let t = 1; t <= W * 2; t++) {
    const sum = lengthTokens(t).reduce((s, tok) => {
      const n = parseInt(tok, 10), dots = tok.length - String(n).length;
      let base = W / n, add = base, len = base;
      for (let d = 0; d < dots; d++) { add /= 2; len += add; }
      return s + len;
    }, 0);
    assert.equal(sum, t, `ticks ${t} → ${lengthTokens(t)}`);
  }
});

test('音符 → MML：休符・オクターブ・1小節1行', () => {
  const { mml } = notesToMML([{ tick: 0, len: Q, midi: 60 }, { tick: Q * 1.5, len: Q / 2, midi: 72 }], 1);
  assert.equal(mml, 'O4 c4 r8 >c8 r2');
  assert.equal(notesToMML([], 2).mml, 'r1\nr1');
});

test('音符 → MML：小節をまたぐ音はタイ、離れたオクターブは O', () => {
  const { mml } = notesToMML([{ tick: Q * 3, len: Q * 2, midi: 60 }, { tick: W + Q, len: Q, midi: 84 }], 2);
  assert.equal(mml, 'O4 r2. c4&\nO4 c4 O6 c4 r2');
  const r = parseMML({ p1: mml });
  assert.deepEqual(simple(r.notes.p1), [[Q * 3, Q * 2, 60], [W + Q, Q, 84]]);
});

test('音符 → MML：単音にする（同じ位置は高い音、重なりは前を切る）', () => {
  const { mml } = notesToMML([
    { tick: 0, len: Q * 2, midi: 60 }, { tick: 0, len: Q, midi: 64 }, { tick: Q, len: Q, midi: 67 },
  ], 1);
  const r = parseMML({ p1: mml });
  assert.deepEqual(simple(r.notes.p1), [[0, Q, 64], [Q, Q, 67]]);
});

test('生成した MML を解析すると同じ音符に戻る（ランダム）', () => {
  let seed = 7;
  const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let k = 0; k < 200; k++) {
    const bars = 1 + rnd(3), notes = [];
    let t = rnd(W / 2);
    while (t < bars * W) {
      const len = [Q / 4, Q / 2, Q, Q * 1.5, W / 12, W / 3, Q * 3][rnd(7)];
      notes.push({ tick: t, len: Math.min(len, bars * W - t), midi: 36 + rnd(60) });
      t += len + [0, 0, Q / 4, Q][rnd(4)];
    }
    const r = parseMML({ p1: notesToMML(notes, bars).mml });
    assert.deepEqual(simple(r.notes.p1), notes.map(n => [n.tick, n.len, n.midi]), `case ${k}`);
  }
});

test('locate：素直な行は開ける。行の途中で切れる範囲は行の境目まで広げる', () => {
  const set = { p1: 'T120 L8\nO4 c d e f g a b >c<\nO5 c4 d4 e4 f4\nO4 [c d]4 e1' };
  const a = locate(set, 'p1', 1, 2);
  assert.equal(a.ok, true, a.reason);
  assert.equal(set.p1.slice(a.from, a.to), 'O5 c4 d4 e4 f4');
  assert.equal(a.widened, false);
  assert.deepEqual(a.notes.map(n => n.midi), [72, 74, 76, 77]);
  // 4小節目だけを開く → ループを含む行（3〜4小節目）全体に広がる
  const b = locate(set, 'p1', 3, 4);
  assert.equal(b.ok, true, b.reason);
  assert.equal(b.widened, true);
  assert.equal(b.t0, 2 * W);
  assert.equal(b.bars, 2);
  assert.equal(b.notes.length, 9);
});

test('locate：置き換えられない範囲は理由を返す', () => {
  assert.match(locate({ p1: 'c1' }, 'p1', 3, 4).reason, /音符も休符の行も無い/);      // チャンネルの終わりより後ろ（後ろに足す打ち込みで扱う）
  assert.match(locate({ p1: '[\nc1\n]2' }, 'p1', 0, 1).reason, /ループ/);
  assert.match(locate({ p1: 'O4 [c1\nd1]2' }, 'p1', 0, 1).reason, /ループ/);
  assert.match(locate({ p1: 'V10 c1' }, 'p1', 0, 1).reason, /指定/);
  assert.match(locate({ p1: '$m = c1\n$m' }, 'p1', 0, 1).reason, /指定/);
  assert.match(locate({ p1: 'c1', p2: '{p1 1-1 >16}' }, 'p2', 0, 1).reason, /参照/);
});

test('小節の途中で始まる行（16分遅れのディレイなど）も開いて書き戻せる', () => {
  const set = { p1: 'L8 q7 r16\nO5 c d e f g a b >c<\nO5 d4 e4 f4 g4' };
  const loc = locate(set, 'p1', 0, 1);
  assert.equal(loc.ok, true, loc.reason);
  assert.deepEqual([loc.t0, loc.t1], [12, 204]);
  // 同じ音符で書き戻しても変わらない（行は実際の小節線で区切られ、小節をまたぐ音はタイ）
  const same = replaceRange(set.p1, loc, loc.notes);
  assert.deepEqual(simple(parseMML({ p1: same }).notes.p1), simple(parseMML(set).notes.p1));
  assert.match(same, /&\nO\d /);
  // 音を変えると同じ位置で変わり、後ろの行は変わらない
  const up = replaceRange(set.p1, loc, loc.notes.map(n => ({ ...n, midi: n.midi + 1 })));
  const a = parseMML(set).notes.p1, b = parseMML({ p1: up }).notes.p1;
  assert.deepEqual(simple(b.slice(0, 8)), simple(a.slice(0, 8)).map(([t, l, m]) => [t, l, m + 1]));
  assert.deepEqual(simple(b.slice(8)), simple(a.slice(8)));
  // 行が小節の途中で終わる場合も（2分音符3つの行）
  const odd = locate({ p1: 'c2 d2 e2\nf2' }, 'p1', 0, 1);
  assert.equal(odd.ok, true, odd.reason);
  assert.deepEqual([odd.t0, odd.t1], [0, 288]);
});

test('replaceRange：後ろの行が頼っている O・L・q を戻す', () => {
  const set = { p1: 'O4 L8 q7\nc d e f g a b >c\nd e f g' };
  const loc = locate(set, 'p1', 0, 1);
  assert.equal(loc.ok, true);
  const text = replaceRange(set.p1, loc, [{ tick: 0, len: W, midi: 48 }]);
  const before = parseMML(set).notes.p1.slice(8), after = parseMML({ p1: text }).notes.p1.slice(1);
  assert.deepEqual(simple(after), simple(before));
});

// 実際の曲で、範囲をそのまま（同じ音符で）置き換えても、曲全体の音符が変わらないこと
const cases = [
  ['1面', 'p1', 12, 20], ['1面', 'p1', 24, 32], ['1面', 'tri', 12, 20], ['1面', 'e2', 12, 20], ['1面', 'saw', 12, 20],
  ['ボス', 'p1', 12, 20], ['ボス', 'p1', 24, 32], ['ボス', 'tri', 20, 21], ['ボス', 'e2', 12, 20],
];

test('実際の曲で置き換えられない場所は、理由付きで断る', () => {
  // p2 のディレイは p1 の参照／v1 の B は行に音量指定がある
  assert.match(locate(song('1面'), 'p2', 12, 20).reason, /参照/);
  assert.match(locate(song('1面'), 'e1', 12, 20).reason, /指定/);
});
for (const [name, ch, b0, b1] of cases) {
  test(`往復：${name} ${ch} ${b0 + 1}〜${b1}小節を同じ音符で置き換えても、曲全体の音符が変わらない`, () => {
    const set = song(name);
    const loc = locate(set, ch, b0, b1);
    assert.equal(loc.ok, true, loc.reason);
    const replaced = { ...set, [ch]: replaceRange(set[ch], loc, loc.notes) };
    const a = parseMML(set), b = parseMML(replaced);
    assert.deepEqual(b.errors, []);
    assert.equal(b.length, a.length);
    assert.equal(b.loopStart, a.loopStart);
    for (const c of CHANNELS) assert.deepEqual(simple(b.notes[c]), simple(a.notes[c]), c);
    // 設定イベント（音量・音色・テンポ）も変わらない
    const settings = r => r.events.filter(e => e.type !== 'note' && e.type !== 'off').map(e => [e.tick, e.ch, e.type, JSON.stringify(e.value)]);
    assert.deepEqual(settings(b), settings(a));
  });
}

test('往復：置き換えたあと、同じ範囲をもう一度開ける', () => {
  const set = song('1面');
  const loc = locate(set, 'p1', 12, 20);
  const moved = loc.notes.map(n => ({ ...n, midi: n.midi + 2 }));
  const text = replaceRange(set.p1, loc, moved);
  const again = locate({ ...set, p1: text }, 'p1', 12, 20);
  assert.equal(again.ok, true, again.reason);
  assert.deepEqual(again.notes, moved);
});

test('後ろに足す打ち込み：音符の無いチャンネルは頭から、音色の指定は残して末尾に足す', async () => {
  const { locateAppend, appendRange } = await import('../ui/mmledit.js');
  const set = { w1: '$w = @w{0 15}\n$w V12' };
  assert.equal(locate(set, 'w1', 0, 2).ok, false);
  const loc = locateAppend(set, 'w1', 0, 2);
  assert.equal(loc.ok, true);
  assert.deepEqual([loc.t0, loc.t1, loc.pad, loc.widened], [0, 2 * ticksPerBar, 0, false]);
  const text = appendRange(loc, [{ tick: ticksPerBar / 4, len: ticksPerBar / 4, midi: 60 }]);
  assert.ok(text.startsWith('$w = @w{0 15}\n$w V12\n'));
  const r = parseMML({ w1: text });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.notes.w1.map(n => [n.tick, n.end - n.tick, n.midi]), [[ticksPerBar / 4, ticksPerBar / 4, 60]]);
  assert.ok(r.events.some(e => e.type === 'wave'));
  assert.equal(r.length, 2 * ticksPerBar);
  // 足したあとは、同じ範囲を普通の打ち込みとして開ける
  assert.equal(locate({ w1: text }, 'w1', 0, 2).ok, true);
});

test('後ろに足す打ち込み：チャンネルの終わりから範囲の頭までは休符で埋める。範囲に音符がある・途中の休符・閉じていないループは断る', async () => {
  const { locateAppend, appendRange } = await import('../ui/mmledit.js');
  const set = { p1: 'L8 O4 c2' };                         // 半小節で終わる
  const loc = locateAppend(set, 'p1', 2, 3);
  assert.deepEqual([loc.ok, loc.t0, loc.pad, loc.padPhase], [true, 2 * ticksPerBar, 1.5 * ticksPerBar, ticksPerBar / 2]);
  const text = appendRange(loc, [{ tick: 0, len: ticksPerBar, midi: 67 }]);
  const r = parseMML({ p1: text });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.notes.p1.map(n => [n.tick, n.midi]), [[0, 60], [2 * ticksPerBar, 67]]);
  // 範囲の頭がチャンネルの終わりより前（同じ小節の後半が空き）→ 終わりから始める
  const mid = locateAppend(set, 'p1', 0, 1);
  assert.equal(mid.ok, false);                             // 小節 0 には音符がある
  const half = locateAppend({ p1: 'r2' }, 'p1', 0, 2);
  assert.deepEqual([half.ok, half.t0, half.widened], [true, ticksPerBar / 2, true]);
  assert.equal(locateAppend({ p1: 'r1 r1 c1' }, 'p1', 0, 1).ok, false);   // 途中の休符
  assert.equal(locateAppend({ p1: '[c4' }, 'p1', 3, 4).ok, false);         // 閉じていないループ
});

test('範囲を広げて開く：チャンネルの終わりより先の小節も含めて開き、打ち込んだあとも同じ範囲で開ける', () => {
  const W = ticksPerBar;
  const set = { p1: '$w = V12\n$w\nO4 c1' };             // 1 小節だけ書いてある
  const loc = locate(set, 'p1', 0, 8);
  assert.equal(loc.ok, true);
  assert.deepEqual([loc.t0, loc.t1], [0, 8 * W]);
  const text = replaceRange(set.p1, loc, [{ tick: 0, len: W, midi: 60 }, { tick: 3 * W, len: W / 2, midi: 64 }]);
  const r = parseMML({ p1: text });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.notes.p1.map(n => [n.tick, n.midi]), [[0, 60], [3 * W, 64]]);
  assert.equal(r.length, 8 * W);
  assert.ok(text.startsWith('$w = V12\n$w\n'));
  // 休符だけの行（4〜8 小節）も含めて、同じ範囲で開き直せる
  const again = locate({ p1: text }, 'p1', 0, 8);
  assert.deepEqual([again.ok, again.t0, again.t1], [true, 0, 8 * W]);
});

test('範囲を広げて開く：後ろの休符だけの行は範囲に収まる分だけ含め、指定のある行の手前で止める。後ろに音楽があれば広げない', () => {
  const W = ticksPerBar;
  const a = locate({ p1: 'O4 c1\nr1\nV10 d1' }, 'p1', 0, 2);      // r1 は含め、V10 の行の手前で止まる
  assert.deepEqual([a.ok, a.t0, a.t1], [true, 0, 2 * W]);
  const b = locate({ p1: 'O4 c1\nr1\nr1\nO4 d1' }, 'p1', 0, 2);   // 範囲（2 小節）を超える r1 は含めない
  assert.deepEqual([b.ok, b.t0, b.t1], [true, 0, 2 * W]);
  const c = locate({ p1: 'O4 c1\nr1\nO4 d1' }, 'p1', 0, 1);       // 後ろに音楽があるので、1 小節のまま
  assert.deepEqual([c.ok, c.t0, c.t1], [true, 0, W]);
});

test('音符の無い小節（曲の途中の休み）：その時間にかかる休符の行を書き換える', () => {
  const W = ticksPerBar;
  // 休符だけの行
  const set = { p1: 'O4 c1\nr1\nO4 d1' };
  const a = locate(set, 'p1', 1, 2);
  assert.deepEqual([a.ok, a.t0, a.t1, a.widened], [true, W, 2 * W, false]);
  const text = replaceRange(set.p1, a, [{ tick: 0, len: W / 4, midi: 67 }]);
  assert.deepEqual(parseMML({ p1: text }).notes.p1.map(n => [n.tick, n.midi]), [[0, 60], [W, 67], [2 * W, 62]]);
  // 同じ行に音符と休符がある（行ぜんぶに広げて開く）
  const b = locate({ p1: 'O4 c1 r1 d1' }, 'p1', 1, 2);
  assert.deepEqual([b.ok, b.t0, b.t1, b.widened, b.notes.length], [true, 0, 3 * W, true, 2]);
  // 休みの小節の行に指定があれば、理由を返す
  assert.match(locate({ p1: 'O4 c1\nV10 r1\nd1' }, 'p1', 1, 2).reason, /指定/);
  // 時間の進まない行（マクロの定義・コメント）は飛ばす
  const c = locate({ p1: '$w = V12\n; 休み\nr1\nO4 c1' }, 'p1', 0, 1);
  assert.deepEqual([c.ok, c.t0, c.t1], [true, 0, W]);
});

test('実際の曲：音符の無い小節を開けたら、同じ音符で書き戻しても曲が1音も変わらない', () => {
  let opened = 0;
  for (const name of ['1面', 'ボス']) {
    const set = song(name);
    const r = parseMML(set);
    const bars = Math.ceil(r.length / W);
    for (const ch of CHANNELS) {
      if (!set[ch]) continue;
      for (let bar = 0; bar < bars; bar++) {
        if ((r.notes[ch] || []).some(n => n.tick < (bar + 1) * W && n.end > bar * W)) continue;
        const loc = locate(set, ch, bar, bar + 1);
        if (!loc.ok) continue;
        opened++;
        const text = replaceRange(set[ch], loc, loc.notes);
        const b = parseMML({ ...set, [ch]: text });
        assert.deepEqual(b.errors, r.errors, `${name} ${ch} ${bar + 1}小節`);
        for (const c of CHANNELS) assert.deepEqual(simple(b.notes[c]), simple(r.notes[c]), `${name} ${ch} ${bar + 1}小節 → ${c}`);
      }
    }
  }
  assert.ok(opened > 0);
});

test('3/4 の曲：打ち込みの範囲と行の区切りが 3 拍の小節になる', async () => {
  const { locateAppend, appendRange } = await import('../ui/mmledit.js');
  const Q3 = ticksPerBar / 4;                // この時点の画面の拍子は 4/4 のまま（曲の M を読む）
  const set = { p1: 'M3/4 V12\nL4 c d e\nf g a' };
  const loc = locate(set, 'p1', 1, 2);
  assert.equal(loc.ok, true);
  assert.deepEqual([loc.t0, loc.t1, loc.bar], [Q3 * 3, Q3 * 6, Q3 * 3]);
  const text = replaceRange(set.p1, loc, [{ tick: 0, len: Q3 * 3, midi: 60 }]);
  const r = parseMML({ p1: text });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.notes.p1.map(n => [n.tick, n.end - n.tick]), [[0, Q3], [Q3, Q3], [Q3 * 2, Q3], [Q3 * 3, Q3 * 3]]);
  // 後ろに足す：2 小節ぶん（3 拍 × 2）を小節ごとの行で
  const app = locateAppend(set, 'p1', 2, 4);
  assert.deepEqual([app.t0, app.t1, app.bar], [Q3 * 6, Q3 * 12, Q3 * 3]);
  const text2 = appendRange(app, [{ tick: 0, len: Q3 * 4, midi: 62 }]);
  assert.deepEqual(text2.split('\n').slice(3), ['O4 d2.&', 'O4 d4 r2']);
});

test('拍子を選ぶ：書いてある M をぜんぶ書き換える。無ければ足す（4/4 は足さない）', () => {
  // どこにも M が無い曲 → いちばん上の音楽のあるチャンネルの頭に足す
  const a = setMeter({ p1: '; メロディ\n$lead = @1\nT120 o4 c d e f', p2: 'o3 c1' }, '3/4');
  assert.equal(a.meter, '3/4');
  assert.equal(a.inserted, true);
  assert.deepEqual(a.changed.map(c => c.ch), ['p1']);
  assert.match(a.changed[0].text, /^; メロディ\n\$lead = @1\nM3\/4 T120 o4 c d e f$/);
  assert.equal(parseMML({ p1: a.changed[0].text }).barTicks, ticksPerBar * 3 / 4);

  // 書いてある M は、チャンネルをまたいでぜんぶ書き換える（食い違うと MML がエラーになるため）
  const b = setMeter({ p1: 'M3/4 o4 c', p2: '; M6/8 と書いたコメント\nM3/4 o3 c' }, '6/8');
  assert.deepEqual(b.changed.map(c => c.ch), ['p1', 'p2']);
  assert.equal(b.changed[0].text, 'M6/8 o4 c');
  assert.equal(b.changed[1].text, '; M6/8 と書いたコメント\nM6/8 o3 c');   // コメントはそのまま
  assert.equal(b.inserted, false);

  // 4/4 に戻すときは、M があれば書き換え、無ければ何もしない（省略と同じ）
  assert.equal(setMeter({ p1: 'M3/4 o4 c' }, '4/4').changed[0].text, 'M4/4 o4 c');
  assert.deepEqual(setMeter({ p1: 'o4 c' }, '4/4').changed, []);

  // 使えない拍子は断る
  assert.equal(setMeter({ p1: 'o4 c' }, '7/16').meter, null);
});
