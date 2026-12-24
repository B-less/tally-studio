# Tally Studio

A live production studio that runs on this computer, with a phone/tablet controller and remote guests.

The hardware-style **Tally Switcher** is a separate app (in the `TallySwitcher` folder next to this one). It finds this studio over Wi-Fi and controls it. See its README.

## Start
Install with `TallyStudio-Setup-2.2.0.exe`, or run `TallyStudio-Portable-2.2.0.exe` without installing. Then open **Tally Studio** from the Start menu or the desktop. It is a normal Windows app: one window with the studio, menus, and its own windows for External output, multiview and the vertical output. Closing the window stops the studio (it asks first if you are recording or streaming).

- **Your files:** settings (`config.json`), media, recordings and projects are kept in `C:\Users\<you>\Tally Studio`. **File** opens each folder. To keep them on another disk, set the Windows environment variable `TALLY_DATA` to a folder there and restart the app.
- **Phones and tablets:** **Connect > Phones, Tablets and Switchers** shows the addresses. If Windows Firewall would block phones (it does when your Wi-Fi is set to Public), Tally Studio offers to allow them when it starts; you can also use **Connect > Allow Phones Through Windows Firewall**. The rule is for Tally Studio's ports (8088 and 8443), only from your own network, so it keeps working for the portable app, which runs from a new folder every time.
- **Screen share** opens a picker for a whole screen (with its sound) or one window.

To build the app here: `npm install`, then `npm run app` to try it or `npm run dist` for the installer and portable .exe in `dist-app/`.

Without the app, the studio also runs as a plain server: `start.bat` or `node server.js` (then open http://localhost:8088/studio/ in Chrome or Edge), or `node build-exe.js` for a single console `TallyStudio.exe` that keeps its files next to itself.

## Controller on Android, iPad and iPhone
The studio runs on the PC. Phones and tablets control it over Wi-Fi with **Tally Remote**: switching, T-bar, transitions, overlays, audio, titles, media, record/stream, replay and tally lights.

- **Android:** install `TallyRemote.apk` (from GitHub, see below, or build it in `android/`). It finds the studio on the Wi-Fi by itself and goes straight back to it next time. **Tally light** turns the screen red (on air) or amber (Preview) for one camera; **Back** returns to the studio list. Android asks you to allow installing apps from your browser or file manager the first time.
- **iPad and iPhone:** open `http://<PC address>:8088/remote/` in Safari (the address is in the studio's Connect window), tap **Share**, then **Add to Home Screen**. It opens full screen with its own icon, like an app.
- Any other phone, tablet or computer: open the same address in a browser.

## Building on GitHub
`.github/workflows/build.yml` builds the Tally Studio installer, the portable app and `TallyRemote.apk` on every push to `main`. To build the APK here instead: `cd android` then `gradlew assembleRelease` (needs Java 17+ and the Android SDK).

### Updates

The installed app updates itself. It looks for a new version when it starts and every four hours, downloads only what changed, and shows **Update ready: restart** in the bottom line of the studio. Press it, or close the app when you are done: it is installed then. It never checks or downloads while you stream or record, and never restarts by itself. **Help > Check for Updates** looks right away. The portable app only tells you there is a new version. Phones need no update: the controller comes from the studio.

Every push to `main` is built and published as a release of this repository, with the next version number. The apps download from there without signing in, so the repository must stay public: if it is made private, installed apps stop finding updates.

**FFmpeg comes with the Windows app** (installer and portable), so there is nothing else to install. It does the streaming, MP4 recording and network inputs. The build copies FFmpeg 9.0.2 from this PC if it is the exact same file, and otherwise downloads it from GitHub and checks its checksum (`get-ffmpeg.js`). To use another FFmpeg, put its full path in `config.json` as `"ffmpeg"`. Running `node server.js` or the console .exe without `vendor/ffmpeg` uses the FFmpeg on PATH.

FFmpeg is a separate program under the GNU GPL v3. Its licence and source link are installed next to it in `resources\ffmpeg`; keep them there if you share the app.

## The studio window
- **Top:** Preview (amber) and Program (red). Between them: Cut, Auto, four quick transitions, the transition and its length in milliseconds, Play in, Black and the T-bar. The small arrow beside a quick transition changes it. Phones use the same colours.
- **Overlay row:** the eight overlay channels, each with its input's name and a cog. Red with ON means on air. Shift skips the fade; right-click empties a channel.
- **Middle:** the inputs beside the audio mixer. Click a tile for Preview, double-click it for its settings, right-click to fold it to a strip. Each tile has Cut, Go, playback and overlays 1-8; the three dots hold rename, duplicate, replace, category and remove. Search by name or number, show one kind of input, or sort inputs into your own categories. Seeing fewer tiles never changes what is on air.
- **Bottom:** Add input; record, stream, external output and MultiCorder, each with its settings; the Transitions, Replay and Overlay drawers; draw, scopes, snapshot and Lock. The line underneath shows real readings; click it for more. N/A means Windows gives no reading.
- **Workspaces:** Standard, Compact, Audio, Sports replay, Graphics, Multi-monitor and Custom. Drag the line under the screens, the mixer's edge or the tile size to change one; the arrow beside the list puts it back. Layouts stay on this computer and are not part of a project.
- **Lock** stops clicks and keys on this screen; controllers keep working. Hold it to unlock.
- **Undo and redo** (Ctrl+Z, Ctrl+Y) change the setup, never what is on air.
- **Studio keys:** Automate > Studio keys changes any built-in key, warns when two are the same, and exports or imports them. Your own shortcuts always win.

More: [feature comparison](docs/FEATURE-COMPARISON.md), [test results](docs/TEST-RESULTS.md), [known limitations](docs/KNOWN-LIMITATIONS.md), [what changed for operators](docs/MIGRATION.md), [architecture](docs/ARCHITECTURE.md), [screenshots](docs/screenshots).

## The canvas
Press **C**, click **Canvas** at the top, or click **Edit** above Preview. Choose what to edit in the list at the top left:
- **Titles:** click any piece to move, resize, turn, recolour or retype it. Add text, boxes, circles, images, clocks, timers and tickers. A ready-made title becomes a free design at the first edit. Text linked to a field (name, score, timer) still updates from the controller and the API.
- **Countdowns and tickers in a design:** each one has its own controls on the canvas, on the input tile, in the input's settings and on the controller: Start, Stop, Reset and the time for a countdown; Pause, speed and text for a ticker. A second countdown runs on its own.
- **Scenes:** drag and resize up to 10 layers.
- **vMix titles:** click any part to move, resize, turn, recolour, hide, copy or retype it, or change its font. **Whole title** in the list moves and resizes everything together. With nothing chosen you can change each colour everywhere at once, play the entrance, or put the design back as it came. Your own texts, boxes, pictures, clocks and placeholders can be added on top. The title's entrance and exit keep working, and the vMix file itself is never changed.
- **Virtual sets:** move, resize, crop, mirror, hide or reorder the presenter, the screens and the desk, choose what each one shows, add more inputs, and set, add or delete camera shots. The backdrop is locked until you unlock it.
- **Zoom the view:** use **-** and **+**, or hold Ctrl and turn the mouse wheel. This does not change what is on air.
- **Cameras, videos, images:** drag to frame, corners to zoom, blue side handles to crop.
- **Layered virtual sets:** Add input > Virtual studio can bring in sets in the vMix format, from vMix on the same computer or from a folder. People sit behind the desk, videos play on the studio's screens, and the camera glides between shots with the buttons on the tile (Shift: cut) or `SetShot` in the API. The sets are copied to the `sets` folder in the data folder and are not part of this repository; check that their licence allows use outside vMix.
- **vMix titles:** Add input > Title > vMix titles brings in GT (.gtzip) and older XAML titles, from vMix on the same computer, a folder or single files. Texts, pictures and the clock or countdown can be changed in the input's settings, on the phone's Titles tab, or with `SetText` (Field = the text's name). In an overlay a title uses its own entrance and exit, and its own animation when a text changes on air. The titles are copied to the `titles` folder in the data folder and are not part of this repository; check that their licence allows use outside vMix. QR codes need your own picture.
- **T-bar:** pull it across for a transition by hand. It goes back to its start when the transition is done, here and on the phone.
- **Overlay buttons:** red is on air; anything else is off. A small dot between Preview and Program marks an overlay that is off but still has an input loaded, ready to show again. Right-click the button to empty it.
- **Overlays on Program:** place and size each overlay set to Placed.

Changes are live, so a red label warns you when the thing you are editing is on air. Ctrl+Z undoes, Ctrl+Y redoes, arrow keys nudge.

## Adding inputs

**Add input** (or **A**) lists every kind of input on the left, with a search box. The right side shows what you can add: files already in your media folder, colours, or the title designs.

- **Title designs:** 25 ready-made lower thirds, tickers, scoreboards, timers, full-screen cards and social graphics, plus two blank ones. **Add** uses one as it is; **Add and edit** opens it on the canvas.
- **Video delay:** program or another input, 0.5 to 60 seconds late. The frames are kept as compressed video, encoded by the graphics chip where possible, so a long delay needs little memory. An input's sound can be delayed with it; program is delayed without sound, because its own sound would come back into the mix.
- **Photo slideshow:** many photos with a crossfade, a slow zoom, seconds per photo, shuffle, and Play, Prev and Next on the tile.

## Drawing on the picture

Press **D** or click **Draw**, then draw on Program with a pen, highlighter, line, arrow, circle or box. Drawings are part of the recording and the stream. **Ctrl+Z** undoes, **Delete** clears and **Esc** finishes. They can fade away by themselves, or clear when another input goes on air.

## Virtual studios

**Add Input > Virtual studio** has 18 ready-made sets: a news desk, talk show, theatre, concert hall, bar, lounges and more. Choose who is in front, and Tally adds the set and a scene with that input on it. With a green screen behind them, tick the box and they stand in the set; without one, they appear in a window. Move or resize them with **Canvas**. The pictures come from Poly Haven and are CC0, so they are free for any show, without credit (`public/sets/LICENSE.txt`).

## Videos from a web address

In **Add Input > Video file** or **Audio file**, paste the address of the file (usually ending in .mp4, .webm or .mp3). **Add link** plays it over the internet and picks up again if the connection drops; **Download and add** saves it to the media folder first, which is safer for a live show. Input settings and playlists take links too. Dropbox and Google Drive share links are turned into direct ones, and .m3u8 links are added as a network stream. YouTube, Vimeo, Facebook and similar links open a web page, not a video file, so add those as a **Web browser** input.

## Web browser input

**Add Input > Web browser** (desktop app only) shows any web page live, with its sound in the mixer: scores, maps, chat, donation alerts or web videos. In its settings, **Click and type in the page** opens the page in its own window so you can sign in, press play or scroll; closing that window leaves the page running. Sign-ins are remembered, separately from the rest of the app. Pages can't use the camera or microphone or download files. To see through a page's plain background, use **Chroma key**.

## Picture placeholders

Titles can have reserved places for a logo, thumbnail, photo, sponsor, QR code, banner, product or background. Add them on the canvas under **Picture placeholders**, or start from **Add Input > Title > With pictures**. Fill one by double-clicking it, dropping a picture on it, or from the title's settings. An empty placeholder is a labelled frame in the studio and is never shown on air.

## Instant replay

Records up to four angles all the time (up to 1080p, with sound) and plays the last seconds, or any saved event, at any speed. A clip always plays to its end, however slow. **In** and **Out** save an event to the `replays` folder; events stay with the project, play one after the other with **Play all as highlights**, and **Save video** makes an MP4 in the media folder. Automatic picture size drops when the computer can't keep up. While a replay is on air, the Program angle records the input the show goes back to, so a replay never contains another replay.

## Input settings

Click the cog on a tile. The input's picture stays in view on the right, with playback controls and a sound meter, while you work through the tabs: source, picture, colour correction, chroma key, audio, PTZ and automation, whichever apply. An orange dot marks a tab that is in use. The bar at the top turns green, with a warning, while the input is on air, because changes show straight away. Every slider has a box for an exact value; double-click a slider to reset it. **FX** in the audio mixer opens the Audio tab.

## Videos stop when they leave Program

When a video, playlist, audio file or photo slideshow goes off air, it stops, and so does its sound. During a transition it keeps playing until the transition ends. It carries on while it is still on air in an overlay or a scene. Cameras, screen shares, guests and network streams are live and never stop. To keep one playing off air, for example a looping background, turn off **Stop when it leaves Program** in its settings.

A video starts from the beginning the next time it is taken, unless you turn off **Start from the beginning when taken on air**. You can still press Play on a video in Preview to check it; if you then take it, it carries on from there.

## Recording options

The cog beside **Record** sets the quality, size, sound quality and file name. It can also:

- save the sound as a WAV file for editing;
- record a second file at the same time, for example the vertical picture;
- cut a recording into files of 5 to 60 minutes. The show is recorded in one go and cut when you stop, so nothing is missing between files. The disk needs room for the recording twice while it's cut.

## Features
- **Inputs:** camera, screen share, video, playlist, image, audio file, titles (lower third, ticker, scoreboard, countdown, headline), multi-layer scenes, colour, bars, clock, mic, remote guest, instant replay, and **network streams** (SRT, RTSP, RTMP, HLS, UDP, pulled through FFmpeg).
- **Switching:** click for preview, Cut/Auto, T-bar, next transition, 4 quick-play transitions, a GO button on each input. Transitions: Mix, Dip, Wipe (9 patterns), Push, Slide, V slide, Zoom, Fly, Cross zoom, Fly rotate, Cube, Cube zoom, Merge, Alpha fade, Stinger.
- **8 overlay channels** (full or picture-in-picture), each with its own transition (fade, cut, zoom, four slides or a stinger), "All off", fade to black.
- **Picture:** chroma key (WebGL), zoom/pan, crop, rotate, mirror/flip, colour correction (brightness, contrast, saturation, hue, temperature), waveform and vectorscope (Scopes).
- **Audio mixer:** fader, mute, solo, audio-follows-video, balance and meters per input; 7 extra buses (A–G) with their own faders; EQ, compressor, noise gate and delay per input; listen to master or any bus; mix-minus for guests.
- **Record and stream:** up to 5 RTMP/SRT destinations through FFmpeg, MP4 recording, each with a choice of picture (program or vertical 9:16) and sound (master or a bus). At most about 2.5 seconds of stream may wait for a slow connection; after that it skips ahead, so viewers stay close to live. **Auto quality** (the button beside Stream; on by default, and you can switch it during a stream) watches for those skips. When the upload can't keep up it steps the stream down (4.5 → 3.2 → 2.3 → 1.6 → 1.1 Mbps at 480p → 0.8 Mbps at 360p, from whatever you chose), and steps back up one step at a time after the connection has been steady. Each change is a restart, so viewers see a break of a few seconds. With it off, the stream stays at the quality you chose. Either way, a dropped connection is reconnected by itself (up to 8 tries). For the least delay on YouTube, set **Stream latency** to **Ultra low-latency** in YouTube Studio before you go live: YouTube itself adds most of the delay. **MultiCorder** records chosen inputs to separate files at the same time.
- **Instant replay:** up to 4 camera angles, Mark In / Mark Out events with names and tags, highlight playback of all events, quad view, slow motion, auto take and return.
- **PTZ cameras:** VISCA over IP (Sony UDP 52381, PTZOptics UDP/TCP); pan, tilt, zoom, focus, 8 presets, and a preset that recalls when an input goes to preview.
- **Output windows:** program, multiview (preview, program and every input with tally) and vertical 9:16, for projectors and second monitors. Snapshots and full screen.
- **Automation:** scripts (one function per line, Wait, Loop), triggers on each input (goes on air, leaves, overlay in/out, video ends, countdown), keyboard and MIDI shortcuts, custom buttons on the phone controller.
- Remote controller (`/remote/`), tally lights (`/remote/#tally`), WebRTC guests (`/guest/`, HTTPS).
- Wi-Fi discovery: announces itself on UDP port 8089 so the Tally Switcher app can find it.
- HTTP API: `/api/?Function=Cut`, `/api/state`, `/api/tally` (full function list under Help in the studio).
- Projects: autosave, named saves, import/export. When you close the desktop app with unsaved changes it asks whether to save them. Don't save goes back to the last saved version. Running clocks, tickers and switching between inputs do not count as changes.

## 4K and the video engine
Choose the output size in **Settings**: 540p, 720p, 1080p, 1440p or 4K (3840 x 2160). In the desktop app a C++ program, `tally-engine.exe`, takes the finished picture straight from graphics memory (Direct3D 11), scales it, and encodes H.264 on the graphics chip (Media Foundation: Intel, NVIDIA or AMD). Recordings and streams can be smaller than program, for example a 4K recording with a 1080p stream.

- When the graphics chip cannot keep up, the monitors and tiles on screen are refreshed less often first, so the output stays as smooth as possible. If that is not enough, the studio says so and suggests a smaller size.
- 4K at 30 fps needs a recent graphics chip. An Intel UHD 620 laptop (2019) records 1440p at a full 30 fps, but only about 15 to 25 different pictures a second in 4K.
- An hour of 4K recording takes about 18 GB, and about as much again for a moment while the file is finished.
- If the engine is missing or stops, recording and streaming carry on with the browser's encoder. That one is too slow for 4K. Vertical 9:16 video, MultiCorder and the studio in a normal web browser always use it.

What is written in what: the engine in **C++** (`engine/`), the server, studio pages and desktop window in **JavaScript**, the Android controller in **Java**; streaming and MP4 files use **FFmpeg** (C). `node build-engine.js` compiles the engine; it needs Microsoft's free C++ Build Tools.

## Network inputs
Add input, then Network stream, and type the address:
- `srt://192.168.1.50:9000` connects to a sender; `srt://0.0.0.0:9000?mode=listener` waits for one to connect to this computer.
- `rtsp://user:pass@192.168.1.60:554/stream1` for IP and PTZ cameras.
- `rtmp://…`, `https://…/live.m3u8`, `udp://0.0.0.0:5000` also work.

FFmpeg decodes each stream, which adds about a second of delay.

## Scripts and shortcuts
Open **Automate**. A script line is a function name and its values, the same as the HTTP API:
```
OverlayInput1In Input=4
Wait 3000
OverlayInput1Out
SetText Input=3 Value="Back after the break"
```
Titles with more than one countdown or ticker take `Part`, its name on the canvas or its number: `CountdownStart Input=3 Part="Timer 2"`, `Ticker Input=3 Value=off`. Without `Part`, the first one is used.

MIDI faders can pass their value: `SetVolume Input=1 Value={db}`.

## Settings
`config.json`: `name` (shown in the Tally Switcher, defaults to the computer name), ports, `discoveryPort` (0 turns Wi-Fi discovery off), a `pin` for remotes and switchers, the `ffmpeg` path, `engine` (`false` turns the C++ video engine off), `iceServers` for guests outside your network.

## Limits
Compositing runs in the browser, so there is no NDI or OMT, no SDI/capture-card output and no built-in virtual webcam (capture an output window in OBS for one). Zoom calls, PowerPoint and web pages can't be inputs directly; share them with Screen instead. Guests outside your network need port forwarding or a TURN server.
