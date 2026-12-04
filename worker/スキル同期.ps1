# スキル同期.ps1（依頼189）
# 正本 docs/skills/ から、写し .claude/skills/（そのまま）と .agents/skills/（Codex向けに言い換え）へ写す。
# 既定は「差分を報告するだけ」。-Apply を付けた時だけ写す。
# 消さない：写しにだけあるファイル・スキルは報告するだけで、残す（削除は要承認のため）。
# 終了コード：0＝ずれ無し（または -Apply で写した）／1＝ずれ有り（報告のみの時）
param(
  [string]$RepoPath = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path,
  [switch]$Apply
)

# 写し先。Convert=$true は Codex 向けの言い換えをする
$script:SkillSyncTargets = @(
  @{ Name = '.claude'; Dir = '.claude\skills'; Convert = $false },
  @{ Name = '.agents'; Dir = '.agents\skills'; Convert = $true }
)

# 外から取り入れたスキル（n8n系）は、言い換えずにそのまま写す（元との差を広げない。依頼185）
$script:VerbatimSkillPattern = '^(n8n-|using-n8n-)'

# Codex 向けの言い換え表（上から順に適用）。決まった語だけを替える。
# 「claude」を全部替えると ant-claude（送信元の名前）や .claude/skills（場所）が壊れるため（依頼012で発見）。
$script:CodexRules = @(
  @{ From = 'docs/ant/CLAUDE.md'; To = 'docs/ant/AGENTS.md' },
  @{ From = '_Claude報告書';       To = '_Codex報告書' },
  @{ From = 'Claude Code';         To = 'Codex' }
)
# 言い換えると意味が壊れる語（両方を並べている所・担当の名前）。そのまま残す
# 「アント（Claude Code）」は担当の名前。言い換えると「アント（Codex）」になり担当ルールと食い違う（依頼243）
$script:CodexProtected = @('Claude Code／Codex', 'Claude Code・Codex', 'Claude Code / Codex', 'アント（Claude Code）')

function Convert-SkillTextForCodex {
  param([string]$Text)
  $keep = @{}
  $i = 0
  foreach ($p in $script:CodexProtected) {
    $token = "@@SKILLSYNC_KEEP_$i@@"
    if ($Text.Contains($p)) { $Text = $Text.Replace($p, $token); $keep[$token] = $p }
    $i++
  }
  foreach ($r in $script:CodexRules) { $Text = $Text.Replace($r.From, $r.To) }
  foreach ($t in $keep.Keys) { $Text = $Text.Replace($t, $keep[$t]) }
  return $Text
}

# 写すべき中身（バイト列）を作る。言い換えは .md だけ。BOM と改行コードはそのまま保つ
function Get-ExpectedBytes {
  param([string]$SourceFile, [bool]$Convert)
  $bytes = [IO.File]::ReadAllBytes($SourceFile)
  if (-not $Convert -or [IO.Path]::GetExtension($SourceFile) -ne '.md') { return ,$bytes }
  $hasBom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
  $start = if ($hasBom) { 3 } else { 0 }
  $text = [Text.Encoding]::UTF8.GetString($bytes, $start, $bytes.Length - $start)
  $body = (New-Object Text.UTF8Encoding($false)).GetBytes((Convert-SkillTextForCodex $text))
  if ($hasBom) { return ,([byte[]](@(0xEF, 0xBB, 0xBF) + $body)) }
  return ,$body
}

function Test-BytesEqual {
  param([byte[]]$A, [byte[]]$B)
  if ($A.Length -ne $B.Length) { return $false }
  for ($k = 0; $k -lt $A.Length; $k++) { if ($A[$k] -ne $B[$k]) { return $false } }
  return $true
}

# 正本と写しを比べ、1ファイル1行の一覧を返す。State：一致／新規／差分／写しだけ
function Get-SkillSyncPlan {
  param([Parameter(Mandatory)][string]$RepoPath)
  $srcRoot = Join-Path $RepoPath 'docs\skills'
  if (-not (Test-Path -LiteralPath $srcRoot)) { throw "正本が見つかりません: $srcRoot" }
  # SKILL.md があるフォルダだけをスキルとして扱う（例：n8n-skillsについて は説明書きのため対象外）
  $skills = @(Get-ChildItem -LiteralPath $srcRoot -Directory |
              Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'SKILL.md') } |
              Sort-Object Name)
  $plan = @()
  foreach ($t in $script:SkillSyncTargets) {
    foreach ($s in $skills) {
      $convert = $t.Convert -and ($s.Name -notmatch $script:VerbatimSkillPattern)
      $dstSkill = Join-Path (Join-Path $RepoPath $t.Dir) $s.Name
      $srcFiles = @(Get-ChildItem -LiteralPath $s.FullName -File -Recurse)
      $relSeen = @{}
      foreach ($f in $srcFiles) {
        $rel = $f.FullName.Substring($s.FullName.Length).TrimStart('\', '/')
        $relSeen[$rel.ToLowerInvariant()] = $true
        $dst = Join-Path $dstSkill $rel
        $expected = Get-ExpectedBytes -SourceFile $f.FullName -Convert $convert
        $state = if (-not (Test-Path -LiteralPath $dst)) { '新規' }
                 elseif (Test-BytesEqual $expected ([IO.File]::ReadAllBytes($dst))) { '一致' }
                 else { '差分' }
        $plan += [pscustomobject]@{ Target = $t.Name; Skill = $s.Name; File = $rel; State = $state; Dest = $dst; Bytes = $expected }
      }
      if (Test-Path -LiteralPath $dstSkill) {
        foreach ($d in @(Get-ChildItem -LiteralPath $dstSkill -File -Recurse)) {
          $rel = $d.FullName.Substring($dstSkill.Length).TrimStart('\', '/')
          if (-not $relSeen.ContainsKey($rel.ToLowerInvariant())) {
            $plan += [pscustomobject]@{ Target = $t.Name; Skill = $s.Name; File = $rel; State = '写しだけ'; Dest = $d.FullName; Bytes = $null }
          }
        }
      }
    }
  }
  return $plan
}

# 報告（と -Apply の時は写す）。報告の行を返す
function Invoke-SkillSync {
  param([Parameter(Mandatory)][string]$RepoPath, [switch]$Apply)
  $plan = @(Get-SkillSyncPlan -RepoPath $RepoPath)
  $lines = @()
  foreach ($t in $script:SkillSyncTargets) {
    $rows = @($plan | Where-Object { $_.Target -eq $t.Name })
    $n = @{}
    foreach ($st in '一致', '新規', '差分', '写しだけ') { $n[$st] = @($rows | Where-Object { $_.State -eq $st }).Count }
    $lines += '{0}: 一致 {1}／新規 {2}／差分 {3}／写しだけ {4}' -f $t.Name, $n['一致'], $n['新規'], $n['差分'], $n['写しだけ']
    foreach ($r in @($rows | Where-Object { $_.State -ne '一致' })) {
      $lines += '  {0}: {1}/{2}' -f $r.State, $r.Skill, ($r.File -replace '\\', '/')
    }
  }
  if ($Apply) {
    $done = 0
    foreach ($r in @($plan | Where-Object { $_.State -eq '新規' -or $_.State -eq '差分' })) {
      $dir = Split-Path -Parent $r.Dest
      if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
      [IO.File]::WriteAllBytes($r.Dest, $r.Bytes)
      $done++
    }
    $lines += "写した：$done ファイル（写しだけ のファイルは消していません）"
  }
  return $lines
}

# 直接実行した時だけ動く（テストで読み込む時は動かない）
if ($MyInvocation.InvocationName -ne '.') {
  $out = @(Invoke-SkillSync -RepoPath $RepoPath -Apply:$Apply)
  $out | ForEach-Object { $_ }
  if ($Apply) { exit 0 }
  if (@($out | Where-Object { $_ -match '^  (新規|差分):' }).Count -gt 0) { exit 1 } else { exit 0 }
}
