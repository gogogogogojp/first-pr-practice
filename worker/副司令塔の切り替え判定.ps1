# 副司令塔の切り替え判定.ps1（依頼205）
# 司令塔（アント）が「動いていない」かを、確認基準.md のものさしで判定する。
# 切り替えたら、状態ファイルに引き継ぎの印を1行足す（二重に配らないため）。
# 読むのは引数だけ。削除・送信はしない。状態ファイルは追記だけ。
#
# 使い方（例）:
#   . .\worker\副司令塔の切り替え判定.ps1
#   $r = Get-CommanderStatus -LastActivity '2026-12-03 09:30' -Now (Get-Date) -Weight 重い -EstimateMinutes 180 -PendingCount 2 -StatePath .\reports\司令塔の状態.md
#   if ($r.Switch) { Add-HandoverMark -StatePath .\reports\司令塔の状態.md -Who '副司令塔（ボット版アント）' -Now (Get-Date) -Reason $r.Reason }

# 状態ファイルの最後の印を読む。無ければ「司令塔」（アントが配っている）。
# 「返却準備」（依頼208・オウル案）：副司令塔が配布を止め、配った物を書いた状態。誰も配らない。
function Get-CommanderHolder {
  param([string]$StatePath)
  if (-not $StatePath -or -not (Test-Path $StatePath)) { return '司令塔' }
  $marks = @(Get-Content $StatePath -Encoding UTF8 | Where-Object { $_ -match '^- \d{4}-\d{2}-\d{2} \d{2}:\d{2} \| (引き継ぎ|返却準備|復帰) \|' })
  if ($marks.Count -eq 0) { return '司令塔' }
  if ($marks[-1] -match '\| 引き継ぎ \|') { return '副司令塔' }
  if ($marks[-1] -match '\| 返却準備 \|') { return '返却準備中' }
  return '司令塔'
}

function Get-CommanderStatus {
  param(
    [Parameter(Mandatory)][datetime]$LastActivity,
    [Parameter(Mandatory)][datetime]$Now,
    [ValidateSet('軽い', '重い')][string]$Weight = '軽い',
    [int]$EstimateMinutes = 30,
    [int]$PendingCount = 0,
    [int]$ExcludedMinutes = 0,   # スリープ・ネット未接続の時間（止まった時間に数えない）
    [string]$StatePath
  )
  $idle = [int][math]::Floor(($Now - $LastActivity).TotalMinutes) - $ExcludedMinutes
  if ($idle -lt 0) { $idle = 0 }

  if ($Weight -eq '重い') {
    $watch = $EstimateMinutes + 30
    $stop  = $EstimateMinutes + 60
  } else {
    $watch = 60
    $stop  = 120
  }

  $holder = Get-CommanderHolder -StatePath $StatePath
  if ($holder -eq '副司令塔') {
    return [pscustomobject]@{ Status = '引き継ぎ済み'; IdleMinutes = $idle; Switch = $false
      Reason = 'すでに副司令塔へ引き継ぎ済み（二重に切り替えない）' }
  }
  if ($holder -eq '返却準備中') {
    return [pscustomobject]@{ Status = '返却準備中'; IdleMinutes = $idle; Switch = $false
      Reason = '副司令塔は配布を止めた。配布状況を照合してから、アントが復帰の印を付ける' }
  }

  if ($idle -ge $stop) {
    # 軽い依頼は「受付に未処理がある」ことも止まっている判定の条件（確認基準.md）
    if ($Weight -eq '軽い' -and $PendingCount -le 0) {
      return [pscustomobject]@{ Status = '様子見'; IdleMinutes = $idle; Switch = $false
        Reason = "動きなし $idle 分。ただし受付に未処理が無いため止まっている判定にしない" }
    }
    $sw = $PendingCount -gt 0
    $why = "動きなし $idle 分（$Weight・止まっている判定は $stop 分）。未処理 $PendingCount 件"
    if (-not $sw) { $why += '。配る物が無いので切り替えない' }
    return [pscustomobject]@{ Status = '止まっている'; IdleMinutes = $idle; Switch = $sw; Reason = $why }
  }
  if ($idle -ge $watch) {
    return [pscustomobject]@{ Status = '様子見'; IdleMinutes = $idle; Switch = $false
      Reason = "動きなし $idle 分（$Weight・様子見は $watch 分）。まだ切り替えない" }
  }
  return [pscustomobject]@{ Status = '動いている'; IdleMinutes = $idle; Switch = $false
    Reason = "最後の動きから $idle 分" }
}

# 引き継ぎの印を1行足す。すでに副司令塔が持っていれば足さずに $false を返す。
function Add-HandoverMark {
  param(
    [Parameter(Mandatory)][string]$StatePath,
    [Parameter(Mandatory)][string]$Who,
    [Parameter(Mandatory)][datetime]$Now,
    [string]$Reason = ''
  )
  if ((Get-CommanderHolder -StatePath $StatePath) -ne '司令塔') { return $false }
  Add-StateLine -StatePath $StatePath -Line ("- {0:yyyy-MM-dd HH:mm} | 引き継ぎ | {1} | {2}" -f $Now, $Who, $Reason)
  return $true
}

# 副司令塔が返す前の印（依頼208・オウル案）。配布を止め、配った依頼を書き出す。
# 副司令塔が持っていない時は足さずに $false を返す。
function Add-ReleaseMark {
  param(
    [Parameter(Mandatory)][string]$StatePath,
    [Parameter(Mandatory)][datetime]$Now,
    [string[]]$Distributed = @()
  )
  if ((Get-CommanderHolder -StatePath $StatePath) -ne '副司令塔') { return $false }
  $list = if ($Distributed.Count -gt 0) { $Distributed -join ', ' } else { 'なし' }
  Add-StateLine -StatePath $StatePath -Line ("- {0:yyyy-MM-dd HH:mm} | 返却準備 | 副司令塔 | 配布済み {1}件: {2}" -f $Now, $Distributed.Count, $list)
  return $true
}

# アントが戻った時の印。返却準備（配布の停止と書き出し）の後だけ足せる。
# それ以外は足さずに $false を返す（照合を飛ばして戻らないため）。
function Add-ReturnMark {
  param(
    [Parameter(Mandatory)][string]$StatePath,
    [Parameter(Mandatory)][datetime]$Now,
    [string]$Reason = ''
  )
  if ((Get-CommanderHolder -StatePath $StatePath) -ne '返却準備中') { return $false }
  Add-StateLine -StatePath $StatePath -Line ("- {0:yyyy-MM-dd HH:mm} | 復帰 | アント | {1}" -f $Now, $Reason)
  return $true
}

function Add-StateLine {
  param([string]$StatePath, [string]$Line)
  if (-not (Test-Path $StatePath)) {
    $dir = Split-Path -Parent $StatePath
    if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    @('# 司令塔の状態（依頼205）', '', '最後の行が今の持ち主。追記だけで、消さない。', '') |
      Out-File -FilePath $StatePath -Encoding utf8
  }
  $Line | Out-File -FilePath $StatePath -Append -Encoding utf8
}
