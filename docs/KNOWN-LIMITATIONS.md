# Known limitations

- **Missing:** NDI, SDI and capture-card output, a virtual webcam, Zoom as an input, additional mixes, VST plugins, ASIO, a TCP API, and lift, gamma and gain.
- **Replay:** 4 angles at most.
- **Network inputs:** 1080p at most, with about a second of delay.
- **Vertical video and MultiCorder** use the browser's encoder, which is slower than the C++ engine.
- **Interface and compositor share one process,** so a crash of the interface stops the broadcast.
- **Panels:** the mixer can be resized and moved to its own window. The other panels can be shown, hidden or resized, but not moved to another place.
- **Readings** show N/A when Windows gives none. Dropped pictures are only counted while the C++ engine works.
- **Virtual sets and titles from vMix** belong to their makers. Check their licence before you use them in another program.
