# chiptune-studio

ブラウザで動く 8bit 風チップ音源（CORE-4 4ch ＋ 拡張音源）の作曲ツール。音声ファイルを持たず、AudioWorklet でサンプル単位に合成する。依存ライブラリなし。

## 起動

```sh
python3 serve.py          # → http://localhost:8765/
python3 serve.py 9000     # ポートを変える場合
```

AudioWorklet は `file://` では動かないので、必ずサーバー経由で開く。サーバーは曲の保存 API を持つため、自分の PC（127.0.0.1）からだけ受ける。

## できること

- 🎹 ピアノロール：チャンネルごとの表示、👁 で他のチャンネルを重ねて表示（複数可）、スケールのガイド、クリックで試聴・MML へジャンプ・その小節から再生
- ピアノロールでそのまま打ち込み（触った小節・ループの MML の行を書き換える。元に戻すは小節をまたいでさかのぼる、キーボード操作。何小節もまとめて開くこともできる）
- MML を書き換えると 0.4 秒後に、今いる小節から鳴り直す（ライブ編集）
- 再生中の音符をハイライト（メインの p1 は黄色）
- チャンネルごとのミュート／ソロ、ループ、音量
- 曲の新規・保存（Ctrl+S）・複製保存・切り替え → `songs/曲名.json`
- 曲ごとに使う音源チップを選ぶ（CORE-4 は必ず。EX-6・WD-1・WM-8（波形メモリ、チャンネル数 1〜8）・SQ-3・FM-6（FM、簡易版）・SMP-1（内蔵サンプル）を選べる）
- 〰 波形：WD-1（64 段・0〜63）と WM-8（長さを選んで 0〜15）の波形をマウスで描いて MML に入れる
- 🎛 楽器：用意した楽器（リード・ベース・アルペジオ・キック…）を試聴して MML に入れる。書き換えて登録 → `presets.json`
- 楽器のマクロ：音量 `@v{}`・デューティ `@d{}`・音程の推移 `@p{}`・アルペジオ `@a{}`・余韻 `@r`・ビブラート `@m`
- 拍子：MML の頭に `M3/4`（ワルツ）・`M6/8` などと書くと、小節の長さが変わる（小節の表示・ピアノロール・打ち込み・参照 `{p1 13-20}`）。省くと 4/4

MML の書き方はページ下の「MML の書き方」にある。

## 構成

```
index.html      作曲ツールの画面
ui/
  roll.js       ピアノロール（表示・打ち込み）
  mmledit.js    打ち込み → MML の生成・範囲の特定・置き換え
test/           node --test（npm test）
serve.py        静的配信 + 曲の保存 API（GET/PUT /api/songs/<name>）
demo-song.js    デモ曲（新しい作業状態の初期値）
src/
  index.js      公開 API（Chiptune クラス）
  worklet.js    AudioWorkletProcessor（シーケンサ・楽器・ミキサ）
  channels.js   Pulse / Triangle / Noise / ExPulse / ExSaw
  chips.js      音源チップの一覧（曲ごとに使うチップ、チャンネル、表示名）
  mml.js        MML パーサ（マクロ・ループ展開、音符の元位置の記録）
  tables.js     定数とテーブル
songs/          保存した曲（JSON）
```

## 曲ファイル

```json
{ "name": "1面", "chips": ["core", "ex6", "wm8:4"], "channels": { "p1": "T176 ...", "p2": "...", "tri": "...", "noi": "...", "e1": "...", "e2": "...", "saw": "..." } }
```

## 他のプロジェクトで使う

`src/` を丸ごとコピーして、曲の JSON を読んで渡す。**動くお手本は `examples/game/`**（サーバーを起動して http://localhost:8765/examples/game/ 。道中の曲 → ボス曲への切り替え、21 小節目から、フェードアウト、拍に合わせた演出）。

```js
import { Chiptune } from './src/index.js';

const bgm = new Chiptune();
await bgm.init();                                   // 最初のユーザー操作の中で（自動再生制限）
const song = await (await fetch('./bgm/1面.json')).json();
bgm.play(song.channels, { chips: song.chips });     // * があれば2周目からそこへループ。使わない音源チップは鳴らさない
bgm.play(song.channels, { chips: song.chips, fromBar: 21 });      // 21 小節目から（小節の長さは曲の拍子 M3/4 などに合わせる）
const { barTicks } = bgm.play(song.channels);                      // 戻り値の barTicks：1 小節の tick（4/4 は 192、3/4 は 144）
bgm.setVolume(0.5);                                 // 音量 0〜1（少しずつ下げればフェードアウト）
bgm.onPosition = ({ tick, playing }) => {};         // 再生位置（1/60 秒ごと）。演出に使える
bgm.stop();
```

`file://` では鳴らない（AudioWorklet はサーバー経由でだけ動く）。1 ファイルにまとめて配布するには、`worklet.js` を埋め込む工夫がまだ要る。

## 音源の中身について

- この音源は、実在のチップ音源の動作に着想を得て、その動作を再現した互換音源です。チップの名前（CORE-4・EX-6・WD-1・WM-8・SQ-3・FM-6・SMP-1）は、このプロジェクトで付けた架空の名前です。
- コードはすべて自作で、既存のエミュレータのソースは使っていません。実機の ROM データ（内蔵音色データなど）は使っていません。
- **FM-6 の 15 音色は、実機の内蔵音色データではなく自分で設計したもの**。レジスタの意味から音の狙いを組み立て、鳴らして立ち上がり・伸び・倍音の重心を測って決めた（`src/channels.js` の `FM_PATCHES`）。実機と同じ音にはならない。
- SMP-1 の内蔵サンプルも、実機の音を取り込んだものではなく、コードで合成している（`makeSmpSamples`）。
