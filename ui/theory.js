// 音楽理論のチェック（DOM を使わない）。曲の音符を読んで、
//   ・調を推定する
//   ・拍ごとに和音を当てて、機能（T 安定・S 動き出し・D 緊張）に分ける
//   ・声部進行の決まりごと（平行 5 度、かくれ 5 度、交差、跳躍の後、導音の解決、7 の音の解決、不協和の扱い）を見る
//   ・終止の形を見つける
// どれも「候補」。2 声では和音が全部そろわないので、当てはめは確信度つきで返す。
import { ticksPerBar as W } from '../src/mml.js';

const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const DEGREE = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
export const MAJOR = [0, 2, 4, 5, 7, 9, 11];
export const MINOR = [0, 2, 3, 5, 7, 8, 10];          // 自然短音階。導音（+11）は下で足す
export const BEAT = W / 4;
const mod = (a, b) => ((a % b) + b) % b;
export const pitchName = m => NAMES[mod(m, 12)] + (Math.floor(m / 12) - 1);

// 調の候補：その音階で説明できる音の長さの割合で決め、最後の低音が主音なら後押しする
export function detectKey(voices) {
  const all = voices.flat();
  if (!all.length) return null;
  const weight = new Array(12).fill(0);
  for (const n of all) weight[mod(n.midi, 12)] += n.end - n.tick;
  const total = weight.reduce((a, b) => a + b, 0) || 1;
  const low = voices[voices.length - 1];
  const finalPc = low?.length ? mod(low[low.length - 1].midi, 12) : null;
  const scored = [];
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const mode of ['major', 'minor']) {
      const scale = (mode === 'major' ? MAJOR : MINOR).map(s => mod(tonic + s, 12));
      const extra = mode === 'minor' ? [mod(tonic + 11, 12), mod(tonic + 9, 12)] : [];   // 和声・旋律的短音階
      let inside = 0;
      for (let pc = 0; pc < 12; pc++) if (scale.includes(pc) || extra.includes(pc)) inside += weight[pc];
      const share = Math.round((inside / total) * 1e4) / 1e4;
      const bonus = finalPc === tonic ? 0.05 : 0;                 // 終わりの低音が主音なら後押し
      scored.push({ tonic, mode, name: `${NAMES[tonic]} ${mode === 'major' ? 'major' : 'minor'}`, share, score: Math.round((share + bonus) * 1e4) / 1e4 });
    }
  }
  scored.sort((a, b) => b.score - a.score || b.share - a.share);
  return { ...scored[0], candidates: scored.slice(0, 3), finalBass: finalPc == null ? null : NAMES[finalPc] };
}

// 調の中の和音（三和音と属七、借用の V7/x）。pcs は音名の番号（0〜11）の集合
function chordTable(key) {
  const { tonic, mode } = key;
  const scale = (mode === 'major' ? MAJOR : MINOR).map(s => mod(tonic + s, 12));
  const out = [];
  const fn = mode === 'major' ? ['T', 'S', 'T', 'S', 'D', 'T', 'D'] : ['T', 'S', 'T', 'S', 'D', 'T', 'D'];
  scale.forEach((root, i) => {
    let third = scale[(i + 2) % 7], fifth = scale[(i + 4) % 7];
    if (mode === 'minor' && i === 4) third = mod(tonic + 11, 12);      // V は導音を使って長三和音
    if (mode === 'minor' && i === 6) { return; }                       // 自然短調の VII は下で導音つきに置き換える
    const quality = qualityOf(root, third, fifth);
    out.push({ roman: roman(i, quality), degree: i, tones: [root, third, fifth], func: fn[i], quality });
    if (i === 4) out.push({ roman: roman(i, quality) + '7', degree: i, tones: [root, third, fifth, mod(root + 10, 12)], func: 'D', quality: 'dom7' });
  });
  if (mode === 'minor') {                                              // 導音の上の減三和音（vii°）
    const root = mod(tonic + 11, 12);
    out.push({ roman: 'vii°', degree: 6, tones: [root, mod(root + 3, 12), mod(root + 6, 12)], func: 'D', quality: 'dim' });
  }
  for (const target of [4, 1, 5, 3]) {                                 // 借用の属七（V7/V など）
    const goal = scale[target];
    const root = mod(goal + 7, 12);
    out.push({ roman: `V7/${DEGREE[target]}`, degree: null, tones: [root, mod(root + 4, 12), mod(root + 7, 12), mod(root + 10, 12)],
               func: 'D', quality: 'dom7', borrowed: true });
  }
  return out;
}

function qualityOf(root, third, fifth) {
  const a = mod(third - root, 12), b = mod(fifth - root, 12);
  if (a === 4 && b === 7) return 'major';
  if (a === 3 && b === 7) return 'minor';
  if (a === 3 && b === 6) return 'dim';
  if (a === 4 && b === 8) return 'aug';
  return 'other';
}

function roman(i, quality) {
  const base = DEGREE[i];
  const low = base.toLowerCase();
  return quality === 'major' || quality === 'aug' ? base : quality === 'dim' ? low + '°' : low;
}

// 拍ごとに鳴っている音（長さで重みづけ）
function beatPitches(voices, t0, t1) {
  const weight = new Map();
  for (const v of voices) {
    for (const n of v) {
      const s = Math.max(n.tick, t0), e = Math.min(n.end, t1);
      if (e > s) weight.set(mod(n.midi, 12), (weight.get(mod(n.midi, 12)) || 0) + (e - s));
    }
  }
  return weight;
}

// 拍の音に一番合う和音を選ぶ。和音の音の重み − それ以外の重み、で点数をつける
export function chordAtBeat(weight, table, bassPc = null) {
  const total = [...weight.values()].reduce((a, b) => a + b, 0);
  if (!total) return null;
  let best = null;
  for (const c of table) {
    let inside = 0;
    for (const [pc, w] of weight) if (c.tones.includes(pc)) inside += w;
    const outside = total - inside;
    let score = inside - outside;
    if (c.borrowed) score -= total * 0.15;                    // 借用は、ほかで説明できるならそちらを選ぶ
    if (c.tones.length === 4) score -= total * 0.05;
    if (bassPc != null && c.tones[0] === bassPc) score += total * 0.25;      // 低音が根音なら、その和音らしい
    else if (bassPc != null && !c.tones.includes(bassPc)) score -= total * 0.1;
    if (best === null || score > best.score) best = { ...c, score, confidence: Math.round((inside / total) * 100) / 100 };
  }
  return best;
}

export function chordPlan(voices, key, length) {
  const table = chordTable(key);
  const out = [];
  for (let t = 0; t < length; t += BEAT) {
    const weight = beatPitches(voices, t, t + BEAT);
    const low = voices[voices.length - 1];
    const bass = low.find(n => n.tick <= t && t < n.end) ?? low.find(n => n.tick >= t && n.tick < t + BEAT);
    const c = chordAtBeat(weight, table, bass ? mod(bass.midi, 12) : null);
    if (c) out.push({ tick: t, bar: Math.floor(t / W) + 1, beat: (t % W) / BEAT + 1, roman: c.roman, func: c.func, tones: c.tones, confidence: c.confidence });
  }
  return out;
}

const soundingAt = (v, t) => v.find(n => n.tick <= t && t < n.end);
const PERFECT = new Set([0, 7]);
const CONSONANT = new Set([0, 3, 4, 7, 8, 9]);

// 2 つの声部を、音が変わる場所ごとに見る
function frames(a, b) {
  const times = [...new Set([...a, ...b].flatMap(n => [n.tick, n.end]))].sort((x, y) => x - y);
  const out = [];
  for (const t of times) {
    const x = soundingAt(a, t), y = soundingAt(b, t);
    if (x && y) out.push({ t, hi: x, lo: y });
  }
  return out;
}

const place = t => ({ bar: Math.floor(t / W) + 1, beat: Math.round(((t % W) / BEAT + 1) * 100) / 100 });

// 声部進行の決まりごと
export function checkVoiceLeading(hiNotes, loNotes, key) {
  const found = [];
  const f = frames(hiNotes, loNotes);
  const add = (kind, t, text, severity = 'warn') => found.push({ kind, severity, ...place(t), text });
  for (let i = 1; i < f.length; i++) {
    const p = f[i - 1], c = f[i];
    if (p.hi === c.hi && p.lo === c.lo) continue;
    const ivP = mod(p.hi.midi - p.lo.midi, 12), ivC = mod(c.hi.midi - c.lo.midi, 12);
    const dHi = c.hi.midi - p.hi.midi, dLo = c.lo.midi - p.lo.midi;
    if (PERFECT.has(ivC) && ivP === ivC && dHi && dLo && Math.sign(dHi) === Math.sign(dLo))
      add('parallel', c.t, `平行${ivC === 0 ? '8' : '5'}度（${pitchName(p.hi.midi)}→${pitchName(c.hi.midi)} と ${pitchName(p.lo.midi)}→${pitchName(c.lo.midi)}）`, 'error');
    else if (PERFECT.has(ivC) && dHi && dLo && Math.sign(dHi) === Math.sign(dLo) && Math.abs(dHi) > 2)
      add('hidden', c.t, `かくれ${ivC === 0 ? '8' : '5'}度（同じ向きに動いて、上の声部が跳んでいる）`);
    if (c.lo.midi > c.hi.midi) add('crossing', c.t, `声部の交差（下が ${pitchName(c.lo.midi)}、上が ${pitchName(c.hi.midi)}）`);
    else if (c.lo.midi > p.hi.midi || c.hi.midi < p.lo.midi) add('overlap', c.t, '声部の追い越し（前の相手の音を越えた）');
  }
  // 旋律の決まりごと：跳躍のあと、増音程、音域
  for (const [v, side] of [[hiNotes, '上'], [loNotes, '下']]) {
    for (let i = 1; i < v.length; i++) {
      const d = v[i].midi - v[i - 1].midi;
      if (Math.abs(d) > 12) add('bigleap', v[i].tick, `${side}の声部：${Math.abs(d)} 半音の跳躍（8 度より広い）`);
      if (Math.abs(d) === 6) add('tritone', v[i].tick, `${side}の声部：増 4 度（三全音）の跳躍`);
      if (Math.abs(d) === 3 && key?.mode === 'minor') {
        const pcs = [mod(v[i - 1].midi - key.tonic, 12), mod(v[i].midi - key.tonic, 12)];
        if (pcs.includes(8) && pcs.includes(11)) add('augsecond', v[i].tick, `${side}の声部：増 2 度の跳躍（短調の 6 度と導音）`);
      }
      if (Math.abs(d) > 4 && i + 1 < v.length) {
        const next = v[i + 1].midi - v[i].midi;
        if (Math.sign(next) === Math.sign(d) && Math.abs(next) > 2)
          add('afterleap', v[i + 1].tick, `${side}の声部：跳躍のあと、同じ向きにまた跳んでいる`);
      }
    }
  }
  return found;
}

// 導音の解決：D の和音の上で鳴った導音は、次で主音へ動くのが基本
export function checkLeadingTone(voices, plan, key) {
  const found = [];
  const lead = mod(key.tonic + 11, 12);
  // 終止のところだけを見る：D の和音の最後の拍で、次の拍が T のとき
  for (let i = 0; i < plan.length - 1; i++) {
    const c = plan[i], nextChord = plan[i + 1];
    if (c.func !== 'D' || nextChord.func !== 'T') continue;
    for (const v of voices) {
      const n = v.find(x => x.tick <= c.tick && c.tick < x.end && mod(x.midi, 12) === lead);
      if (!n) continue;
      const next = v[v.indexOf(n) + 1];
      if (!next || next.tick >= nextChord.tick + BEAT) continue;
      if (mod(next.midi, 12) !== key.tonic)
        found.push({ kind: 'leadingtone', severity: 'warn', ...place(next.tick), text: `終止で導音 ${pitchName(n.midi)} が主音へ行かず ${pitchName(next.midi)} へ動いている` });
    }
  }
  return found;
}

// 不協和の扱い：拍の頭の不協和は、経過音・刺繍音・掛留・倚音のどれかであってほしい
export function checkDissonance(hiNotes, loNotes) {
  const found = [];
  const kinds = { 経過音: 0, 刺繍音: 0, 掛留: 0, 倚音: 0 };
  for (let t = 0; t < Math.max(hiNotes.at(-1)?.end ?? 0, loNotes.at(-1)?.end ?? 0); t += BEAT) {
    const a = soundingAt(hiNotes, t), b = soundingAt(loNotes, t);
    if (!a || !b) continue;
    const iv = mod(a.midi - b.midi, 12);
    if (CONSONANT.has(iv)) continue;
    const why = explain(hiNotes, a, t) || explain(loNotes, b, t);
    if (why) kinds[why]++;
    else found.push({ kind: 'dissonance', severity: 'error', ...place(t), text: `解決されない不協和（${iv} 半音：${pitchName(b.midi)} と ${pitchName(a.midi)}）` });
  }
  return { found, kinds };
}

function explain(v, n, t) {
  const i = v.indexOf(n), prev = v[i - 1], next = v[i + 1], starts = n.tick === t;
  const step = (x, y) => Math.abs(x - y) >= 1 && Math.abs(x - y) <= 2;
  const joined = prev && prev.end === n.tick;
  if (starts && joined && next && step(prev.midi, n.midi) && step(n.midi, next.midi)) {
    if (Math.sign(n.midi - prev.midi) === Math.sign(next.midi - n.midi)) return '経過音';
    if (prev.midi === next.midi) return '刺繍音';
  }
  const held = !starts || (joined && prev.midi === n.midi);
  if (held && next && n.midi - next.midi >= 1 && n.midi - next.midi <= 2) return '掛留';
  if (starts && next && step(n.midi, next.midi)) return '倚音';
  return null;
}

// 終止：D → T の形を、小節の頭で探す
export function findCadences(plan, key) {
  const out = [];
  for (let i = 1; i < plan.length; i++) {
    const a = plan[i - 1], b = plan[i];
    if (b.beat !== 1) continue;
    if (a.func === 'D' && b.func === 'T') {
      const isTonic = b.tones[0] === key.tonic;
      out.push({ ...place(b.tick), kind: isTonic ? '完全終止' : '偽終止', text: `${a.roman} → ${b.roman}` });
    } else if (a.func === 'S' && b.func === 'T' && b.tones[0] === key.tonic) {
      out.push({ ...place(b.tick), kind: '変終止', text: `${a.roman} → ${b.roman}` });
    } else if (b.func === 'D' && a.func !== 'D') {
      out.push({ ...place(b.tick), kind: '半終止', text: `${a.roman} → ${b.roman}` });
    }
  }
  return out;
}

// 機能の並び：T → S → D → T が基本。D → S は戻り（必ず悪いわけではないので注意として出す）
export function checkFunctionOrder(plan) {
  const out = [];
  for (let i = 1; i < plan.length; i++) {
    const a = plan[i - 1], b = plan[i];
    if (a.roman === b.roman) continue;
    if (a.func === 'D' && b.func === 'S')
      out.push({ kind: 'dtos', severity: 'info', bar: b.bar, beat: b.beat, text: `D → S の戻り（${a.roman} → ${b.roman}）` });
  }
  return out;
}

// まとめて調べる。voices は高い順（[上の声部, 下の声部, …]）の音符の配列
export function analyze(voices, opts = {}) {
  const sorted = voices.filter(v => v.length).map(v => [...v].sort((a, b) => a.tick - b.tick));
  if (sorted.length < 2) return { error: '2 つ以上の声部が要ります' };
  sorted.sort((a, b) => mean(b) - mean(a));
  const key = opts.key ?? detectKey(sorted);
  const length = opts.length ?? Math.max(...sorted.flat().map(n => n.end));
  const plan = chordPlan(sorted, key, length);
  const findings = [];
  for (let i = 0; i < sorted.length - 1; i++) findings.push(...checkVoiceLeading(sorted[i], sorted[i + 1], key));
  findings.push(...checkLeadingTone(sorted, plan, key));
  const dis = checkDissonance(sorted[0], sorted[sorted.length - 1]);
  findings.push(...dis.found, ...checkFunctionOrder(plan));
  findings.sort((a, b) => a.bar - b.bar || a.beat - b.beat);
  const funcs = plan.reduce((m, c) => ({ ...m, [c.func]: (m[c.func] || 0) + 1 }), {});
  return {
    key, plan, findings, cadences: findCadences(plan, key), dissonanceKinds: dis.kinds,
    summary: {
      bars: Math.ceil(length / W), chords: plan.length, functions: funcs,
      errors: findings.filter(f => f.severity === 'error').length,
      warns: findings.filter(f => f.severity === 'warn').length,
      meanConfidence: plan.length ? Math.round(plan.reduce((s, c) => s + c.confidence, 0) / plan.length * 100) / 100 : null,
    },
  };
}

const mean = v => v.reduce((s, n) => s + n.midi, 0) / v.length;
