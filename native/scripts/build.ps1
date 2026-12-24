[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$VcpkgRoot,[switch]$SelfContained)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
function Invoke-Checked([string]$Tool,[string[]]$Arguments) {
    & $Tool @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Tool exited with code $LASTEXITCODE" }
}
$Root = Split-Path $PSScriptRoot -Parent
$VcpkgRoot = (Resolve-Path $VcpkgRoot).Path
$Native = Join-Path $Root 'build\win64'
$Out = Join-Path $Root 'out\Phase2'
$Platform = Join-Path $VcpkgRoot 'installed\x64-windows'
$Toolchain = Join-Path $VcpkgRoot 'scripts\buildsystems\vcpkg.cmake'
$Vcpkg = Join-Path $VcpkgRoot 'vcpkg.exe'
if (!(Test-Path $Vcpkg)) { throw 'Bootstrap vcpkg first.' }
if (!(Get-Command dotnet -ErrorAction SilentlyContinue)) { throw 'Install the x64 .NET 10 SDK.' }
if (!(dotnet --list-sdks | Where-Object {$_ -match '^10\.'})) { throw 'A .NET 10 SDK was not found.' }
$Tag = git -C $VcpkgRoot describe --tags --exact-match HEAD
if ($LASTEXITCODE -ne 0 -or $Tag -ne '2026.06.24') {throw 'Use a dedicated vcpkg 2026.06.24 checkout.'}
Push-Location $Root
try {
    Invoke-Checked $Vcpkg @('install','ffmpeg[core,avcodec,avformat]:x64-windows','nlohmann-json:x64-windows','--disable-metrics')
    Invoke-Checked 'cmake' @('-S','.','-B',$Native,'-G','Visual Studio 17 2022','-A','x64',"-DCMAKE_TOOLCHAIN_FILE=$Toolchain",'-DVCPKG_TARGET_TRIPLET=x64-windows','-DVCPKG_MANIFEST_MODE=OFF')
    Invoke-Checked 'cmake' @('--build',$Native,'--config','Release','--parallel')
    Invoke-Checked 'ctest' @('--test-dir',$Native,'-C','Release','--output-on-failure')
    $FullRuntime=if ($SelfContained) {'true'} else {'false'}
    Invoke-Checked 'dotnet' @('publish','desktop\Tally.Desktop.csproj','-c','Release','-r','win-x64','--self-contained',$FullRuntime,'-o',$Out)
    Copy-Item -LiteralPath (Join-Path $Native 'Release\Tally.Engine.exe') -Destination $Out -Force
    Copy-Item -LiteralPath (Join-Path $Native 'Release\Tally.Monitor.dll') -Destination $Out -Force
    # The toolchain copies transitive imports to the native target directory.
    Get-ChildItem (Join-Path $Native 'Release') -Filter '*.dll' | Copy-Item -Destination $Out -Force
    foreach ($Lib in @('avcodec','avformat','avutil')) {
        $Files = @(Get-ChildItem (Join-Path $Platform 'bin') -Filter "$Lib*.dll")
        if (!$Files.Count) {throw "Missing dynamic library $Lib"}
        $Files | Copy-Item -Destination $Out -Force
    }
    foreach ($Package in @('ffmpeg','nlohmann-json')) {
        Copy-Item -LiteralPath (Join-Path $Platform "share\$Package\copyright") -Destination (Join-Path $Out "$Package-notices.txt") -Force
    }
    Write-Host "Built $Out\Tally.Desktop.exe"
} finally { Pop-Location }
