[CmdletBinding()]
param([string]$File=(Join-Path $PSScriptRoot 'motion.mp4'),[switch]$Camera,
      [ValidateRange(0,1440)][int]$SoakMinutes=0)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$Root=Split-Path $PSScriptRoot -Parent
$Exe=Join-Path $Root 'out\Phase2\Tally.Engine.exe'
$File=(Resolve-Path $File).Path
$PipeName='TallyStudio.P2.'+[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
if(Get-Process -Name Tally.Engine -ErrorAction SilentlyContinue) { throw 'Close your existing engine before running this isolated test.' }
if ($SoakMinutes -gt 0 -and !$Camera) { throw 'Use -Camera with -SoakMinutes for a continuous source.' }
$Child=Start-Process -FilePath $Exe -WorkingDirectory (Split-Path $Exe -Parent) -PassThru
$script:Seq=0
$script:Conn=$null
function Open-TestConnection {
    $script:Conn=[System.IO.Pipes.NamedPipeClientStream]::new('.',$PipeName,[System.IO.Pipes.PipeDirection]::InOut,[System.IO.Pipes.PipeOptions]::Asynchronous)
    $script:Conn.Connect(12000)
    $Utf=[System.Text.UTF8Encoding]::new($false)
    $script:Writer=[System.IO.StreamWriter]::new($script:Conn,$Utf,4096,$true)
    $script:Writer.AutoFlush=$true
    $script:Reader=[System.IO.StreamReader]::new($script:Conn,$Utf,$false,4096,$true)
}
function Send-TestRequest([string]$Op='status',[string]$Arg='') {
    $script:Seq++
    $Message=@{v=1;id=$script:Seq;op=$Op}
    if ($Op -eq 'file.open') {$Message['path']=$Arg}
    elseif ($Arg) {$Message['source']=$Arg}
    $script:Writer.WriteLine(($Message | ConvertTo-Json -Compress))
    $Line=$script:Reader.ReadLineAsync()
    if (!$Line.Wait(10000)) {throw "Timeout on $Op"}
    $Reply=$Line.Result | ConvertFrom-Json
    if (!$Reply.ok -or $Reply.id -ne $script:Seq) {throw "Command failed on $Op"}
    return $Reply
}
function Wait-TestInput([string]$InputName) {
    for ($i=0;$i -lt 120;$i++) {
        $Response=Send-TestRequest
        $Source=$Response.$InputName
        if ($Source.state -eq 'error') {throw $Source.detail}
        if ($Source.frames -gt 0) {return $Response}
        Start-Sleep -Milliseconds 100
    }
    throw "No frames for $InputName"
}
try {
    Open-TestConnection
    $Initial=Send-TestRequest
    if ($Initial.program -ne 'black') {throw 'Initial output must be black.'}
    $null=Send-TestRequest 'file.open' $File
    $State=Wait-TestInput 'file'
    if ($State.file.mode -notmatch 'D3D11VA') {throw 'Missing hardware path'}
    $Showing=Send-TestRequest 'source.show' 'file'
    if ($Showing.program -ne 'file') {throw 'Cannot route file'}
    $script:Conn.Dispose()
    Start-Sleep -Milliseconds 1000
    Open-TestConnection
    $Next=Send-TestRequest
    if ($Next.program -ne 'file' -or $Next.presented -le $Showing.presented) {throw 'Program stopped on disconnect. Keep Program visible.'}
    if ($Next.file.frames -le $Showing.file.frames) {throw 'Use the bundled motion clip or a longer video.'}
    if ($Camera) {
        $null=Send-TestRequest 'camera.open'
        $State=Wait-TestInput 'camera'
        $State=Send-TestRequest 'source.show' 'camera'
        if ($State.program -ne 'camera') {throw 'Cannot route camera'}
        Write-Host $State.camera.mode
        $Report=Join-Path $Root ("soak-"+(Get-Date -Format yyyyMMdd-HHmmss)+".csv")
        $Deadline=[DateTime]::UtcNow.AddMinutes($SoakMinutes)
        $Last=$State.camera.frames
        do {
            if ($SoakMinutes -gt 0) {Start-Sleep -Milliseconds 950} else {Start-Sleep -Milliseconds 1200}
            $State=Send-TestRequest
            if ($State.camera.state -ne 'ready' -or $State.camera.frames -le $Last) {throw 'Camera stalled'}
            $Last=$State.camera.frames
            if ($SoakMinutes -gt 0) {
                $Child.Refresh()
                [pscustomobject]@{utc=[DateTime]::UtcNow.ToString('o');frames=$Last;presented=$State.presented;
                   late=$State.late;busy=$State.busy;poolMisses=$State.camera.poolMisses;
                   privateBytes=$Child.PrivateMemorySize64;handles=$Child.HandleCount} | Export-Csv $Report -Append -NoTypeInformation
            }
        } while ([DateTime]::UtcNow -lt $Deadline)
        $null=Send-TestRequest 'source.close' 'camera'
        if ($SoakMinutes -gt 0) {Write-Host "Inspect memory trend in $Report"}
    }
    $Final=Send-TestRequest 'source.close' 'file'
    if ($Final.program -ne 'black') {throw 'Final output must be black'}
    Write-Host 'Windows smoke checks passed.'
} finally {
    if ($null -ne $script:Conn) {$script:Conn.Dispose()}
    $Child.Refresh()
    if (!$Child.HasExited) {
        $null=$Child.CloseMainWindow()
        if (!$Child.WaitForExit(10000)) {Write-Warning "Close test engine $($Child.Id) manually."}
    }
    $Child.Dispose()
}
