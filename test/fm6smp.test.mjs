import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FM6, FM_PATCHES, FM_PATCH_NAMES, decodeFMPatch, Sampler, SMP_RATES, SMP_SAMPLES } from '../src/channels.js';
import { CPU_HZ } from '../src/tables.js';
import { parseMML } from '../src/mml.js';

const SINE = [33, 33, 63, 0, 240, 240, 15, 15];     // モジュレータを切った正弦波

test('FM6 の音色：16 個・各 8 バイト、並びを読める（倍率・TL・フィードバック・持続）', () => {
  assert.equal(FM_PATCHES.length, 16);
  assert.equal(FM_PATCH_NAMES.length, 16);
  assert.ok(FM_PATCHES.every(p => p.length === 8 && p.every(b => b >= 0 && b <= 255)));
  // 並びの読み方そのものを確かめる（音色の数値を変えても壊れないよう、作った並びで見る）
  const p = decodeFMPatch([0xE3, 0x21, 0x05, 0x1E, 0xA8, 0x97, 0x42, 0x36]);
  assert.deepEqual([p.mod.mult, p.mod.am, p.mod.vib, p.mod.sustained], [3, true, true, true]);
  assert.deepEqual([p.car.mult, p.car.sustained, p.car.am], [1, true, false]);
  assert.deepEqual([p.mod.tl, p.fb, p.mod.half, p.car.half], [5, 6, true, true]);
  assert.deepEqual([p.mod.ar, p.mod.dr, p.car.ar, p.car.dr], [10, 8, 9, 7]);
  assert.deepEqual([p.mod.sl, p.mod.rr, p.car.sl, p.car.rr], [4, 2, 3, 6]);
  // 用意した音色にも、伸びるもの・減衰するもの・半波形を使うものがある
  const all = FM_PATCHES.slice(1).map(decodeFMPatch);
  assert.ok(all.some(x => x.car.sustained) && all.some(x => !x.car.sustained));
  assert.ok(all.some(x => x.car.half || x.mod.half));
  assert.ok(all.every(x => x.mod.ar > 0 && x.car.ar > 0));         // 立ち上がらない音色は無い
  const s = decodeFMPatch(SINE);
  assert.deepEqual([s.mod.tl, s.car.ar, s.car.sl, s.car.rr], [63, 15, 0, 15]);
});

test('FM6 の音程と音量：正弦波の音色で A4 は 440Hz、音量は 1 段 3dB', () => {
  const chip = new FM6(), c = chip.channels[0];
  c.setPatch(SINE);
  c.setNote(69);
  c.keyOn();
  let cross = 0, last = 0, peak = 0;
  for (let n = 0; n < CPU_HZ; n += 10) {
    chip.advance(10);
    const v = c.output();
    if (last < 0 && v >= 0) cross++;
    last = v;
    peak = Math.max(peak, Math.abs(v));
  }
  assert.ok(Math.abs(cross - 440) <= 2, `${cross}`);
  assert.ok(peak > 0.95);
  c.setVolume(13);
  let peak2 = 0;
  for (let n = 0; n < CPU_HZ / 10; n += 10) { chip.advance(10); peak2 = Math.max(peak2, Math.abs(c.output())); }
  assert.ok(Math.abs(peak2 - Math.pow(10, -6 / 20)) < 0.02, `${peak2}`);
});

test('FM6 のエンベロープ：離すとリリースで消える。内蔵の音色はどれも鳴る', () => {
  const chip = new FM6(), c = chip.channels[0];
  c.setPatch(SINE);
  c.setNote(60);
  c.keyOn();
  chip.advance(CPU_HZ / 10);
  c.keyOff();
  for (let k = 0; k < 100; k++) chip.advance(CPU_HZ / 100);
  assert.equal(c.car.stage, 'off');
  assert.equal(c.output(), 0);
  for (let no = 1; no <= 15; no++) {
    const ch = new FM6(), x = ch.channels[0];
    x.setDuty(no);
    x.setNote(60);
    x.keyOn();
    let peak = 0;
    for (let n = 0; n < CPU_HZ / 5; n += 10) { ch.advance(10); peak = Math.max(peak, Math.abs(x.output())); }
    assert.ok(peak > 0.05, `音色 ${no}: ${peak}`);
  }
});

test('@k は f1〜f6 だけ、8 個', () => {
  const r = parseMML({ f2: '@k{33 33 63 0 240 240 15 15} c' });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.events.find(e => e.type === 'fmpatch').value, SINE);
  assert.match(parseMML({ f1: '@k{1 2 3} c' }).errors.join(), /8 個/);
  assert.match(parseMML({ p1: `@k{${SINE.join(' ')}} c` }).errors.join(), /f1〜f6/);
});

test('SMP-1：サンプルを最後まで読んで止まる（離しても止めない）。速さの段、DAC は 0〜127', () => {
  assert.equal(SMP_RATES.length, 16);
  assert.ok(SMP_SAMPLES.length >= 5 && SMP_SAMPLES.every(s => s.bits.length > 100 && s.label));
  const c = new Sampler();
  c.setDuty(0);
  c.setNote(69);
  assert.equal(c.rate, 15);
  c.setNote(60);
  assert.equal(c.rate, 6);
  c.setNote(3);
  assert.equal(c.rate, 3);
  c.setNote(69);
  c.keyOn();
  c.keyOff();
  let min = 127, max = 0, steps = 0;
  while (c.pos >= 0 && steps < 1e6) { c.advance(54); min = Math.min(min, c.dac); max = Math.max(max, c.dac); steps++; }
  assert.equal(c.pos, -1);
  assert.ok(Math.abs(steps - SMP_SAMPLES[0].bits.length) <= 2, `${steps}`);
  assert.ok(max - min > 40, `${min}〜${max}`);
  assert.ok(min >= 0 && max <= 127);
});
