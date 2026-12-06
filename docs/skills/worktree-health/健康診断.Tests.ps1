Describe '健康診断' {
  It 'Git の標準エラーを変更ファイルに数えない' {
    $repo = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
    $changed = @(& git.exe -C $repo status --porcelain=v1 --untracked-files=all 2>$null | Where-Object { -not $_.StartsWith('??') }); $expected = $changed.Count; $other = @($changed | Where-Object { $_.Substring(3) -notmatch '^(reports|logs)/' }).Count
    $result = @(& powershell.exe -NoProfile -File (Join-Path $PSScriptRoot '健康診断.ps1') -RepoPath $repo)
    ($result -contains "変更ありファイル: $expected 件（reports・logs 以外 $other 件）") | Should Be $true
  }
  It 'Git が失敗した場合は診断失敗を表示する' {
    $result = @(& powershell.exe -NoProfile -File (Join-Path $PSScriptRoot '健康診断.ps1') -RepoPath (Join-Path $PSScriptRoot '存在しない場所'))
    $LASTEXITCODE | Should Be 2
    $result[0] | Should Match '^診断できません:.*失敗'
  }
}
