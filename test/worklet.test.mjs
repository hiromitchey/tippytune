import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMML, ticksPerBar } from '../src/mml.js';

// AudioWorklet の環境を最小限まねて、ワークレットをそのまま動かす
globalThis.sampleRate = 48000;
let Proc;
globalThis.AudioWorkletProcessor = class { constructor() { this.port = { postMessage() {}, onmessage: null }; } };
globalThis.registerProcessor = (_, c) => { Proc = c; };
await import('../src/worklet.js');

const song = name => JSON.parse(readFileSync(new URL(`../songs/${name}.json`, import.meta.url), 'utf8')).channels;

// 音色・音量・テンポの状態。デューティは推移（@d{}）があると発音のたびに変わるので、推移が無いときだけ比べる
function snapshot(p) {
  const voices = {};
  for (const [ch, v] of Object.entries(p.voices)) {
    voices[ch] = { vol: v.vol, venv: v.venv, denv: v.denv, rel: v.rel, vib: v.vib, env: v.chip.env ?? null, duty: v.denv ? null : (v.chip.duty ?? null) };
  }
  return { ticksPerSample: p.ticksPerSample, voices };
}

function start(r, from) {
  const p = new Proc();
  p.onMessage({ type: 'play', events: r.events, length: r.length, loopStart: r.loopStart, loop: true, from });
  return p;
}

for (const [name, bar] of [['1面', 13], ['1面', 25], ['ボス', 5], ['ボス', 21]]) {
  test(`${name}：${bar}小節目から再生した状態 ＝ 頭から再生して${bar}小節目に来た状態`, () => {
    const r = parseMML(song(name));
    const t = (bar - 1) * ticksPerBar;
    const a = start(r, 0);
    while (a.tick <= t) a.seqTick();
    const b = start(r, t);
    assert.equal(b.tick, t);
    b.seqTick();
    assert.equal(b.tick, a.tick);
    assert.deepEqual(snapshot(b), snapshot(a));
  });
}

// 曲を読み込んで最初の音を鳴らし、1/60 秒ごと（楽器のクロック）にチップのタイマー・周期を記録する
function framesOf(mml, ch, frames) {
  const r = parseMML({ [ch]: mml });
  const p = start(r, 0);
  p.seqTick();
  const v = p.voices[ch];
  const out = [];
  for (let f = 0; f < frames; f++) {
    out.push(ch === 'noi' ? p.ch.noi.period : p.ch[ch].timer);
    v.clock();
  }
  return { out, p };
}
// そのチップで、ある音程のときのタイマーの値
const timerFor = (p, ch, midi) => { const c = new p.ch[ch].constructor(); c.setNote(midi); return c.timer; };

test('音程の推移 @p{}：1/60秒ごとに半音単位でずれ、最後の値を保持する', () => {
  const { out, p } = framesOf('@p{12 7 0} O4 c1', 'p1', 5);
  assert.deepEqual(out, [72, 67, 60, 60, 60].map(m => timerFor(p, 'p1', m)));
});

test('アルペジオ @a{}：1/60秒ごとに音程を回して繰り返す。音程の推移と足し合わせる', () => {
  const a = framesOf('@a{0 4 7} O4 c1', 'e1', 7);
  assert.deepEqual(a.out, [60, 64, 67, 60, 64, 67, 60].map(m => timerFor(a.p, 'e1', m)));
  const b = framesOf('@p{12 0} @a{0 7} O3 c1', 'tri', 4);
  assert.deepEqual(b.out, [60, 55, 48, 55].map(m => timerFor(b.p, 'tri', m)));
});

test('noi では周期がずれる（n0〜n15 の範囲に収める）', () => {
  assert.deepEqual(framesOf('@p{0 4 20} n3', 'noi', 3).out, [3, 7, 15]);
  assert.deepEqual(framesOf('@p{0 -9} n3', 'noi', 2).out, [3, 0]);
});

test('開始位置が曲の長さ以上なら頭から', () => {
  const r = parseMML({ p1: 'c4 d4' });
  assert.equal(start(r, r.length).tick, 0);
  assert.equal(start(r, 0).tick, 0);
});

test('preview：設定を反映して1音鳴らし、指定の長さで止める（テンポは変えない）', () => {
  const p = new Proc();
  const tps = p.ticksPerSample;
  p.onMessage({
    type: 'preview', ch: 'p1', midi: 72, seconds: 0.1,
    setup: [{ tick: 0, ch: 'p1', type: 'vol', value: 9 }, { tick: 0, ch: 'p1', type: 'duty', value: 1 }, { tick: 0, ch: 'p1', type: 'tempo', value: 200 }],
  });
  assert.equal(p.voices.p1.on, true);
  assert.equal(p.voices.p1.vol, 9);
  assert.equal(p.ch.p1.duty, 1);
  assert.equal(p.ticksPerSample, tps);
  const buf = new Float32Array(128);
  let energy = 0;
  for (let i = 0; i < Math.ceil(48000 * 0.1 / 128); i++) {
    p.process([], [[buf]]);
    for (const x of buf) energy += x * x;
  }
  assert.ok(energy > 0, '音が出ている');
  assert.equal(p.voices.p1.on, false, '止まっている');
});

// 鳴らして、出力の最大の振れ幅。鳴らし始めは三角波の出力の段差が直流カットを通って振れるので、後半だけ測る
function peakOf(set, chips) {
  const r = parseMML(set);
  const p = new Proc();
  p.onMessage({ type: 'play', events: r.events, length: r.length, loopStart: r.loopStart, loop: false, from: 0, chips });
  const out = new Float32Array(128);
  let peak = 0;
  for (let k = 0; k < 400; k++) {
    p.process([], [[out]]);
    if (k >= 200) for (const x of out) peak = Math.max(peak, Math.abs(x));
  }
  return { peak, p };
}

test('使わないチップは鳴らさない：EX-6 を外すと e1 は無音、CORE-4 はそのまま鳴る', () => {
  assert.ok(peakOf({ e1: 'V15 @7 o4 c1' }, ['core', 'ex6']).peak > 0.05);
  const off = peakOf({ e1: 'V15 @7 o4 c1' }, ['core']);
  assert.ok(off.peak < 1e-3, `無音のはず：${off.peak}`);
  assert.equal(off.p.ex6On, false);
  assert.ok(peakOf({ p1: 'V15 @2 o4 c1' }, ['core']).peak > 0.05);
  // chips を省いた古いメッセージでは今までどおり EX-6 も鳴る
  assert.ok(peakOf({ e1: 'V15 @7 o4 c1' }, undefined).peak > 0.05);
});

test('WD-1：外すと無音、付けると鳴る', () => {
  assert.ok(peakOf({ wd: 'V15 o4 c1' }, ['core', 'wd1']).peak > 0.05);
  assert.ok(peakOf({ wd: 'V15 o4 c1' }, ['core']).peak < 1e-3);
});

test('WD-1：@w の波形・@f の変調テーブルと深さ,速さが音源に届く', () => {
  const r = parseMML({ wd: '@w{0 63} @f{1 7} @f12,300 @1 V9 c' });
  assert.deepEqual(r.errors, []);
  const p = new Proc();
  p.onMessage({ type: 'play', events: r.events, length: r.length, loopStart: 0, loop: false, from: 0, chips: ['core', 'wd1'] });
  p.seqTick();
  const c = p.ch.wd;
  assert.deepEqual(c.wave, [...new Array(32).fill(0), ...new Array(32).fill(63)]);
  assert.deepEqual(c.modTable, [...new Array(16).fill(1), ...new Array(16).fill(7)]);
  assert.deepEqual([c.modDepth, c.modSpeed, c.master, p.voices.wd.vol], [12, 300, 1, 9]);
});

test('WaveMem：chips のチャンネル数が音源に届き、外すと無音', () => {
  const on = peakOf({ w1: 'V15 o4 c1' }, ['core', 'wm8:2']);
  assert.ok(on.peak > 0.05);
  assert.equal(on.p.wm8.count, 2);
  assert.ok(peakOf({ w1: 'V15 o4 c1' }, ['core']).peak < 1e-3);
});

test('SQ-3：付けると鳴り、外すと無音。ブザーが音源に届く', () => {
  const on = peakOf({ s1: 'V15 @3 @b8 o3 c1' }, ['core', 'sq3']);
  assert.ok(on.peak > 0.05);
  assert.equal(on.p.ch.s1.buzz, 8);
  assert.ok(peakOf({ s1: 'V15 o4 c1' }, ['core']).peak < 1e-3);
});

test('FM6・SMP-1：付けると鳴り、外すと無音', () => {
  assert.ok(peakOf({ f1: '@3 V15 o4 c1' }, ['core', 'fm6']).peak > 0.02);
  assert.ok(peakOf({ f1: '@3 V15 o4 c1' }, ['core']).peak < 1e-3);
  const r = parseMML({ smp: '@0 a4 a4 a4 a4' });
  const p = new Proc();
  p.onMessage({ type: 'play', events: r.events, length: r.length, loopStart: 0, loop: false, from: 0, chips: ['core', 'smp'] });
  const out = new Float32Array(128);
  let peak = 0;
  for (let k = 0; k < 100; k++) { p.process([], [[out]]); for (const x of out) peak = Math.max(peak, Math.abs(x)); }
  assert.ok(peak > 0.02, `${peak}`);
});

test('再生を始めた瞬間に「ボン」と鳴らない（三角波の止まっている段・SMP-1 の DAC の段差）', () => {
  const firstPeak = (set, chips) => {
    const r = parseMML(set);
    const p = new Proc();
    p.onMessage({ type: 'play', events: r.events, length: r.length, loopStart: 0, loop: false, from: 0, chips });
    const out = new Float32Array(128);
    let peak = 0;
    for (let k = 0; k < 40; k++) { p.process([], [[out]]); for (const x of out) peak = Math.max(peak, Math.abs(x)); }
    return peak;
  };
  assert.ok(firstPeak({ p1: 'r1' }, ['core']) < 0.01, '無音の曲');
  assert.ok(firstPeak({ p1: 'r1', smp: 'r1' }, ['core', 'smp']) < 0.01, 'SMP-1 を使う無音の曲');
  // SMP-1 の最初の音：DAC を 64 に飛ばさないので、出力がいきなり跳ねない（隣り合うサンプルの差が小さい）
  const r = parseMML({ smp: '@0 a1' });
  const p = new Proc();
  p.onMessage({ type: 'play', events: r.events, length: r.length, loopStart: 0, loop: false, from: 0, chips: ['core', 'smp'] });
  const out = new Float32Array(128);
  let prev = 0, jump = 0, peak = 0;
  for (let k = 0; k < 40; k++) { p.process([], [[out]]); for (const x of out) { jump = Math.max(jump, Math.abs(x - prev)); prev = x; peak = Math.max(peak, Math.abs(x)); } }
  assert.ok(peak > 0.02, `鳴っている ${peak}`);
  assert.ok(jump < 0.05, `跳ね ${jump}`);
});

test('再生中にミュートを切り替えても「ボン」と鳴らない', () => {
  const r = parseMML({ p1: 'r1 r1' });
  const p = new Proc();
  p.onMessage({ type: 'play', events: r.events, length: r.length, loopStart: 0, loop: false, from: 0, chips: ['core'] });
  const out = new Float32Array(128);
  for (let k = 0; k < 20; k++) p.process([], [[out]]);
  p.onMessage({ type: 'mute', ch: 'tri', on: true });
  let peak = 0;
  for (let k = 0; k < 40; k++) { p.process([], [[out]]); for (const x of out) peak = Math.max(peak, Math.abs(x)); }
  assert.ok(peak < 0.01, `${peak}`);
});
