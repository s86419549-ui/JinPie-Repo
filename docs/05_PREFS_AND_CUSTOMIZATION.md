# 05. `package.json` 設定項目（`prefs`）とカスタマイズ仕様

## 1. JinSB 設定画面（`package.json` の `prefs`）
`_ref/jinsb` でサポートされている `kind`（`toggle`, `slider`, `select`, `text` 等）に厳密に合わせて以下を定義する：
- `enabled`: JinPie 有効化トグル（default: `true`）
- `sliceCount`: 分割数（`4`, `6`, `8`、default: `8`）
- `edgeSide`: トリガー位置（右端 / 左端、default: 右端）
- `handleYPercent`: トリガー縦位置（`20`〜`80`%、default: `52`）
- `accentColor`: アクセントカラー（シアン / オレンジ / パープル / エメラルド）
- `slice1`〜`slice8`: 各スライスのバンドル ID または `sub:tools` / `sub:media` プリセット指定（デフォルトに Safari, Messages, Camera, `sub:tools`, Settings, `sub:media`, Phone, Maps を設定）

## 2. 隠しシステムアプリ＆全アプリ自動取得
- `LSApplicationWorkspace` の `defaultWorkspace` → `allInstalledApplications` からアプリ名・アイコンを解決。
- バンドル ID から名前やアイコンが取れない場合でもクラッシュせず、バンドル ID 末尾文字列＋イニシャル丸アイコンで必ず描画する。

## 3. 設定変更の即時反映
- `pref("...")` はパイ展開時に読み直す設計にすることで、JinSB 側で設定を変更したあとにスムーズに反映されるようにする。
