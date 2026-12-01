---
name: n8n-error-watch
description: 手元のn8n（Docker、http://localhost:5678）の実行の失敗を拾い、原因の候補を出す。「n8nが止まった」「ワークフローが失敗」「n8nを見て」と言われた時に使う。読むだけ。
---

# n8nエラー監視（n8n-error-watch）

依頼144で作成。n8n＝作業の自動化ツール。このリポジトリでは `n8n-local/docker-compose.yml` で手元に置く。

## 1. 生きているか（読むだけ）

```powershell
docker ps -a --filter "name=n8n" --format "{{.Names}} {{.Status}}"
Invoke-WebRequest http://localhost:5678/healthz -UseBasicParsing -TimeoutSec 5 | Select-Object StatusCode
```

- コンテナが無い・200が返らない → 「起動していない」。起動・常駐は**要承認**（UNIT2-PLAN 段階4）。

## 2. 失敗を拾う

```powershell
docker logs --since 24h <コンテナ名> 2>&1 | Select-String -Pattern 'error','failed' | Select-Object -Last 30
```

- 実行の一覧を API で読むには APIキーが要る。**キーの値は読まない・書かない**。親方が画面の「Executions」で失敗を見て、エラー文を貼る方式を基本にする。

## 3. 原因の候補（エラー文から）

| 目印 | 候補 | 次の動き |
|---|---|---|
| `ECONNREFUSED`・`ETIMEDOUT`・`getaddrinfo` | 通信不良・相手が落ちている | `failure-triage`（数えない） |
| `401`・`403`・`credentials` | 認証切れ | 要承認（親方が再サインイン） |
| `429` | 回数制限 | 間隔を空ける案を出す |
| `Cannot read properties of undefined` | 前の手順のデータが空 | 前のノードの出力を確かめる |
| `Workflow could not be activated` | 設定の不足 | 該当ノードの必須欄を確かめる |

## 報告

- 1行：`n8n：起動中／24時間の失敗3件（認証切れ1・通信2）`
