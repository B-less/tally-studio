# Test results, 24 December 2026

Computer: Intel Core i5-8365U, Intel UHD 620, 8 GB memory, Windows 11. The brief names Windows 10; it was not available.
Tests ran in the desktop app with the C++ engine, from the project files unless the table says packaged. Interface checks ran in a browser. Streams went to a receiver on the same computer.

| Test | Result |
|---|---|
| 38 cuts and transitions in 20 s while recording and streaming at 1080p30, overlays changing | None wrong. Never below 28 pictures a second on screen. The engine held |
| Files from that test | Recording and received stream: 725 pictures each, 1920 x 1080, H.264 with AAC sound |
| Pictures repeated in that test | 89 of 726, including the first seconds after the start |
| 52 interface checks | Passed: switching, 14 transitions, T-bar, 8 overlays, black, keys, search, categories, undo, workspaces, Control Lock. After the last layout change a repeat gave 51 passes and a failed category check; that check then passed on a new project in the desktop app |
| Final packaged app: 26 cuts and transitions in 14 s while recording and streaming at 1080p30 | None wrong. Never below 28 pictures a second on screen. Recording and stream: 552 pictures each, with sound. 88 repeated and 23 skipped, including the start |
| 17 windows at 1024 x 640, 1280 x 673, 1366 x 768 and 1920 x 1080 | All open and fit |
| Shortcuts | Clash warning, export, import and key sets work; the user's own shortcuts stay |
| HTTP API while on air | Works |
| Projects saved by two older versions | 19 of 19 and 8 of 8 inputs open unchanged |
| Server stopped and started again | Switching carries on; the studio reconnects by itself |
| Mixer in its own window | Opens, its master fader changes the master level, and it returns when closed |

## Performance at 1080p30, recording

| | Different pictures a second | CPU | Repeated or skipped in 9 s |
|---|---|---|---|
| With one instant replay input, after a warm-up | 30 | 84% | 7 in 8 s |
| Without replay | 30 | 32% | 2 |

A first run with replay right after opening the app showed 99% CPU, partly start-up work. The figure without replay comes from that first session.

## Evenness while recording and streaming together, packaged app

One run of 24 seconds at 1080p30, with nothing else of Tally open. Other programs on the computer were running. Repeated and skipped pictures, recording and stream added together:

| | Each second |
|---|---|
| Steady picture | 0 to 6 |
| A transition and an overlay change every second | 4 to 32 |

Over the whole run, 100 of 712 pictures were repeated and 22 skipped, including the start. So movement is slightly uneven during busy switching on this computer. When the computer was also doing other heavy work (a second studio in a browser, or building the installer) it was clearly worse: 151 to 277 repeated in runs of 14 to 20 seconds, and as low as 24 pictures a second on screen.

## Suggested work for a computer like this
- 1080p30 with recording and one stream.
- Remove the instant replay input when it is not needed.
- 4K is not smooth on this chip: 15 to 25 different pictures a second, measured in version 2.0.0.

## Found and fixed
Opening the sound device for the first time froze the studio for 6 to 9 seconds at the first Record or Stream, and could stop the video engine. Version 2.1.24 has this fault too. Sound now opens while the studio starts. In two runs after the fix there was no freeze.
Until sound is ready, about 5 to 11 seconds after the window appears, pressing Record or Stream can still hold the studio for about 2 seconds.

Dragging the tile size or the mixer's edge set the input filter back to All. It now stays as chosen.

## Not tested
Cameras, microphones, capture cards, MIDI, PTZ, real phones and tablets, a second monitor, YouTube or another platform, NVIDIA and AMD chips, title and set import on this version, more than one stream destination, four replay angles, shows lasting hours, and running the installer.
