# Phase 2 architecture

## Ownership and clock

The x64 native process owns the D3D11 device, textures, Media Foundation camera, FFmpeg file decoder, scene state and separate Program window. The window thread pumps Win32 messages. A render thread paces itself against integer QPC deadlines at 60 Hz. Camera capture, file decode and local pipe work use separate threads. Input frames are read through short shared leases on three-slot texture pools. The immediate D3D11 context is serialized across submissions.

The render thread snapshots the mix under a short lock. It can complete a timed transition or layer move even when no client is connected. A late deadline advances the cadence directly to the current tick. The missed-deadline counter is cumulative. A busy or occluded Present has a separate counter. The clock continues while the window is covered. Rendering on a separate thread removes a dependency on window message dispatch. DXGI, drivers and operating system scheduling can still block work.

Program is drawn into a 1920 × 1080 BGRA texture. The compositor samples raw camera and file textures and generates Orbit and Dusk in HLSL. Each scene draws a base, followed by up to ten layers. Layer sources are raw to prevent recursive graphs. Merge pairs matching source occurrences, interpolates their rectangles and dissolves the two scene renders. Overlay channels draw in ascending order after switching. Fade to black covers all channels. Stingers support a generated alpha sweep or numbered straight-alpha PNGs decoded once by WIC and uploaded as immutable textures. Camera samples that arrive in host memory require an initial upload. Files require a D3D11VA decoder. Normal rendering has no picture readback. Only the graphics test reads pixels to check its output.

## Console

`Tally.Desktop.exe` is a separate .NET 10 WPF application. Its own native `Tally.Monitor.dll` opens a named DXGI resource on the same adapter. The engine publishes one 1280 × 504 BGRA texture containing two 640 × 360 monitors and five 256 × 144 raw thumbnails. The DLL copies these rectangles to seven child-window swap chains. No cross-process window parenting is used. The producer and consumer alternate keyed mutex values 0 and 1 with zero-timeout acquisitions. An abandoned mutex causes a replacement surface. If no panel consumes the image, Program runs independently. A mismatch between the two default adapters can prevent monitor display.

On missed deadlines or unsuccessful presentation the engine halves its requested monitor frequency down to 5 Hz. It recovers toward 20 Hz by one step each clean second. A lack of client activity suspends monitor publication. This adjustment does not change the output clock. It cannot prevent all missed deadlines.

## Local protocol

The endpoint is `\\.\pipe\TallyStudio.P2.<Windows SID>`. The engine applies a current-user ACL and rejects remote connections. The console checks the server executable before transmitting requests. UTF-8 JSON is newline delimited and request size is bounded at 128 KiB. A request has integer `v` equal to 1, a positive `id`, an `op` and the indicated payload. Project schema version 2 is independent of the wire envelope. The isolated WARP test uses a different pipe.

| Operation | Payload |
|---|---|
| status, camera.open | None |
| file.open | Absolute drive path in `path` |
| source.close, source.show | `source` is camera or file. Direct show is retained for the hardware smoke script. |
| stinger.load | `path` to the first numbered PNG, or empty for the built-in sweep |
| mix | `body` with the action and parameters listed below |

| Action | Fields and effect |
|---|---|
| preview | input 0–4 for Black, Camera, Video, Orbit or Dusk |
| cut, auto | Swap immediately or finish the selected transition on the engine clock |
| bar | position 0–1000. Reaching 1000 swaps once and resets the bar. |
| key | index 0–3 and optional value with effect 0–7 and ms 50–10000 |
| black, blackTime | ms for toggle or duration edit |
| point | value 1–99 for the stinger cut percentage |
| overlay | index 0–7 and a complete overlay value |
| layer | input, index 0–9 and a layer value with enabled, source and two boxes |
| move | input, layoutB boolean and ms |
| validate, restore | value containing the complete mixer configuration |

```json
{"v":1,"id":11,"op":"mix","body":{"action":"preview","input":4}}
{"v":1,"id":12,"op":"mix","body":{"action":"key","index":2,"value":{"effect":5,"ms":800}}}
{"v":1,"id":13,"op":"mix","body":{"action":"auto"}}
```

Replies contain the request ID, ok, error, mix configuration, transition progress, automatic state, camera and file state, monitor texture name, file paths and engine counters. Invalid parameters return an error. The console polls state about every 135 ms and coalesces T-bar requests. A source thumbnail always represents its raw feed. Preview shows the cue with its layers. Program includes downstream overlays and blackout.

## Files and persistence

| Directory | Responsibility |
|---|---|
| engine | Win32, D3D11, HLSL, switcher state, media readers, pipe and monitor bridge |
| desktop | WPF console, inspectors, IPC client and JSON recovery |
| tests | Portable C++, Windows graphics, installed console and hardware checks |
| scripts | Windows build and per-user Inno Setup package |
| docs | Setup, licensing, verification and protocol |

The panel writes settled settings to `%LOCALAPPDATA%\Tally Studio\Phase2\recovery.json` after a short debounce. A same-directory replacement keeps a .bak file. The panel flushes pending settings on normal exit. Recover asks before reopening saved sources. Media stays external. Projects remember target layouts and overlay states, not transient animation fractions, manual T-bar position, clip playback time or camera frames. A panel crash can lose recent unsaved edits. A running engine remains the authoritative state on reconnect.
