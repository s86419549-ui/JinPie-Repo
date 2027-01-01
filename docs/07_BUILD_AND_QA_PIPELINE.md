# 07. `make_source.py` ビルド・検証・GitHub Actions 自動化

## 1. ローカル検証コマンド（Push 前必須）
1. **JS 構文チェック**:
   - `node --check my_source/tweaks/JinPie/tweak.js`（Node.js があれば必須実行）
2. **JSON 構文チェック**:
   - `python3 -m json.tool my_source/source.json`
   - `python3 -m json.tool my_source/tweaks/JinPie/package.json`
3. **JinSB 公式ジェネレーター実行**:
   ```powershell
   python3 _ref/jinsb/tools/make_source.py my_source -o docs
   ```
   - `docs/` がエラーゼロで生成され、インデックス JSON やパッケージファイルが空でないことを確認する。
4. **API 整合チェック**:
   - `tweak.js` で呼んでいるグローバル関数（`hook`, `pref`, `log` 等）がすべて `_ref/jinsb` の実コードに存在することを `grep` / 目視で確認する。

## 2. `.github/workflows/build-repo.yml`
`my_source/**` を編集して `main` に push したときに自動で：
1. `34306/jinsb` から `tools/make_source.py` を取得
2. `my_source/source.json`・`package.json`・`tweak.js` の構文チェックを実行
3. `python3 tools/make_source.py my_source -o docs` でビルド確認（および GitHub Pages へデプロイ、または生成差分チェック）
を行う CI ワークフローを配置する。
