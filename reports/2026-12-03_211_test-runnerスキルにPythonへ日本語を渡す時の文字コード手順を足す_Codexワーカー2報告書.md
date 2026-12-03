# 依頼211 報告書：test-runnerの文字コード手順追加

判定：完了。正本に6行を追記し、削除0行を確認した。

## 追記した節の全文

## 5. PowerShell から Python へ日本語を渡す時

- 日本語を含むスクリプトや入力は、パイプやコマンド引数を避け、UTF-8のファイルに保存する。Pythonでは `open(..., encoding="utf-8")` などで明示して読む（依頼208・209）。ファイルへの書き込み時にもUTF-8を指定する。
  - BOMの有無で読み分ける（依頼216・220）。BOMなしで保存したら、Pythonは `encoding="utf-8"` で読む。BOM付きのファイル（PowerShell 5.1 の `Set-Content -Encoding UTF8` など）は、`encoding="utf-8-sig"` で読む。`utf-8` で読むとBOM（`﻿`）が先頭文字に残り、一致しない。
  - BOMなしで保存する例：`[System.IO.File]::WriteAllText($path, $text, (New-Object System.Text.UTF8Encoding $false))`
- Pythonを起動する前に `$env:PYTHONUTF8 = '1'` と `$env:PYTHONIOENCODING = 'utf-8'` を設定する（依頼208・209）。これは既に化けた入力を元には戻せないため、受け渡し元の文字コードも確認する。
- それでも文字化けする場合は、Pythonを使わずPowerShellで処理する方法を検討する（依頼209で有効）。
- bashのヒアドキュメント（`python - <<'EOF'`）で日本語を含むコードを渡すと化ける（依頼219）。コードはUTF-8のファイルにして `python -X utf8 <ファイル>` で動かす。Windowsのパスは `r'C:\Users\...'` のように r を付ける（付けないと `\U` が文字の指定と見なされ SyntaxError になる）。

## 確認結果

- リポジトリ内の一時フォルダで日本語「日本語」を使用。`PYTHONUTF8=1`、`PYTHONIOENCODING=utf-8` を設定し、PowerShellの `$OutputEncoding` をASCIIにしてパイプした場合は `match=False`。UTF-8ファイルを `encoding="utf-8"` で読み込んだ場合は `match=True`。意図的にASCIIにした再現例であり、依頼208・209の環境を完全に再現したものではない。
- `git diff --numstat` は正本について追加6行・削除0行。`git diff --check` は指摘なし。写しは編集していない。
- 健康診断：要確認。未追跡ファイル多数、stash 1件。既存データを保持した。
- 未確認：モコ知識ベースは利用可能な連携が見つからず参照できなかった。Notionへの直接記録も利用できなかった。
- Pythonの日本語パスのコマンド引数は今回試していない。依頼209ではPowerShellへの変更で解消したことを過去の報告書で確認した。
- （依頼220で追記。アントが引き取り）BOM付きUTF-8の比較：Windows PowerShell 5.1 の `Set-Content -Encoding UTF8` で「日本語」を保存（先頭 `EF BB BF` を確認）。`encoding="utf-8"` は `match=False`、`encoding="utf-8-sig"` は `match=True`。BOMなし（`UTF8Encoding $false`）で保存した物は、どちらでも `match=True`。上の「追記した節の全文」は、修正後の正本の第5節と一致させた（BOMの2行は依頼220、最後の箇条は依頼219の追記）。

## 日報（Notionへ直接記録できないため本文を記載）

- 実施：test-runner正本へ文字コード手順を追記し、パイプとUTF-8ファイルでの受け渡しを比較した。
- 決定：日本語の受け渡しにはUTF-8ファイルと明示的な文字コード指定を使う。
- 次：アント（実行）が必要に応じてスキルの写しを同期する。

確認基準チェック：全項目OK
