# Downloads and licence decisions

## Needed for Phase 2

| Component | What to obtain and review |
|---|---|
| Windows development | [Visual Studio 2022](https://learn.microsoft.com/en-us/visualstudio/releases/2022/release-history), Desktop development with C++, MSVC v143 and a current [Windows SDK](https://developer.microsoft.com/en-us/windows/downloads/windows-sdk/). Review the Microsoft tool and SDK terms. Direct3D 11, DXGI and Media Foundation are Windows components. |
| Desktop UI | [Microsoft .NET 10 SDK for Windows x64](https://learn.microsoft.com/en-us/dotnet/core/install/windows). The app uses WPF. The installer bundles the x64 desktop and Visual C++ runtimes. |
| Tools | [Git](https://git-scm.com/downloads/win), [CMake](https://cmake.org/download/) and [vcpkg](https://learn.microsoft.com/en-us/vcpkg/get_started/get-started). Review the terms supplied with each tool. |
| FFmpeg | The build selects [vcpkg 2026.06.24](https://github.com/microsoft/vcpkg/tree/2026.06.24/ports/ffmpeg), FFmpeg 8.1.2, x64 Windows DLLs, core, avcodec, avformat and the required avutil. Use a fresh checkout to avoid features from other builds. No GPL, nonfree or x264 feature is requested. Review [FFmpeg's licence and distribution checklist](https://ffmpeg.org/legal.html). Check the actual build flags and notices before redistribution. Keep matching source, any patches, build instructions and required notices available. Copying DLLs by itself does not complete distribution compliance. |
| JSON | [nlohmann/json](https://github.com/nlohmann/json) is installed through vcpkg. Retain the MIT notice when redistributing. |
| Camera and GPU | Install current drivers from the hardware manufacturers. Accept their applicable terms. Enable camera access for desktop applications only if using a camera. The application uses Media Foundation and the GPU driver through D3D11. |

The test movie was generated locally with FFmpeg's test pattern and an installed H.264 encoder. It contains no audio or third-party footage. The encoder and its library are not shipped in this archive. Use the project locally for validation. Review codec patent and distribution requirements for the territories, codecs and product you intend to release. A software licence alone does not settle those questions.

## Future integrations, excluded from this build

| Capability | Before integrating |
|---|---|
| NDI | Obtain the [NDI SDK](https://docs.ndi.video/all/developing-with-ndi/sdk), review its current licence, branding and runtime redistribution terms. For advanced features or hardware, check [Advanced SDK licensing](https://docs.ndi.video/all/developing-with-ndi/advanced-sdk/licensing) with NDI. |
| ASIO | Download the [Steinberg ASIO SDK](https://www.steinberg.net/developers/) and the audio interface manufacturer's ASIO driver. Select compatible open-source terms or obtain the [proprietary agreement](https://forums.steinberg.net/t/asio-sdk-proprietary-licensing-faq/1044024) before using it in a closed-source product. |
| VST3 | Obtain the [VST3 SDK and submodules](https://github.com/steinbergmedia/vst3sdk). Review the pinned revision's MIT notice, third-party code and separate trademark rules. Individual plug-ins require their own licences. |
| Capture and playout cards | For example, obtain [Blackmagic Desktop Video and its SDK](https://www.blackmagicdesign.com/developer/products/capture-and-playback/sdk-and-software) for DeckLink hardware. Check the vendor's driver, SDK and redistribution terms separately for each card. Native card control is outside Phase 2. |
| NVIDIA | Use [NVIDIA Video Codec SDK](https://developer.nvidia.com/video-codec-sdk), licence and matching drivers for NVENC. Confirm hardware codec support and session limits. |
| Intel | Use the [Intel Video Processing Library](https://github.com/intel/libvpl), the appropriate GPU runtime and driver. Review the component licences for Quick Sync. |
| AMD | Obtain [AMD AMF](https://github.com/GPUOpen-LibrariesAndSDKs/AMF) and the compatible driver. Review the SDK and runtime terms. |
| Software H.264, HEVC and ProRes | Review the precise implementation and patent terms for distribution. Linking libx264 into FFmpeg changes the licensing analysis. See [FFmpeg legal guidance](https://ffmpeg.org/legal.html). A software encoder also entails a GPU readback unless a different hardware pipeline is used. Make that tradeoff explicit before enabling a fallback. |

Phase 2 has no stream-key inputs, writes no stream credentials and does not log pipe contents. When streaming enters scope, protect stored keys with current-user [Windows DPAPI](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata). Keep them out of project JSON, command lines, diagnostic logs and status replies.

## Implementation references

- [Media Foundation video capture](https://learn.microsoft.com/en-us/windows/win32/medfound/audio-video-capture-in-media-foundation) and [source reader device manager](https://learn.microsoft.com/en-us/windows/win32/medfound/mf-source-reader-d3d-manager)
- [ReadSample](https://learn.microsoft.com/en-us/windows/win32/api/mfreadwrite/nf-mfreadwrite-imfsourcereader-readsample) and [D3D11 video processor input view](https://learn.microsoft.com/en-us/windows/win32/api/d3d11/nf-d3d11-id3d11videodevice-createvideoprocessorinputview)
- [D3D11 threading](https://learn.microsoft.com/en-us/windows/win32/api/d3d11_4/nn-d3d11_4-id3d11multithread) and [video processor blit](https://learn.microsoft.com/en-us/windows/win32/api/d3d11/nf-d3d11-id3d11videocontext-videoprocessorblt)
- [FFmpeg D3D11 hardware device declarations](https://github.com/FFmpeg/FFmpeg/blob/n8.1.2/libavutil/hwcontext_d3d11va.h) and [pixel format declarations](https://github.com/FFmpeg/FFmpeg/blob/n8.1.2/libavutil/pixfmt.h)
- [Named pipe access control](https://learn.microsoft.com/en-us/windows/win32/ipc/named-pipe-security-and-access-rights)

## Phase 2 components

The Windows SDK supplies D3DCompiler, Windows Imaging Component and Direct3D 11 headers. The installed OS provides the corresponding system components. Custom stingers use Windows Imaging Component to decode numbered PNG files once during import. Use artwork you are permitted to load. The supplied Orbit, Dusk and sweep graphics are procedural shader code in this source tree.

- [D3DCompile](https://learn.microsoft.com/windows/win32/api/d3dcompiler/nf-d3dcompiler-d3dcompile)
- [Shared texture handles](https://learn.microsoft.com/windows/win32/api/dxgi1_2/nf-dxgi1_2-idxgiresource1-createsharedhandle), [opening by name](https://learn.microsoft.com/windows/win32/api/d3d11_1/nf-d3d11_1-id3d11device1-opensharedresourcebyname) and [keyed mutex](https://learn.microsoft.com/windows/win32/api/dxgi/nf-dxgi-idxgikeyedmutex-acquiresync)
- [Windows Imaging Component](https://learn.microsoft.com/windows/win32/wic/-wic-lh)
- [WPF native window hosting](https://learn.microsoft.com/dotnet/desktop/wpf/advanced/hosting-win32-content-in-wpf)

Packaging requires [Inno Setup 6](https://jrsoftware.org/isinfo.php). Review its installer and commercial-use terms. Review Visual Studio redistributable rights, .NET runtime notices and FFmpeg notices before any external distribution. This development package is unsigned.
