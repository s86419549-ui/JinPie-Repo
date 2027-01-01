# 02. `34306/jinsb` 外部ソース（Repo）公式構造

## 1. ソースディレクトリ構成
JinSB 公式の `tools/make_source.py` が要求する入力ディレクトリ構成：
```text
my_source/
├── source.json
└── tweaks/
    └── JinPie/
        ├── package.json
        └── tweak.js
```

## 2. `my_source/source.json`
```json
{
  "name": "JinPie Source",
  "description": "AutoHotPie-style radial pie launcher for iOS 27 JinSB."
}
```
※ `_ref/jinsb/source_template/source.json` に追加フィールド（`icon`, `author`, `url` 等）がある場合は、公式テンプレートに厳密に合わせること。

## 3. `my_source/tweaks/JinPie/package.json`
- `id`: 一意かつ固定のバンドル風 ID（例: `com.jinpie.radial`）。一度公開したら変更しない。
- `name`: `JinPie`
- `version`: `1.0.0`
- `author`: リポジトリ所有者名
- `description`: AutoHotPie 風ラジアルパイランチャーの簡潔な説明
- `prefs`: JinSB アプリ内の Tweak 設定画面に表示される設定項目配列（`toggle`, `slider`, `select`, `text` 等 — 必ず `_ref/jinsb` 内でサポートされている `kind` 名を確認して記述すること）。
- SpringBoard 向け Tweak のため、個別アプリ用の `"app": "..."` フィールドは **付けない**（付けると Apps タブ専用になってしまう）。

## 4. 公開用 `docs/` 出力
```bash
python3 _ref/jinsb/tools/make_source.py my_source -o docs
```
このコマンドにより `docs/` 配下に JinSB クライアントが読み込むインデックス JSON・パッケージアーカイブが生成される。GitHub Pages を `main` ブランチの `/docs` に向けることで、`https://<username>.github.io/<repo>/` がそのまま JinSB Repo URL として機能する。
