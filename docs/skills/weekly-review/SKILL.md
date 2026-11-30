---
name: weekly-review
description: 1週間分の日報（logs/daily）と報告書（reports）を読み、同じミス・同じ詰まりの繰り返しを拾って、ルール追加案の材料にまとめる。日曜の振り返り、「今週のふり返り」「同じミスを探して」と言われた時に使う。
---

# 週間ふり返り（weekly-review）

依頼144で作成。ルールの追加はモコの週1回の振り返りで、親方の承認を受けたものだけ（`確認基準.md`）。ここは**材料づくり**まで。

## 1. 集める（直近7日）

```powershell
$since = (Get-Date).AddDays(-7)
$files = Get-ChildItem logs/daily, reports -File -Filter *.md | Where-Object LastWriteTime -ge $since
$files | Select-Object Name
$files | Select-String -Pattern '要承認','未確認','失敗','つまずいた','詰ま','オフライン','許可待ち' |
  Group-Object Pattern | Sort-Object Count -Descending | Select-Object Count, Name
```

## 2. 仕分ける

- 失敗は `failure-triage` の4区分で数える（**通信不良は数えない**）。
- 同じ区分・同じ原因が**2回以上**あれば「繰り返し」とする。

## 3. まとめの型

```markdown
## 週間ふり返り YYYY-MM-DD〜MM-DD
| 繰り返し | 回数 | 出た依頼 | ルール追加案（1行） |
|---|---|---|---|
- 要承認で止まったまま：<依頼番号>
- 良かったこと：<1〜2行>
```

## 置き場

- 日報の末尾に追記。ルール追加案はモコへ渡す（`確認基準.md` は書き換えない）。
