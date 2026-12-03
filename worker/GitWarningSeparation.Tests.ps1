$ErrorActionPreference = 'Continue'
Describe 'Git warning separation' {
  foreach ($file in @('Invoke-CodexWorker.ps1', 'Invoke-CodexWorker2.ps1', 'Invoke-ClaudeWorker2.ps1')) {
    It "$file returns no output when git emits only a warning" {
      $path = Join-Path $PSScriptRoot $file
      $tokens = $null; $errors = $null
      $tree = [System.Management.Automation.Language.Parser]::ParseFile($path, [ref]$tokens, [ref]$errors)
      $fn = $tree.Find({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Invoke-Git' }, $true)
      Invoke-Expression $fn.Extent.Text
      function Write-Log([string]$Message) { $script:warningLog += $Message }
      function git.exe { $global:LASTEXITCODE = 0; Write-Error 'warning: unable to access test' }
      $script:warningLog = @()
      $actual = @(Invoke-Git log)
      $actual.Count | Should Be 0
      ($script:warningLog -join ' ') | Should Match 'warning:'
    }
  }
  It 'status parsing ignores warnings and retains report paths' {
    $source = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'Invoke-ClaudeWorker2.ps1')
    $start = $source.IndexOf('    $ErrorActionPreference = ''Continue''', $source.IndexOf('# ワーカーと同じ条件'))
    $end = $source.IndexOf('    if ($entries.Count -eq 0)', $start)
    $code = $source.Substring($start, $end - $start)
    function git.exe { $global:LASTEXITCODE = 0; Write-Error 'warning: unable to access test'; '?? reports/example.md' }
    function Write-Log([string]$Message) { $script:warningLog += $Message }
    $script:warningLog = @(); $t = @{ Dir = '.' }
    Invoke-Expression $code
    $entries.Count | Should Be 1
    $entries[0] | Should Be '?? reports/example.md'
    ($script:warningLog -join ' ') | Should Match 'warning:'
  }
  It 'pull classification ignores warnings but retains diagnostic output' {
    $source = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'Watch-ClaudeWorker.ps1')
    $start = $source.IndexOf('  }', $source.IndexOf('    exit 0')) + 3
    $end = $source.IndexOf('  # ', $start)
    $code = $source.Substring($start, $end - $start)
    $out = @('warning: unable to access test', 'fatal: unrelated failure')
    Add-Member -InputObject $out -MemberType ScriptMethod -Name Trim -Value { ($this -join "`n" ).Trim() }
    Invoke-Expression $code
    ($text -match 'unable to access') | Should Be $false
    $text | Should Match 'fatal: unrelated failure'
    $tail | Should Match 'warning: unable to access'
  }
}
