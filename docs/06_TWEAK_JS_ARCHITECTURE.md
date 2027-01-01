# 06. `tweak.js` 実装アーキテクチャ＆安全設計

## 1. 単一ファイル完結＆堅牢性
- JinSB の仕様上、Tweak 本体は `my_source/tweaks/JinPie/tweak.js` として読み込まれる。
- すべてのトップレベル処理を `try { ... } catch (e) { log("JinPie error: " + e); }` で保護し、SpringBoard を絶対にクラッシュ（リスプリング・セーフモード）させない。

## 2. 内部セクション構成（`tweak.js`）
1. **Config & Defaults**: `pref(...)` ラッパー、デフォルトスライス定義、サブパイ定義、アクセントカラー定義。
2. **App Resolver & Launcher**: `LSApplicationWorkspace` によるアプリ名・アイコン取得と `openApplicationWithBundleID:` 起動関数（エラーハンドリング付き）。
3. **Overlay Host & Edge Trigger**: SpringBoard の最前面ホーム／オーバーレイウィンドウへトリガーピルとパイコンテナを安全にアタッチ（重複アタッチ防止ガード付き）。
4. **Radial Pie Renderer**: 4/6/8 分割レイアウト計算、中央ハブ、アイコン・ラベル描画、選択ハイライト、アニメーション。
5. **Gesture / Touch Controller**: トリガー押下 → ドラッグ角度判定 → 離して起動／サブパイ展開／キャンセルの一連の状態機械。
6. **Bootstrap**: `log("JinPie loaded")` と安全なメインスレッド初期化。

## 3. 二重注入ガード
- ユーザーが JinSB で再 Inject した場合でもビューが二重生成されないよう、既存ビューのタグまたはグローバル参照を確認してクリーンアップしてから再構築する。
