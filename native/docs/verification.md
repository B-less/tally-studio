# Phase 2 verification

## Repeatable checks

Use the build commands in [the project README](../README.md). The Windows workflow in `.github/workflows/native-windows.yml` stops on a failed compile, test or installer probe. Check the run for the exact commit before relying on an artifact.

| Test | Coverage |
|---|---|
| clock, framing | Integer deadlines through eight simulated hours, aspect fit and invalid geometry |
| pool, concurrency | Held leases, bounded allocation, 100,000 publications and reader consistency |
| protocol | Request shape, invalid operations, size and local path checks |
| buses | Cut, T-bar endpoints, interrupted blackout, Auto completion and monitor throttling |
| layers | Ten slots, A/B movement, reversal and duplicate-source matching for Merge |
| overlays | Eight independently configured channels and interrupted motion |
| projects | All effect IDs, nested wire round trip, invalid crop and bounds checks |
| gpu_pixels | Compiled HLSL rendered by WARP. Checks RGB and alpha on actual output pixels, transition directions, generated graphics, layer 10, overlay 8 and blackout |
| installed probes | Install into a temporary directory, check the binary hashes, load the installed runtime, construct WPF and run the separate console and engine checks before removal |

The WARP mode is for isolated tests only. It does not open real camera or video devices. Readback of the program texture exists only in the graphics test executable. A passing test does not establish the visual quality of every frame, actual display timing or hardware throughput.

## On a Windows production machine

1. Log the GPU, driver, display refresh rate, Windows build and version of this package. Keep Program visible for cadence measurements. After startup, compare the change in missed deadlines and busy counts over a minute. Move the output window, minimize it and check the counters separately. A requested 60 Hz is independent of camera frame rate.
2. Follow [Quick start](install.md). Check that clicking a source changes Preview only. Cut twice. Run all four presets and configure each remaining effect. Pause the T-bar at half, return to zero, then complete a full move. Try Auto from halfway. Verify switching occurs exactly once. Toggle blackout twice with all eight channels active.
3. Import a numbered transparent PNG sequence. Check that an invalid sequence leaves the previous stinger usable. Set the switch percentage to a fully opaque frame. For a merge, place Dusk in a small rectangle on Orbit, cue Dusk and transition using Merge. Check the matching image expands toward the full frame.
4. In **Layers**, set slot 10 to Visible. Rotate, crop, move and resize it. Make layouts A and B distinct and use both move keys. Verify layering order by overlapping channels 1 and 8. Test differing entry and exit durations. Check that the file and camera still work after changing scenes.
5. Run the hardware smoke script from the README. Confirm real D3D11VA decode of the bundled moving clip and the selected camera mode. Confirm motion, orientation, color, signal loss and recovery after a disconnection. Some devices return host-memory samples. Test a corrupt file and an unavailable camera.
6. Close only the desktop panel, verify visible motion continues and launch it again. On a test system repeat with Task Manager ending only Tally.Desktop.exe. Check that the desktop shows current engine settings and counters. Save a project, close both processes and test Recover. Try version 1 JSON, missing media, invalid layouts and a damaged recovery file with a valid backup.
7. For a real eight-hour run, use the 480-minute camera script from the README. Keep the test output visible. Inspect private bytes, handles, frame progress, pool misses, missed deadlines and busy counts after warm-up. Measure dedicated GPU memory separately. The CSV does not certify a flat trend.

## Limits

Production requires a D3D11 hardware video device, same-adapter resource sharing, square-pixel progressive SDR video and a supported hardware decoder. Use H.264 8-bit 4:2:0 MP4 as a baseline. Device removal can stop the engine. Driver shutdown may stall. Maximizing the independent output on a non-16:9 screen can stretch it. No HDR, seeking, looping, explicit multi-adapter selection or automatic GPU recovery is implemented. Program is a local window. 4K, four cameras, audio synchronization, eight-hour stability and production performance require separate validation.
