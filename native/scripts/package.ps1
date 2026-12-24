[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$Root=Split-Path $PSScriptRoot -Parent
$Payload=Join-Path $Root 'out\Phase2'
$Release=Join-Path $Root 'out\Installer'
$Setup=Join-Path $Release 'TallyStudio-Phase2-Setup-x64.exe'
function Invoke-Probe([string]$Path,[string]$ArgumentLine) {
    $child=Start-Process -FilePath $Path -ArgumentList $ArgumentLine -WorkingDirectory (Split-Path $Path -Parent) -PassThru
    if (!$child.WaitForExit(120000)) {throw "Timed out while testing $Path"}
    if ($child.ExitCode -ne 0) {throw "$Path failed with code $($child.ExitCode)"}
}
if (!(Test-Path (Join-Path $Payload 'coreclr.dll'))) {throw 'Publish with -SelfContained before packaging.'}
$VsWhere=Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft Visual Studio\Installer\vswhere.exe'
$VS=& $VsWhere -latest -products '*' -version '[17.0,18.0)' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (!$VS) { throw 'Visual Studio 2022 C++ runtime files unavailable.' }
$CRT=Get-ChildItem "$VS\VC\Redist\MSVC\*\x64\Microsoft.VC143.CRT" -Directory | Sort-Object FullName -Descending | Select-Object -First 1
if (!$CRT) { throw 'MSVC x64 runtime unavailable.' }
Get-ChildItem $CRT.FullName -Filter '*.dll' | Copy-Item -Destination $Payload -Force
Copy-Item (Join-Path $Root 'tests\motion.mp4') -Destination $Payload -Force
Copy-Item (Join-Path $Root 'docs\dependencies.md') -Destination $Payload -Force
Copy-Item (Join-Path $Root 'docs\install.md') -Destination $Payload -Force
Get-ChildItem $Payload -Recurse -Filter '*.pdb' | Remove-Item
$ISCC=Join-Path ([Environment]::GetFolderPath("ProgramFilesX86")) "Inno Setup 6\ISCC.exe"
if (!(Test-Path $ISCC)) { $ISCC=(Get-Command ISCC.exe -ErrorAction Stop).Source }
if (!$ISCC) { throw 'Install Inno Setup 6 and add ISCC.exe to PATH.' }
& $ISCC /Qp (Join-Path $PSScriptRoot 'tally.iss')
if ($LASTEXITCODE -ne 0) {throw 'Inno Setup failed.'}
if ($env:GITHUB_ACTIONS -eq 'true') {
    $Destination=Join-Path $env:RUNNER_TEMP 'TallySmoke'
    Invoke-Probe $Setup ('/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP- /DIR="' + $Destination + '"')
    foreach ($Name in 'Tally.Engine.exe','Tally.Desktop.exe') {
        $File=Join-Path $Destination $Name
        if ((Get-FileHash $File).Hash -ne (Get-FileHash (Join-Path $Payload $Name)).Hash) {throw "Installer mismatch for $Name"}
        Invoke-Probe $File '--self-test'
        Write-Host "Installed $Name passed startup check"
    }
    & (Join-Path $Root 'tests\installed.ps1') -Destination $Destination
    Invoke-Probe (Join-Path $Destination 'unins000.exe') '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART'
}
$Hash=(Get-FileHash -Algorithm SHA256 -LiteralPath $Setup).Hash.ToLowerInvariant()
"$Hash  $(Split-Path $Setup -Leaf)" | Set-Content -Encoding ascii "$Setup.sha256"
Write-Host "Setup SHA256 $Hash"
