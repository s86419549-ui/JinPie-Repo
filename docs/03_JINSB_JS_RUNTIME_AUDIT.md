# 03. `34306/jinsb` JS ランタイム実地調査プロトコル（推測実装禁止）

## 1. なぜ実地調査が必須か
JinSB のスクリプトエンジンは独自実装の JS-ObjC ブリッジであり、バージョンによって利用可能なグローバル関数（例: `hook`, `pref`, `log`, `views`, `objc`, `Class`, `dispatchMain`, `UIColor`, `UIView` の生成方法など）の仕様が異なる。推測で書くと実機 Inject 時にランタイムエラーになるため、**実装前に必ず `_ref/jinsb` のソースコードを読むこと**。

## 2. 必須調査コマンド＆確認ファイル
1. `_ref/jinsb` をクローン：
   ```powershell
   git clone --depth 1 https://github.com/34306/jinsb.git _ref/jinsb
   ```
2. 以下を必ず精読し、利用可能な API 一覧を把握する：
   - `_ref/jinsb/tools/make_source.py`（`source.json` / `package.json` の必須・任意キーと検証ロジック）
   - `_ref/jinsb/source_template/`（公式テンプレート）
   - `_ref/jinsb/source/`（`ClearDock`, `LabelFade`, `NoPageDots` など既存動作サンプル）
   - `_ref/jinsb/jinsb/` 配下の JS ランタイム／ブリッジ実装ファイル（`JSContext` / `JavaScriptCore` にエクスポートされている全関数・メソッド呼び出し規約・イベント／ジェスチャ／コールバックの登録方法）

## 3. パフォーマンス厳守ルール（JinSB 公式ガイド準拠）
- JinSB の JS `hook(...)` は **1 回の呼び出しあたり約 1ms のコスト** がかかる。
- **禁止**: `layoutSubviews` や `scrollViewDidScroll:` のような毎秒数百〜数千回呼ばれるメソッドへの JS フック。
- **推奨**: 起動時・単発イベント（タッチ開始／移動／終了や、トリガーボタン／ジェスチャコールバック、または低頻度タイマー／ネイティブ UIKit ビュー操作）でのみ JS を実行し、描画アニメーション自体は `UIView.animateWithDuration...` や `CALayer` に任せて 60〜120fps を維持する。
