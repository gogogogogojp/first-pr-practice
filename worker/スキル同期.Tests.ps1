# スキル同期.ps1 の動作確認（Pester。一時フォルダに偽のリポジトリを作って試す。本物の写しは触らない）
. (Join-Path $PSScriptRoot 'スキル同期.ps1')

function New-TestFile([string]$Path, [string]$Text, [switch]$Bom) {
  $dir = Split-Path -Parent $Path
  if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  [IO.File]::WriteAllText($Path, $Text, (New-Object Text.UTF8Encoding([bool]$Bom)))
}

Describe "スキル同期.ps1" {
  BeforeEach {
    $repo = Join-Path ([IO.Path]::GetTempPath()) ("skillsync-test-" + [guid]::NewGuid().ToString('N'))
    New-TestFile "$repo\docs\skills\alpha\SKILL.md" "Claude Code で使う。`n"
    New-TestFile "$repo\docs\skills\alpha\references\memo.md" "メモ`n"
    New-Item -ItemType Directory -Path "$repo\.claude\skills", "$repo\.agents\skills" -Force | Out-Null
  }
  AfterEach {
    Remove-Item -Recurse -Force $repo
  }

  It "報告だけの時は写さない（新規として数える）" {
    $out = Invoke-SkillSync -RepoPath $repo
    ($out -join "`n") | Should Match '\.claude: 一致 0／新規 2／差分 0／写しだけ 0'
    Test-Path "$repo\.claude\skills\alpha\SKILL.md" | Should Be $false
  }

  It "-Apply で写し、もう一度比べると全部一致になる" {
    Invoke-SkillSync -RepoPath $repo -Apply | Out-Null
    Test-Path "$repo\.agents\skills\alpha\references\memo.md" | Should Be $true
    $plan = @(Get-SkillSyncPlan -RepoPath $repo)
    @($plan | Where-Object { $_.State -ne '一致' }).Count | Should Be 0
  }

  It ".claude はそのまま、.agents は Codex 向けに言い換える" {
    Invoke-SkillSync -RepoPath $repo -Apply | Out-Null
    [IO.File]::ReadAllText("$repo\.claude\skills\alpha\SKILL.md") | Should Be "Claude Code で使う。`n"
    [IO.File]::ReadAllText("$repo\.agents\skills\alpha\SKILL.md") | Should Be "Codex で使う。`n"
  }

  It "名前や場所（ant-claude・.claude/skills）と両方を並べた語は壊さない" {
    $src = "使うAI（Claude Code／Codex）`n--from ant-claude`n.claude/skills`ndocs/ant/CLAUDE.md`nx_Claude報告書.md`n"
    New-TestFile "$repo\docs\skills\alpha\SKILL.md" $src
    Invoke-SkillSync -RepoPath $repo -Apply | Out-Null
    $got = [IO.File]::ReadAllText("$repo\.agents\skills\alpha\SKILL.md")
    $got | Should Be "使うAI（Claude Code／Codex）`n--from ant-claude`n.claude/skills`ndocs/ant/AGENTS.md`nx_Codex報告書.md`n"
  }

  It "担当の名前「アント（Claude Code）」は .agents でも言い換えない（依頼243）" {
    New-TestFile "$repo\docs\skills\alpha\SKILL.md" "Orca操作はアント（Claude Code）か親方へ。`nClaude Code など`n"
    Invoke-SkillSync -RepoPath $repo -Apply | Out-Null
    $got = [IO.File]::ReadAllText("$repo\.agents\skills\alpha\SKILL.md")
    $got | Should Be "Orca操作はアント（Claude Code）か親方へ。`nCodex など`n"
  }

  It "n8n系は .agents でも言い換えずにそのまま写す" {
    New-TestFile "$repo\docs\skills\n8n-demo\SKILL.md" "only in the Claude Code plugin`n"
    New-TestFile "$repo\docs\skills\using-n8n-mcp-skills\SKILL.md" "Claude Code plugin`n"
    Invoke-SkillSync -RepoPath $repo -Apply | Out-Null
    [IO.File]::ReadAllText("$repo\.agents\skills\n8n-demo\SKILL.md") | Should Be "only in the Claude Code plugin`n"
    [IO.File]::ReadAllText("$repo\.agents\skills\using-n8n-mcp-skills\SKILL.md") | Should Be "Claude Code plugin`n"
  }

  It "写しだけにあるファイルとスキルは消さずに報告する" {
    New-TestFile "$repo\.claude\skills\alpha\old.md" "古い`n"
    New-TestFile "$repo\.claude\skills\external\SKILL.md" "外部`n"
    $out = Invoke-SkillSync -RepoPath $repo -Apply
    ($out -join "`n") | Should Match '写しだけ: alpha/old.md'
    Test-Path "$repo\.claude\skills\alpha\old.md" | Should Be $true
    Test-Path "$repo\.claude\skills\external\SKILL.md" | Should Be $true
  }

  It "SKILL.md が無いフォルダはスキルとして扱わない" {
    New-TestFile "$repo\docs\skills\説明書き\USAGE.md" "説明`n"
    Invoke-SkillSync -RepoPath $repo -Apply | Out-Null
    Test-Path "$repo\.claude\skills\説明書き" | Should Be $false
  }

  It "中身が違えば差分として報告し、BOM と CRLF を保って写す" {
    New-TestFile "$repo\docs\skills\alpha\SKILL.md" "1行目 Claude Code`r`n2行目`r`n" -Bom
    New-TestFile "$repo\.agents\skills\alpha\SKILL.md" "古い写し`n"
    $out = Invoke-SkillSync -RepoPath $repo
    ($out -join "`n") | Should Match '差分: alpha/SKILL.md'
    Invoke-SkillSync -RepoPath $repo -Apply | Out-Null
    $b = [IO.File]::ReadAllBytes("$repo\.agents\skills\alpha\SKILL.md")
    ($b[0] -eq 0xEF -and $b[1] -eq 0xBB -and $b[2] -eq 0xBF) | Should Be $true
    [Text.Encoding]::UTF8.GetString($b, 3, $b.Length - 3) | Should Be "1行目 Codex`r`n2行目`r`n"
  }

  It "正本が無い時は止まる" {
    Remove-Item -Recurse -Force "$repo\docs"
    { Get-SkillSyncPlan -RepoPath $repo } | Should Throw
  }
}
