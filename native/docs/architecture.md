# Phase 1 architecture

## Processes and boundaries

```mermaid
flowchart TD
    W["WPF panel"] <-->|"Control JSON"| S["Local pipe server"]
    W --> R["Atomic recovery file"]
    S --> A["Camera worker"]
    S --> B["File worker"]
    A --> C["Media Foundation"]
    B --> D["FFmpeg D3D11VA"]
    C --> E["D3D11 video processor"]
    D --> E
    E --> F["Two bounded texture pools"]
    F --> G["Program swap chain"]
    T["QPC deadlines"] --> G
```

| Path | Responsibility |
|---|---|
| `engine/core.hpp` | Clock arithmetic, late-frame accounting, aspect fit, bounded ownership and message validation |
| `engine/win.hpp` | COM and handle ownership, high-resolution timer, shared engine declarations |
| `engine/main.cpp` | Program window, QPC schedule, message pump, engine lifetime |
| `engine/gpu.cpp` | Video-capable D3D11 device, multithread protection, processor views and DXGI presentation |
| `engine/camera.cpp` | First camera enumeration, progressive mode selection, surface access and raw upload |
| `engine/file.cpp` | Restricted demuxing, D3D11VA decoder, PTS pacing, EOF draining |
| `engine/engine.cpp` | Source workers, active source, state transitions and counters |
| `engine/pipe.cpp` | Per-user DACL, local pipe transport and cancellation |
| `desktop/App.xaml` and code-behind | WPF application and original visual styles |
| `desktop/MainWindow.xaml` and code-behind | Source controls, connection status, poll loop and recovery |
| `desktop/EngineClient.cs` | Connect or start, verify server executable, exchange framed JSON |
| `desktop/Project.cs` | Read and replace small versioned JSON documents |
| `scripts/build.ps1` | Pinned native dependencies, CMake, CTest and .NET publication |
| `tests/` | Core tests, Windows checks and test footage |

## Frame lifetime

The engine starts one hardware device with a multithread-protected immediate context. FFmpeg uses the same device and a recursive submission lock. Each input has one worker, one processor and three output textures. The six 1920 × 1080 BGRA8 images use about 47.5 MiB before decoder surfaces, swap buffers and driver overhead. A producer acquires a free texture, blits to it and publishes a read-only lease. The renderer holds that lease through submission of the GPU copy. The shared context orders the work. Slots in use cannot be overwritten. If a pool is exhausted the producer skips that video publication and increments its counter.

FFmpeg supplies D3D11 array textures and slice indices. The file path has no CPU pixel conversion, software fallback or GPU readback. Demuxing, compressed packets and decoder control still use the CPU. A camera may deliver a DXGI texture. Packed NV12 or YUY2 buffers supplied by a driver instead require one upload into a reusable input texture. MJPEG conversion may use an OS decoder in system memory. The UI reports the path taken. The application makes no end-to-end zero-copy claim.

The Program clock is a 60 Hz sequence of deadlines derived from a single performance-counter epoch. Movie presentation follows frame timestamps. A late monitor update skips elapsed deadlines and presents the latest available selection. Output uses a nonblocking present. Phase 1 has one monitor and no encoder or audio clock. A future encoder must take its own leases and run independently of monitor presentation. A future audio callback must never wait for this submission lock.

## Pipe contract

The engine accepts one local user client on `\\.\pipe\TallyStudio.P1.<Windows user SID>`. Its DACL grants the current user access. Remote clients are rejected. The desktop checks the server process image path before transmitting requests. The pipe carries UTF-8 JSON, one object per LF-terminated line. Maximum request length is 16,384 bytes excluding LF. IDs are positive 32-bit signed integers. The client polls every 500 ms. The engine drops an inactive pipe after three seconds. Disconnect has no effect on capture or Program. Reopen the panel or choose reconnect after a timeout.

| Request | Result |
|---|---|
| `{"v":1,"id":1,"op":"status"}` | Snapshot of engine counters, adapter and both inputs |
| `{"v":1,"id":2,"op":"camera.open"}` | Start the first camera asynchronously |
| `{"v":1,"id":3,"op":"file.open","path":"C:\\Media\\show.mp4"}` | Start a local file at its first frame |
| `{"v":1,"id":4,"op":"source.show","source":"camera"}` | Select camera or file after its first frame |
| `{"v":1,"id":5,"op":"source.close","source":"file"}` | Release the input and select black if it was active |

An open reply confirms that the worker was started. Poll for `ready` or `error` before routing. The file changes to `ended` at EOF and retains its final frame. A camera failure retains its last published frame until the operator closes or replaces the input. A valid reply has the following shape. Values are illustrative.

```json
{
  "v": 1, "id": 4, "ok": true, "error": "",
  "adapter": "GPU name", "program": "camera", "filePath": "",
  "presented": 510, "late": 1, "busy": 0,
  "camera": {"state":"ready","mode":"1920x1080 / DXGI surface","frames":211,"poolMisses":0,"detail":""},
  "file": {"state":"closed","mode":"","frames":0,"poolMisses":0,"detail":""}
}
```

Invalid commands receive `ok=false` and ID zero. Oversized lines disconnect. `presented` counts accepted present submissions. `late` counts missed clock deadlines. `busy` includes occlusion or busy driver responses. None of these counters proves a physical display cadence.

## Project format

```json
{"version":1,"camera":true,"filePath":"C:\\Media\\show.mp4","program":"camera"}
```

The WPF process saves changed input selections and routing to `%LOCALAPPDATA%\Tally Studio\Phase1\recovery.json` via a temporary file, flush and replacement with one `.bak` generation. Media stays in place. A successful reconnection reads live engine state first. If the engine is empty the panel offers recovery. Invalid versions and missing files are rejected. Reopening camera or replacing inputs requires confirmation. No secrets are fields in this schema.
