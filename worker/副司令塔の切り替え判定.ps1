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
function Read-CommanderState {
  param([System.IO.Stream]$Stream)
  $Stream.Position = 0
  $reader = New-Object IO.StreamReader($Stream, (New-Object Text.UTF8Encoding($false, $true)), $false, 1024, $true)
  try { $content = $reader.ReadToEnd() } finally { $reader.Dispose() }
  if ($content.Length -gt 0 -and $content[0] -eq [char]0xFEFF) { $content = $content.Substring(1) }
  $holder = '司令塔'; $last = $null
  foreach ($line in ($content -split "`r?`n")) {
    if ($line -eq '' -or $line -eq '# 司令塔の状態（依頼205）' -or $line -eq '最後の行が今の持ち主。追記だけで、消さない。') { continue }
    if ($line -notmatch '^- (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) \| (引き継ぎ|返却準備|復帰) \| ([^|]+) \| (.*)$') { throw '状態行の書式が不正です' }
    $stamp = [datetime]::MinValue
    if (-not [datetime]::TryParseExact($matches[1], 'yyyy-MM-dd HH:mm', [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::None, [ref]$stamp)) { throw '状態行の日時が不正です' }
    $kind = $matches[2]
    if ([string]::IsNullOrWhiteSpace($matches[3])) { throw '状態行の担当者が空です' }
    if ($null -ne $last -and $stamp -lt $last) { throw '状態行の日時が逆転しています' }
    $holder = switch ($kind) { '引き継ぎ' { '副司令塔' } '返却準備' { '返却準備中' } '復帰' { '司令塔' } }
    $last = $stamp
  }
  return [pscustomobject]@{ Holder = $holder; Last = $last }
}

function Get-CommanderHolder {
  param([string]$StatePath)
  if (-not $StatePath) { return '司令塔' }
  try {
    $stream = [IO.File]::Open($StatePath, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::None)
    try { return (Read-CommanderState $stream).Holder } finally { $stream.Dispose() }
  } catch [IO.FileNotFoundException] { return '司令塔' }
    catch [IO.DirectoryNotFoundException] { return '司令塔' }
    catch { return '判定不能' }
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
  if ($ExcludedMinutes -lt 0) { throw 'ExcludedMinutes は負にできません' }
  if ($LastActivity -gt $Now) { throw '最終活動時刻が未来です' }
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
  if ($holder -eq '判定不能') {
    return [pscustomobject]@{ Status = '判定不能'; IdleMinutes = $idle; Switch = $false; Reason = '状態ファイルを安全に読み取れません' }
  }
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
  return Add-StateLine -StatePath $StatePath -Expected '司令塔' -Now $Now -Line ("- {0:yyyy-MM-dd HH:mm} | 引き継ぎ | {1} | {2}" -f $Now, $Who, $Reason)
}

# 副司令塔が返す前の印（依頼208・オウル案）。配布を止め、配った依頼を書き出す。
# 副司令塔が持っていない時は足さずに $false を返す。
function Add-ReleaseMark {
  param(
    [Parameter(Mandatory)][string]$StatePath,
    [Parameter(Mandatory)][datetime]$Now,
    [string[]]$Distributed = @()
  )
  $list = if ($Distributed.Count -gt 0) { $Distributed -join ', ' } else { 'なし' }
  return Add-StateLine -StatePath $StatePath -Expected '副司令塔' -Now $Now -Line ("- {0:yyyy-MM-dd HH:mm} | 返却準備 | 副司令塔 | 配布済み {1}件: {2}" -f $Now, $Distributed.Count, $list)
}

# アントが戻った時の印。返却準備（配布の停止と書き出し）の後だけ足せる。
# それ以外は足さずに $false を返す（照合を飛ばして戻らないため）。
function Add-ReturnMark {
  param(
    [Parameter(Mandatory)][string]$StatePath,
    [Parameter(Mandatory)][datetime]$Now,
    [string]$Reason = ''
  )
  return Add-StateLine -StatePath $StatePath -Expected '返却準備中' -Now $Now -Line ("- {0:yyyy-MM-dd HH:mm} | 復帰 | アント | {1}" -f $Now, $Reason)
}

function Add-StateLine {
  param([string]$StatePath, [string]$Line, [string]$Expected, [datetime]$Now)
  $dir = Split-Path -Parent $StatePath
  if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
  $stream = [IO.File]::Open($StatePath, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
  try {
    $state = Read-CommanderState $stream
    if ($state.Holder -ne $Expected -or ($null -ne $state.Last -and $Now -lt $state.Last)) { return $false }
    if ($Line -match '[\r\n]' -or $Line -notmatch '^- \d{4}-\d{2}-\d{2} \d{2}:\d{2} \| (引き継ぎ|返却準備|復帰) \| ([^|]+) \| ') { throw '追記する状態行が不正です' }
    if ([string]::IsNullOrWhiteSpace($matches[2])) { throw '担当者が空です' }
    $stream.Seek(0, [IO.SeekOrigin]::End) | Out-Null
    $prefix = ''
    if ($stream.Length -gt 0) {
      $stream.Position = $stream.Length - 1
      $lastByte = $stream.ReadByte()
      $stream.Position = $stream.Length
      if ($lastByte -ne 10) { $prefix = "`r`n" }
    }
    $bytes = (New-Object Text.UTF8Encoding($false)).GetBytes($prefix + $Line + "`r`n")
    $stream.Write($bytes, 0, $bytes.Length)
    $stream.Flush()
    return $true
  } finally { $stream.Dispose() }
}
