# Feature comparison

Tally Studio against the published vMix feature list, user guide (version 29) and edition page, read in December 2026.
vMix is a reference for **what an operator can do**. Tally's design, code and artwork are its own.

**Status.** *Present*: works and was tested as described. *Partially implemented*: works with the limits named. *Missing*: not there. *Unverified*: the code exists, but it was not tested here, usually because it needs equipment.
**Test result.** "Dec 2026" means tested on the new interface on a Core i5-8365U with Intel UHD 620 and 8 GB of memory. "Earlier" means tested in an earlier version and not repeated.
**Editions.** The edition table on vMix's page could not be read completely. "Not confirmed" marks what could not be checked.

| Reference feature | Reference edition/version | Tally implementation | Status | Evidence | Test result | Required work |
|---|---|---|---|---|---|---|
| Camera capture | All; Basic HD: 3 cameras | Cameras and capture cards that Windows shows as a camera | Unverified | `media.js` | No camera on the test computer | Test with real cameras and cards |
| Video playback | All | MP4 and other files the browser engine plays; start, pause, loop, trim | Present | `media.js` | Earlier | Wider format support |
| Audio inputs | All | Microphones and audio files | Partially implemented | `media.js`, `audio.js` | Files earlier; microphone not tested | Test microphones; ASIO |
| Image inputs | All | Images and photo slideshows | Present | `photos.js` | Earlier | None |
| Browser inputs | Not confirmed | Web page input in the desktop app | Unverified | `desktop/webpages.js` | Not tested here | Test |
| Desktop capture | All | Whole screen or one window | Unverified | `desktop/picker.html` | Not tested on this version | Test |
| NDI | All (input count by edition) | None | Missing | None | None | NDI SDK in the C++ engine |
| SRT | All; outputs by edition | Input through FFmpeg, up to 1080p; output as a stream destination | Partially implemented | `server.js` | Input earlier; output not tested | Lower delay, higher sizes |
| Remote guests | vMix Call: number by edition | WebRTC guests with mix-minus sound | Unverified | `public/guest` | Not tested with a second device | Test over the internet |
| Zoom integration | Not confirmed | None; share the Zoom window as a screen | Missing | None | None | Zoom Meeting SDK |
| Preview and Program | All | Preview, Program and swap after each transition | Present | `switcher.js` | Dec 2026: 38 switches while recording and streaming, none wrong | None |
| Transitions | All, 13 types | 15 types: 14 styles and a stinger | Present | `render.js` | Dec 2026: 14 styles finish and swap; stinger not repeated | More stinger slots |
| Manual T-bar | All | T-bar in the studio and on the phone | Present | `controls.js` | Dec 2026 | None |
| Overlay channels | 1 in Basic HD, 8 in the others | 8, each with its own transition, position and border | Present | `switcher.js` | Dec 2026: all 8 on and off | None |
| Input layers | All: 10 layers | Scenes with up to 10 layers | Present | `canvas.js` | Earlier | None |
| MultiView output | All | Multiview window with tally colours and meters | Unverified | `multiview.js` | Redrawn in this version; not tested on a second monitor | Choice of layouts |
| Additional mixes | By edition | None | Missing | None | None | Second mix in the compositor |
| Titles | All; GT Designer | Own title editor, live timers and tickers; opens users' own vMix titles | Present | `design.js`, `gtitle.js` | Own titles Dec 2026; import not repeated | Links to spreadsheets and data |
| Virtual sets | Not confirmed | 18 own sets; opens users' own vMix sets | Partially implemented | `vset.js`, `sets.js` | List opened Dec 2026; import not repeated | Repeat import tests |
| Chroma key | All | Key on the graphics chip with spill control | Unverified | `render.js` | Not repeated, no camera | Test with a green screen |
| Colour correction | All: lift, gamma, gain | Brightness, contrast, saturation, hue, temperature | Partially implemented | `render.js` | Earlier | Lift, gamma, gain |
| Waveform and vectorscope | Not confirmed | Both | Present | `scopes.js` | Earlier | RGB parade |
| Audio buses | Master and A to G | Master and A to G | Present | `audio.js` | Earlier | None |
| Audio effects | All; VST3 | EQ, compressor, gate and delay | Partially implemented | `audio.js` | Earlier | VST3 plugins |
| Audio Follow Video | All | Per input | Present | `audio.js` | Earlier | None |
| Recording | All, several formats | MP4 (H.264, AAC), optional WAV | Partially implemented | `outputs.js`, `engine/` | Dec 2026: 25 s at 1080p30, 725 pictures with sound | More formats |
| Multiple recordings | Not confirmed | A second recording at the same time | Present | `outputs.js` | Earlier | None |
| Streaming | All | RTMP and SRT, automatic quality, reconnects | Present | `outputs.js`, `server.js` | Dec 2026: 1080p30 to a receiver on the same computer | Test on real platforms |
| Multiple streaming destinations | 3 or 5; vMix's own pages differ | Up to 5 | Unverified | `outputs.js` | Only one tested | Test several at once |
| External output | All; SDI cards by edition | Full-screen window on another monitor | Partially implemented | `outputs.js` | Not tested on a second monitor | AJA, Blackmagic; virtual camera |
| ISO recording | 4K, Pro, MAX | MultiCorder: chosen inputs to separate files | Partially implemented | `outputs.js` | Earlier, short recording | Move it to the C++ engine |
| Instant replay | 4K, Pro, MAX: up to 16 cameras | Up to 4 angles, slow motion, events, export | Partially implemented | `replay.js` | Dec 2026: load measured with 1 angle | More angles; test 4 |
| Video delay | All | Delay input | Present | `delay.js` | Earlier | None |
| Playlists | All | Playlist input | Present | `media.js` | Earlier | None |
| Shortcuts | All | Changeable studio keys, own shortcuts, 154 listed commands | Present | `keys.js`, `registry.js` | Dec 2026 | X-Keys, ShuttlePRO, Stream Deck |
| MIDI | All | Notes and faders | Unverified | `automation.js` | No MIDI controller here | Test |
| Remote web control | All | Phone controller, Android app, Tally Switcher | Partially implemented | `public/remote` | Dec 2026: page at phone size; no real phone | Test on real devices |
| API | HTTP and TCP | HTTP | Partially implemented | `server.js` | Dec 2026 while on air | TCP |
| Triggers | All | On air, off air, overlay, end of video, countdown | Present | `automation.js` | Earlier | None |
| Tally | All | Phone tally light, HTTP and Wi-Fi tally | Unverified | `public/remote` | Not on a real device | Test |
| Project management | All | Save, save as, recent, autosave, undo | Present | `project.js`, `history.js` | Dec 2026: projects from two older versions open unchanged | None |
| Hardware acceleration | NVIDIA encoding | The graphics chip's encoder through Media Foundation | Partially implemented | `engine/tally-engine.cpp` | Dec 2026 on Intel only | Test NVIDIA and AMD |
