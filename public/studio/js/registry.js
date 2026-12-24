// The list of commands people can look up: for the shortcut editor, scripts and Help. commands.js runs them.
// Each line: function | what it does | what it needs: I input, V value, C overlay number, F title field, B bus.
const TEXT = `
#Switching
Cut|Cut Preview to Program|
Auto|Run the chosen transition|
Fade|Fade Preview to Program|
Transition|Run a transition: Style, Duration|
QuickPlay|Run quick transition 1 to 4|V
Transition1|Quick transition 1|
Transition2|Quick transition 2|
Transition3|Quick transition 3|
Transition4|Quick transition 4|
PlayIn|Start the input's video from its beginning and run the transition|I
Preview|Put an input in Preview|I
PreviewInput|Put an input in Preview|I
Program|Cut an input straight to Program|I
CutDirect|Cut an input straight to Program|I
ActiveInput|Cut an input straight to Program|I
Go|Run the input's GO actions|I
PreviewNext|Next input to Preview|
PreviewPrevious|Previous input to Preview|
SetStyle|Choose the transition for Auto|V
SetWipe|Choose the wipe shape|V
SetRate|Transition length in seconds|V
TBar|Move the T-bar, 0 to 1|V
NextBkgd|Next transition moves the background|
NextKey|Next transition moves overlay 1|
Ftb|Fade to black on or off|
FadeToBlack|Fade to black on or off|
FadeToBlackOn|Fade to black|
FadeToBlackOff|Come back from black|
Bank|Page of the Tally Switcher app|V
#Overlays
Overlay|Overlay on or off|CI
OverlayToggle|Overlay on or off|CI
OverlayIn|Overlay on|CI
OverlayOut|Overlay off|C
OverlayCut|Overlay on or off without its transition|CI
OverlayAssign|Put an input in an overlay without showing it|CI
OverlayOffAll|Every overlay off|
#Sound
Mute|Mute an input|I
Unmute|Unmute an input|I
ToggleMute|Mute or unmute an input|I
SetVolume|Level of an input in dB, -60 to 12|IV
VolumeStep|Raise or lower an input by dB|IV
SetBalance|Left and right balance, -1 to 1|IV
AudioFollowVideo|Heard only while on air: on, off or toggle|IV
Solo|Solo an input: on, off or toggle|IV
SoloAllOff|Every solo off|
SetDelay|Sound delay in milliseconds|IV
Eq|Equalizer on, off or toggle|IV
Compressor|Compressor on, off or toggle|IV
NoiseGate|Noise gate on, off or toggle|IV
AudioBusOn|Send an input to a bus|IV
AudioBusOff|Take an input off a bus|IV
AudioBusToggle|Switch a bus for an input|IV
SetBusVolume|Level of a bus in dB (Bus=A)|BV
BusMute|Mute or unmute a bus|V
SetMasterVolume|Master level in dB|V
MasterStep|Raise or lower the master by dB|V
Listen|Choose which mix to hear here|V
Monitor|Listening on this computer: on, off or toggle|V
#Playback
Play|Play|I
Pause|Pause|I
PlayPause|Play or pause|I
Restart|Back to the start|I
Loop|Loop on, off or toggle|IV
Seek|Jump to a place, 0 to 1|IV
NextItem|Next video or photo|I
PreviousItem|Previous video or photo|I
SelectItem|Choose a video or photo by number|IV
SetDelaySeconds|Length of a video delay in seconds|IV
#Titles
SetText|Change a text of a title|IFV
ScoreAdd|Add to a score (Team=A or B)|IV
ScoreSet|Set a score (Team=A or B)|IV
ScoreReset|Both scores to zero|I
CountdownStart|Start a countdown|I
CountdownStop|Stop a countdown|I
CountdownToggle|Start or stop a countdown|I
CountdownReset|Countdown back to its full time|I
CountdownSet|Countdown length in seconds|IV
Ticker|Ticker: on, off or toggle|IV
SetShot|Camera shot of a virtual set|IV
#Replay
ReplayMark|Keep the last seconds as a clip|V
ReplayPlay|Play the clip, 100 is full speed|V
ReplayPause|Pause the replay|
ReplayLive|Back to live|
ReplayMarkIn|Start of an event|
ReplayMarkOut|End of an event|
ReplayPlayEvent|Play one event by number|V
ReplayPlayAllEvents|Play every event as highlights|V
ReplayPlayAllEventsToOutput|Play every event to Program|V
ReplayDeleteEvent|Delete an event|V
ReplayAngle|Choose a camera angle|V
ReplayQuadView|Show every angle together|V
ReplaySpeed|Replay speed, 100 is full speed|V
#Outputs
StartRecording|Start recording|
StopRecording|Stop recording|
ToggleRecording|Start or stop recording|
StartStreaming|Start streaming|
StopStreaming|Stop streaming|
ToggleStreaming|Start or stop streaming|
AutoQuality|Auto quality on, off or toggle|V
Snapshot|Save a still of Program|
Draw|Drawing on Program: on, off or toggle|V
DrawTool|Choose a drawing tool|V
DrawUndo|Undo the last stroke|
DrawClear|Clear the drawing|
#Cameras
PtzMove|Move a camera (Dir=up, down, left, right, stop)|IV
PtzMoveUp|Tilt up|I
PtzMoveDown|Tilt down|I
PtzMoveLeft|Pan left|I
PtzMoveRight|Pan right|I
PtzMoveStop|Stop moving|I
PtzZoomIn|Zoom in|I
PtzZoomOut|Zoom out|I
PtzZoomStop|Stop zooming|I
PtzFocusAuto|Autofocus|I
PtzHome|Home position|I
PtzPreset|Go to a preset|IV
PtzStorePreset|Store a preset|IV
#Automation
ScriptStart|Run a script by name|V
ScriptStop|Stop a script by name|V
ScriptStopAll|Stop every script|
ScriptStartDynamic|Run lines given as the value|V
Shortcut|Run one of your shortcuts by its label|V`;
export const COMMANDS = [];
let group = '';
for (const l of TEXT.trim().split('\n')) {
  if (l[0] === '#') { group = l.slice(1); continue; }
  const [fn, label, needs] = l.split('|'); COMMANDS.push({ fn, label, needs, group });
}
for (let n = 1; n <= 8; n++) for (const [end, text] of [['', 'on or off'], ['In', 'on'], ['Out', 'off'], ['Off', 'off without its transition']])
  COMMANDS.push({ fn: `OverlayInput${n}${end}`, label: `Overlay ${n} ${text}`, needs: end && end !== 'In' ? '' : 'I', group: 'Overlays' });
export const byName = fn => COMMANDS.find(c => c.fn.toLowerCase() === String(fn).toLowerCase());
// a script line for a command
export const lineFor = (c, { input, value, channel, field } = {}) => [c.fn, c.needs.includes('C') && `Channel=${channel || 1}`, c.needs.includes('I') && input && `Input=${input}`, c.needs.includes('F') && field && `Field=${field}`,
  c.needs.includes('B') && `Bus=${channel || 'A'}`, c.needs.includes('V') && value !== '' && value != null && `Value=${/\s/.test(value) ? `"${value}"` : value}`].filter(Boolean).join(' ');
