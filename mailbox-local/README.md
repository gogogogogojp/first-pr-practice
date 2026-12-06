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

## ワーカーの設定（許可③。2026-12-07に8人へ足した）
Orcaの機能で、ワーカー1人ずつに専用の道具として足してある（slack-claude・slack-codexは未追加）。

```powershell
orca bot tools add "node --disable-warning=ExperimentalWarning C:\Users\Admin\repos\first-pr-practice\mailbox-local\src\mcp-server.mjs --agent ANT" --name mailbox --bot ANT
orca bot tools rm mailbox --bot ANT   # 戻すとき
```
設定の実体は `C:\Users\Admin\.orca\bots\<フォルダ名>\.orca\bot-tools.json`（確認はこのファイルを見る。`orca bot tools` の一覧は反映が遅れることがある）。SEALのフォルダは `seal-2`、PORPOISEは `finless-porpoise`。

以下は、Orcaを使わず直接書く場合の例（参考）。名前は `--agent` 引数か環境変数 `MAILBOX_AGENT` で渡す。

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
