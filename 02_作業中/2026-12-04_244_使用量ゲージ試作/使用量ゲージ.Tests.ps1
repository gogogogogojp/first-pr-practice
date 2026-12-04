Describe '使用量ゲージ.ps1（依頼244）' {
    BeforeAll {
        $script = Join-Path $PSScriptRoot '使用量ゲージ.ps1'
        $json = @'
{ "取得時刻": "試験", "単位": "回",
  "プロジェクト別": [ { "名前": "P-余裕", "使用": 10, "上限": 100 },
                     { "名前": "P-注意", "使用": 70, "上限": 100 },
                     { "名前": "P-止める", "使用": 95, "上限": 100 } ],
  "ボット別": [ { "名前": "B-上限0", "使用": 5, "上限": 0 },
               { "名前": "B-<超過>", "使用": 150, "上限": 100 } ] }
'@
        $dataPath = Join-Path $TestDrive 'data.json'
        Set-Content -LiteralPath $dataPath -Value $json -Encoding utf8
        & $script -DataPath $dataPath -OutDir $TestDrive | Out-Null
        $md = Get-Content -LiteralPath (Join-Path $TestDrive '表示例.md') -Raw -Encoding utf8
        $html = Get-Content -LiteralPath (Join-Path $TestDrive '使用量ゲージ.html') -Raw -Encoding utf8
    }
    It '70%未満は余裕' { $md | Should Match '\| P-余裕 \| ■□□□□□□□□□ \| 10% \| 10／100 \| 余裕 \|' }
    It '70%ちょうどは注意' { $md | Should Match 'P-注意 .*70% .*\*\*注意\*\*' }
    It '90%以上は止める目安' { $md | Should Match 'P-止める .*95% .*\*\*止める目安\*\*' }
    It '上限0でも落ちず0%になる' { $md | Should Match 'B-上限0 .*\| 0% \|' }
    It '上限超えは100%で止める' { $md | Should Match 'B-<超過> \| ■■■■■■■■■■ \| 100% \|' }
    It 'HTMLでは名前をエスケープする' { $html | Should Match 'B-&lt;超過&gt;' }
}
