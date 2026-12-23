# Phase 1 verification

## Observed during implementation

| Check | Result |
|---|---|
| CMake, Ninja and GNU C++ 14.2, Release mode, Linux | All five CTest groups passed. |
| AddressSanitizer and UndefinedBehaviorSanitizer | Each group passed five runs with leak detection disabled. LeakSanitizer itself failed to start in this environment. No leak conclusion is possible. |
| C++ engine translation units | Compiled individually into six x86-64 Windows COFF objects with Zig 0.14.1's Clang and MinGW headers, nlohmann JSON 3.12.0 and upstream FFmpeg 8.1.2 headers. The header check used local little-endian x64 AV configuration macros. No Windows executable was linked. |
| WPF and PowerShell | C# and PowerShell syntax trees parsed without errors. XAML and project XML were well formed. No Microsoft C# compiler, WPF XAML compiler or PowerShell runtime was available. |
| Test media | FFprobe reported H.264 1280 × 720, 30 frames per second, 360 frames and 4:2:0. FFmpeg decoded the file on Linux. The Windows GPU route remains untested. |

The timing test checks absolute deadlines through eight simulated hours. It does not run for eight hours. The pool tests exercise bounded allocation, held leases and 100,000 concurrent publications. The protocol tests check valid commands, version, size limits, source names and rejection of URL and UNC paths. Frame geometry tests check landscape, portrait, 4:3 and invalid dimensions.

## Windows acceptance sequence

1. Run the README build commands. Confirm all five tests pass, the desktop publishes, the DLLs are copied and both applications launch. Record the Windows version, GPU, driver, camera mode and display refresh rate.
2. With the applications closed, run the basic Windows smoke script. It starts an isolated engine, routes the included clip, detaches and reconnects. Its checks require D3D11VA frames and advancing presentation counts. Closing the temporary Program window is part of script cleanup. The script does not terminate an existing studio.
3. Repeat with `-Camera`. Check whether the reported camera path is a DXGI surface or an upload. Inspect the moving picture for correct orientation, black levels and chroma. Record the negotiated resolution. A visible 60 Hz window can repeat a 30 fps camera frame twice.
4. Run the WPF panel and route the camera. In Task Manager end only Tally.Desktop.exe. Verify visible motion continues for 60 seconds. Start the panel again and confirm its Program label and cumulative counters match the running engine. No duplicate engine should appear.
5. Save a project with a clip and the camera enabled. Close Program, relaunch the panel and verify the recovery prompt appears before opening the camera. Test recovery, a project with an unsupported version, a moved clip, and a damaged recovery file with a valid backup. Check that a known missing file is reported before replacing active sources.
6. Unplug a test camera, try a corrupt file, and try an unsupported codec. Expect a visible source error. Verify the other source can still be selected. Capture-driver recovery can vary. Verify that the camera is released after closing Program.
7. For an eight-hour soak, use `-Camera -SoakMinutes 480`. Leave the window visible with Windows sleep disabled for the test. Inspect the generated CSV for persistent growth after warmup in private bytes or handles, stalled frames, missed deadlines, pool misses and busy presents. Measure dedicated GPU memory separately using Windows Performance Monitor or GPUView. The script checks capture progress and records samples. It cannot certify a flat memory trend on its own.

## Unverified or limited

- No Windows SDK build, import-library link, runtime DLL loading, WPF launch, project restore, named-pipe handshake, camera, GPU decode, live output or soak was executed on Windows.
- A hardware device with video processing is required. No WARP or CPU file decoding fallback is implemented. A device removal can terminate the engine. An unresponsive camera driver can delay shutdown.
- The clock targets 1080p60. The message loop can be delayed by modal window moves and resizes. Display refresh, occlusion and the desktop compositor affect observed cadence. Avoid moving or maximizing Program during a measurement. Maximizing can stretch the displayed image on a non-16:9 screen.
- This build targets progressive SDR sources with square pixels. Use ordinary local H.264 MP4, 8-bit 4:2:0, for the baseline. It does not implement HDR tone mapping, rotated-file metadata, non-square pixel correction, seeking, looping, audio, automatic adapter selection or signed distribution.
- Multi-camera throughput, 4K delivery, A/V drift and the full eight-hour reliability requirement remain unverified. Additional phases require separate acceptance tests.
