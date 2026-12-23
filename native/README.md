# Tally Studio • Phase 1

A Windows x64 video engine with an independent WPF control panel. The engine can open the first camera and one movie concurrently. Its Program window displays one selected source at a time. The working format is 1920 × 1080 progressive SDR at a nominal 60 Hz. The application starts on black.

This source edition is independent of the previous web implementation. No existing project files, reference photos, third-party product artwork, vendor binaries or credentials are bundled. The 12-second test movie contains a generated moving test pattern.

## Build on Windows

Use 64-bit Windows 11 with Media Foundation, current GPU drivers, hardware D3D11 video processing and D3D11VA decoding. An N edition needs the matching Media Feature Pack. For camera tests, enable desktop camera access in Windows privacy settings.

Install Visual Studio 2022 17.14 with the Desktop development with C++ workload, MSVC v143 x64 and a current Windows SDK, Git, CMake 3.24+ and the x64 .NET 10 SDK. Use the .NET CLI for WPF. The build script uses the Visual Studio 2022 generator only for the C++ targets. Read [dependencies and licensing](docs/dependencies.md) before building or distributing.

Extract to a short local path such as `C:\src\Tally-Studio-Phase1`. Run the following from that folder in PowerShell. The dedicated vcpkg path should be unused on the first run. No administrator rights are required for this checkout.

```powershell
$Vcpkg = Join-Path $env:USERPROFILE 'tally-vcpkg-2026-06-24'
git clone --depth 1 --branch 2026.06.24 https://github.com/microsoft/vcpkg.git $Vcpkg
& "$Vcpkg\bootstrap-vcpkg.bat" -disableMetrics
powershell.exe -NoProfile -File .\scripts\build.ps1 -VcpkgRoot $Vcpkg
```

The first build fetches and compiles FFmpeg. Reuse the final build command with the same checkout for subsequent builds. Keep the whole `out\Phase1` folder together. If script execution is restricted, follow the individual commands in [manual build](docs/build.md).

## First run

```powershell
.\out\Phase1\Tally.Desktop.exe
```

1. The control panel attaches to an existing engine or launches its sibling executable. Leave the separate Program window visible.
2. Choose **Open video** and select `tests\motion.mp4`. Playback starts when the file opens. Once the first frame is available, choose **Send to Program**. At end of file the final frame remains available. Open the clip again to restart it.
3. Choose **Open first camera**. Wait for a format and increasing frame count. Choose **Send to Program** on the camera row. Closing a selected input returns Program to black.
4. Use **Save as** to write a version 1 project. **Open project** and **Recover** ask before replacing sources. Recovery restarts a movie from the beginning and reopens the first enumerated camera. It does not resume the exact frame or identify a physical camera by serial number.
5. Close the control panel. The engine and any opened camera continue to operate. Launch the panel again to reconnect. **Close the Program window to stop the engine and release capture.**

## Tests

Run after building, with both applications closed. Permit camera use only for the optional camera runs.

```powershell
ctest --test-dir .\build\win64 -C Release --output-on-failure
powershell.exe -NoProfile -File .\tests\windows-smoke.ps1
powershell.exe -NoProfile -File .\tests\windows-smoke.ps1 -Camera
powershell.exe -NoProfile -File .\tests\windows-smoke.ps1 -Camera -SoakMinutes 480
```

See [verification and remaining work](docs/verification.md) for acceptance criteria, manual crash checks and actual results. See [architecture and messages](docs/architecture.md) for all file roles and the pipe contract.

## Scope

The control panel exposes source routing only. Preview, transitions and layers begin in Phase 2. Phase 1 is video-only. Audio continuity, encoding, credentials, stream destinations, controllers, scheduled tasks and installers are outside this build. The four-camera, 4K, A/V sync and eight-hour targets are unverified.
