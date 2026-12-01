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

## 注意

- 新しい .ps1 は **UTF-8（BOM付き）** で保存する。BOMが無いと 5.1 で日本語が化けて文法エラーになる（依頼144で確認）。
