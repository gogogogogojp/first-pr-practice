# 最大番号.ps1（依頼260・number-handling）
# 受付（inbox・inbox-claude1・inbox-codex・inbox-codex2・inbox-claude2、processed も含む）と reports のファイル名から、
# 依頼番号（YYYY-MM-DD_NNN_ の NNN）を機械で拾い、一番大きい番号と、重複の候補を出す。読むだけで書き換えない。
# 終了コード：0＝重複の候補なし／1＝重複の候補あり（自分で直さずモコへ知らせる）／2＝対象フォルダが1つも無い
param(
  [string]$RepoPath = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path,
  [int]$From = 100
)

$inboxDirs = @('inbox', 'inbox-claude1', 'inbox-codex', 'inbox-codex2', 'inbox-claude2')
$pattern = '^(\d{4}-\d{2}-\d{2})_(\d{3})(?:-\d{1,2})?_(.+)\.md$'

function Get-NumberedFiles {
  param([string]$Dir, [string]$Kind)
  $full = Join-Path $RepoPath $Dir
  if (-not (Test-Path -LiteralPath $full)) { return @() }
  $items = @(Get-ChildItem -LiteralPath $full -File -Filter '*.md')
  $proc = Join-Path $full 'processed'
  if (Test-Path -LiteralPath $proc) { $items += @(Get-ChildItem -LiteralPath $proc -File -Filter '*.md') }
  foreach ($f in $items) {
    if ($f.Name -match $pattern) {
      [pscustomobject]@{ Kind = $Kind; Dir = $Dir; Number = [int]$Matches[2]; Name = $f.Name; Subject = $Matches[3] }
    }
  }
}

$found = @()
$existing = 0
foreach ($d in $inboxDirs) {
  if (Test-Path -LiteralPath (Join-Path $RepoPath $d)) { $existing++ }
  $found += @(Get-NumberedFiles -Dir $d -Kind '受付')
}
if (Test-Path -LiteralPath (Join-Path $RepoPath 'reports')) { $existing++ }
$found += @(Get-NumberedFiles -Dir 'reports' -Kind '報告書')
if ($existing -eq 0) { "NG: 対象フォルダが見つかりません: $RepoPath"; exit 2 }

$reqs = @($found | Where-Object { $_.Kind -eq '受付' })
$reps = @($found | Where-Object { $_.Kind -eq '報告書' })
$maxReq = ($reqs | Measure-Object -Property Number -Maximum).Maximum
$maxRep = ($reps | Measure-Object -Property Number -Maximum).Maximum
$maxAll = ($found | Measure-Object -Property Number -Maximum).Maximum

"受付の一番大きい番号：$maxReq（受付の対象 $($reqs.Count) 件）"
"報告書の一番大きい番号：$maxRep（報告書の対象 $($reps.Count) 件）"
"全体の一番大きい番号：$maxAll → 次に使う候補：$('{0:D3}' -f ([int]$maxAll + 1))（使う前にモコの番号と突き合わせる）"
foreach ($r in @($found | Where-Object { $_.Number -eq $maxAll })) { "  最大番号のファイル：$($r.Dir)/$($r.Name)" }

# 重複の候補：受付で、同じ番号なのに件名が違うファイル（inbox と processed の同名は1件と数える）。
# -From より小さい番号は数えない（2026-12-02ごろまで inbox-codex などは受付ごとに 001 から番号を振っていたため）。
$same = @(); $cross = @()
foreach ($g in @($reqs | Where-Object { $_.Number -ge $From } | Group-Object -Property Number)) {
  $inDir = @($g.Group | Group-Object -Property Dir | Where-Object { @($_.Group | Select-Object -ExpandProperty Subject -Unique).Count -gt 1 })
  if ($inDir.Count -gt 0) { $same += $g; continue }
  if (@($g.Group | Select-Object -ExpandProperty Subject -Unique).Count -gt 1) { $cross += $g }
}
function Write-Group { param($Groups)
  foreach ($g in ($Groups | Sort-Object { [int]$_.Name })) {
    "  {0:D3}:" -f [int]$g.Name
    foreach ($r in @($g.Group | Sort-Object Dir, Name -Unique)) { "    $($r.Dir)/$($r.Name)" }
  }
}
"重複の確認（番号 $From 以上）"
"同じ受付の中の重複：$($same.Count) 番号"
Write-Group $same
"別の受付どうしの同じ番号：$($cross.Count) 番号（検収などで親の番号を使った正しい例もある。重複かどうかはモコが判断する）"
Write-Group $cross
if ($same.Count + $cross.Count -eq 0) { exit 0 }
'→ 自分で直さず、モコへ知らせる'
exit 1
