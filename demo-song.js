// デモ曲（オリジナル）。聴き比べ用に3つ
//   DEMO        … Cメジャー 24小節。イントロ4 → A 8 → ビルド4 → A' 8、ビルドからループ。控えめに始まって全開になる
//   DEMO_BRIGHT … 前の曲（Cメジャー 8小節ループ）
//   DEMO_MINOR  … 最初の曲（Aマイナー 8小節ループ）

// ---- 楽器 ----
const LEAD = `$lead = @d{2 2 1 0} @v{15 14 13 12 11 11 10} @r2 @m20,22,9`;
const DRUMS = `$k = @v{15 13 10 7 4 2 0} n10
$s = @v{15 14 12 10 8 6 5 4 3 2 1 0} n5
$h = @v{8 4 2 0} n1
$o = @v{8 7 6 5 4 3 2 1 0} n0
$c = @v{15 15 14 13 12 11 10 9 8 7 6 5 5 4 4 3 3 2 2 1 1 0} n3`;
const ROCK_BAR = `$k $h $h $h $s $h $h $h $k $h $k $h $s $h $o r`;
const ARP = `@1 @v{15 10 7 5} q8 L32 O4`;
const PAD = `@5 @v{4 6 8 10 11 12 12 12 11 11 10} V4 @r3 @m30,12,12 L1 q7 O4`;
const SAW = `@v{15 14 12 10 9 8 7 6} @r1 O3`;

// ---- メロディ ----
// C→G→Am→F→C→G→F→G。最後の音は p1 / p2 で長さが違う（ディレイは16分遅れるぶん短くする）
const A1_MELODY = `
O5 c e g >c4< g e g
O5 b4 >d< b g4 a b
O5 >c4 e d c4< a4
O5 a g f g a4 >c4<
O5 >e4. d c4< g4
O5 b >c d4 c< b g4
O5 a b >c d e4 f4<
O5 >g4 f e`;

// A' — 16分の駆け上がりと食い込みを足して前のめりに
const A2_MELODY = `
O5 c16d16 e g >c4< g e g
O5 b4 >d< b g4 a b
O5 >c4 e d c4< a b
O5 a g f g a4 >c d<
O5 >e4. d c d e4<
O5 >d4. c< b >c d4<
O5 a b >c d e4 f4<
O5 >g4 f e d16e16f16g16`;

// ビルド F→G→Am→G。伸ばしながら上がっていく
const BUILD_MELODY = `
O5 f2 a2
O5 g2 b2
O5 a2 >c2<
O5 b4 >d4 f4 g4<`;

const A_CHORDS_ARP = `[cege]8 [gb>d<b]8 [a>cec<]8 [fa>c<a]8 [cege]8 [gb>d<b]8 [fa>c<a]8 [gb>d<b]8`;
const A_CHORDS_BASS = `[c>c<]4 [g>g<]4 [a>a<]4 [f>f<]4 [c>c<]4 [g>g<]4 [f>f<]4 [g>g<]4`;

export const DEMO = {
  p1: `; メロディ — イントロは休み → Aで入る → ビルドで伸ばして上がる → A'で前のめりに
; * はループ位置（全チャンネル同じ小節に置く）。2周目からはビルドに戻る
${LEAD}
T176 $lead V12 L8 q7
r1 r1 r1 r1
${A1_MELODY} d2<
*
$lead V12 q8
${BUILD_MELODY}
q7
${A2_MELODY} d4<`,

  p2: `; ディレイ — ビルドから入る
[r1]12
*
$lead V5 L8 q7 r16
${BUILD_MELODY}
${A2_MELODY} d8.<`,

  tri: `; ベース — イントロ後半から4分で入る → Aで8分のオクターブ → ビルドの最後は16分で煽る
r1 r1 L4 q4 O2 a a a a f f g g
L8 q5
${A_CHORDS_BASS}
*
[f>f<]4 [g>g<]4 [a>a<]4 L16 [g>g<]8 L8
${A_CHORDS_BASS}`,

  noi: `; ドラム — V（音量）と刻みを段階的に上げる
; イントロ：ハイハット → キック追加 ／ A：8ビート ／ ビルド：4つ打ち → スネア連打 ／ A'：2ビート（スネアが裏）
${DRUMS}
L16 q8
V7 [ $h r ]16
V9 [ $k r $h r ]8
V12 $c $h $h $h $s $h $h $h $k $h $k $h $s $h $o r
[ ${ROCK_BAR} ]7
*
V13 [ $k $h $h $h ]8
[ $s r ]8
V6 $s $s $s $s V9 $s $s $s $s V12 $s $s $s $s V15 $s $s $s $s
$c $h $s $h [ $k $h $s $h ]3
[ [ $k $h $s $h ]4 ]6
$k $h $s $h $k $h $s $h $s $s $s $s $s $s $o r`,

  v1: `; アルペジオ — イントロの主役。小さく始めて少しずつ大きく。ビルドの最後で1オクターブ上がる
${ARP}
V2 [cege]8 V3 [gb>d<b]8 V4 [a>cec<]8 V5 [fa>c<a]8
V5 ${A_CHORDS_ARP}
*
V6 [fa>c<a]8 [gb>d<b]8 [a>cec<]8 > [gb>d<b]8 <
V6 ${A_CHORDS_ARP}`,

  v2: `; 持続音 — ビルドから入って、ずっと上がっていく
[r1]12
*
${PAD}
f g a b
g g e f  g g a b`,

  saw: `; のこぎり — Aは4分で控えめ → ビルドで8分、最後は16分 → A'でオクターブを跳ねて全開
${SAW}
r1 r1 r1 r1
V16 L4 q4 [c]4 [g]4 [a]4 [f]4 [c]4 [g]4 [f]4 [g]4
*
V22 L8 q6 [f]8 [g]8 [a]8 L16 [g]16 L8
V28 [c c >c< c]2 [g g >g< g]2 [a a >a< a]2 [f f >f< f]2 [c c >c< c]2 [g g >g< g]2 [f f >f< f]2 [g g >g< g]2`,
};

// ---- 前の曲（Cメジャー 8小節） ----
export const DEMO_BRIGHT = {
  p1: `; メロディ
${LEAD}
T170 $lead V12 L8 q7
${A1_MELODY} d2<`,
  p2: `; ディレイ
$lead V5 L8 q7 r16
${A1_MELODY} d4..<`,
  tri: `; ベース
L8 q5 O2
${A_CHORDS_BASS}`,
  noi: `; ドラム
${DRUMS}
L16 q8 V15
[ ${ROCK_BAR} ]8`,
  v1: `; アルペジオ
${ARP} V6
${A_CHORDS_ARP}`,
  v2: `; 持続音
${PAD}
g g e f  g g a b`,
  saw: `; のこぎりの低音
${SAW} V28 L8 q6
c4 c c r c c4 | g4 g g r g g4 | a4 a a r a a4 | f4 f f r f f4
c4 c c r c c4 | g4 g g r g g4 | f4 f f r f f4 | g4 g g r g g4`,
};

// ---- 最初の曲（Aマイナー 8小節） ----
const MINOR_MELODY = `
O5 e4 a4 b >c< b a
O5 >c4< a f a4 >c4<
O5 b4. >c d4< b4
O5 a4 g e g4 b4
O5 e a >c e d c< b a
O5 >c4 d c< a4 f4
O5 g a b >d g4 f d<
O5 b4 g+4`;

export const DEMO_MINOR = {
  p1: `; メロディ
${LEAD}
T170 $lead V12 L8 q7
${MINOR_MELODY} e2`,
  p2: `; ディレイ
$lead V5 L8 q7 r16
${MINOR_MELODY} e4..`,
  tri: `; ベース
L8 q5 O2
[ [a>a<]4 [f>f<]4 [g>g<]4 [e>e<]4 ]2`,
  noi: `; ドラム
${DRUMS}
L16 q8 V15
[ ${ROCK_BAR} ]8`,
  v1: `; アルペジオ
${ARP} V6
[a>cec<]8 [fa>c<a]8 [gb>d<b]8 [egbg]8
[a>cec<]8 [fa>c<a]8 [gb>d<b]8 [eg+bg+]8`,
  v2: `; 持続音
@5 @v{4 6 8 10 11 12 12 12 11 11 10} V4 @r3 @m30,12,12 L1 q7 O4
e f g e  e f g g+`,
  saw: `; のこぎりの低音
${SAW} V28 L8 q6
[ a4 a a r a a4 | f4 f f r f f4 | g4 g g r g g4 | e4 e e r e e4 ]2`,
};
