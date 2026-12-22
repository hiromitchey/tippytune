// ピアノロールの打ち込み → MML の書き換え。DOM を使わないのでテストできる。
//
// 方針：正しいデータは MML のテキストだけ。打ち込みは「小節の範囲」を開き、
// その範囲の音符が書かれた行をまるごと、生成した MML に置き換える。
import { parseMML, ticksPerBar, wholeTicks, CHANNELS } from '../src/mml.js';

// WHOLE は全音符（音長の計算用）。小節の長さは拍子で変わるので、曲を解析した barTicks を使う
const WHOLE = wholeTicks;
const NAMES = ['c', 'c+', 'd', 'd+', 'e', 'f', 'f+', 'g', 'g+', 'a', 'a+', 'b'];

// ---- 音長 → MML の長さ ----

// 1つの記号で書ける長さ。普通の音符（付点・複付点つき）を先に、3連系は後に使う
const STRAIGHT = [];
const TRIPLET = [];
for (const n of [1, 2, 4, 8, 16, 32, 64, 128, 192]) {
  const base = WHOLE / n;
  if (!Number.isInteger(base)) continue;
  STRAIGHT.push([base, String(n)]);
  if (Number.isInteger(base * 1.5)) STRAIGHT.push([base * 1.5, n + '.']);
  if (Number.isInteger(base * 1.75)) STRAIGHT.push([base * 1.75, n + '..']);
}
for (const n of [3, 6, 12, 24, 48, 96]) TRIPLET.push([WHOLE / n, String(n)]);
STRAIGHT.sort((a, b) => b[0] - a[0]);
TRIPLET.sort((a, b) => b[0] - a[0]);

const ALL = [...STRAIGHT, ...TRIPLET].sort((a, b) => b[0] - a[0]);

function greedy(ticks, tables) {
  const out = [];
  let left = ticks;
  for (const table of tables) {
    for (const [t, tok] of table) {
      while (left >= t) { out.push(tok); left -= t; }
    }
  }
  return out;
}

// ticks を長さ記号の並びにする（タイでつなぐ前提）。例：60 → ['4', '16']
// 普通の音符を優先した分け方と、3連も混ぜた分け方のうち、記号が少ないほう
export function lengthTokens(ticks) {
  const exact = STRAIGHT.find(([t]) => t === ticks) || TRIPLET.find(([t]) => t === ticks);
  if (exact) return [exact[1]];
  const a = greedy(ticks, [STRAIGHT, TRIPLET]);
  const b = greedy(ticks, [ALL]);
  return b.length < a.length ? b : a;
}

// 1つの記号で書けるときだけ（L の復元用）
export function singleLength(ticks) {
  const hit = STRAIGHT.find(([t]) => t === ticks) || TRIPLET.find(([t]) => t === ticks);
  return hit ? hit[1] : null;
}

export const pitchName = midi => ({ oct: Math.floor(midi / 12) - 1, name: NAMES[midi % 12] });

// ---- 音符 → MML ----

// notes: [{ tick, len, midi }]（tick は範囲の頭から）。単音にする（同じ位置は高い音、重なりは前の音を切る）。
// 1小節1行、行頭に O、音長はすべて明示。小節をまたぐ音はタイでつなぐ。
// 戻り値：{ mml, octave }（octave は最後に O で指定した値。音符が無ければ null）
// 単音にそろえる（範囲 [0, end) に収め、同じ位置は高い音、重なりは前の音を切る）
function toMono(notes, end) {
  const sorted = notes
    .filter(n => n.len > 0 && n.tick >= 0 && n.tick < end)
    .map(n => ({ tick: n.tick, len: Math.min(n.len, end - n.tick), midi: n.midi }))
    .sort((a, b) => a.tick - b.tick || b.midi - a.midi);
  const mono = [];
  for (const n of sorted) {
    const prev = mono[mono.length - 1];
    if (prev && prev.tick === n.tick) continue;
    if (prev && prev.tick + prev.len > n.tick) prev.len = n.tick - prev.tick;
    mono.push(n);
  }
  return mono;
}

// length / phase：範囲の長さ（tick）と、範囲の頭が小節の中のどこか（0 なら小節の頭）。
// 行は実際の小節線で区切るので、頭が小節の途中なら最初の行は短くなる
// bar：1小節の tick（省くと画面の今の拍子）
export function notesToMML(notes, bars, { bar = ticksPerBar, length = bars * bar, phase = 0 } = {}) {
  const end = length;
  const mono = toMono(notes, end);
  const bounds = [0];
  for (let t = phase ? bar - phase : bar; t < end; t += bar) bounds.push(t);
  bounds.push(end);
  return linesToMML(mono, bounds);
}

function linesToMML(mono, bounds) {
  const lineIndex = t => { let k = 0; while (k + 2 < bounds.length && bounds[k + 1] <= t) k++; return k; };

  // 行の境目（bounds）で分ける（続きがある部分には tie を付ける）
  const segs = [];
  for (const n of mono) {
    let t = n.tick, left = n.len;
    while (left > 0) {
      const lineEnd = bounds[lineIndex(t) + 1];
      const len = Math.min(left, lineEnd - t);
      left -= len;
      segs.push({ tick: t, len, midi: n.midi, tie: left > 0 });
      t += len;
    }
  }

  const lines = [];
  let octave = null;
  for (let k = 0; k + 1 < bounds.length; k++) {
    const s = bounds[k], e = bounds[k + 1];
    const barSegs = segs.filter(g => g.tick >= s && g.tick < e);
    if (!barSegs.length) { lines.push(lengthTokens(e - s).map(l => 'r' + l).join(' ')); continue; }
    const tokens = [];
    const rest = ticks => lengthTokens(ticks).forEach(l => tokens.push('r' + l));
    let cur = s, oct = null;
    for (const g of barSegs) {
      if (g.tick > cur) rest(g.tick - cur);
      const { oct: o, name } = pitchName(g.midi);
      let prefix = '';
      if (oct === null) oct = o;
      else if (o === oct + 1) { prefix = '>'; oct = o; }
      else if (o === oct - 1) { prefix = '<'; oct = o; }
      else if (o !== oct) { tokens.push('O' + o); oct = o; }
      const lens = lengthTokens(g.len);
      tokens.push(prefix + name + lens[0] + lens.slice(1).map(l => `&${name}${l}`).join('') + (g.tie ? '&' : ''));
      cur = g.tick + g.len;
    }
    if (cur < e) rest(e - cur);
    const first = pitchName(barSegs[0].midi).oct;
    lines.push(`O${first} ${tokens.join(' ')}`);
    octave = oct;
  }
  return { mml: lines.join('\n'), octave };
}

// ---- 範囲の特定 ----

// コメントを空白にした上での [ ] の深さ
function bracketDepth(text) {
  const plain = text.replace(/;[^\n]*/g, m => ' '.repeat(m.length));
  let depth = 0, min = 0;
  for (const c of plain) {
    if (c === '[') depth++;
    else if (c === ']') { depth--; min = Math.min(min, depth); }
  }
  return { depth, min };
}

// set（曲全体）の ch について、小節 [bar0, bar1)（0 始まり）を打ち込み用に開けるか調べる。
// 行の途中で切れるときは行の境目まで広げる。
// 戻り値：ok なら { ok, from, to, t0, t1, bars, notes, widened, start, end }、だめなら { ok: false, reason }
// 時間 [t0, t1) にかかる行の範囲 { from, to }（テキストの位置）。時間の進まない行（コメント・マクロの定義など）は数えない。
// 行ごとの tick（states）が無い行（ループの中）にかかるときや、かかる行が無いときは null
function linesAt(text, states, t0, t1) {
  if (!states) return null;
  let from = null, to = null, lineStart = 0;
  while (lineStart <= text.length) {
    let nl = text.indexOf('\n', lineStart);
    if (nl < 0) nl = text.length;
    const a = states.get(lineStart - 1), b = states.get(nl);
    if (!a || !b) {
      if (from !== null) return null;        // 範囲の途中にループの中の行がある
    } else if (b.tick > a.tick && a.tick < t1 && b.tick > t0) {
      from ??= lineStart;
      to = nl;
    } else if (from !== null && a.tick >= t1) break;
    if (nl === text.length) break;
    lineStart = nl + 1;
  }
  return from === null ? null : { from, to };
}

export function locate(set, ch, bar0, bar1) {
  const text = set[ch] ?? '';
  const r = parseMML(set);
  const all = r.notes[ch] || [];
  const states = r.lines[ch];
  const bar = r.barTicks;
  const t0 = bar0 * bar, t1 = bar1 * bar;
  const hit = all.filter(n => n.tick < t1 && n.end > t0);
  let from, to;
  if (hit.length) {
    from = text.lastIndexOf('\n', Math.min(...hit.map(n => n.from)) - 1) + 1;
    to = text.indexOf('\n', Math.max(...hit.map(n => n.to)));
    if (to < 0) to = text.length;
  } else {
    // 音符が無い範囲（曲の途中の休みの小節など）：範囲の時間にかかる行（休符の行）を、行ごとの tick から探す
    const span = linesAt(text, states, t0, t1);
    if (!span) return { ok: false, reason: '範囲に音符も休符の行も無いので、MML のどこを書き換えるか決められません' };
    ({ from, to } = span);
  }
  // 後ろの、範囲の中に収まる音符の無い行（休符だけの行など）も含める。音量・音色などの指定やループ・参照のある行の手前で止める
  const plainLine = (a, b) => !/[@$vVtT*{\[\]]/.test(text.slice(a, b).replace(/;[^\n]*/g, ''));
  while (to < text.length) {
    let next = text.indexOf('\n', to + 1);
    if (next < 0) next = text.length;
    const st = states?.get(next);
    if (!st || st.tick > t1 || !plainLine(to + 1, next)) break;
    to = next;
  }
  const start = states?.get(from - 1);
  let end = states?.get(to);
  // チャンネルの終わりまで来ていて（後ろにコメントと空白しか無い）、範囲がその先まであるなら、範囲の終わりまで広げる（休符で埋める）
  if (end && end.tick < t1 && !text.slice(to).replace(/;[^\n]*/g, '').trim()) end = { ...end, tick: t1 };
  if (!start || !end) return { ok: false, reason: 'ループ [ ] の途中の行なので置き換えられません' };

  const before = bracketDepth(text.slice(0, from));
  const inside = bracketDepth(text.slice(from, to));
  if (before.depth !== 0 || inside.depth !== 0 || inside.min < 0) {
    return { ok: false, reason: 'ループ [ ] が範囲の外にまたがっているので置き換えられません' };
  }
  const code = text.slice(from, to).replace(/;[^\n]*/g, '');
  if (code.includes('{')) return { ok: false, reason: '他のチャンネルから作った音（{p1 …} の参照）の行なので、参照元のチャンネルを打ち込んでください' };
  const bad = code.match(/[@$vVtT*]/);
  if (bad) return { ok: false, reason: `範囲の行に音量・音色などの指定（${bad[0]}）があるので、置き換えると消えてしまいます` };

  // 行の境目が小節の途中（ディレイの r16 のあとなど）でも、その行の本当の範囲で開く
  // 行に書かれた音符が、行の範囲の外（別の小節）でも鳴っている＝行の外側のループで繰り返されている
  const lineNotes = all.filter(n => n.from >= from && n.from < to);
  if (lineNotes.some(n => n.tick < start.tick || n.tick >= end.tick)) {
    return { ok: false, reason: '同じ行が範囲の外でも使われている（ループ）ので置き換えられません' };
  }

  return {
    ok: true,
    from, to,
    t0: start.tick, t1: end.tick,
    bars: (end.tick - start.tick) / bar, bar,
    widened: start.tick !== t0 || end.tick !== t1,
    start, end,
    notes: lineNotes.map(n => ({ tick: n.tick - start.tick, len: n.end - n.tick, midi: n.midi })),
  };
}

// locate の結果の範囲を、notes（範囲の頭からの tick）で置き換えたテキストを返す。
// 置き換えた行の後ろが頼っている O / L / q の状態は、末尾で元に戻す
export function replaceRange(text, loc, notes) {
  const bar = loc.bar ?? ticksPerBar;
  const { mml, octave } = notesToMML(notes, 0, { bar, length: loc.t1 - loc.t0, phase: loc.t0 % bar });
  const tail = [];
  const octAfter = octave ?? loc.start.oct;
  if (loc.end.oct !== octAfter) tail.push('O' + loc.end.oct);
  if (loc.end.len !== loc.start.len) {
    const l = singleLength(loc.end.len);
    if (l) tail.push('L' + l);
  }
  if (loc.end.q !== loc.start.q) tail.push('q' + loc.end.q);
  const body = tail.length ? `${mml} ${tail.join(' ')}` : mml;
  return text.slice(0, loc.from) + body + text.slice(loc.to);
}

// ---- チャンネルの後ろに足す打ち込み ----
// 音符がまだ無いチャンネルや、チャンネルの終わりより後ろの小節は、置き換える行が無い。
// そこで MML の末尾に行を足す形で打ち込む（チャンネルの終わりから範囲の頭までは休符で埋める）。
// 戻り値：ok なら { ok, append: true, base（足す前の MML）, pad（埋める休符の tick）, padPhase, t0, t1, bars, notes: [], widened }
export function locateAppend(set, ch, bar0, bar1) {
  const text = set[ch] ?? '';
  const r = parseMML(set);
  const bar = r.barTicks;
  const t0 = bar0 * bar, t1 = bar1 * bar;
  if ((r.notes[ch] || []).some(n => n.tick < t1 && n.end > t0)) return { ok: false, reason: '範囲に音符があります' };
  const end = r.lines[ch]?.get(text.length)?.tick ?? 0;          // チャンネルの終わり
  if (end >= t1) return { ok: false, reason: '範囲に音符が無く、チャンネルの途中（休符の中）なので、MML のどこを書き換えるか決められません' };
  const depth = bracketDepth(text);
  if (depth.depth !== 0 || depth.min < 0) return { ok: false, reason: 'ループ [ ] が閉じていないので、後ろに足せません' };
  const start = Math.max(t0, end);
  return {
    ok: true, append: true, base: text,
    pad: start - end, padPhase: end % bar,
    t0: start, t1, bars: (t1 - start) / bar, bar,
    notes: [],
    widened: start !== t0,
  };
}

// locateAppend の結果に、notes（範囲の頭からの tick）を足した MML を返す（毎回 base から作り直す）
export function appendRange(loc, notes) {
  const lines = [];
  const bar = loc.bar ?? ticksPerBar;
  if (loc.pad > 0) lines.push(notesToMML([], 0, { bar, length: loc.pad, phase: loc.padPhase }).mml);
  lines.push(notesToMML(notes, 0, { bar, length: loc.t1 - loc.t0, phase: loc.t0 % bar }).mml);
  const sep = loc.base === '' || loc.base.endsWith('\n') ? '' : '\n';
  return loc.base + sep + lines.join('\n');
}

// ---- ループの中（1回ぶん）の打ち込み ----
// ループ [ … ]n の中身だけを書き換える。[ ] と回数は残すので、1回を打ち込むと全部の回に反映される

// ループの中身の MML（1行）。start はループが始まる時点の状態 { oct, len, q }。
// 既定の音長（start.len）と同じ長さは省き、最後にオクターブを start.oct へ戻す（次の回が同じ高さで始まるように）
export function bodyToMML(notes, span, start) {
  const mono = toMono(notes, span);
  const def = singleLength(start.len);
  const L = l => (l === def ? '' : l);
  const tokens = [];
  let cur = 0, oct = start.oct;
  const rest = t => lengthTokens(t).forEach(l => tokens.push('r' + L(l)));
  const moveTo = o => {
    if (o === oct) return '';
    const p = o === oct + 1 ? '>' : o === oct - 1 ? '<' : null;
    if (!p) tokens.push('O' + o);
    oct = o;
    return p ?? '';
  };
  for (const n of mono) {
    if (n.tick > cur) rest(n.tick - cur);
    const { oct: o, name } = pitchName(n.midi);
    const prefix = moveTo(o);
    const lens = lengthTokens(n.len);
    tokens.push(prefix + name + L(lens[0]) + lens.slice(1).map(l => `&${name}${L(l)}`).join(''));
    cur = n.tick + n.len;
  }
  if (cur < span) rest(span - cur);
  if (oct !== start.oct) tokens.push(start.oct === oct + 1 ? '>' : start.oct === oct - 1 ? '<' : 'O' + start.oct);
  return tokens.join(' ');
}

// 解析結果のループ（pos と start で特定）を、打ち込み用に開けるか調べる。
// 戻り値：ok なら { ok, from, to（[ の次〜 ] の位置）, t0, len（1回の長さ）, n, start, end, startState, notes（1回目、t0 からの tick） }
export function locateLoop(set, ch, loop) {
  const text = set[ch] ?? '';
  if (text[loop.pos] !== '[') return { ok: false, reason: 'マクロの中に書かれたループなので、ここからは書き換えられません' };
  let depth = 0, close = -1;
  for (let i = loop.pos; i < text.length; i++) {
    if (text[i] === ';') { const nl = text.indexOf('\n', i); if (nl < 0) break; i = nl; continue; }
    if (text[i] === '[') depth++;
    else if (text[i] === ']' && --depth === 0) { close = i; break; }
  }
  if (close < 0) return { ok: false, reason: 'ループの終わり ] が見つかりません' };
  const code = text.slice(loop.pos + 1, close).replace(/;[^\n]*/g, '');
  if (/[\[\]]/.test(code)) return { ok: false, reason: '中にさらにループがあるので、外側のループは書き換えられません' };
  if (code.includes('{')) return { ok: false, reason: '中に他のチャンネルの参照（{p1 …}）があるので、参照元のチャンネルを打ち込んでください' };
  const bad = code.match(/[@$vVtT*]/);
  if (bad) return { ok: false, reason: `ループの中に音量・音色などの指定（${bad[0]}）があります` };

  const r = parseMML(set);
  const inst = (r.loops[ch] || []).find(l => l.pos === loop.pos && l.start === loop.start);
  if (!inst || !inst.endState) return { ok: false, reason: 'ループが見つかりません（MML が変わった？）' };
  const s = inst.startState, e = inst.endState;
  if (s.oct !== e.oct || s.len !== e.len || s.q !== e.q) {
    return { ok: false, reason: '回ごとにオクターブや音長が変わるループなので、1回を全部に反映すると曲が変わってしまいます' };
  }
  const t0 = inst.iters[0];
  const len = (inst.iters[1] ?? inst.end) - t0;
  const notes = (r.notes[ch] || [])
    .filter(n => n.from > loop.pos && n.from < close && n.tick >= t0 && n.tick < t0 + len)
    .map(n => ({ tick: n.tick - t0, len: Math.min(n.end, t0 + len) - n.tick, midi: n.midi }));
  return { ok: true, from: loop.pos + 1, to: close, t0, len, n: inst.n, start: inst.start, end: inst.end, startState: s, notes };
}

export function replaceLoopBody(text, loc, notes) {
  return text.slice(0, loc.from) + bodyToMML(notes, loc.len, loc.startState) + text.slice(loc.to);
}

// ---- 拍子 ----

// 選べる拍子（1 小節の長さが tick で割り切れるものだけ）
export const METERS = ['4/4', '3/4', '2/4', '5/4', '6/8', '9/8', '12/8', '3/8'];

// 曲の拍子を meter（"3/4" など）にした MML を返す。
// M はチャンネルごとに書けるが、途中や食い違いは MML 側がエラーにするので、
// 書いてある M はぜんぶ同じ拍子に書き換える（コメントの中は対象外）。
// どこにも M が無ければ、いちばん上の音楽のあるチャンネルの最初の音楽の行の頭に足す（4/4 なら足さない）。
// 戻り値：{ meter, changed: [{ ch, text }], inserted }
export function setMeter(set, meter) {
  if (!METERS.includes(meter)) return { meter: null, changed: [], inserted: false };
  const changed = [];
  for (const ch of CHANNELS) {
    const text = set[ch] ?? '';
    if (!text) continue;
    const plain = text.replace(/;[^\n]*/g, m => ' '.repeat(m.length));
    let out = '', last = 0, hit = false;
    for (const m of plain.matchAll(/(^|[^a-z0-9_$@])M(\d+)\/(\d+)/gi)) {
      const at = m.index + m[1].length;                      // M の位置
      const len = 1 + m[2].length + 1 + m[3].length;
      out += text.slice(last, at) + `M${meter}`;
      last = at + len;
      hit = true;
    }
    if (hit) changed.push({ ch, text: out + text.slice(last) });
  }
  if (changed.length) return { meter, changed, inserted: false };
  if (meter === '4/4') return { meter, changed: [], inserted: false };      // 省略と同じなので足さない

  const ch = CHANNELS.find(c => (set[c] ?? '').trim()) ?? 'p1';
  const lines = (set[ch] ?? '').split('\n');
  let i = lines.findIndex(l => l.trim() && !/^\s*;/.test(l) && !/^\s*\$\w+\s*=/.test(l));
  if (i < 0) {
    if (lines.length === 1 && !lines[0].trim()) i = 0;
    else { lines.push(''); i = lines.length - 1; }
  }
  lines[i] = `M${meter} ${lines[i]}`.trimEnd();
  return { meter, changed: [{ ch, text: lines.join('\n') }], inserted: true };
}

// ---- テンポ ----

// 曲の最初のテンポを bpm にした MML を返す。チャンネルの並び順で最初に見つかった T の数字を書き換える
// （コメントの中や、$stab のようなマクロ名の中の t は対象外）。どこにも T が無ければ p1 の最初の音楽の行の頭に足す。
// 戻り値：{ ch（書き換えたチャンネル）, text（そのチャンネルの新しい MML）, bpm（30〜300 に収めた値）, inserted }
export function setTempo(set, bpm) {
  const v = Math.max(30, Math.min(300, Math.round(bpm)));
  for (const ch of CHANNELS) {
    const text = set[ch] ?? '';
    const plain = text.replace(/;[^\n]*/g, m => ' '.repeat(m.length));
    const m = /(^|[^a-z0-9_$@])t(\d+)/i.exec(plain);
    if (m) {
      const at = m.index + m[1].length + 1;      // 数字の始まり
      return { ch, bpm: v, inserted: false, text: text.slice(0, at) + v + text.slice(at + m[2].length) };
    }
  }
  const lines = (set.p1 ?? '').split('\n');
  let i = lines.findIndex(l => l.trim() && !/^\s*;/.test(l) && !/^\s*\$\w+\s*=/.test(l));
  if (i < 0) {
    // 音楽の行が無い：空っぽならその行に、コメントなどだけならいちばん後ろに行を足す
    if (lines.length === 1 && !lines[0].trim()) i = 0;
    else { lines.push(''); i = lines.length - 1; }
  }
  lines[i] = `T${v} ${lines[i]}`;
  return { ch: 'p1', bpm: v, inserted: true, text: lines.join('\n') };
}

// 挿入用：範囲の長さぶんの MML（前後の状態は気にしない）
export function mmlFor(notes, bars) {
  return notesToMML(notes, bars).mml;
}
