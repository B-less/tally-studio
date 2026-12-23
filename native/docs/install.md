# Tally Studio Native • Phase 1

Run TallyStudio-Phase1-Setup-x64.exe from your own verified build. The per-user installation has its own Start menu entry, Tally Studio Native. The native engine and .NET 10 desktop runtime are included. The installer is unsigned.

Use x64 Windows with Media Foundation, an up-to-date D3D11 video driver and hardware H.264 decode. Windows N requires the matching Media Feature Pack. This is the first video-only phase. A real camera and GPU are needed to evaluate live performance.

Open the application from Start. The separate Program window starts black. Choose Open video and select motion.mp4 in %LOCALAPPDATA%\Programs\TallyStudio-Native. Select Send to Program as soon as the frame count starts. Choose Open first camera to test camera access. Close the Program window to release devices and stop the engine. Closing the control panel leaves the engine running.

Close both windows before updating or uninstalling. The native build does not replace the earlier desktop app. Projects and recovery data remain under your account.
