---
name: test-runner
description: コードやスクリプトを変えた後に、リポジトリのテスト（*.Tests.ps1、Pester）をまとめて回し、合格・不合格の数を報告書に付ける。「テストして」と言われた時、worker/ の .ps1 を直した後、commit の前に使う。
---

# テスト自動実行（test-runner）

依頼144で作成。テスト＝プログラムが正しく動くかを自動で確かめる小さな試験。

## 1. 回す

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File docs/skills/test-runner/テスト実行.ps1
# 1ファイルだけ：-Path worker/Consult.Tests.ps1
```

- Windows PowerShell 5.1 と、入っている Pester で回す（`docs/consultation/CONSULT-DESIGN.md` と同じ方式）。
- 結果は「ファイルごとの 合格／不合格」と「合計」。不合格が1つでもあれば終了コード1。

## 2. 報告書に付ける

```markdown
## テスト結果
- 合計：合格 N／不合格 M（テスト実行.ps1、YYYY-MM-DD HH:mm）
- 不合格：<ファイル名>：<テスト名>
```

## 3. 不合格の時

- `failure-triage` で区分を決める。本当のエラーなら `superpowers:systematic-debugging`。
- テストを消したり、合格するように期待値を書き換えたりしない。

## 4. 古い版を取り出して試験する時

依頼010（2026-12-03）で確認。古い版（例：`HEAD~1`）を一時フォルダに出して試験する時の順番。
1. `git archive` の出力を PowerShell のパイプ（`|`・`>`）に通さない。`-o <ファイル>` で直接書き出す（通すと中身が壊れる）。
2. 形式は `--format=zip`。tar は日本語名のファイルで失敗することがある。
3. 展開は `[System.IO.Compression.ZipFile]::ExtractToDirectory(<zip>, <先>, [System.Text.Encoding]::UTF8)`。5.1 では先に `Add-Type -AssemblyName System.IO.Compression.FileSystem`。
4. 展開先は一時フォルダにする。本物の作業コピーには展開しない。
5. 中身の比較は改行（CR）を除いて行う。`git archive` は `core.autocrlf=true` の設定で改行がCRLFになるため。

## 注意

- 新しい .ps1 は **UTF-8（BOM付き）** で保存する。BOMが無いと 5.1 で日本語が化けて文法エラーになる（依頼144で確認）。
  - 使い捨ての試験用 .ps1 も同じ。BOMが無いと日本語のファイル名を読み込めず、**エラーで止まらずに空の結果で進む**ことがある（依頼219：bashのヒアドキュメントで作った .ps1 で、引数が空のまま試験が通ってしまった）。bashで作る時は先頭に `printf '\xef\xbb\xbf'` を出す。
- Pester（`Invoke-Pester`）を**直接**呼ぶ時は、テストファイルを**絶対パス**（または `.\` 付き）で渡す。`Greeting.Tests.ps1` のような名前だけだとコマンド名と見なされ、「用語 'Greeting.Tests.ps1' は、コマンドレット…として認識されません」で読み込めない（依頼008で発生）。`テスト実行.ps1` は中で絶対パスに直すので、こちらを使えば起きない。
- PowerShellの道具が `uv_spawn`（EUNKNOWN）で起動に失敗したら、Bashから `powershell.exe -NoProfile -ExecutionPolicy Bypass -File <.ps1>` で実行する（依頼233・234で発生、依頼241で追記）。
- `worker/CodexWorkerGuard.Tests.ps1` は独自形式。`powershell -NoProfile -ExecutionPolicy Bypass -File worker/CodexWorkerGuard.Tests.ps1` で直接回し、最後の「結果: N 件中 M 件失敗」を数える。
- `warning: unable to access 'C:\Users\Admin/.config/git/ignore': Permission denied` は、Codexの作業場所の制限（サンドボックス）から出る警告と見られる。テストの合否には関係しない（依頼190で確認。ファイル自体は通常の権限で読める）。

## 5. PowerShell から Python へ日本語を渡す時

- 日本語を含むスクリプトや入力は、パイプやコマンド引数を避け、UTF-8のファイルに保存する。Pythonでは `open(..., encoding="utf-8")` などで明示して読む（依頼208・209）。ファイルへの書き込み時にもUTF-8を指定する。
  - BOMの有無で読み分ける（依頼216・220）。BOMなしで保存したら、Pythonは `encoding="utf-8"` で読む。BOM付きのファイル（PowerShell 5.1 の `Set-Content -Encoding UTF8` など）は、`encoding="utf-8-sig"` で読む。`utf-8` で読むとBOM（`﻿`）が先頭文字に残り、一致しない。
  - BOMなしで保存する例：`[System.IO.File]::WriteAllText($path, $text, (New-Object System.Text.UTF8Encoding $false))`
- Pythonを起動する前に `$env:PYTHONUTF8 = '1'` と `$env:PYTHONIOENCODING = 'utf-8'` を設定する（依頼208・209）。これは既に化けた入力を元には戻せないため、受け渡し元の文字コードも確認する。
- それでも文字化けする場合は、Pythonを使わずPowerShellで処理する方法を検討する（依頼209で有効）。
- bashのヒアドキュメント（`python - <<'EOF'`）で日本語を含むコードを渡すと化ける（依頼219）。コードはUTF-8のファイルにして `python -X utf8 <ファイル>` で動かす。Windowsのパスは `r'C:\Users\...'` のように r を付ける（付けないと `\U` が文字の指定と見なされ SyntaxError になる）。
