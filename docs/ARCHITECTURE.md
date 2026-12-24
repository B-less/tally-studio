# Architecture

| Part | Language | What it does |
|---|---|---|
| `engine/tally-engine.cpp` | C++, Direct3D 11, Media Foundation | Takes Program from graphics memory, scales and encodes it. `--gauges` reads graphics chip, graphics memory and disk load |
| `server.js` | JavaScript (Node) | Files, projects, HTTP API, controllers, FFmpeg, load readings |
| `public/studio` | JavaScript | Interface, compositor, audio, titles, replay |
| `desktop/` | JavaScript (Electron) | Windows app, output windows, engine, updates |
| `public/remote`, `android/` | JavaScript, Java | Phone controller |
| FFmpeg | C | Streaming, MP4 files, network inputs |

**Picture path.** The studio draws Program into a hidden window. That window's graphics texture goes straight to the C++ engine, which encodes it for recording and streaming. If the engine stops, both carry on with the browser's encoder and the studio says so.

**One command list.** Buttons, keys, scripts, controllers and the API all use `commands.js`. `registry.js` describes the commands for the shortcut editor.

**Interface.** `workspace.js` keeps layouts on the computer, not in projects. `history.js` undoes changes to the setup and never changes what is on air. `keys.js` holds the studio keys; a user's own shortcut always wins.

## Why this is not WPF

The brief names a C# WPF interface as a target, and also says to keep working parts. The WPF version on the `native/phase2-windows` branch can switch video, but has no sound, recording, streaming, replay or control from outside. Replacing the app with it would remove working features. To take over, it still needs: audio engine and mixer, recording, streaming, inputs other than the basic ones, titles and imports, virtual sets, replay, the API and controllers, projects in the present format, and outputs.

The interface and the compositor share one process here. If the interface crashes, the broadcast stops. Only the encoder and FFmpeg run separately.
