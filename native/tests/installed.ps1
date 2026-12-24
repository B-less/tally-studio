[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$Destination)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$Engine=Start-Process (Join-Path $Destination 'Tally.Engine.exe') -ArgumentList '--warp-test' -WorkingDirectory $Destination -PassThru
$Panel=$null
$Pipe=$null
try {
    $Panel=Start-Process (Join-Path $Destination 'Tally.Desktop.exe') -ArgumentList '--console-test' -WorkingDirectory $Destination -PassThru
    if (!$Panel.WaitForExit(60000)) { throw 'Console test timed out.' }
    $Report=Join-Path $Destination 'console-test.txt'
    if (Test-Path $Report) { Get-Content $Report;Remove-Item -LiteralPath $Report }
    $Trace=Join-Path $Destination 'engine-test.txt'
    if(Test-Path $Trace){Get-Content $Trace | Select-Object -Last 22}
    if ($Engine.HasExited) { throw "Program stopped unexpectedly, exit code $($Engine.ExitCode)." }
    if ($Panel.ExitCode -ne 0) {throw "Console test failed with code $($Panel.ExitCode)."}
    $Name='TallyStudio.P2.Test.'+[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $Pipe=[IO.Pipes.NamedPipeClientStream]::new('.',$Name,[IO.Pipes.PipeDirection]::InOut,[IO.Pipes.PipeOptions]::Asynchronous)
    $Pipe.Connect(5000)
    $Text=[Text.UTF8Encoding]::new($false)
    $Reader=[IO.StreamReader]::new($Pipe,$Text)
    $Writer=[IO.StreamWriter]::new($Pipe,$Text)
    $Writer.AutoFlush=$true
    $Before=0
    foreach($Index in 1..2) {
        $Writer.WriteLine((@{id=$Index;op='status';v=1}|ConvertTo-Json -Compress))
        $Read=$Reader.ReadLineAsync()
        if(!$Read.Wait(5000)){throw 'Reconnected pipe timed out.'}
        $State=$Read.Result|ConvertFrom-Json
        if(!$State.ok -or $State.mix.pg -ne 4 -or !$State.mix.overlays[7].on){throw 'Program state did not survive UI exit.'}
        if($Index -eq 1){$Before=$State.rendered;Start-Sleep -Milliseconds 1400}
        elseif($State.rendered -le $Before){throw 'Rendering stopped with console exit.'}
    }
    Write-Host "Program survived console exit, rendered count advanced from $Before to $($State.rendered)"
} finally {
    if($null -ne $Pipe){$Pipe.Dispose()}
    if($null -ne $Panel -and !$Panel.HasExited){$Panel.Kill();$Panel.WaitForExit()}
    if(!$Engine.HasExited){
        $Engine.Refresh()
        Write-Host "Closing test output $($Engine.MainWindowHandle)"
        $null=$Engine.CloseMainWindow()
        if(!$Engine.WaitForExit(7000)){$Engine.Kill();$Engine.WaitForExit();throw 'Engine shutdown timeout'}
    }
    if($Engine.ExitCode -ne 0){throw "Test engine exited with $($Engine.ExitCode)"}
}
