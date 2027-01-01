# JinPie Repo (for JinSB)

iOS 27.0〜27.2.1 の非脱獄 SpringBoard 注入ツール **[JinSB (`34306/jinsb`)](https://github.com/34306/jinsb)** 向けの外部ソース（Repo）です。  
**JinPie v1.1.0**（AutoHotPie 風ラジアルパイランチャー）を 1 タップで追加・インストールできます。

## JinSB ソース URL

```text
https://s86419549-ui.github.io/JinPie-Repo/
```

### 追加手順
1. JinSB アプリを開く → **Sources** タブ
2. **Add Source** に上記 URL を貼り付けて追加
3. **JinPie**（`com.jinpie.radial` v1.1.0）をインストールして **Inject**（有効化）

## 主な機能（v1.1.0）
- **2 種類のトリガー方式（`triggerStyle`）**:
  - `FloatingButton`（デフォルト）: 画面端の少し内側に配置する半透明グラス調の丸型ボタン（判定 56×56pt / 見た目 44×44pt / 中央に `◈`）
  - `WideEdge`: 画面端のワイドタブ（判定 44×150pt / 見た目 10×84pt）
- **タップ展開＋フリック起動のハイブリッド操作**:
  - **軽くタップ（<0.35s・移動 <14pt）**: パイメニューを画面中央に固定展開（背景タップまたは中央タップで閉じる）
  - **押したままドラッグ（≥14pt）**: AutoHotPie 流の 1 モーション・フリック起動
  - **長押しホールド（0.65s）**: 全インストール済みアプリの **Quick App Picker** を表示
- **4 種類のネスト・サブパイ＆ホバー自動展開**:
  - `sub:tools`（計算機・メモ・時計・ファイル・天気・コンパス・ショートカット・ライト）
  - `sub:media`（写真・ミュージック・YouTube・カメラ・ボイスメモ・App Store）
  - `sub:social`（メッセージ・電話・LINE・X・Instagram・Discord）
  - `sub:system`（設定・スクショ・ライト・画面ロック・App Store・ショートカット）
  - ドラッグ中にサブパイスライスへ **0.35 秒ホバー**すると、指を離さずに第 2 階層へ自動展開します。中央ハブ（`← Back`）タップで親パイへ戻れます。
- **超軽量・低 RPC 最適化**:
  - 設定値・`UIColor` / `CGColor` を起動時＆`onPrefs` 時のみキャッシュ
  - 同一内容のパイ表示時は再構築をスキップ
  - `touchesMoved` 20ms スロットル＆事前生成ハイライト背景の `alpha` / `transform` 切替のみで滑らかに動作
  - `pieWin` / `pickerCard` は初回操作時まで遅延初期化し、`UIVisualEffectView.contentView()` を徹底

## 設定項目（JinSB Tweaks 設定画面）
| キー | 種類 | 説明 |
| --- | --- | --- |
| `enabled` | switch | JinPie の有効／無効 |
| `triggerStyle` | choice | トリガー方式（`FloatingButton` / `WideEdge`） |
| `sliceCount` | choice | 分割数（`4` / `6` / `8`） |
| `edgeSide` | choice | トリガー配置（`Right` / `Left`） |
| `handleYPercent` | slider | 縦位置（`20`〜`80`%） |
| `accentColor` | choice | アクセントカラー（`Cyan` / `Orange` / `Purple` / `Emerald`） |
| `slice1`〜`slice8` | text | 各スライスのバンドル ID、`sub:tools` / `sub:media` / `sub:social` / `sub:system`、`action:flashlight` / `action:screenshot` / `action:lock` |

## ローカル再ビルド手順
```powershell
git clone --depth 1 https://github.com/34306/jinsb.git _ref/jinsb
node --check my_source/tweaks/JinPie/tweak.js
python -m json.tool my_source/source.json
python -m json.tool my_source/tweaks/JinPie/package.json
python _ref/jinsb/tools/make_source.py my_source -o docs
```

## リポジトリ構成
- `my_source/`: JinSB ソース入力（`source.json`, `icon.png`, `tweaks/JinPie/`）
- `docs/`: `tools/make_source.py` が生成した公開用リポジトリ（`repo.json`, `packages/`, `icons/`, `index.html`）および仕様書
- `.github/workflows/build-repo.yml`: `my_source/` 更新時の自動構文チェック・SHA-256 検証ワークフロー
