# ワーカー軽量起動.ps1 の動作確認（Pester。一時フォルダで実行し、本物の worker/ の設定は読まない）
. (Join-Path $PSScriptRoot 'ワーカー軽量起動.ps1')

Describe "ワーカー軽量起動.ps1" {
    BeforeEach {
        $tmp = Join-Path ([IO.Path]::GetTempPath()) ("light-test-" + [guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Path $tmp -Force | Out-Null
        $saved = $env:CLAUDE_WORKER_FULL_LAUNCH
        $env:CLAUDE_WORKER_FULL_LAUNCH = $null
    }
    AfterEach {
        $env:CLAUDE_WORKER_FULL_LAUNCH = $saved
        Remove-Item -Recurse -Force $tmp
    }

    It "設定ファイルがある時は、MCP・ユーザー設定・フックを外す引数を返す" {
        Set-Content -Path (Join-Path $tmp 'worker-light-settings.json') -Value '{"disableAllHooks": true}'
        $a = @(Get-WorkerLightLaunchArgs -WorkerDir $tmp)
        ($a -join ' ') | Should Match '--strict-mcp-config'
        ($a -join ' ') | Should Match '--setting-sources project,local'
        $a[-2] | Should Be '--settings'
        $a[-1] | Should Be (Join-Path $tmp 'worker-light-settings.json')
    }

    It "設定ファイルが無い時も、起動は止めず --settings だけ付けない" {
        $a = @(Get-WorkerLightLaunchArgs -WorkerDir $tmp)
        $a.Count | Should Be 3
        ($a -join ' ') | Should Not Match '--settings '
    }

    It "CLAUDE_WORKER_FULL_LAUNCH=1 の時は空（通常の起動に戻す）" {
        $env:CLAUDE_WORKER_FULL_LAUNCH = '1'
        @(Get-WorkerLightLaunchArgs -WorkerDir $tmp).Count | Should Be 0
    }

    It "本物の worker-light-settings.json は JSON として読め、フックを止める設定である" {
        $real = Join-Path $PSScriptRoot 'worker-light-settings.json'
        $json = Get-Content -LiteralPath $real -Raw -Encoding UTF8 | ConvertFrom-Json
        $json.disableAllHooks | Should Be $true
    }
}
