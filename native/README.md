# Tally Studio 2

Windows x64 • Phase 2 • Video switcher

**[Start here](docs/install.md)** for installation and a first cut using the two built-in moving sources. No camera or video file is needed to try the switcher. [Architecture and engine messages](docs/architecture.md) cover the rendering and control paths. [Verification](docs/verification.md) covers automated and hardware checks.

## Capabilities

- Original WPF console with GPU-fed Preview and Program, raw input thumbnails and an independent Program window. One Media Foundation camera, one FFmpeg D3D11VA video, black, Orbit and Dusk.
- Cut, Auto, manual T-bar, four editable effect presets and fade to black. Fade, wipe, slide, fly, zoom, cube, merge and an alpha stinger with an adjustable switch point.
- Eight independently timed overlays with border, size, position and motion settings. Each input has a base plus ten raw-source layers, crop and rotation with animated moves between two layouts.
- JSON project version 2 and local recovery with a backup. Phase 1 JSON opens through **Open project**. Switching and live rendering continue if the desktop panel is closed.

This is a development build. Audio, recording, streaming, replay and external control belong to later phases. The 1920 × 1080 at 60 Hz clock is a target. Measure sustained throughput on your hardware.

## Windows build and installer

Install Git, Visual Studio 2022 with Desktop development with C++, Windows SDK, CMake 3.24+, .NET 10 SDK x64 and Inno Setup 6. Read [dependency and licensing notes](docs/dependencies.md) before building or distributing. The commands use PowerShell 7 and a clean checkout. When starting inside the native folder, skip the first two lines.

```powershell
git clone --single-branch --branch native/phase2-windows https://github.com/B-less/tally-studio.git tally-phase2
Set-Location .\tally-phase2\native
$V = Join-Path $env:USERPROFILE 'tally-vcpkg-phase2'
git clone --depth 1 --branch 2026.06.24 https://github.com/microsoft/vcpkg.git $V
& "$V\bootstrap-vcpkg.bat" -disableMetrics
Add-Content "$V\triplets\x64-windows.cmake" -Value @('','set(VCPKG_BUILD_TYPE release)')
.\scripts\build.ps1 -VcpkgRoot $V -SelfContained
ctest --test-dir build\win64 -C Release --output-on-failure
.\scripts\package.ps1
Get-FileHash .\out\Installer\TallyStudio-Phase2-Setup-x64.exe -Algorithm SHA256
.\out\Phase2\Tally.Desktop.exe
```

Only modify the triplet in a fresh dedicated vcpkg clone. On later builds reuse it and start at the build script. The packaged executable and adjacent checksum are in `out\Installer`. The automated Windows build also installs to a temporary directory and runs the installed probes. [Manual development build](docs/build.md) covers the framework-dependent alternative.

## Hardware tests

Close the studio before each test. Keep the Program window visible. The camera checks open the first video device.

```powershell
.\tests\windows-smoke.ps1
.\tests\windows-smoke.ps1 -Camera
.\tests\windows-smoke.ps1 -Camera -SoakMinutes 480
```

The soak script creates a CSV of counters and process measurements. Review the trend after warm-up. It cannot certify stability by itself.
