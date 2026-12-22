// 音色エディタの計算の部分（DOM を使わない）。
// 楽器の中身（`@1 @v{15 12 9} @m20,15,9` のような設定だけの MML）⇔ 設定の値 { duty, venv, penv, arp, vib, rel, … }
import { parseMML, settingsAt } from '../src/mml.js';
import { chipOf } from '../src/chips.js';
import { FM_PATCH_NAMES, SMP_SAMPLES } from '../src/channels.js';

// 楽器の中身を読んで、設定の種類ごとの値にする。音符・マクロ（$名前）は読めない（errors に入る）
export function parseTone(body, ch) {
  const r = parseMML({ [ch]: `${body ?? ''} c` });
  const tone = {};
  for (const e of settingsAt(r.events, 0, ch)) {
    if (e.type === 'tempo') continue;
    tone[e.type] = e.value;
    if (e.type === 'duty') delete tone.denv;       // 音源と同じく、@0〜 はデューティの推移を解除する
  }
  const notes = (r.notes[ch] || []).length;
  const errors = [...r.errors];
  if (notes > 1) errors.push('音符が入っています（音色エディタでは音色の設定だけを扱います）');
  return { tone, errors };
}

const list = a => a.join(' ');

// 設定の値を MML にする。並び順は、実機の反映の順（@0 の音色 → 推移）に合わせる（@d{} の前に @0 を置く、など）
export function toneToMML(t) {
  const out = [];
  if (t.duty != null) out.push(`@${t.duty}`);
  if (t.wave?.length) out.push(`@w{${list(t.wave)}}`);
  if (t.modtable?.length) out.push(`@f{${list(t.modtable)}}`);
  if (t.wdmod) out.push(`@f${t.wdmod[0]},${t.wdmod[1] ?? 0}`);
  if (t.fmpatch?.length === 8) out.push(`@k{${list(t.fmpatch)}}`);
  if (t.buzz) out.push(`@b${t.buzz[0]},${t.buzz[1] ?? 0}`);
  if (t.sqnoise != null) out.push(`@n${t.sqnoise}`);
  if (t.venv?.length) out.push(`@v{${list(t.venv)}}`);
  if (t.denv?.length) out.push(`@d{${list(t.denv)}}`);
  if (t.penv?.length) out.push(`@p{${list(t.penv)}}`);
  if (t.arp?.length) out.push(`@a{${list(t.arp)}}`);
  if (t.rel != null) out.push(`@r${t.rel}`);
  if (t.vib && t.vib[1]) out.push(`@m${t.vib[0] ?? 0},${t.vib[1]},${t.vib[2] ?? 8}`);
  if (t.env != null) out.push(`@e${t.env}`);
  if (t.vol != null) out.push(`V${t.vol}`);
  return out.join(' ');
}

// チャンネルごとの「@0〜」の意味（選ぶ欄の中身）。意味が無いチャンネルは null
export function dutyOptions(ch) {
  const chip = chipOf(ch);
  if (ch === 'p1' || ch === 'p2') return ['12.5%（細い）', '25%', '50%（四角）', '75%'].map((l, v) => [v, l]);
  if (ch === 'noi') return [[0, 'ふつうのノイズ'], [1, '金属音（短い周期）']];
  if (ch === 'e1' || ch === 'e2') return Array.from({ length: 8 }, (_, v) => [v, `${Math.round((v + 1) / 16 * 1000) / 10}%`]);
  if (ch === 'wd') return ['音量 1（最大）', '音量 2/3', '音量 1/2', '音量 2/5'].map((l, v) => [v, l]);
  if (chip === 'sq3') return ['矩形波', 'ノイズ', '矩形波＋ノイズ', 'どちらも切る（ブザー用）'].map((l, v) => [v, l]);
  if (chip === 'fm6') return FM_PATCH_NAMES.map((l, v) => [v, v === 0 ? '0 自作（@k）' : `${v} ${l}`]);
  if (ch === 'smp') return SMP_SAMPLES.map((s, v) => [v, s.label]);
  return null;          // tri・saw・w1〜w8 は @0〜 が無い
}

// 値の並びの範囲と、よく使う形
export const ENVELOPES = {
  venv: {
    label: '音量の変化', min: 0, max: 15, unit: '',
    help: '1/60 秒ごとの音量（最後の値を保つ）。V を最大とした割合で効く',
    shapes: {
      はじく: [15, 11, 8, 6, 4, 3, 2, 1, 0],
      のばす: [15, 14, 13, 13, 12],
      ふくらむ: [4, 6, 8, 10, 12, 13, 14, 15],
      長く響く: [15, 15, 14, 13, 13, 12, 12, 11, 11, 10, 10, 10, 9, 9, 9, 8, 8, 8, 7, 7, 7, 7, 6, 6, 6, 6, 5, 5, 5, 5, 5, 4, 4, 4, 4, 4, 3, 3, 3, 3, 3, 3, 2, 2, 2, 2, 2, 2, 1],
      打楽器: [15, 12, 8, 5, 3, 1, 0],
    },
  },
  denv: {
    label: 'デューティの推移', min: 0, max: 7, unit: '', channels: ['p1', 'p2', 'e1', 'e2'],
    help: '1/60 秒ごとに矩形の幅（@0〜）を変える。これがあると「音色（@0〜）」より優先される',
    shapes: {
      細くなる: [2, 2, 1, 1, 0],
      太くなる: [0, 1, 2],
      揺れる: [2, 1, 2, 1, 2, 1],
    },
  },
  penv: {
    label: '音程の変化', min: -24, max: 24, unit: '半音',
    help: '1/60 秒ごとに半音でずらす（最後の値を保つ）',
    shapes: {
      タム: [12, 9, 6, 4, 2, 1, 0],
      しゃくり: [-3, -2, -1, 0],
      レーザー: [24, 18, 13, 9, 6, 3, 1, 0, -2, -4],
      落ちる: [0, 0, 0, 0, -1, -2, -4, -7, -12],
    },
  },
  arp: {
    label: 'アルペジオ', min: -12, max: 24, unit: '半音',
    help: '1/60 秒ごとに半音で回す（くり返す）。1 音で和音に聞かせる',
    shapes: {
      メジャー: [0, 4, 7],
      マイナー: [0, 3, 7],
      セブンス: [0, 4, 7, 10],
      オクターブ: [0, 12],
    },
  },
};

// 並びの i0〜i1 に、v0 から v1 まで線を引いた並びを返す（間を埋める、範囲に収める）
export function fillLine(values, i0, v0, i1, v1, min, max) {
  const out = values.slice(), last = values.length - 1;
  const clampV = v => Math.max(min, Math.min(max, Math.round(v)));
  const a = Math.max(0, Math.min(last, Math.round(i0)));
  const b = Math.max(0, Math.min(last, Math.round(i1)));
  if (a === b) { out[a] = clampV(v1); return out; }
  const step = a < b ? 1 : -1;
  for (let i = a; i !== b + step; i += step) out[i] = clampV(v0 + (v1 - v0) * (i - a) / (b - a));
  return out;
}

// 並びの長さを変える（伸ばすときは最後の値をくり返す、縮めるときは切る）
export function resize(values, len) {
  const n = Math.max(1, Math.min(128, Math.round(len)));
  if (!values.length) return new Array(n).fill(0);
  return Array.from({ length: n }, (_, i) => values[Math.min(i, values.length - 1)]);
}
