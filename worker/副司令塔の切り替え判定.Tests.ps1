# 副司令塔の切り替え判定.ps1 の動作確認（Pester 3。一時フォルダで実行し、本物の reports/ には書かない）
. (Join-Path $PSScriptRoot '副司令塔の切り替え判定.ps1')

Describe "副司令塔の切り替え判定" {
    BeforeEach {
        $tmp = Join-Path ([IO.Path]::GetTempPath()) ("subcmd-test-" + [guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Path $tmp -Force | Out-Null
        $state = Join-Path $tmp '司令塔の状態.md'
        $t0 = [datetime]'2026-12-03 09:00'
    }
    AfterEach {
        Remove-Item -Recurse -Force $tmp
    }

    It "軽い：59分は動いている、60分で様子見" {
        (Get-CommanderStatus -LastActivity $t0 -Now $t0.AddMinutes(59) -PendingCount 1 -StatePath $state).Status | Should Be '動いている'
        (Get-CommanderStatus -LastActivity $t0 -Now $t0.AddMinutes(60) -PendingCount 1 -StatePath $state).Status | Should Be '様子見'
    }

    It "軽い：120分で未処理ありなら止まっている・切り替える" {
        $r = Get-CommanderStatus -LastActivity $t0 -Now $t0.AddMinutes(120) -PendingCount 2 -StatePath $state
        $r.Status | Should Be '止まっている'
        $r.Switch | Should Be $true
    }

    It "軽い：120分でも未処理が無ければ止まっている判定にしない" {
        $r = Get-CommanderStatus -LastActivity $t0 -Now $t0.AddMinutes(200) -PendingCount 0 -StatePath $state
        $r.Status | Should Be '様子見'
        $r.Switch | Should Be $false
    }

    It "重い（目安180分）：209分は動いている、210分で様子見、240分で止まっている" {
        (Get-CommanderStatus -LastActivity $t0 -Now $t0.AddMinutes(209) -Weight 重い -EstimateMinutes 180 -PendingCount 1).Status | Should Be '動いている'
        (Get-CommanderStatus -LastActivity $t0 -Now $t0.AddMinutes(210) -Weight 重い -EstimateMinutes 180 -PendingCount 1).Status | Should Be '様子見'
        (Get-CommanderStatus -LastActivity $t0 -Now $t0.AddMinutes(240) -Weight 重い -EstimateMinutes 180 -PendingCount 1).Switch | Should Be $true
    }

    It "スリープ・未接続の時間は数えない" {
        $r = Get-CommanderStatus -LastActivity $t0 -Now $t0.AddMinutes(150) -ExcludedMinutes 60 -PendingCount 1
        $r.IdleMinutes | Should Be 90
        $r.Status | Should Be '様子見'
    }

    It "印を付けたら引き継ぎ済みになり、二重に切り替えない" {
        Add-HandoverMark -StatePath $state -Who '副司令塔' -Now $t0.AddMinutes(120) -Reason '試験' | Should Be $true
        Add-HandoverMark -StatePath $state -Who '副司令塔' -Now $t0.AddMinutes(130) | Should Be $false
        $r = Get-CommanderStatus -LastActivity $t0 -Now $t0.AddMinutes(300) -PendingCount 3 -StatePath $state
        $r.Status | Should Be '引き継ぎ済み'
        $r.Switch | Should Be $false
        @(Get-Content $state -Encoding UTF8 | Where-Object { $_ -match '\| 引き継ぎ \|' }).Count | Should Be 1
    }

    It "返却準備のあと復帰の印で司令塔へ戻る。持っていない時の復帰は足さない" {
        Add-ReturnMark -StatePath $state -Now $t0 | Should Be $false
        Add-HandoverMark -StatePath $state -Who '副司令塔' -Now $t0 | Out-Null
        Add-ReleaseMark -StatePath $state -Now $t0.AddMinutes(25) -Distributed @('a.md') | Should Be $true
        Add-ReturnMark -StatePath $state -Now $t0.AddMinutes(30) -Reason 'アント再開・照合済み' | Should Be $true
        Get-CommanderHolder -StatePath $state | Should Be '司令塔'
    }

    It "排他中は引き継ぎを追記できない" {
        [IO.File]::WriteAllText($state, '', [Text.Encoding]::UTF8)
        $originalLength = (Get-Item $state).Length
        $lock = [IO.File]::Open($state, 'Open', 'ReadWrite', 'None')
        try { { Add-HandoverMark -StatePath $state -Who '副司令塔' -Now $t0 -ErrorAction Stop } | Should Throw }
        finally { $lock.Dispose() }
        (Get-Item $state).Length | Should Be $originalLength
    }

    It "不正な印や文字化けでは配布権を戻さない" {
        foreach ($line in @('- 2026-99-99 99:99 | 引き継ぎ | 副司令塔 | x', '- 2026-12-03 09:00 | 引き継ぎ | | x', '- 2026-12-03 09:00 | 返却準備 |')) {
            [IO.File]::WriteAllText($state, $line, [Text.Encoding]::UTF8)
            (Get-CommanderStatus -LastActivity $t0 -Now $t0.AddMinutes(200) -PendingCount 1 -StatePath $state).Switch | Should Be $false
        }
        [IO.File]::WriteAllBytes($state, [byte[]](0x81,0x82,0xff))
        (Get-CommanderStatus -LastActivity $t0 -Now $t0.AddMinutes(200) -PendingCount 1 -StatePath $state).Switch | Should Be $false
    }

    It "本文に状態名があっても状態欄だけを見る" {
        Add-HandoverMark -StatePath $state -Who '副司令塔' -Now $t0 | Out-Null
        Add-ReleaseMark -StatePath $state -Now $t0.AddMinutes(1) -Distributed @('a | 引き継ぎ | b') | Out-Null
        Get-CommanderHolder -StatePath $state | Should Be '返却準備中'
    }

    It "最後の印より前の時刻を拒否する" {
        Add-HandoverMark -StatePath $state -Who '副司令塔' -Now $t0 | Out-Null
        Add-ReleaseMark -StatePath $state -Now $t0.AddMinutes(-1) | Should Be $false
        Add-ReleaseMark -StatePath $state -Now $t0.AddMinutes(10) | Out-Null
        Add-ReturnMark -StatePath $state -Now $t0.AddMinutes(9) | Should Be $false
    }

    It "負の除外時間を拒否する" {
        { Get-CommanderStatus -LastActivity $t0 -Now $t0 -PendingCount 1 -ExcludedMinutes -120 } | Should Throw
    }

    # 依頼208（オウル案）：戻す前に副司令塔が配布を止め、配った物を書き出して照合する
    It "返却準備を飛ばした復帰は足さない" {
        Add-HandoverMark -StatePath $state -Who '副司令塔' -Now $t0 | Out-Null
        Add-ReturnMark -StatePath $state -Now $t0.AddMinutes(30) | Should Be $false
        Get-CommanderHolder -StatePath $state | Should Be '副司令塔'
    }

    It "返却準備中は誰も配らない（切り替えも、もう一度の引き継ぎもしない）" {
        Add-ReleaseMark -StatePath $state -Now $t0 | Should Be $false
        Add-HandoverMark -StatePath $state -Who '副司令塔' -Now $t0 | Out-Null
        Add-ReleaseMark -StatePath $state -Now $t0.AddMinutes(20) -Distributed @('x.md', 'y.md') | Should Be $true
        $r = Get-CommanderStatus -LastActivity $t0 -Now $t0.AddMinutes(300) -PendingCount 3 -StatePath $state
        $r.Status | Should Be '返却準備中'
        $r.Switch | Should Be $false
        Add-HandoverMark -StatePath $state -Who '副司令塔' -Now $t0.AddMinutes(40) | Should Be $false
        @(Get-Content $state -Encoding UTF8 | Where-Object { $_ -match '\| 返却準備 \| 副司令塔 \| 配布済み 2件: x.md, y.md$' }).Count | Should Be 1
    }
}
