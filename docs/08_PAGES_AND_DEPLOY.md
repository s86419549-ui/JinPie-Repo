# 08. GitHub 公開・GitHub Pages 有効化・JinSB 登録ランブック

## 1. Windows 環境での Git / GitHub CLI 準備
Windows 上の Conda SSL 干渉および日本語文字化けを防ぐため、すべてのシェルコマンド実行前に以下を設定する：
```powershell
$ErrorActionPreference = "Stop"
Remove-Item Env:SSL_CERT_FILE -ErrorAction SilentlyContinue
Remove-Item Env:REQUESTS_CA_BUNDLE -ErrorAction SilentlyContinue
$env:PYTHONUTF8 = "1"
```

## 2. リポジトリ作成＆Push
`.gitignore` に `_ref/` を入れた状態で：
```powershell
git init -b main
git add .
git commit -m "feat: initial JinPie AutoHotPie-style JinSB source repo"
gh repo create JinPie-Repo --public --source=. --remote=origin --push
```

## 3. GitHub Pages の自動有効化（JinSB Repo URL 公開）
`gh api` を使ってリポジトリの GitHub Pages を `main` ブランチの `/docs` フォルダへ自動設定する：
```powershell
$owner = (gh api user -q .login)
gh api --method POST "repos/$owner/JinPie-Repo/pages" `
  -f "source[branch]=main" `
  -f "source[path]=/docs"
```
※ すでに有効化されている場合は `PUT` で更新する。

## 4. 公開 URL 疎通確認＆JinSB への追加方法
1. 30〜60 秒待機後、公開 URL の HTTP 200 を確認する：
   ```powershell
   $url = "https://$owner.github.io/JinPie-Repo/"
   Invoke-WebRequest -Uri $url -UseBasicParsing | Select-Object StatusCode
   ```
2. 最終出力として、ユーザーがそのまま JinSB の「Sources → Add Source」に貼り付けられる URL（`https://<owner>.github.io/JinPie-Repo/`）と、テスト済みの `docs/` 内ファイル一覧を報告する。
