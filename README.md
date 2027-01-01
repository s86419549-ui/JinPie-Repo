# JinPie Repo (for JinSB)

iOS 27.0〜27.2.1 の非脱獄 SpringBoard 注入ツール **[JinSB (`34306/jinsb`)](https://github.com/34306/jinsb)** 向けの外部ソース（Repo）です。  
**JinPie**（AutoHotPie 風エッジトリガー・ラジアルパイランチャー）を 1 タップで追加・インストールできます。

## JinSB ソース URL

```text
https://s86419549-ui.github.io/JinPie-Repo/
```

### 追加手順
1. JinSB アプリを開く → **Sources** タブ
2. **Add Source** に上記 URL を貼り付けて追加
3. **JinPie**（`com.jinpie.radial`）をインストールして **Inject**（有効化）

## 主な機能
- **画面端トリガーピル**: 右端／左端に半透明の細いピルを常駐。ピル以外のタッチは SpringBoard・前面アプリへそのままパススルーします。
- **1 モーション・フリック起動**: ピルを押したまま内側へドラッグ → 4 / 6 / 8 分割ラジアルパイが展開 → 角度でスライス選択 → 指を離すと即座にアプリ起動（中央デッドゾーンでキャンセル）。
- **2 階層サブパイ**: `sub:tools`（計算機・メモ・時計・ファイル・コンパス・天気・ライト・スクショ）および `sub:media`（写真・ミュージック・Podcast・TV・カメラ・ボイスメモ）を標準搭載。中央タップで親パイへ戻ります。
- **Quick App Picker**: エッジピルを長押し（0.55 秒）すると、端末内の全インストール済みアプリ一覧オーバーレイを開き、直接起動またはライブ割当できます。
- **実アイコン・ハプティクス**: `UIImage._applicationIconImageForBundleIdentifier_format_` でアプリアイコンを取得し、スライス切替時と確定時にハプティクスを返します。

## 設定項目（JinSB Tweaks 設定画面）
| キー | 種類 | 説明 |
| --- | --- | --- |
| `enabled` | switch | JinPie の有効／無効 |
| `sliceCount` | choice | 分割数（`4` / `6` / `8`） |
| `edgeSide` | choice | トリガー配置（`Right` / `Left`） |
| `handleYPercent` | slider | 縦位置（`20`〜`80`%） |
| `accentColor` | choice | アクセントカラー（`Cyan` / `Orange` / `Purple` / `Emerald`） |
| `slice1`〜`slice8` | text | 各スライスのバンドル ID、`sub:tools`、`sub:media`、`action:flashlight`、`action:screenshot`、`action:lock` |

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
