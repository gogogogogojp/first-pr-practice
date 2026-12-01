---
name: pr-keeper
description: GitHubのPR（プルリクエスト）の状態を確かめ、閉じ忘れ・取り込み忘れ・古いブランチを見つける。「PRの状態」「閉じ忘れ」「PRを作って」と言われた時、週の振り返りの時に使う。作成・閉じる操作は要承認。
---

# PR管理（pr-keeper）

依頼144で作成。PR＝別ブランチの変更を main へ取り込む申し込み。

## 1. 状態を見る（読むだけ）

```powershell
gh pr list --state open --json number,title,headRefName,createdAt,isDraft
gh pr list --state merged --limit 10 --json number,title,headRefName,mergedAt
git branch -r --no-merged origin/main   # main に入っていないブランチ
git worktree list                        # PRのための作業コピー
```

## 2. 閉じ忘れの目安

| 状態 | 判定 | 次の動き |
|---|---|---|
| 開いたまま7日以上、更新なし | 閉じ忘れ候補 | 報告書に番号と題を書き、閉じるか親方に聞く |
| 取り込み済みなのにブランチ・作業コピーが残る | 片付け候補 | 一覧にするだけ。消さない |
| main に入っていないブランチで PR が無い | PR作り忘れ候補 | 報告書に書く |

## 3. 作る・閉じる・取り込む（要承認）

- `gh pr create`・`gh pr close`・`gh pr merge`・`git push` は外部への送信。**親方の承認があった時だけ**行う。
- 作る時の本文：何を変えたか（3行）・確かめたこと・依頼番号。末尾に作成AIの名前。

## 報告

- 1行：`PR：開いている2件（#5 古い）／片付け候補1件`
