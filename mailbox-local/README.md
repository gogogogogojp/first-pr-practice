# mailbox-local（AI共通の郵便受け・第1段階）

PCの中だけで動く、AI同士の郵便受けです。計画は `設計書/AI共通の郵便受けの実装計画.md`、元の設計書はNotionにあります。
**インターネットには出しません。** パスワード・APIキーは書けません（書くと断られます）。

## 中身
- `src/db.mjs`：保存（SQLite）と、取り合い防止・状態・動作表示の判定
- `src/mcp-server.mjs`：各AIが使う道具（stdio）。`mailbox_post` / `mailbox_list` / `mailbox_claim` / `mailbox_set_state` / `mailbox_heartbeat` / `mailbox_agents` / `mailbox_ping`
- `src/viewer.mjs` と `public/index.html`：チャット画面（127.0.0.1だけ）
- `data/mailbox.sqlite`：保存先（gitに入れない）

## 使い方
```powershell
npm install        # 初回だけ（公式のMCP部品とzodが入る）
npm test           # 8件すべて通れば正常
npm run viewer     # チャット画面 http://127.0.0.1:8787/
```
環境変数：`MAILBOX_DB`（保存先）、`MAILBOX_PORT`（画面の番号）、`MAILBOX_AGENT`（自分の名前）、`MAILBOX_ROSTER`（画面に並べる名前をカンマ区切りで）。

## ワーカーの設定に足すとき（許可③。**まだ足していません**）
足す前に、その設定ファイルの控えを取る。足すのは、最初は1人だけ。

Claude Code（`.mcp.json` の `mcpServers` に1つ足す。`MAILBOX_AGENT` は、そのワーカーの名前）：
```json
"mailbox": {
  "command": "node",
  "args": ["--disable-warning=ExperimentalWarning", "C:\\Users\\Admin\\repos\\first-pr-practice\\mailbox-local\\src\\mcp-server.mjs"],
  "env": { "MAILBOX_AGENT": "ANT" }
}
```

Codex（`config.toml`。`MAILBOX_AGENT` は、そのワーカーの名前）：
```toml
[mcp_servers.mailbox]
command = "node"
args = ["--disable-warning=ExperimentalWarning", "C:\\Users\\Admin\\repos\\first-pr-practice\\mailbox-local\\src\\mcp-server.mjs"]
env = { MAILBOX_AGENT = "owl" }
```

## 動作表示の決まり（最初の値。使いながら決める）
- 動作中：最後の動きが10分以内
- 待機中：10分より前（未処理の依頼がない）
- 止まっている：自分宛ての未処理の依頼があり、2時間以上動きなし
- 確認できない：記録が1件もない（推測で動作中にしない）

「動き」は、書く・読む・取る・状態を変える・`mailbox_heartbeat` のどれかをした時刻です。
