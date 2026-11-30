---
name: offline-guard
description: 作業を始める前にネット接続を確かめ、未接続ならAIを呼ばずに待機する手順。ワーカーの起動時、git pull・AI呼び出しの前、「オフライン」「Could not resolve host」が出た時に使う。失敗した依頼を繰り返し送らない。
---

# オフライン検知（offline-guard）

依頼144で作成。教訓：依頼105（オフラインのまま失敗を繰り返し送った）。

## 1. 接続を確かめる（データは送らない）

```powershell
powershell -NoProfile -File docs/skills/offline-guard/接続確認.ps1
# 出力：ONLINE または OFFLINE（終了コード 0／1）
```

- 中身は github.com の443番ポートへ5秒以内につながるかだけを見る（`worker/Invoke-ClaudeWorker.ps1` の Test-Online と同じ方式）。

## 2. 判定ごとの動き

| 結果 | 動き |
|---|---|
| ONLINE | そのまま作業を始める |
| OFFLINE | **AIを呼ばない・pushしない**。ログに「オフラインのためスキップ」と1行書いて終わる |
| OFFLINEが3回続いた | `worker/オフライン警告.ps1` が `reports/オフライン警告.md` に1行書く（既存の仕組み） |

## 3. 繰り返し送らない決まり

- 同じ依頼の再送は、**接続が戻ったのを確かめてから1回だけ**。
- 通信不良の失敗は「ミスの回数」に数えない（`failure-triage` を参照）。
- 待つ間に `Start-Sleep` で回し続けない。次の定期起動（30分ごと）に任せる。
