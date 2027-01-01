# GEMINI.md — JinPie JinSB Repo（外部ソース）自律構築・GitHub Pages 公開指示書

## 0. 実行モード（最重要）
- 本プロジェクトは **完全自律・ノンストップ（End-to-End Autonomous Execution）** で実行せよ。
- 途中確認・承認待ち・「進めてよいですか？」の質問は **一切禁止**。`docs/01_SPEC.md`〜`docs/08_PAGES_AND_DEPLOY.md` をすべて読み込み、`34306/jinsb` 本体の実仕様解析 → `my_source/` 構築 → `tweak.js` 実装 → `tools/make_source.py` による `docs/`（JinSB リポジトリ）生成 → GitHub リポジトリ作成＆Push → **GitHub Pages 有効化（JinSB ソース URL 公開）** まで 1 回のランで完遂せよ。
- プレースホルダー・TODO・省略コードは全面禁止。

## 1. 最終ゴール（成果物）
- JinSB アプリの「Sources」にそのまま追加して **JinPie（AutoHotPie 風ラジアルランチャー）** をインストール・Inject できる **公開 JinSB Repo URL（`https://<username>.github.io/<repo>/`）** を完成させること。
- リポジトリ構造は `34306/jinsb` 公式仕様（`my_source/source.json`, `my_source/tweaks/JinPie/package.json`, `my_source/tweaks/JinPie/tweak.js`, および `tools/make_source.py` で生成された公開用 `docs/`）に 100% 準拠すること。

## 2. 参照ドキュメント（作業開始前に全 8 本を必読）
1. `docs/01_SPEC.md` — JinPie（AutoHotPie 風ラジアルランチャー）機能仕様
2. `docs/02_JINSB_REPO_FORMAT.md` — `34306/jinsb` 外部ソース構造（`source.json` / `package.json` / `make_source.py`）
3. `docs/03_JINSB_JS_RUNTIME_AUDIT.md` — `34306/jinsb` 本体をクローンして実 JS ブリッジ API を確認する手順（推測実装の禁止）
4. `docs/04_RADIAL_PIE_UI_DESIGN.md` — AutoHotPie 風ラジアルパイ描画・デッドゾーン・サブパイ・パフォーマンス最適化
5. `docs/05_PREFS_AND_CUSTOMIZATION.md` — `package.json` の `prefs` 定義と実機内アプリ割当・永続化設計
6. `docs/06_TWEAK_JS_ARCHITECTURE.md` — `tweak.js` モジュール構造・SpringBoard 非干渉設計・エラー耐性
7. `docs/07_BUILD_AND_QA_PIPELINE.md` — `make_source.py` ビルド・構文検証・GitHub Actions による `docs/` 自動再生成
8. `docs/08_PAGES_AND_DEPLOY.md` — Windows SSL 干渉回避、`gh repo create`、GitHub Pages 自動有効化＆URL 疎通確認

## 3. 自律実行ステップ（この順序で完遂せよ）
1. **ドキュメント全読込**: `docs/01_SPEC.md`〜`docs/08_PAGES_AND_DEPLOY.md` をすべて読む。
2. **`34306/jinsb` 公式仕様の実地調査**:
   - Windows の Conda SSL 干渉（`SSL_CERT_FILE`, `REQUESTS_CA_BUNDLE`）をクリアした上で、`https://github.com/34306/jinsb.git` を `_ref/jinsb` へ浅くクローンする（`_ref/` は `.gitignore` に登録してコミットしない）。
   - `_ref/jinsb/source_template/`、`_ref/jinsb/source/`（組み込みソース実例）、`_ref/jinsb/tools/make_source.py`、および `_ref/jinsb/` 内の JS ブリッジ実装（`hook`, `pref`, `log`, `views`, ObjC クラス生成／呼び出し API 等）を直接読み込み、実在する API のみをリストアップする。
3. **JinSB Repo ソース作成**:
   - `my_source/source.json`
   - `my_source/tweaks/JinPie/package.json`（分割数・左右エッジ・アクセントカラー・各スライスのバンドル ID / サブパイ設定を `prefs` として定義）
   - `my_source/tweaks/JinPie/tweak.js`（実在する JinSB JS API だけを使い、AutoHotPie 風の画面端トリガー＋ラジアルパイ＋ゼロ遅延起動＋2 階層サブパイを省略ゼロで実装）
4. **JinSB Repo ビルド（`docs/` 生成）**:
   - `python3 _ref/jinsb/tools/make_source.py my_source -o docs` を実行し、出力された `docs/` 配下の JSON / パッケージ整合性を検証する。
5. **CI ワークフロー＆README 整備**:
   - `.github/workflows/build-repo.yml` を作成し、今後の `my_source/` 編集時に GitHub Actions で自動検証＆GitHub Pages デプロイが走るようにする。
   - `README.md` に JinSB へのソース追加 URL と使い方を記載する。
6. **GitHub 公開＆GitHub Pages 自動有効化**:
   - `git init -b main` → コミット → `gh repo create JinPie-Repo --public --source=. --remote=origin --push`
   - `gh api` で GitHub Pages（`main` ブランチ `/docs`、または Actions Pages）を自動有効化する。
7. **公開 URL の疎通確認**:
   - `https://<username>.github.io/JinPie-Repo/`（および生成された JSON エンドポイント）へ HTTP 200 でアクセスできることを確認し、そのまま JinSB に入力できるソース URL を最終報告する。
