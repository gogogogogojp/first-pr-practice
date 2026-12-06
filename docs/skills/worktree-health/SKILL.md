---
name: worktree-health
description: 作業を始める前に、作業コピー（リポジトリ・git worktree）の未保存の変更・未追跡ファイル・残った退避（stash）・作業コピーの一覧を点検して報告する。依頼の処理を始める時、「作業コピーの状態を見て」と言われた時に使う。読むだけ。
---

# 作業コピーの健康診断（worktree-health）

Git の標準エラーを状態の行に混ぜると警告が変更ファイルとして数えられる。診断スクリプトを変更するときは標準出力と標準エラーを分け、警告と Git 失敗の両方を試験する。

依頼144で作成。**読むだけ**（fetch もしない）。直すのは `git-stall-recovery` の役目。

## 1. 診断する

```powershell
powershell -NoProfile -File docs/skills/worktree-health/健康診断.ps1
powershell -NoProfile -File docs/skills/worktree-health/健康診断.ps1 -RepoPath C:\path\to\repo
```

出る項目：ブランチ／origin との差／変更ありファイル数／未追跡ファイル数（reports・inbox・logs・その他）／stash の数／作業コピーの一覧／判定。

## 2. 判定

| 状態 | 判定 | 次の動き |
|---|---|---|
| 変更0・未追跡0・stash 0 | 健康 | 作業を始める |
| 変更・未追跡が `reports/`・`logs/` だけ | 注意（記録の取り残し） | 作業の最後に記録として commit する |
| それ以外の変更・未追跡、または stash あり | 要確認 | 誰の作業か確かめる。stash は `git stash show` で中身を見て報告。**drop しない** |
| origin より後ろ | 注意 | `git pull --no-rebase` してから始める |
| ブランチが `main` 以外（例：`worker-退避/…`） | 要確認 | 自動ワーカーの作業コピーなら、退避の後に main へ戻れていない。処理結果が main に届かないため、実行中でないことを確かめてから報告する（依頼158で発生。原因は `Get-CurrentBranch` が `main` を `m` と読む不具合。依頼177で修正済み。再発したら別の原因を疑う） |

## 3. 報告

- 報告書か日報に、判定と数字を1行：`健康診断：注意（未追跡 reports 2件）`
