# 接続確認.ps1（依頼144・offline-guard）
# github.com:443 へ5秒以内につながるかだけを見る。データは送らない。
# worker/Invoke-ClaudeWorker.ps1 の Test-Online と同じ方式を、単独で呼べるようにしたもの。
# 出力：ONLINE（終了コード0）／OFFLINE（終了コード1）
param(
  [string]$HostName = 'github.com',
  [int]$Port = 443,
  [int]$TimeoutMs = 5000
)
$client = New-Object System.Net.Sockets.TcpClient
try {
  $task = $client.ConnectAsync($HostName, $Port)
  $ok = $task.Wait($TimeoutMs) -and $client.Connected
} catch {
  $ok = $false
} finally {
  $client.Dispose()
}
if ($ok) { 'ONLINE'; exit 0 } else { 'OFFLINE'; exit 1 }
