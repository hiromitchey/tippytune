// ピアノロール — MML を解析した結果（parseMML の notes）を並べて表示する。
// 正しいデータは MML のテキストだけ。打ち込みも、置いた音符を handlers.onEdit に渡すだけで、
// MML の書き換え（ui/mmledit.js）は呼び出し側がやる。
import { METERS } from './mmledit.js';
import { ticksPerBar, wholeTicks, CHANNELS } from '../src/mml.js';

export const CH_COLOR = { p1: '#ffd54f', p2: '#ffab40', tri: '#4fc3f7', noi: '#b0bec5', e1: '#7fffd4', e2: '#b388ff', saw: '#ff5c8a', wd: '#c6ff00',
  w1: '#ff8a65', w2: '#ffcc80', w3: '#dce775', w4: '#81c784', w5: '#4dd0e1', w6: '#9fa8da', w7: '#ce93d8', w8: '#f48fb1',
  s1: '#ffee58', s2: '#ffa726', s3: '#26c6da',
  f1: '#ef9a9a', f2: '#90caf9', f3: '#a5d6a7', f4: '#fff59d', f5: '#b39ddb', f6: '#80cbc4', smp: '#bcaaa4' };
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const BLACK = [false, true, false, true, false, false, true, false, true, false, true, false];
const TPQ = wholeTicks / 4;      // 4分音符（拍）。小節の長さ ticksPerBar は曲の拍子で変わる
const BAR_H = 16;            // 上の見出し：小節番号の段
const LANE_H = 16;           // その下：ループの帯の段
const HEAD_H = BAR_H + LANE_H;
// 繰り返しの塊（いちばん外側のループ1つ）の色。隣どうしで交互に変えて、境目を見分けやすくする
const LOOP_TINT = ['rgba(127,255,212,.08)', 'rgba(179,136,255,.10)'];
const LOOP_EDGE = ['rgba(127,255,212,.75)', 'rgba(179,136,255,.8)'];

export const SNAPS = [
  ['1/4', TPQ], ['1/8', TPQ / 2], ['1/16', TPQ / 4], ['1/32', TPQ / 8],
  ['3連8分', wholeTicks / 12], ['3連16分', wholeTicks / 24],
];

// ---- 座標の計算（DOM を使わないのでテストできる） ----

// 音符の行。音程のチャンネルは MIDI ノート番号そのもの。
// noi は周期 0〜15 を行にする（小さいほど高い音なので上に来るよう反転）。音名で書いた場合の換算は音源と同じ
export function rowOf(ch, midi) {
  if (ch !== 'noi') return midi;
  const period = midi < 16 ? midi : Math.max(0, Math.min(15, Math.round((96 - midi) / 4)));
  return 15 - period;
}

export function rowLabel(ch, row) {
  if (ch === 'noi') return 'n' + (15 - row);
  return NAMES[row % 12] + (Math.floor(row / 12) - 1);
}

// 表示する行の範囲。音符の上下に少し余白を足し、最低2オクターブは見せる
export function rowRange(ch, lists) {
  if (ch === 'noi') return [0, 15];
  let lo = Infinity, hi = -Infinity;
  for (const list of lists) for (const n of list || []) {
    if (n.midi < lo) lo = n.midi;
    if (n.midi > hi) hi = n.midi;
  }
  if (lo === Infinity) return [48, 84];
  lo -= 3;
  hi += 3;
  if (hi - lo < 24) {
    lo = Math.round((lo + hi) / 2 - 12);
    hi = lo + 24;
  }
  return [Math.max(0, lo), Math.min(127, hi)];
}

// 横＝tick、縦＝行。左に鍵盤（keyW）、上に小節番号（headH）
export function layout({ zoom, rowH, lo, hi, keyW = 44, headH = 18 }) {
  return {
    zoom, rowH, lo, hi, keyW, headH,
    x: tick => keyW + tick * zoom,
    y: row => headH + (hi - row) * rowH,
    tickAt: px => (px - keyW) / zoom,
    rowAt: py => hi - Math.floor((py - headH) / rowH),
    width: length => keyW + length * zoom + 64,
    height: () => headH + (hi - lo + 1) * rowH,
  };
}

export function noteRect(ch, n, L) {
  const row = rowOf(ch, n.midi);
  return { x: L.x(n.tick), y: L.y(row), w: Math.max(2, (n.end - n.tick) * L.zoom - 1), h: L.rowH - 1, row };
}

// tick に鳴っている音符（無ければ null）。list は tick 順
export function noteAt(list, tick) {
  if (!list || !list.length) return null;
  let lo = 0, hi = list.length - 1, idx = -1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (list[m].tick <= tick) { idx = m; lo = m + 1; } else hi = m - 1;
  }
  return idx >= 0 && tick < list[idx].end ? list[idx] : null;
}

// 打ち込みで置いた・動かした音（winner）を優先して単音にそろえる。
// 手前から重なる音は winner の頭で切り、winner の中で始まる音は消す。MML は単音なので、画面もこれに合わせる
export function resolveOverlaps(notes, winner) {
  const ws = winner.tick, we = winner.tick + winner.len;
  const out = [];
  for (const n of notes) {
    if (n === winner) continue;
    const s = n.tick, e = n.tick + n.len;
    if (e <= ws || s >= we) out.push(n);
    else if (s < ws) { n.len = ws - s; out.push(n); }
  }
  out.push(winner);
  return out.sort((a, b) => a.tick - b.tick);
}

// MML の入力欄のカーソル位置（文字の位置）にある音符。音符の上でなければその後ろの一番近い音符、
// それも無ければ最後の音符。list は parseMML の notes（tick 順。元の位置 from/to を持つ）
export function noteAtTextPos(list, pos) {
  if (!list || !list.length) return null;
  return list.find(n => n.from <= pos && pos <= n.to)
    ?? list.filter(n => n.from >= pos).sort((a, b) => a.from - b.from || a.tick - b.tick)[0]
    ?? list[list.length - 1];
}

// キーボードで音符を動かす（範囲と音域の中に収める）
export function nudge(note, { dt = 0, dm = 0 }, { t0, t1, lo, hi }) {
  return {
    tick: Math.max(t0, Math.min(t1 - note.len, note.tick + dt)),
    midi: Math.max(lo, Math.min(hi, note.midi + dm)),
  };
}

// スケールの音（0=C〜11=B の集合）。root が null ならガイドなし
export const SCALES = {
  major: ['メジャー', [0, 2, 4, 5, 7, 9, 11]],
  minor: ['マイナー', [0, 2, 3, 5, 7, 8, 10]],
  harmonic: ['ハーモニックマイナー', [0, 2, 3, 5, 7, 8, 11]],
};
export function scaleClasses(root, mode) {
  if (root == null || !SCALES[mode]) return null;
  return new Set(SCALES[mode][1].map(i => (root + i) % 12));
}

// 元に戻す／やり直すの履歴。states[index] が今の状態
export class History {
  constructor(initial) { this.states = [initial]; this.index = 0; }
  push(state) {
    this.states.length = this.index + 1;
    this.states.push(state);
    this.index = this.states.length - 1;
    return this.index;
  }
  undo() { return this.index > 0 ? this.states[--this.index] : null; }
  redo() { return this.index < this.states.length - 1 ? this.states[++this.index] : null; }
}

// スナップ（範囲の頭 t0 を基準にそろえる）
export const snapFloor = (t, t0, s) => t0 + Math.floor((t - t0) / s) * s;
export const snapCeil = (t, t0, s) => t0 + Math.ceil((t - t0) / s) * s;

const rgba = (hex, a) => {
  const v = parseInt(hex.slice(1), 16);
  return `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},${a})`;
};

// ---- 画面 ----

export class PianoRoll {
  // handlers:
  //   onNoteClick(ch, note) / onKeyClick(ch, midi) / onBarClick(tick)   … 見るモード
  //   onPreview(ch, midi, tick)                                         … 打ち込み中に音を置いた・動かした
  //   onEditOpen(ch, bar0, bar1) → { ok, reason, t0, t1, bars, notes, widened }
  //   onEdit(ch, notes, edit) / onEditInsert(ch, notes, edit) / onEditCopy(ch, notes, edit)
  //     notes は範囲の頭からの tick：[{ tick, len, midi }]
  constructor(root, handlers = {}) {
    this.root = root;
    this.handlers = handlers;
    this.ch = 'p1';
    this.ghosts = new Set();   // ピアノロールに重ねて表示するチャンネル（左の一覧の 👁 で選ぶ）
    this.zoom = 0.75;
    this.follow = true;
    this.result = { notes: {}, length: 0, loopStart: 0 };
    this.playhead = null;
    this.selected = null;
    this.edit = null;       // 打ち込み中：{ ch, ok, reason, t0, t1, bars, notes: [{ tick(絶対), len, midi }] }
    // 閉じた打ち込み（小節ごと）の履歴。チャンネルごとに、元に戻すで前の小節へ、やり直すで後の小節へさかのぼる
    this.past = {};
    this.future = {};
    this.drag = null;
    this.snap = TPQ / 4;
    this.lastLen = TPQ / 4;
    this.L = null;
    this.raf = 0;

    root.classList.add('roll');
    root.innerHTML = `
      <div class="roll-bar">
        <label title="曲の最初のテンポ（MML の最初の T）。変えて Enter で書き換え">BPM <input class="roll-bpm" type="number" min="30" max="300" step="1"></label>
        <label title="曲の拍子（MML の M）。1 小節の長さが変わる">拍子 <select class="roll-meter"></select></label>
        <label>ズーム <input class="roll-zoom" type="range" min="0.2" max="3" step="0.05"></label>
        <label><input class="roll-follow" type="checkbox"> 追いかける</label>
        <label>スケール <select class="roll-key"><option value="">なし</option></select><select class="roll-mode"></select></label>
        <span class="roll-sep"></span>
        <button class="roll-open">✏️ 打ち込み</button>
        <label>小節 <input class="roll-b0" type="number" min="1" value="1"> 〜 <input class="roll-b1" type="number" min="1" value="1"></label>
        <label>スナップ <select class="roll-snap"></select></label>
        <button class="roll-undo" disabled title="元に戻す（Ctrl+Z）">↶</button>
        <button class="roll-redo" disabled title="やり直す（Ctrl+Shift+Z）">↷</button>
        <button class="roll-insert" disabled>カーソル位置に挿入</button>
        <button class="roll-copy" disabled>MML をコピー</button>
        <button class="roll-close" disabled>閉じる</button>
      </div>
      <div class="roll-scroll"><div class="roll-spacer"></div><canvas></canvas></div>
      <div class="roll-status"><span class="roll-info"></span><span class="roll-msg"></span></div>`;
    const q = this.q = s => root.querySelector(s);
    this.scroller = q('.roll-scroll');
    this.spacer = q('.roll-spacer');
    this.canvas = q('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.info = q('.roll-info');

    // チャンネルの切り替え（setChannel）と重ねて表示するチャンネル（setGhosts）は、呼び出し側（左の一覧）から行う
    const zoom = q('.roll-zoom');
    zoom.value = this.zoom;
    zoom.oninput = () => {
      const center = this.tickAtCenter();
      this.zoom = +zoom.value;
      this.relayout();
      this.scrollToTick(center, 0.5);
    };
    // BPM：変えて確定（Enter・欄の外をクリック・上下の矢印）したら、呼び出し側が MML の T を書き換える
    this.tempo = 120;
    this.meter = '4/4';
    const bpm = q('.roll-bpm');
    bpm.value = this.tempo;
    bpm.onchange = () => {
      const v = Math.round(+bpm.value);
      if (!(v >= 30 && v <= 300)) { bpm.value = this.tempo; this.message('BPM は 30〜300 です', true); return; }
      if (v !== this.tempo) this.handlers.onTempoChange?.(v);
    };

    const meter = q('.roll-meter');
    for (const m of METERS) meter.append(new Option(m, m, false, m === this.meter));
    meter.onchange = () => {
      if (meter.value !== this.meter) this.handlers.onMeterChange?.(meter.value);
    };

    const follow = q('.roll-follow');
    follow.checked = this.follow;
    follow.onchange = () => { this.follow = follow.checked; };

    const snap = q('.roll-snap');
    for (const [label, t] of SNAPS) snap.append(new Option(label, t, false, t === this.snap));
    snap.onchange = () => { this.snap = +snap.value; this.lastLen = this.snap; this.requestDraw(); };
    q('.roll-open').onclick = () => this.openEdit();
    q('.roll-undo').onclick = () => this.undoEdit(-1);
    q('.roll-redo').onclick = () => this.undoEdit(1);

    this.scale = null;
    const key = q('.roll-key'), mode = q('.roll-mode');
    NAMES.forEach((name, i) => key.append(new Option(name, i)));
    for (const [id, [label]] of Object.entries(SCALES)) mode.append(new Option(label, id));
    key.onchange = mode.onchange = () => {
      this.scale = scaleClasses(key.value === '' ? null : +key.value, mode.value);
      this.scaleRoot = key.value === '' ? null : +key.value;
      this.requestDraw();
    };
    q('.roll-close').onclick = () => this.closeEdit();
    q('.roll-insert').onclick = () => { if (this.edit) { this.handlers.onEditInsert?.(this.edit.ch, this.relNotes(), this.edit); this.closeEdit('MML を入力欄のカーソル位置に挿入しました'); } };
    q('.roll-copy').onclick = () => { if (this.edit) this.handlers.onEditCopy?.(this.edit.ch, this.relNotes(), this.edit); };

    this.scroller.addEventListener('scroll', () => this.requestDraw());
    new ResizeObserver(() => this.requestDraw()).observe(this.scroller);
    this.canvas.addEventListener('mousemove', e => { if (!this.drag) this.hover(e); });
    this.canvas.addEventListener('mouseleave', () => { if (!this.drag) this.showInfo(); });
    this.canvas.addEventListener('click', e => this.click(e));
    this.canvas.addEventListener('mousedown', e => this.down(e));
    this.canvas.addEventListener('contextmenu', e => this.remove(e));
    this.canvas.tabIndex = 0;          // キーボード操作を受けるため
    this.canvas.addEventListener('keydown', e => this.key(e));
    addEventListener('mousemove', e => { if (this.drag) this.move(e); });
    addEventListener('mouseup', () => { if (this.drag) this.up(); });

    this.setChannel('p1');
  }

  // parseMML の結果（notes / length / loopStart）を受け取る
  setSong(result) {
    this.result = result;
    this.tempo = result.events?.find(e => e.type === 'tempo')?.value ?? 120;
    this.meter = result.meter ?? '4/4';
    const meterSel = this.root.querySelector('.roll-meter');
    if (meterSel && meterSel.value !== this.meter) meterSel.value = this.meter;
    const bpm = this.q('.roll-bpm');
    if (document.activeElement !== bpm) bpm.value = this.tempo;     // 入力中は書き換えない
    this.relayout();
    this.showInfo();
  }

  // 選んでいる音符（今のチャンネルのもの。無ければ null）
  selectedNote() {
    const s = this.selected;
    if (!s || s.ch !== this.ch) return null;
    return (this.result.notes[this.ch] || []).find(n => n.from === s.from && n.tick === s.tick) ?? null;
  }

  // 音符を選び、見える位置（横はやや左寄り、縦は真ん中）へスクロールして、少しの間光らせる
  focusNote(n) {
    if (!n || !this.L) return;
    this.selected = { ch: this.ch, from: n.from, tick: n.tick };
    this.scrollToTick(n.tick, 0.3);
    this.scrollToRow(rowOf(this.ch, n.midi));
    this.flashUntil = performance.now() + 1500;
    this.requestDraw();
  }

  // 重ねて表示するチャンネル（複数）
  setGhosts(list) {
    this.ghosts = new Set(list);
    this.relayout();
  }

  // 実際に重ねるチャンネル：今のチャンネル自身は除き、音程の行と周期の行（noi）は混ぜない
  shownGhosts() {
    return CHANNELS.filter(c => this.ghosts.has(c) && c !== this.ch && (c === 'noi') === (this.ch === 'noi'));
  }

  setChannel(ch) {
    if (this.edit && this.edit.ch !== ch) this.closeEdit('チャンネルを切り替えたので打ち込みを閉じました');
    this.ch = ch;
    this.relayout();
    this.centerOnNotes();
    this.showInfo();
  }

  setPlayhead(tick) {
    this.playhead = tick;
    if (tick != null && this.follow && this.L && !this.drag) {
      const sc = this.scroller, x = this.L.x(tick) - sc.scrollLeft;
      if (x < this.L.keyW || x > sc.clientWidth * 0.85) this.scrollToTick(tick, 0.2);
    }
    this.requestDraw();
  }

  relayout() {
    const ch = this.ch, sc = this.scroller;
    const lists = [this.result.notes[ch]];
    for (const gh of this.shownGhosts()) lists.push(this.result.notes[gh]);
    if (this.edit && this.edit.ch === ch) lists.push(this.edit.notes);
    let [lo, hi] = rowRange(ch, lists);
    // 上下に余裕を足す（見るときも同じにして、そのまま触って打ち込みが始まっても表示が縦にずれないように）。
    // 打ち込み中は、開いたときの音域に固定する。音符を置くたびに音域が変わると、次のクリックが狙った行に当たらなくなる
    if (ch !== 'noi') [lo, hi] = [Math.max(0, lo - 6), Math.min(127, hi + 6)];
    if (this.edit && this.edit.ch === ch && ch !== 'noi') {
      if (!this.edit.rows) this.edit.rows = [lo, hi];
      [lo, hi] = this.edit.rows;
    }
    const rowH = ch === 'noi' ? 14 : 8;
    const prev = this.L;
    const centerRow = prev ? prev.rowAt(sc.scrollTop + sc.clientHeight / 2) : null;
    this.L = layout({ zoom: this.zoom, rowH, lo, hi, headH: HEAD_H });
    this.spacer.style.width = this.L.width(Math.max(this.result.length, this.edit?.t1 ?? 0, ticksPerBar * 4)) + 'px';
    this.spacer.style.height = this.L.height() + 'px';
    if (prev && (prev.lo !== lo || prev.hi !== hi || prev.rowH !== rowH) && centerRow != null) this.scrollToRow(centerRow);
    this.requestDraw();
  }

  centerOnNotes() {
    const list = this.result.notes[this.ch] || [];
    if (!list.length) return;
    const avg = list.reduce((s, n) => s + rowOf(this.ch, n.midi), 0) / list.length;
    this.scrollToRow(Math.round(avg));
  }

  scrollToRow(row) {
    this.scroller.scrollTop = Math.max(0, this.L.y(row) - this.scroller.clientHeight / 2);
  }

  scrollToTick(tick, frac) {
    const sc = this.scroller;
    sc.scrollLeft = Math.max(0, this.L.x(tick) - this.L.keyW - (sc.clientWidth - this.L.keyW) * frac);
  }

  tickAtCenter() {
    const sc = this.scroller;
    return this.L ? Math.max(0, this.L.tickAt(sc.scrollLeft + (sc.clientWidth + this.L.keyW) / 2)) : 0;
  }

  // canvas 上のマウス位置 → 曲の中の位置
  pointAt(e) {
    const rect = this.canvas.getBoundingClientRect();
    const px = e.clientX - rect.left, py = e.clientY - rect.top;
    const sc = this.scroller;
    return {
      px: px + sc.scrollLeft,
      inHeader: py < this.L.headH,
      inBarNumbers: py < BAR_H,
      inLoopLane: py >= BAR_H && py < this.L.headH,
      inKeys: px < this.L.keyW,
      tick: this.L.tickAt(px + sc.scrollLeft),
      row: this.L.rowAt(py + sc.scrollTop),
    };
  }

  // tick を含むループのうち、いちばん内側のもの（無ければ null）と、その何回目か
  loopAt(tick) {
    let hit = null;
    for (const lp of this.result.loops?.[this.ch] || []) {
      if (lp.start <= tick && tick < lp.end && (!hit || lp.depth > hit.depth)) hit = lp;
    }
    if (!hit) return null;
    let k = 0;
    while (k + 1 < hit.iters.length && hit.iters[k + 1] <= tick) k++;
    return { loop: hit, k };
  }

  // 波形が替わる位置（wd・w1〜w8）：[{ tick, label, event }]。ラベル（マクロの名前）は呼び出し側の waveLabel で決める。
  // ループなどで同じ波形がくり返し設定されても、続けて同じものは 1 つにまとめる
  waveMarks() {
    const r = this.result, ch = this.ch;
    if (this.marksCache?.result === r && this.marksCache.ch === ch) return this.marksCache.list;
    const list = [];
    let last = null;
    for (const e of r.events || []) {
      if (e.ch !== ch || e.type !== 'wave') continue;
      const label = this.handlers.waveLabel?.(ch, e) ?? '波形';
      const key = label + ':' + e.value.join(',');
      if (key === last) continue;
      last = key;
      list.push({ tick: e.tick, label, event: e });
    }
    this.marksCache = { result: r, ch, list };
    return list;
  }

  // 帯の段で、その位置にある波形の印
  markAt(p) {
    return this.markRects?.find(m => p.px >= m.x0 && p.px <= m.x1)?.mark ?? null;
  }

  // 今のチャンネルで、その位置にある音符（見るモード）
  noteUnder(p) {
    for (const n of this.result.notes[this.ch] || []) {
      if (n.tick <= p.tick && p.tick < n.end && rowOf(this.ch, n.midi) === p.row) return n;
    }
    return null;
  }

  // ---- 打ち込み ----

  openEdit() {
    const b0 = Math.max(1, parseInt(this.q('.roll-b0').value, 10) || 1);
    const b1 = Math.max(b0, parseInt(this.q('.roll-b1').value, 10) || b0);
    this.openEditRange(b0 - 1, b1);
  }

  // 小節 [bar0, bar1)（0 始まり）を開く。quiet なら拡大・スクロールをしない（そのまま触って始めたとき）
  openEditRange(bar0, bar1, { quiet = false } = {}) {
    const ch = this.ch;
    if (ch === 'noi') { this.message('noi は音色が音ごとに違うので、打ち込みの対象外です（見るだけ）', true); return; }
    if (this.edit) this.closeEdit();
    const info = this.handlers.onEditOpen?.(ch, bar0, bar1);
    if (!info) return;
    this.edit = {
      ch, ok: info.ok, reason: info.reason, t0: info.t0, t1: info.t1, bars: info.bars, rep: 1,
      append: info.append ? info : null,      // チャンネルの後ろに足す打ち込み（locateAppend の結果）
      notes: info.notes.map(n => ({ tick: n.tick + info.t0, len: n.len, midi: n.midi })),
    };
    this.edit.history = new History(this.edit.notes.map(n => ({ ...n })));
    this.q('.roll-b0').value = Math.floor(info.t0 / ticksPerBar) + 1;
    this.q('.roll-b1').value = Math.ceil(info.t1 / ticksPerBar);
    // スナップ1つぶんが狙える幅（14px）になるまで拡大する
    if (!quiet && this.snap * this.zoom < 14) {
      this.zoom = Math.min(3, 14 / this.snap);
      this.q('.roll-zoom').value = this.zoom;
    }
    this.updateEditBar(info.widened);
    this.relayout();
    if (!quiet) this.scrollToTick(info.t0, 0.05);
  }

  // そのまま編集：打ち込みを開いていない場所を触ったら、その小節（ループの中ならそのループ）を開く。
  // 開けて、触った場所が範囲に入れば true。開けなければ理由を出して閉じる
  autoOpen(p) {
    if (this.ch === 'noi' || p.inHeader || p.inKeys || p.row < this.L.lo || p.row > this.L.hi) return false;
    const tick = Math.max(0, p.tick);
    const at = this.loopAt(tick);
    if (at) this.openLoopEdit(at.loop, { quiet: true });
    else this.openEditRange(Math.floor(tick / ticksPerBar), Math.floor(tick / ticksPerBar) + 1, { quiet: true });
    const e = this.edit;
    if (!e) return false;
    if (!e.ok) {
      const bars = `${Math.floor(e.t0 / ticksPerBar) + 1}小節`;
      const reason = e.reason;
      this.edit = null;
      this.updateEditBar();
      this.relayout();
      this.message(`${bars}はここからは書き換えられません（${reason}）。MML で直すか、「✏️ 打ち込み」で開いて「挿入」「コピー」`, true);
      return false;
    }
    return this.inEditArea(p);
  }

  // ループの中を打ち込む：[t0, t1) が1回ぶん。rep 回ぶん並び、どの回を触っても1回目の音符として扱う
  openLoopEdit(loop, { quiet = false } = {}) {
    const ch = this.ch;
    if (ch === 'noi') { this.message('noi は音色が音ごとに違うので、打ち込みの対象外です（見るだけ）', true); return; }
    if (this.edit) this.closeEdit();
    const info = this.handlers.onEditOpenLoop?.(ch, loop);
    if (!info) return;
    if (!info.ok) { this.message(`このループは打ち込めません（${info.reason}）`, true); return; }
    this.edit = {
      ch, ok: true, loop: { pos: loop.pos, start: info.start }, rep: info.n,
      t0: info.t0, t1: info.t0 + info.len,
      notes: info.notes.map(n => ({ tick: n.tick + info.t0, len: n.len, midi: n.midi })),
    };
    this.edit.history = new History(this.edit.notes.map(n => ({ ...n })));
    this.q('.roll-b0').value = Math.floor(info.start / ticksPerBar) + 1;
    this.q('.roll-b1').value = Math.ceil(info.end / ticksPerBar);
    if (!quiet && this.snap * this.zoom < 14) {
      this.zoom = Math.min(3, 14 / this.snap);
      this.q('.roll-zoom').value = this.zoom;
    }
    this.updateEditBar();
    this.relayout();
    if (!quiet) this.scrollToTick(info.t0, 0.05);
  }

  // 1回ぶんの長さ・全体の終わり・その tick が何回目か・1回目に換算した tick
  editLen() { return this.edit.t1 - this.edit.t0; }
  editEnd() { return this.edit.t0 + this.editLen() * (this.edit.rep || 1); }
  iterOf(tick) { return Math.max(0, Math.min((this.edit.rep || 1) - 1, Math.floor((tick - this.edit.t0) / this.editLen()))); }
  baseTick(tick) { return tick - this.iterOf(tick) * this.editLen(); }

  closeEdit(text) {
    if (!this.edit) return;
    // 反映した打ち込みは、元に戻すでさかのぼれるように残す
    if (this.edit.ok && this.edit.history?.states.length > 1) (this.past[this.edit.ch] ??= []).push(this.edit);
    this.edit = null;
    this.drag = null;
    this.updateEditBar();
    if (text) this.message(text);
    this.relayout();
  }

  // MML が打ち込み以外で変わったとき（手で書き換えた・曲を開いた など）、さかのぼる履歴を捨てる（ch を省くと全チャンネル）
  forgetHistory(ch) {
    if (ch) { this.past[ch] = []; this.future[ch] = []; }
    else { this.past = {}; this.future = {}; }
    this.updateEditBar();
  }

  // 反映しようとしたら置き換えられなくなった（MML を直接書き換えた、など）
  editFailed(reason) {
    if (!this.edit) return;
    this.edit.ok = false;
    this.edit.reason = reason;
    this.updateEditBar();
  }

  // ボタンは出したり消したりせず、押せる／押せないだけを切り替える（画面がずれないように）
  updateEditBar(widened = false) {
    const e = this.edit;
    this.q('.roll-close').disabled = !e;
    this.q('.roll-copy').disabled = !e;
    this.q('.roll-insert').disabled = !e || e.ok;
    const ch = e?.ch ?? this.ch;
    this.q('.roll-undo').disabled = !(e?.history && e.history.index > 0) && !this.past[ch]?.length;
    this.q('.roll-redo').disabled = !(e?.history && e.history.index < e.history.states.length - 1) && !this.future[ch]?.length;
    if (!e) { this.message(this.ch === 'noi' ? 'noi は見るだけです' : 'ロールをクリックすると、その小節にそのまま置けます（何小節もまとめて開くときは小節を入れて「✏️ 打ち込み」）'); return; }
    if (e.loop) {
      const bars = `${Math.floor(e.t0 / ticksPerBar) + 1}〜${Math.ceil(this.editEnd() / ticksPerBar)}小節`;
      this.message(`${e.ch} ループ ×${e.rep}（${bars}）を打ち込み中：どの回を触っても ${e.rep} 回ぶん全部に反映 ／ 右クリックで削除`);
      return;
    }
    const range = `${e.ch} ${Math.floor(e.t0 / ticksPerBar) + 1}〜${Math.ceil(e.t1 / ticksPerBar)}小節`;
    if (e.ok) {
      this.message(`${range} を編集中${widened ? '（行に合わせて範囲を広げました）' : ''}：クリックで置く ／ ドラッグで移動・右端で長さ ／ 右クリックで削除 ／ Ctrl+Z で元に戻す`);
    } else {
      const hint = /ループ/.test(e.reason ?? '') ? '。ループの帯をクリックすると、ループの中を打ち込めます' : '';
      this.message(`${range}：MML に直接は反映できません（${e.reason}）${hint}。打ち込んだら「挿入」か「コピー」`, true);
    }
  }

  // 案内は高さ固定の1行。長い文は省略表示し、全文はマウスを乗せると見える
  message(text, warn = false) {
    const m = this.q('.roll-msg');
    m.textContent = text;
    m.title = text;
    m.classList.toggle('warn', warn);
  }

  relNotes() {
    return this.edit.notes.map(n => ({ tick: n.tick - this.edit.t0, len: n.len, midi: n.midi }));
  }

  inEditArea(p) {
    const e = this.edit;
    return !!e && e.ch === this.ch && !p.inHeader && !p.inKeys
      && p.tick >= e.t0 && p.tick < this.editEnd() && p.row >= this.L.lo && p.row <= this.L.hi;
  }

  editNoteUnder(p) {
    const t = this.baseTick(p.tick);     // ループのときは、どの回の上でも1回目に換算
    for (const n of this.edit.notes) {
      if (n.tick <= t && t < n.tick + n.len && n.midi === p.row) return n;
    }
    return null;
  }

  down(e) {
    if (e.button !== 0 || !this.L) return;
    const p = this.pointAt(e);
    if (!this.inEditArea(p) && !this.autoOpen(p)) return;
    e.preventDefault();
    this.canvas.focus({ preventScroll: true });
    const ed = this.edit;
    const n = this.editNoteUnder(p);
    const shift = this.iterOf(p.tick) * this.editLen();     // 触った回のずれ（ループでないときは 0）
    if (n) {
      const nearEnd = this.L.x(n.tick + n.len + shift) - p.px <= 6;
      this.drag = { mode: nearEnd ? 'resize' : 'move', note: n, startTick: p.tick, startRow: p.row, orig: { ...n }, moved: false, shift };
    } else {
      const tick = snapFloor(p.tick - shift, ed.t0, this.snap);
      const note = { tick, len: Math.min(this.lastLen, ed.t1 - tick), midi: p.row };
      ed.notes.push(note);
      this.drag = { mode: 'resize', note, startTick: p.tick, startRow: p.row, orig: { ...note }, moved: true, created: true, shift };
    }
    ed.sel = this.drag.note;
    this.handlers.onPreview?.(ed.ch, this.drag.note.midi, this.drag.note.tick);
    this.requestDraw();
  }

  move(e) {
    const d = this.drag, ed = this.edit;
    if (!ed) { this.drag = null; return; }
    const p = this.pointAt(e);
    const n = d.note;
    if (d.mode === 'move') {
      const dt = Math.round((p.tick - d.startTick) / this.snap) * this.snap;
      const tick = Math.max(ed.t0, Math.min(ed.t1 - n.len, d.orig.tick + dt));
      const midi = Math.max(this.L.lo, Math.min(this.L.hi, d.orig.midi + (p.row - d.startRow)));
      if (tick !== n.tick || midi !== n.midi) {
        if (midi !== n.midi) this.handlers.onPreview?.(ed.ch, midi, tick);
        n.tick = tick;
        n.midi = midi;
        d.moved = true;
      }
    } else {
      const end = snapCeil(Math.max(p.tick - (d.shift || 0), n.tick + 1), ed.t0, this.snap);
      const len = Math.max(Math.min(this.snap, ed.t1 - n.tick), Math.min(ed.t1 - n.tick, end - n.tick));
      if (len !== n.len) { n.len = len; d.moved = true; }
    }
    this.showInfo(`${rowLabel(ed.ch, n.midi)} ・ ${Math.floor(n.tick / ticksPerBar) + 1}小節 ・ 長さ ${n.len}tick`);
    this.requestDraw();
  }

  up() {
    const d = this.drag;
    this.drag = null;
    if (!this.edit) return;
    // 置いてある音符をクリックしただけ（動かしていない）：見るときと同じく、MML のその音符を選ぶ（音は押したときに鳴らした）
    if (!d.moved && !d.created) {
      const tick = d.orig.tick + (d.shift || 0);
      const n = (this.result.notes[this.edit.ch] || []).find(x => x.tick === tick && x.midi === d.orig.midi);
      if (n) {
        this.selected = { ch: this.ch, from: n.from, tick: n.tick };
        this.handlers.onNoteClick?.(this.ch, n, { silent: true });
      }
      this.requestDraw();
      return;
    }
    if (d.mode === 'resize') this.lastLen = d.note.len;
    if (d.moved) {
      this.edit.notes = resolveOverlaps(this.edit.notes, d.note);
      this.commit();
    }
    this.requestDraw();
  }

  remove(e) {
    if (!this.L) return;
    const p = this.pointAt(e);
    if (!this.inEditArea(p) && !(this.noteUnder(p) && this.autoOpen(p))) return;
    e.preventDefault();
    const n = this.editNoteUnder(p);
    if (!n) return;
    this.edit.notes.splice(this.edit.notes.indexOf(n), 1);
    if (this.edit.sel === n) this.edit.sel = null;
    this.commit();
    this.requestDraw();
  }

  // 変更を履歴に積んで反映する。meta.index は履歴の位置（呼び出し側がその時点の MML を覚えておくのに使う）
  commit() {
    const e = this.edit;
    e.notes.sort((a, b) => a.tick - b.tick);
    const index = e.history.push(e.notes.map(n => ({ ...n })));
    this.future[e.ch] = [];         // 新しく変えたら、やり直す先の小節は捨てる
    this.updateEditBar();
    if (e.ok) this.handlers.onEdit?.(e.ch, this.relNotes(), e, { index });
  }

  // dir < 0 で元に戻す、> 0 でやり直す。meta.restore は戻った先の履歴の位置
  undoEdit(dir) {
    let e = this.edit;
    const h = e?.ok ? e.history : null;
    const can = h && (dir < 0 ? h.index > 0 : h.index < h.states.length - 1);
    if (!can) {
      const ch = e?.ch ?? this.ch;
      const from = (dir < 0 ? this.past : this.future)[ch];
      if (!from?.length) { this.message(dir < 0 ? 'これ以上は戻せません' : 'これ以上はやり直せません'); return; }
      // 今の打ち込みを反対側に置き、前（後）に編集した小節を開き直す
      if (h && h.states.length > 1) ((dir < 0 ? this.future : this.past)[ch] ??= []).push(e);
      this.edit = e = from.pop();
      this.drag = null;
      this.relayout();
    }
    const state = dir < 0 ? e.history.undo() : e.history.redo();
    if (!state) { this.message(dir < 0 ? 'これ以上は戻せません' : 'これ以上はやり直せません'); return; }
    e.notes = state.map(n => ({ ...n }));
    e.sel = null;
    this.updateEditBar();
    if (e.ok) this.handlers.onEdit?.(e.ch, this.relNotes(), e, { restore: e.history.index });
    this.requestDraw();
  }

  // 打ち込み中のキーボード操作（ピアノロールにフォーカスがあるとき）
  key(ev) {
    const e = this.edit;
    if (this.drag) return;
    const mod = ev.ctrlKey || ev.metaKey;
    const k = ev.key.toLowerCase();
    if (mod && k === 'z') { ev.preventDefault(); this.undoEdit(ev.shiftKey ? 1 : -1); return; }
    if (mod && k === 'y') { ev.preventDefault(); this.undoEdit(1); return; }
    if (!e || e.ch !== this.ch) return;
    const s = e.sel;
    if (!s || !e.notes.includes(s) || mod) return;
    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      ev.preventDefault();
      e.notes.splice(e.notes.indexOf(s), 1);
      e.sel = null;
      this.commit();
      this.requestDraw();
      return;
    }
    const moves = {
      ArrowLeft: { dt: -this.snap }, ArrowRight: { dt: this.snap },
      ArrowUp: { dm: ev.shiftKey ? 12 : 1 }, ArrowDown: { dm: ev.shiftKey ? -12 : -1 },
    };
    if (!moves[ev.key]) return;
    ev.preventDefault();
    const next = nudge(s, moves[ev.key], { t0: e.t0, t1: e.t1, lo: this.L.lo, hi: this.L.hi });
    if (next.tick === s.tick && next.midi === s.midi) return;
    if (next.midi !== s.midi) this.handlers.onPreview?.(e.ch, next.midi, next.tick);
    s.tick = next.tick;
    s.midi = next.midi;
    e.notes = resolveOverlaps(e.notes, s);
    this.commit();
    this.requestDraw();
  }

  // ---- 見るモードの操作 ----

  hover(e) {
    if (!this.L) return;
    const p = this.pointAt(e);
    const t = Math.max(0, p.tick);
    const where = `${Math.floor(t / ticksPerBar) + 1}小節 ${Math.floor((t % ticksPerBar) / TPQ) + 1}拍`;
    const inRange = p.row >= this.L.lo && p.row <= this.L.hi;
    let hint = '', cursor = 'default';
    if (this.inEditArea(p)) {
      const n = this.editNoteUnder(p);
      if (!n) { hint = ' ・ クリックで置く'; cursor = 'crosshair'; }
      else if (this.L.x(n.tick + n.len + this.iterOf(p.tick) * this.editLen()) - p.px <= 6) { hint = ' ・ ドラッグで長さ'; cursor = 'ew-resize'; }
      else { hint = ' ・ ドラッグで移動／右クリックで削除'; cursor = 'move'; }
    } else if (!p.inHeader && !p.inKeys && inRange && this.ch !== 'noi' && !this.noteUnder(p)) {
      hint = ' ・ クリックで置く';
      cursor = 'crosshair';
    } else if (p.inLoopLane && !p.inKeys && this.markAt(p)) {
      const m = this.markAt(p);
      hint = ` ・ ここから波形 ${m.label} ・ クリックで「＋ 波形」に表示`;
      cursor = 'pointer';
    } else if (p.inLoopLane && !p.inKeys) {
      const at = this.loopAt(Math.max(0, p.tick));
      if (at) { hint = ` ・ ループ ×${at.loop.n} の ${at.k + 1}回目 ・ クリックでこのループを打ち込む（${at.loop.n}回ぶん連動）`; cursor = 'pointer'; }
    } else if (p.inHeader && !p.inKeys) { hint = ' ・ クリックでこの小節から再生／Shift+クリックで打ち込む小節に'; cursor = 'pointer'; }
    else if (p.inKeys && inRange) { hint = ' ・ クリックで鳴らす'; cursor = 'pointer'; }
    else if (!p.inHeader && this.noteUnder(p)) {
      const n = this.noteUnder(p);
      hint = n.ref ? ` ・ ${n.ref} から作った音（参照）・クリックで鳴らす／MML の {…} へ` : this.ch === 'noi' ? ' ・ クリックで鳴らす／MML へ' : ' ・ クリックで鳴らす／ドラッグで移動／右クリックで削除';
      cursor = 'pointer';
    }
    this.canvas.style.cursor = cursor;
    this.showInfo((p.inHeader ? where : `${inRange ? rowLabel(this.ch, p.row) : ''} ・ ${where}`) + hint);
  }

  click(e) {
    if (!this.L) return;
    const p = this.pointAt(e);
    if (p.inHeader) {
      if (p.inKeys) return;
      if (p.inLoopLane) {
        const mark = this.markAt(p);
        if (mark) { this.handlers.onWaveMarkClick?.(this.ch, mark); return; }
        const at = this.loopAt(Math.max(0, p.tick));
        if (at) {
          this.handlers.onLoopClick?.(this.ch, at.loop);
          this.openLoopEdit(at.loop);
        }
        return;
      }
      const bar = Math.max(0, Math.floor(p.tick / ticksPerBar));
      if (e.shiftKey) {
        // 打ち込む範囲を選ぶ：1回目で開始、2回目で終わり（開始より前なら入れ替え）
        const b0 = parseInt(this.q('.roll-b0').value, 10) || 1;
        if (this.rangePick == null) { this.q('.roll-b0').value = this.q('.roll-b1').value = bar + 1; this.rangePick = bar; }
        else { this.q('.roll-b0').value = Math.min(b0, bar + 1); this.q('.roll-b1').value = Math.max(b0, bar + 1); this.rangePick = null; }
        this.message(this.rangePick == null ? '範囲を選びました。「✏️ 打ち込み」で開きます' : 'もう一度 Shift+クリックで終わりの小節');
        return;
      }
      this.handlers.onBarClick?.(bar * ticksPerBar);
      return;
    }
    if (this.inEditArea(p)) return;       // 打ち込み中の範囲は mousedown で扱う
    if (p.row < this.L.lo || p.row > this.L.hi) return;
    if (p.inKeys) {
      this.handlers.onKeyClick?.(this.ch, this.ch === 'noi' ? 15 - p.row : p.row);
      return;
    }
    const n = this.noteUnder(p);
    if (!n) return;
    this.selected = { ch: this.ch, from: n.from, tick: n.tick };
    this.requestDraw();
    this.handlers.onNoteClick?.(this.ch, n);
  }

  showInfo(extra) {
    const n = (this.result.notes[this.ch] || []).length;
    const bars = Math.ceil(this.result.length / ticksPerBar);
    this.info.textContent = `${this.ch}：${n}音 ／ ${bars}小節` + (extra ? `　${extra}` : '');
  }

  requestDraw() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(); });
  }

  paint() {
    const sc = this.scroller, L = this.L, g = this.ctx;
    const vw = sc.clientWidth, vh = sc.clientHeight;
    if (!L || !vw || !vh) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.canvas.width !== Math.round(vw * dpr) || this.canvas.height !== Math.round(vh * dpr)) {
      this.canvas.width = Math.round(vw * dpr);
      this.canvas.height = Math.round(vh * dpr);
      this.canvas.style.width = vw + 'px';
      this.canvas.style.height = vh + 'px';
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sx = sc.scrollLeft, sy = sc.scrollTop;
    const ch = this.ch;
    const ed = this.edit && this.edit.ch === ch ? this.edit : null;
    const parsed = this.result.notes[ch] || [];
    // 打ち込み中は、範囲の音符を打ち込み中の音符に差し替える。ループなら2回目以降は「連動するコピー」として薄く並べる
    const edLen = ed ? this.editLen() : 0, edEnd = ed ? this.editEnd() : 0;
    const notes = ed
      ? [
        ...parsed.filter(n => n.tick < ed.t0 || n.tick >= edEnd),
        ...Array.from({ length: ed.rep || 1 }, (_, k) => ed.notes.map(n => (
          { tick: n.tick + k * edLen, end: n.tick + n.len + k * edLen, midi: n.midi, src: n, copy: k > 0 }
        ))).flat(),
      ]
      : parsed;
    const { length, loopStart } = this.result;
    const rowTop = Math.min(L.hi, L.rowAt(sy + L.headH));
    const rowBottom = Math.max(L.lo, L.rowAt(sy + vh));
    const tFirst = Math.max(0, L.tickAt(sx + L.keyW)), tLast = L.tickAt(sx + vw);

    g.fillStyle = '#14141c';
    g.fillRect(0, 0, vw, vh);

    // ---- 中身（スクロールに合わせて動く） ----
    g.save();
    g.translate(-sx, -sy);

    for (let row = rowTop; row >= rowBottom; row--) {
      const y = L.y(row);
      if (ch === 'noi' ? row % 2 : BLACK[row % 12]) { g.fillStyle = '#0e0e15'; g.fillRect(sx, y, vw, L.rowH); }
      if (this.scale && ch !== 'noi' && this.scale.has(row % 12)) {
        g.fillStyle = row % 12 === this.scaleRoot ? 'rgba(127,255,212,.14)' : 'rgba(127,255,212,.06)';
        g.fillRect(sx, y, vw, L.rowH);
      }
      if (ch !== 'noi' && row % 12 === 0) { g.fillStyle = '#2c2c40'; g.fillRect(sx, y + L.rowH - 1, vw, 1); }
    }

    let step = TPQ / 4;
    if (step * L.zoom < 4) step = TPQ;
    if (step * L.zoom < 4) step = ticksPerBar;
    for (let t = Math.floor(tFirst / step) * step; t <= tLast; t += step) {
      g.fillStyle = t % ticksPerBar === 0 ? '#3b3b55' : t % TPQ === 0 ? '#25253a' : '#1b1b28';
      g.fillRect(Math.round(L.x(t)), sy, 1, vh);
    }
    // 打ち込み中はスナップの線も
    if (ed && this.snap * L.zoom >= 4) {
      g.fillStyle = 'rgba(127,255,212,.08)';
      for (let t = ed.t0; t < ed.t1; t += this.snap) {
        if (t >= tFirst && t <= tLast) g.fillRect(Math.round(L.x(t)), sy, 1, vh);
      }
    }

    // 繰り返しの塊：いちばん外側のループ1つずつを色の帯に（隣どうしは緑と紫で交互）。
    // 塊の頭に色の線、各回の切れ目に薄い線。入れ子の内側は切れ目の線だけ
    const loops = this.result.loops?.[ch] || [];
    let outer = -1;
    for (const lp of loops) {
      if (lp.depth === 0) outer++;
      if (lp.end < tFirst || lp.start > tLast) continue;
      const x0 = L.x(lp.start), x1 = L.x(lp.end);
      if (lp.depth === 0) {
        g.fillStyle = LOOP_TINT[outer % 2];
        g.fillRect(x0, sy, x1 - x0, vh);
        g.fillStyle = LOOP_EDGE[outer % 2];
        g.fillRect(Math.round(x0), sy, 2, vh);
      }
      g.fillStyle = lp.depth === 0 ? 'rgba(255,255,255,.10)' : 'rgba(255,255,255,.05)';
      for (const t of lp.iters.slice(1)) g.fillRect(Math.round(L.x(t)), sy, 1, vh);
    }

    if (length) {
      const ex = L.x(length);
      if (ex < sx + vw) { g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(ex, sy, sx + vw - ex, vh); }
    }
    if (loopStart) { g.fillStyle = 'rgba(255,213,79,.7)'; g.fillRect(Math.round(L.x(loopStart)), sy, 2, vh); }

    const visible = (r) => r.x + r.w >= sx + L.keyW && r.x <= sx + vw && r.y + r.h >= sy && r.y <= sy + vh;

    for (const gh of this.shownGhosts()) {
      g.fillStyle = rgba(CH_COLOR[gh], 0.3);
      for (const n of this.result.notes[gh] || []) {
        const r = noteRect(gh, n, L);
        if (visible(r)) g.fillRect(r.x, r.y, r.w, r.h);
      }
    }

    const active = this.playhead != null && !ed ? noteAt(parsed, this.playhead) : null;
    for (const n of notes) {
      const r = noteRect(ch, n, L);
      if (!visible(r)) continue;
      // 連動するコピー（ループの2回目以降）と、他のチャンネルの参照で作った音は薄く
      g.fillStyle = n === active ? '#ffffff' : n.copy ? rgba(CH_COLOR[ch], 0.5) : n.ref ? rgba(CH_COLOR[ch], 0.6) : CH_COLOR[ch];
      g.fillRect(r.x, r.y, r.w, r.h);
      const picked = !ed && this.selected && this.selected.ch === ch && n.from === this.selected.from && n.tick === this.selected.tick;
      const sel = (this.drag && n.src === this.drag.note) || (ed && ed.sel && n.src === ed.sel) || picked;
      if (sel) {
        // 表示を切り替えて移動してきた直後は、黄色く脈打たせて場所を知らせる
        const flashing = picked && this.flashUntil && performance.now() < this.flashUntil;
        g.strokeStyle = flashing ? `rgba(255,213,79,${0.55 + 0.45 * Math.sin(performance.now() / 90)})` : '#ffffff';
        g.lineWidth = flashing ? 3 : 2;
        g.strokeRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4);
        if (flashing) this.requestDraw();
      }
      if (n.src) {   // 打ち込み中の音符は右端に長さの取っ手
        g.fillStyle = 'rgba(0,0,0,.35)';
        g.fillRect(r.x + r.w - 3, r.y, 3, r.h);
      }
    }

    if (ed) {   // 範囲の外を暗く、範囲の境目に線（ループなら全部の回が範囲。回の切れ目は点線）
      const x0 = L.x(ed.t0), x1 = L.x(edEnd);
      if (ed.rep > 1) {
        g.fillStyle = 'rgba(127,255,212,.45)';
        for (let k = 1; k < ed.rep; k++) {
          const xk = Math.round(L.x(ed.t0 + k * edLen));
          for (let yy = sy; yy < sy + vh; yy += 8) g.fillRect(xk, yy, 1, 4);
        }
      }
      g.fillStyle = 'rgba(0,0,0,.5)';
      if (x0 > sx) g.fillRect(sx, sy, x0 - sx, vh);
      if (x1 < sx + vw) g.fillRect(x1, sy, sx + vw - x1, vh);
      g.fillStyle = ed.ok ? '#7fffd4' : '#ff5c8a';
      g.fillRect(Math.round(x0) - 1, sy, 2, vh);
      g.fillRect(Math.round(x1) - 1, sy, 2, vh);
    }

    if (this.playhead != null) {
      g.fillStyle = '#ffffff';
      g.fillRect(Math.round(L.x(this.playhead)), sy, 1, vh);
    }
    g.restore();

    // ---- 左の鍵盤（縦だけスクロール） ----
    g.font = '10px ui-monospace, Consolas, monospace';
    g.textBaseline = 'middle';
    g.fillStyle = '#1c1c28';
    g.fillRect(0, 0, L.keyW, vh);
    for (let row = rowTop; row >= rowBottom; row--) {
      const y = L.y(row) - sy;
      if (ch === 'noi') g.fillStyle = row % 2 ? '#262636' : '#30304a';
      else g.fillStyle = BLACK[row % 12] ? '#22222e' : '#cfd0da';
      g.fillRect(0, y, L.keyW - 2, L.rowH - 1);
      if (ch === 'noi' || row % 12 === 0) {
        g.fillStyle = ch === 'noi' ? '#d0d0e0' : '#1c1c28';
        g.fillText(rowLabel(ch, row), 3, y + L.rowH / 2);
      }
    }

    // ---- 上の小節番号（横だけスクロール） ----
    g.fillStyle = '#1c1c28';
    g.fillRect(0, 0, vw, L.headH);
    if (ed) {
      g.fillStyle = ed.ok ? 'rgba(127,255,212,.18)' : 'rgba(255,92,138,.18)';
      g.fillRect(L.x(ed.t0) - sx, 0, (edEnd - ed.t0) * L.zoom, L.headH);
    }
    const barW = ticksPerBar * L.zoom;
    const every = barW < 26 ? Math.ceil(26 / barW) : 1;
    g.font = '11px ui-monospace, Consolas, monospace';
    for (let b = Math.floor(tFirst / ticksPerBar); b * ticksPerBar <= tLast; b++) {
      if (b % every) continue;
      const x = L.x(b * ticksPerBar) - sx;
      if (x < L.keyW - 1) continue;
      g.fillStyle = '#3b3b55';
      g.fillRect(x, 0, 1, L.headH);
      g.fillStyle = '#9a9ab0';
      g.fillText(String(b + 1), x + 3, BAR_H / 2);
    }

    // ループの帯：塊ごとに色のブロック（ピアノロールの帯と同じ緑／紫の交互）と ×n、各回の切れ目に区切り。
    // 入れ子の内側は、ブロックの下に細い線
    g.save();
    g.beginPath();
    g.rect(L.keyW, BAR_H, vw - L.keyW, LANE_H);
    g.clip();
    g.fillStyle = '#17171f';
    g.fillRect(L.keyW, BAR_H, vw - L.keyW, LANE_H);
    g.font = 'bold 10px ui-monospace, Consolas, monospace';
    let outerLane = -1;
    for (const lp of loops) {
      if (lp.depth === 0) outerLane++;
      if (lp.end < tFirst || lp.start > tLast) continue;
      const x0 = L.x(lp.start) - sx, x1 = L.x(lp.end) - sx;
      if (lp.depth === 0) {
        const w = Math.max(2, x1 - x0 - 2);
        g.fillStyle = LOOP_EDGE[outerLane % 2];
        g.fillRect(x0 + 1, BAR_H + 2, w, LANE_H - 6);
        g.fillStyle = 'rgba(0,0,0,.35)';
        for (const t of lp.iters.slice(1)) g.fillRect(Math.round(L.x(t) - sx), BAR_H + 2, 1, LANE_H - 6);
        if (w > 22) {
          g.fillStyle = '#0e0e15';
          g.fillText('×' + lp.n, Math.max(x0, L.keyW) + 4, BAR_H + (LANE_H - 4) / 2 + 1);
        }
      } else {
        g.fillStyle = 'rgba(255,255,255,.6)';
        g.fillRect(x0 + 2, BAR_H + LANE_H - 3, Math.max(1, x1 - x0 - 4), 2);
      }
    }
    g.restore();

    // 波形の替わり目：帯の段に名前の札、ロールの中に点線
    this.markRects = [];
    g.font = 'bold 10px ui-monospace, Consolas, monospace';
    for (const m of this.waveMarks()) {
      const x = Math.round(L.x(m.tick) - sx);
      if (x < L.keyW - 1 || x > vw) continue;
      g.fillStyle = 'rgba(198,255,0,.45)';
      for (let y = L.headH; y < vh; y += 7) g.fillRect(x, y, 1, 4);
      const text = '〰' + m.label;
      const w = Math.ceil(g.measureText(text).width) + 8;
      g.fillStyle = '#c6ff00';
      g.fillRect(x, BAR_H + 1, w, LANE_H - 3);
      g.fillStyle = '#0e0e15';
      g.fillText(text, x + 4, BAR_H + (LANE_H - 4) / 2 + 1);
      this.markRects.push({ x0: x + sx, x1: x + sx + w, mark: m });
    }

    if (loopStart) {
      const x = L.x(loopStart) - sx;
      if (x >= L.keyW) { g.fillStyle = '#ffd54f'; g.fillRect(x, 0, 2, L.headH); }
    }
    if (this.playhead != null) {
      const x = L.x(this.playhead) - sx;
      if (x >= L.keyW) { g.fillStyle = '#ffffff'; g.fillRect(x - 3, L.headH - 5, 7, 5); }
    }

    g.fillStyle = '#1c1c28';
    g.fillRect(0, 0, L.keyW, L.headH);
    g.fillStyle = CH_COLOR[ch];
    g.fillText(ch, 4, L.headH / 2);
  }
}
