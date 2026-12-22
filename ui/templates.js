// 新しい曲のひな形。「新規」で選ぶ。chips は使う音源チップ（曲ファイルの chips と同じ形）
import { BUILTIN } from './presets.js';

const body = name => BUILTIN.find(p => p.name === name).body;

const LEAD = '$lead = @d{2 2 1 0} @v{15 14 13 12 11 11 10} @r2 @m20,22,9';
const DRUMS = `; ドラム
$k = @v{15 13 10 7 4 2 0} n10
$s = @v{15 14 12 10 8 6 5 4 3 2 1 0} n5
$h = @v{8 4 2 0} n1
L16 q8 V12
[$k $h $h $h $s $h $h $h $k $h $k $h $s $h $h $h]2`;
const BASS = `; ベース（コードに合わせて音を変える）
L8 q5 O2
[c>c<]4 [a->a-<]4`;

export const TEMPLATES = [
  {
    id: 'empty', label: '空っぽ', desc: 'CORE-4 の 4 チャンネルにコメントだけ。一から書く',
    chips: ['core'],
    channels: {
      p1: '; メロディ\nT150 L8 q7 V12 O5\n',
      p2: '; ハーモニー・ディレイ\n',
      tri: '; ベース\n',
      noi: '; ドラム\n',
    },
  },
  {
    id: 'rhythm', label: 'ドラム＋ベース', desc: 'CORE-4 だけ。ドラムとベースが 2 小節鳴っていて、メロディを乗せていく',
    chips: ['core'],
    channels: {
      p1: `; メロディ（ここに書く）\n${LEAD}\nT150 $lead V12 L8 q7 O5\n`,
      p2: '; ハーモニー・ディレイ\n',
      tri: BASS,
      noi: DRUMS,
    },
  },
  {
    id: 'ex6', label: 'CORE-4 ＋ EX-6', desc: '7 チャンネル。メロディ・ベース・ドラム・アルペジオ・持続音の書き始め（今までのひな形）',
    chips: ['core', 'ex6'],
    channels: {
      p1: `; メロディ\n${LEAD}\nT160 $lead V12 L8 q7\nO5 c d e f g a b >c<`,
      p2: '; ディレイなど（p1 で定義した $lead も使える）\n',
      tri: '; ベース\nL8 q5 O2\n[c>c<]4',
      noi: `; ドラム
$k = @v{15 13 10 7 4 2 0} n10
$s = @v{15 14 12 10 8 6 5 4 3 2 1 0} n5
$h = @v{8 4 2 0} n1
L16 q8 V12
$k $h $h $h $s $h $h $h $k $h $k $h $s $h $h $h`,
      e1: '; アルペジオ\n@1 @v{15 10 7 5} V5 L32 q8 O4\n',
      e2: '; 持続音\n@5 @v{4 6 8 10 11 12} V4 @r3 L1 q7 O4\n',
      saw: '; のこぎり\n@v{15 14 12 10 9 8 7 6} @r1 V24 L8 q6 O3\n',
    },
  },
  {
    id: 'wd', label: 'WD-1 のメロディ', desc: 'CORE-4 ＋ WD-1。WD-1 のフルートでメロディ、CORE-4 でベースとドラム。「＋ 波形」で音色を描き替えられる',
    chips: ['core', 'wd1'],
    channels: {
      p1: '; ハーモニー\nT150\n',
      p2: '; ディレイなど\n',
      tri: BASS,
      noi: DRUMS,
      wd: `; メロディ（WD-1）\n$flute = ${body('wd1flute')}\n$flute V15 L8 q7 O5\ng4 e g >c4< b a | a-2 g4 r4`,
    },
  },
  {
    id: 'wm8', label: 'WaveMem の和音', desc: 'CORE-4 ＋ WaveMem（4ch）。w1〜w3 で和音、w4 は空き。CORE-4 でベースとドラム',
    chips: ['core', 'wm8:4'],
    channels: {
      p1: '; メロディ\nT140\n',
      p2: '; ハーモニー・ディレイ\n',
      tri: BASS,
      noi: DRUMS,
      w1: `; 和音（上）\n$soft = ${body('wm8soft')}\n$soft V13 L1 q8 O5\nc c`,
      w2: '; 和音（中）\n$soft V13 L1 q8 O4\ng a-',
      w3: '; 和音（下）\n$soft V13 L1 q8 O4\ne e-',
      w4: '; 空き\n',
    },
  },
  {
    id: 'sq3', label: 'SQ-3 のブザーベース', desc: 'CORE-4 ＋ SQ-3。s1 でブザーの太いベース、s2 でリード、CORE-4 でドラム',
    chips: ['core', 'sq3'],
    channels: {
      p1: '; ハーモニー\nT150\n',
      p2: '; ディレイなど\n',
      tri: '; ベース（SQ-3 のブザーと重ねてもよい）\n',
      noi: DRUMS,
      s1: `; ブザーベース（SQ-3）\n$buzz = ${body('sq3buzz')}\n$buzz L8 q7 O2\n[c c >c< c]2 [a- a- >a-< a-]2`,
      s2: `; リード（SQ-3）\n$lead5 = ${body('sq3lead')}\n$lead5 V13 L8 q7 O5\ng4 e g >c4< b a | a-2 g4 r4`,
      s3: '; 空き\n',
    },
  },
];

export const DEFAULT_TEMPLATE = 'ex6';
