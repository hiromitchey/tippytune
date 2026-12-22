// 楽器プリセット。楽器＝マクロの中身（音色・音量・推移など。音符は入れない）。
// MML に入れるときは、定義 `$名前 = 中身` をチャンネルの頭に足し、呼び出し `$名前` をカーソル位置に入れる。
import { parseMML, settingsAt } from '../src/mml.js';

// WD-1 の波形（64 段、0〜63）を式から作って MML の {…} にする
const wave = fn => '{' + Array.from({ length: 64 }, (_, i) => Math.max(0, Math.min(63, Math.round(31.5 + 31.5 * fn(2 * Math.PI * i / 64))))).join(' ') + '}';

// WM-8 の波形（len 段、0〜15）
const wave4 = (fn, len) => '{' + Array.from({ length: len }, (_, i) => Math.max(0, Math.min(15, Math.round(7.5 + 7.5 * fn(2 * Math.PI * i / len))))).join(' ') + '}';
const WM8_CHS = ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8'];

// note：試聴で鳴らす音（noi は周期 n0〜n15）。for：向いているチャンネル（一覧で先に並べるだけで、どこにでも入れられる）
export const BUILTIN = [
  { name: 'lead', label: 'リード', for: ['p1', 'p2', 'e1', 'e2'], note: 72, body: '@d{2 2 1 0} @v{15 14 13 12 11 11 10} @r2 @m20,22,9' },
  { name: 'pluck', label: 'はじく音', for: ['p1', 'p2', 'e1', 'e2'], note: 72, body: '@1 @v{15 11 8 6 4 3 2 1 0} @r0' },
  { name: 'pad', label: 'パッド', for: ['e1', 'e2', 'p2'], note: 64, body: '@2 @v{4 6 8 10 11 12 12 12 11 11 10} @r3 @m30,12,12' },
  { name: 'bass', label: 'ベース（のこぎり向け）', for: ['saw', 'tri'], note: 45, body: '@v{15 14 12 10 9 8 7 6} @r1' },
  { name: 'arpmaj', label: 'アルペジオ（メジャー）', for: ['e1', 'e2', 'p2'], note: 60, body: '@1 @v{12 10 8 7} @a{0 4 7}' },
  { name: 'arpmin', label: 'アルペジオ（マイナー）', for: ['e1', 'e2', 'p2'], note: 60, body: '@1 @v{12 10 8 7} @a{0 3 7}' },
  { name: 'tom', label: 'タム（音程が下がる）', for: ['tri', 'p2', 'saw'], note: 55, body: '@0 @v{15 13 11 9 7 5 3 1 0} @p{12 9 6 4 2 1 0}' },
  { name: 'laser', label: 'レーザー', for: ['p1', 'p2', 'e1'], note: 72, body: '@0 @v{15 14 12 10 8 6 4 2 0} @p{24 18 13 9 6 3 1 0 -2 -4}' },
  { name: 'kick', label: 'キック', for: ['noi'], note: 10, body: '@0 @v{15 13 10 7 4 2 0} @p{-6 -3 0}' },
  { name: 'snare', label: 'スネア', for: ['noi'], note: 5, body: '@0 @v{15 14 12 10 8 6 5 4 3 2 1 0}' },
  { name: 'hat', label: 'ハイハット', for: ['noi'], note: 1, body: '@0 @v{8 4 2 0}' },
  { name: 'wd1flute', label: 'WD-1 フルート（正弦波）', for: ['wd'], note: 72, body: `@w${wave(Math.sin)} @v{8 11 13 14 15} @r2 @m24,15,10` },
  { name: 'wd1organ', label: 'WD-1 オルガン', for: ['wd'], note: 67, body: `@w${wave(t => (Math.sin(t) + Math.sin(2 * t) / 2 + Math.sin(3 * t) / 3) / 1.3)} @v{15 14 14 13} @r1` },
  { name: 'wd1bell', label: 'WD-1 やわらかいベル（変調・長く響く）', for: ['wd'], note: 76, body: `@w${wave(Math.sin)} @f{2 2 2 2 2 2 2 2 6 6 6 6 6 6 6 6 6 6 6 6 6 6 6 6 2 2 2 2 2 2 2 2} @f32,3000 @v{15 15 14 13 13 12 12 11 11 10 10 10 9 9 9 8 8 8 7 7 7 7 6 6 6 6 5 5 5 5 5 4 4 4 4 4 3 3 3 3 3 3 2 2 2 2 2 2 1} @r4` },
  { name: 'wd1bass', label: 'WD-1 ベース', for: ['wd'], note: 43, body: `@w${wave(t => Math.sin(t) * 0.7 + (t < Math.PI ? 0.3 : -0.3))} @v{15 15 14 13 12} @r1` },
  { name: 'wm8soft', label: 'WM-8 やわらかい音', for: WM8_CHS, note: 72, body: `@w${wave4(t => Math.sin(t) * 0.8 + Math.sin(2 * t) * 0.2, 32)} @v{10 13 15 14 13} @r2 @m20,12,9` },
  { name: 'wm8brass', label: 'WM-8 ブラス', for: WM8_CHS, note: 67, body: `@w${wave4(t => (t < Math.PI ? 1 : -1) * 0.6 + Math.sin(t) * 0.4, 16)} @v{12 15 15 14 13 13 12} @r1` },
  { name: 'wm8bass', label: 'WM-8 ベース', for: WM8_CHS, note: 43, body: `@w${wave4(t => Math.sin(t) * 0.6 + Math.sin(3 * t) * 0.4, 16)} @v{15 15 14 13 12 11} @r1` },
  { name: 'sq3lead', label: 'SQ-3 リード', for: ['s1', 's2', 's3'], note: 72, body: '@0 @v{15 14 13 13 12} @r2 @m20,15,9' },
  { name: 'sq3buzz', label: 'SQ-3 ブザーベース（のこぎり）', for: ['s1', 's2', 's3'], note: 40, body: '@3 @b8 @v{15}' },
  { name: 'sq3buzztri', label: 'SQ-3 ブザー（三角・1オクターブ上）', for: ['s1', 's2', 's3'], note: 40, body: '@3 @b10,1 @v{15}' },
  { name: 'sq3snare', label: 'SQ-3 ノイズのスネア', for: ['s1', 's2', 's3'], note: 60, body: '@1 @n6 @v{15 13 10 8 6 4 2 0}' },
  { name: 'fm6epiano', label: 'FM6 エレピ（内蔵 3）', for: ['f1', 'f2', 'f3', 'f4', 'f5', 'f6'], note: 67, body: '@3 @v{15}' },
  { name: 'fm6flute', label: 'FM6 フルート（内蔵 4）', for: ['f1', 'f2', 'f3', 'f4', 'f5', 'f6'], note: 72, body: '@4 @v{15}' },
  { name: 'fm6bell', label: 'FM6 ベル（内蔵 9）', for: ['f1', 'f2', 'f3', 'f4', 'f5', 'f6'], note: 76, body: '@9 @v{15}' },
  { name: 'fm6bass', label: 'FM6 シンセベース（内蔵 14）', for: ['f1', 'f2', 'f3', 'f4', 'f5', 'f6'], note: 40, body: '@14 @v{15}' },
  { name: 'fm6sine', label: 'FM6 自作：正弦波', for: ['f1', 'f2', 'f3', 'f4', 'f5', 'f6'], note: 72, body: '@k{33 33 63 0 240 240 15 15} @v{15}' },
  { name: 'smpkick', label: 'SMP-1 キック', for: ['smp'], note: 69, body: '@0 @v{15}' },
  { name: 'smpsnare', label: 'SMP-1 スネア', for: ['smp'], note: 69, body: '@1 @v{15}' },
  { name: 'smphat', label: 'SMP-1 ハイハット', for: ['smp'], note: 69, body: '@2 @v{15}' },
  // ---- メロディ・伴奏 ----
  { name: 'strings', label: 'ストリングス（ゆっくり立ち上がる）', for: ['p1', 'p2', 'e1', 'e2'], note: 67, body: '@2 @v{3 5 7 9 11 12 13 13 13} @r4 @m30,18,10' },
  { name: 'brass', label: 'ブラス（少しふくらむ）', for: ['p1', 'p2', 'e1', 'e2'], note: 64, body: '@2 @d{1 1 2} @v{10 13 15 15 14 13} @p{-1 0} @r1' },
  { name: 'chime', label: 'チャイム（キラキラ・オクターブを回す）', for: ['p1', 'p2', 'e1', 'e2'], note: 84, body: '@0 @v{15 12 10 8 7 6 5 4 3 2 1} @a{0 12} @r2' },
  { name: 'slidelead', label: 'しゃくり上げるリード', for: ['p1', 'p2', 'e1', 'e2'], note: 72, body: '@1 @v{15 14 13 12} @p{-2 -1 0} @r2 @m24,20,8' },
  { name: 'echo', label: 'エコー風（音量が跳ね返る）', for: ['p1', 'p2', 'e1', 'e2'], note: 76, body: '@1 @v{15 9 5 11 6 3 7 4 2 4 2 1 2 1 0}' },
  { name: 'sawlead', label: 'のこぎり波のリード', for: ['saw'], note: 60, body: '@v{15 14 13 12 12} @r2 @m20,15,9' },
  // ---- ゲームの効果音 ----
  { name: 'coin', label: '効果音：コイン', for: ['p1', 'p2', 'e1', 'e2'], note: 83, body: '@1 @v{15 14 13 12 12 11 10 9 8 7 6 5 4 3 2 1 0} @p{0 0 0 0 5}' },
  { name: 'jump', label: '効果音：ジャンプ', for: ['p1', 'p2', 'e1', 'e2'], note: 60, body: '@2 @v{15 14 13 11 9 7 5 3 1 0} @p{-7 -5 -3 -1 1 3 5 7 9}' },
  { name: 'powerup', label: '効果音：パワーアップ', for: ['p1', 'p2', 'e1', 'e2'], note: 60, body: '@1 @v{13 13 13 13 13 13 13 13 12 11 10 9 8 7 6 5 4 3 2 1 0} @a{0 4 7 12 16 19 24}' },
  { name: 'hurt', label: '効果音：ダメージ', for: ['p1', 'p2', 'e1', 'e2'], note: 55, body: '@3 @v{15 15 12 12 9 9 6 6 3 3 0} @p{0 -1 1 -2 2 -3 3 -4 4 -5}' },
  { name: 'explosion', label: '効果音：爆発（ノイズ）', for: ['noi'], note: 8, body: '@0 @v{15 15 14 13 12 11 10 9 8 7 6 5 4 3 2 1 0} @p{-6 -4 -2 0 2 4 6 8 10}' },
  // ---- ドラム ----
  { name: 'trikick', label: '三角波のキック', for: ['tri'], note: 48, body: '@v{15} @p{24 12 6 2 0 -4 -8 -12}' },
  { name: 'crash', label: 'クラッシュシンバル', for: ['noi'], note: 3, body: '@0 @v{15 14 13 12 11 10 9 8 7 7 6 6 5 5 4 4 3 3 2 2 1 1 0}' },
  { name: 'smptom', label: 'SMP-1 タム', for: ['smp'], note: 69, body: '@3 @v{15}' },
  { name: 'smpclap', label: 'SMP-1 クラップ', for: ['smp'], note: 69, body: '@4 @v{15}' },
  // ---- 拡張音源 ----
  { name: 'wm8organ', label: 'WM-8 オルガン', for: WM8_CHS, note: 67, body: `@w${wave4(t => (Math.sin(t) + Math.sin(2 * t) * 0.5 + Math.sin(4 * t) * 0.35) / 1.5, 32)} @v{14 14 13} @r1` },
  { name: 'sq3sync', label: 'SQ-3 シンク風ブザー（矩形波＋エンベロープ）', for: ['s1', 's2', 's3'], note: 48, body: '@0 @b12,1 @v{15}' },
  { name: 'fm6organ', label: 'FM6 オルガン（内蔵 8）', for: ['f1', 'f2', 'f3', 'f4', 'f5', 'f6'], note: 64, body: '@8 @v{15}' },
  { name: 'fm6trumpet', label: 'FM6 トランペット（内蔵 7）', for: ['f1', 'f2', 'f3', 'f4', 'f5', 'f6'], note: 67, body: '@7 @v{15}' },
  { name: 'fm6guitar', label: 'FM6 ギター（内蔵 2）', for: ['f1', 'f2', 'f3', 'f4', 'f5', 'f6'], note: 55, body: '@2 @v{15}' },
  { name: 'metal', label: '金属音', for: ['noi'], note: 3, body: '@1 @v{12 9 6 4 2 0}' },
];

export const PRESET_NAME = /^[a-z][a-z0-9_]{0,30}$/;

// ch で使える楽器。用意した楽器はそのチャンネル向けに作ったもの（for）だけ、
// 登録した楽器・曲のマクロは ch で読んでエラーにならないもの（@w は wd・w1〜w8 だけ、など）
export function instrumentsFor(ch, { user = [], song = [] } = {}) {
  const ok = p => !parseMML({ [ch]: `${p.body} c` }).errors.length;
  return {
    builtin: BUILTIN.filter(p => p.for.includes(ch)),
    user: user.filter(ok),
    song: song.filter(ok),
  };
}

const DEF = /^[ \t]*\$(\w+)[ \t]*=(.*)$/gm;
const norm = s => s.trim().replace(/\s+/g, ' ');

// 曲の中のマクロの定義 [{ name, body, ch }]（コメントの行は除く。同じ名前が複数あれば最後のもの＝パーサと同じ）
export function songMacros(set) {
  const map = new Map();
  for (const [ch, text] of Object.entries(set)) {
    for (const m of (text ?? '').replace(/;[^\n]*/g, '').matchAll(DEF)) {
      map.set(m[1], { name: m[1], body: norm(m[2]), ch });
    }
  }
  return [...map.values()];
}

// 楽器を ch の MML に入れる。pos は呼び出し `$名前` を入れる文字の位置（null ならチャンネルの最初の音楽の行の頭）。
// 同じ名前・同じ中身の定義が曲のどこかにあればそのまま使い、中身が違えば名前に数字を付けて足す。
// 戻り値：{ text（ch の新しい MML）, name（使った名前）, defined: 'added' | 'exists' | 'renamed', callAt（呼び出しを入れた位置） }
export function insertPreset(set, ch, preset, pos = null) {
  const macros = new Map(songMacros(set).map(m => [m.name, m.body]));
  const body = norm(preset.body);
  let name = preset.name, defined = 'added';
  if (macros.has(name)) {
    if (macros.get(name) === body) defined = 'exists';
    else {
      let k = 2;
      while (macros.has(`${preset.name}${k}`) && macros.get(`${preset.name}${k}`) !== body) k++;
      name = `${preset.name}${k}`;
      defined = macros.get(name) === body ? 'exists' : 'renamed';
    }
  }

  let text = set[ch] ?? '';
  const lines = text.split('\n');
  const isMusic = l => l.trim() && !/^\s*;/.test(l) && !/^\s*\$\w+\s*=/.test(l);
  // 定義を足す場所：先頭のコメント行・マクロ定義行のあと
  if (defined !== 'exists') {
    let at = 0;
    while (at < lines.length && lines[at].trim() && !isMusic(lines[at])) at++;
    const offset = lines.slice(0, at).reduce((s, l) => s + l.length + 1, 0);
    const defLine = `$${name} = ${body}\n`;
    text = text.slice(0, offset) + defLine + text.slice(offset);
    if (pos != null && pos >= offset) pos += defLine.length;
  }
  // 呼び出しを入れる場所
  if (pos == null) {
    const ls = text.split('\n');
    const idx = ls.findIndex(isMusic);
    pos = idx < 0 ? text.length : ls.slice(0, idx).reduce((s, l) => s + l.length + 1, 0);
  }
  pos = Math.max(0, Math.min(text.length, pos));
  const before = pos > 0 && !/\s/.test(text[pos - 1]) ? ' ' : '';
  const after = pos < text.length && !/\s/.test(text[pos]) ? ' ' : '';
  const call = `${before}$${name}${after}`;
  text = text.slice(0, pos) + call + text.slice(pos);
  return { text, name, defined, callAt: pos + before.length };
}

// 試聴用：楽器を ch で鳴らすときに反映する設定イベント（テンポは除く）。
// 前に試聴した楽器の推移などが残らないよう、先頭で解除する（解除の分は reset: true）
const RESETS = [['venv', []], ['denv', []], ['penv', []], ['arp', []], ['vib', [0, 0]], ['rel', 0]];
export function previewSetup(preset, ch) {
  const r = parseMML({ [ch]: `${preset.body} c` });
  const resets = RESETS.map(([type, value]) => ({ type, ch, value, reset: true }));
  return { setup: [...resets, ...settingsAt(r.events, 0, ch).filter(e => e.type !== 'tempo')], errors: r.errors };
}
