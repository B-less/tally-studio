// Tally Studio video engine (C++, Direct3D 11 + Media Foundation).
//
// The studio draws the program picture on the graphics chip. This program opens that picture where it is (a shared
// Direct3D texture, never copied through main memory), scales it and converts its colours on the graphics chip, encodes
// H.264 on the chip's encoder, adds the sound and hands the result back as a live Matroska stream for FFmpeg.
//
//   tally-engine                       run for the app: messages on stdin and stdout, see below
//   tally-engine --probe               print what this computer can do, as JSON
//   tally-engine --gauges              print graphics chip and disk load as a line of JSON every two seconds, until stdin closes
//   tally-engine --selftest 3840x2160 30 5 25000 out.mkv    encode a test picture: size fps seconds kbit file
//
// Every message is  u32 length, u8 type, payload  (little endian; length counts the type byte).
// In:  'F' frame    u32 seq, u32 pid, u64 texture handle in that process, u32 width, u32 height
//      'S' start    u8 id, u32 width, u32 height, u32 fps, u32 kbit, u8 constant bitrate, u8 sound
//      'A' sound    u8 id, f64 when its last sample was made (ms since 1970), 16-bit stereo 48 kHz samples
//      'X' stop     u8 id
// Out: 'R' release  u32 seq        'D' data  u8 id, bytes        'E' ended  u8 id, u8 ok, text
//      'L' log line
//      'T' stats    u8 id, u32 encoded, u32 repeated, u32 dropped           'H' hello  JSON
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <timeapi.h>
#include <pdh.h>
#include <pdhmsg.h>
#include <d3d11_4.h>
#include <dxgi1_4.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mferror.h>
#include <mftransform.h>
#include <codecapi.h>
#include <strmif.h>
#include <wrl/client.h>
#include <algorithm>
#include <atomic>
#include <cmath>
#include <condition_variable>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <deque>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>
#pragma comment(lib, "pdh.lib")
#pragma comment(lib, "d3d11")
#pragma comment(lib, "dxgi")
#pragma comment(lib, "mfplat")
#pragma comment(lib, "mfuuid")
#pragma comment(lib, "mf")
#pragma comment(lib, "ole32")
#pragma comment(lib, "oleaut32")
#pragma comment(lib, "winmm")
#pragma comment(lib, "user32")
using Microsoft::WRL::ComPtr;
using Bytes = std::vector<uint8_t>;

struct Fail { std::string what; HRESULT hr; };
static void ck(HRESULT hr, const char *what) { if (FAILED(hr)) throw Fail{ what, hr }; }
static std::string text(const Fail &f) { char b[300]; snprintf(b, sizeof b, "%s (0x%08lX)", f.what.c_str(), (unsigned long)f.hr); return b; }
// 100 ns units, the clock Media Foundation uses
static int64_t now100() {
  static LARGE_INTEGER f = [] { LARGE_INTEGER x; QueryPerformanceFrequency(&x); return x; }();
  LARGE_INTEGER c; QueryPerformanceCounter(&c);
  return (int64_t)((c.QuadPart / f.QuadPart) * 10000000 + (c.QuadPart % f.QuadPart) * 10000000 / f.QuadPart);
}

static double epochMs() { FILETIME f; GetSystemTimePreciseAsFileTime(&f); return ((((uint64_t)f.dwHighDateTime << 32) | f.dwLowDateTime) - 116444736000000000ull) / 1e4; }

/* ---------------- messages ---------------- */
static std::mutex outLock;
static bool writeAll(const void *p, size_t n) {
  static HANDLE h = GetStdHandle(STD_OUTPUT_HANDLE);
  const uint8_t *b = (const uint8_t *)p;
  while (n) { DWORD w = 0; if (!WriteFile(h, b, (DWORD)std::min<size_t>(n, 1 << 20), &w, nullptr) || !w) return false; b += w; n -= w; }
  return true;
}
static void send(char type, const Bytes &head, const void *data = nullptr, size_t n = 0) {
  std::lock_guard<std::mutex> g(outLock);
  uint32_t len = (uint32_t)(1 + head.size() + n); Bytes b(5); memcpy(b.data(), &len, 4); b[4] = (uint8_t)type;
  b.insert(b.end(), head.begin(), head.end());
  if (!writeAll(b.data(), b.size()) || (n && !writeAll(data, n))) ExitProcess(0); // the app has gone
}
static void put32(Bytes &b, uint32_t v) { for (int i = 0; i < 4; i++) b.push_back((uint8_t)(v >> (8 * i))); }

/* ---------------- Matroska ---------------- */
// A live file: sizes that are not known yet are left open, one cluster a second, times in 0.1 ms.
class Mkv {
  static void id(Bytes &b, uint32_t v) { for (int s = 24; s >= 0; s -= 8) if (v >> s) b.push_back((uint8_t)(v >> s)); }
  static void size(Bytes &b, uint64_t n) { b.push_back(0x01); for (int s = 48; s >= 0; s -= 8) b.push_back((uint8_t)(n >> s)); }
  static void open(Bytes &b, uint32_t e) { id(b, e); b.push_back(0x01); b.insert(b.end(), 7, 0xFF); }
  static void raw(Bytes &b, uint32_t e, const void *p, size_t n) { id(b, e); size(b, n); b.insert(b.end(), (const uint8_t *)p, (const uint8_t *)p + n); }
  static void uint(Bytes &b, uint32_t e, uint64_t v) { uint8_t t[8]; for (int i = 0; i < 8; i++) t[i] = (uint8_t)(v >> (56 - 8 * i)); raw(b, e, t, 8); }
  static void str(Bytes &b, uint32_t e, const char *s) { raw(b, e, s, strlen(s)); }
  static void flt(Bytes &b, uint32_t e, double d) { uint64_t v; memcpy(&v, &d, 8); uint(b, e, v); }
  static void sub(Bytes &b, uint32_t e, const Bytes &c) { raw(b, e, c.data(), c.size()); }
  int64_t cluster = -1;
public:
  static Bytes header(uint32_t w, uint32_t h, uint32_t fps, const Bytes &avcc, bool sound) {
    Bytes o, e, s, t, v, x;
    uint(e, 0x4286, 1); uint(e, 0x42F7, 1); uint(e, 0x42F2, 4); uint(e, 0x42F3, 8); str(e, 0x4282, "matroska"); uint(e, 0x4287, 4); uint(e, 0x4285, 2);
    sub(o, 0x1A45DFA3, e); open(o, 0x18538067);
    uint(s, 0x2AD7B1, 100000); str(s, 0x4D80, "Tally Studio"); str(s, 0x5741, "Tally Studio engine"); sub(o, 0x1549A966, s);
    uint(v, 0xD7, 1); uint(v, 0x73C5, 1); uint(v, 0x83, 1); uint(v, 0x9C, 0); str(v, 0x86, "V_MPEG4/ISO/AVC"); uint(v, 0x23E383, 1000000000ull / fps); sub(v, 0x63A2, avcc);
    uint(x, 0xB0, w); uint(x, 0xBA, h);
    Bytes c; uint(c, 0x55B1, 1); uint(c, 0x55B9, 1); uint(c, 0x55BA, 1); uint(c, 0x55BB, 1); sub(x, 0x55B0, c); // BT.709, limited range
    sub(v, 0xE0, x); sub(t, 0xAE, v);
    if (sound) {
      Bytes a, y; uint(a, 0xD7, 2); uint(a, 0x73C5, 2); uint(a, 0x83, 2); uint(a, 0x9C, 0); str(a, 0x86, "A_PCM/INT/LIT");
      flt(y, 0xB5, 48000); uint(y, 0x9F, 2); uint(y, 0x6264, 16); sub(a, 0xE1, y); sub(t, 0xAE, a);
    }
    sub(o, 0x1654AE6B, t);
    return o;
  }
  void block(Bytes &o, int track, int64_t t100, bool key, const uint8_t *p, size_t n) {
    int64_t t = t100 / 1000;
    if (cluster < 0 || (track == 1 && key) || t - cluster > 20000 || t < cluster - 20000) { cluster = std::max<int64_t>(0, t); open(o, 0x1F43B675); uint(o, 0xE7, (uint64_t)cluster); }
    int16_t r = (int16_t)(t - cluster); id(o, 0xA3); size(o, n + 4);
    o.push_back((uint8_t)(0x80 | track)); o.push_back((uint8_t)(r >> 8)); o.push_back((uint8_t)r); o.push_back(key ? 0x80 : 0);
    o.insert(o.end(), p, p + n);
  }
};

// Annex B (start codes) to length-prefixed units; picks out the parameter sets on the way
struct Nal { const uint8_t *p; size_t n; };
static std::vector<Nal> units(const uint8_t *p, size_t n) {
  std::vector<Nal> v; size_t i = 0, start = SIZE_MAX;
  while (i + 3 <= n) {
    if (p[i] == 0 && p[i + 1] == 0 && p[i + 2] == 1) {
      if (start != SIZE_MAX) { size_t e = i; while (e > start && p[e - 1] == 0) e--; v.push_back({ p + start, e - start }); }
      i += 3; start = i;
    } else i++;
  }
  if (start != SIZE_MAX) v.push_back({ p + start, n - start });
  return v;
}

/* ---------------- graphics ---------------- */
struct Gpu {
  ComPtr<ID3D11Device> dev; ComPtr<ID3D11Device1> dev1; ComPtr<ID3D11DeviceContext> ctx;
  ComPtr<ID3D11VideoDevice> vdev; ComPtr<ID3D11VideoContext> vctx; ComPtr<ID3D11VideoContext1> vctx1;
  ComPtr<IMFDXGIDeviceManager> mgr; LUID luid{}; std::string name; ComPtr<ID3D11Query> done;
  explicit Gpu(UINT index = 0) {
    ComPtr<IDXGIFactory1> f; ck(CreateDXGIFactory1(IID_PPV_ARGS(&f)), "Direct3D is not available");
    ComPtr<IDXGIAdapter1> a; ck(f->EnumAdapters1(index, &a), "No graphics chip");
    DXGI_ADAPTER_DESC1 d; a->GetDesc1(&d); luid = d.AdapterLuid;
    char n[256]; WideCharToMultiByte(CP_UTF8, 0, d.Description, -1, n, sizeof n, nullptr, nullptr); name = n;
    if (d.Flags & DXGI_ADAPTER_FLAG_SOFTWARE) throw Fail{ "No graphics chip", E_FAIL };
    D3D_FEATURE_LEVEL want[] = { D3D_FEATURE_LEVEL_11_1, D3D_FEATURE_LEVEL_11_0 };
    ck(D3D11CreateDevice(a.Get(), D3D_DRIVER_TYPE_UNKNOWN, nullptr, D3D11_CREATE_DEVICE_VIDEO_SUPPORT | D3D11_CREATE_DEVICE_BGRA_SUPPORT, want, 2, D3D11_SDK_VERSION, &dev, nullptr, &ctx), "The graphics chip could not be opened");
    ComPtr<ID3D11Multithread> mt; if (SUCCEEDED(ctx.As(&mt))) mt->SetMultithreadProtected(TRUE);
    ck(dev.As(&dev1), "Direct3D 11.1 is needed"); ck(dev.As(&vdev), "No video support"); ck(ctx.As(&vctx), "No video support"); ck(vctx.As(&vctx1), "Windows 10 or later is needed");
    UINT token; ck(MFCreateDXGIDeviceManager(&token, &mgr), "Media Foundation"); ck(mgr->ResetDevice(dev.Get(), token), "Media Foundation");
    ComPtr<IDXGIDevice1> xd; if (SUCCEEDED(dev.As(&xd))) { xd->SetGPUThreadPriority(7); } // the output comes before what is on screen
    done = mark(false);
  }
  // a marker in the chip's work queue; passed() tells when the chip has got there
  ComPtr<ID3D11Query> mark(bool set = true) { ComPtr<ID3D11Query> x; D3D11_QUERY_DESC q{ D3D11_QUERY_EVENT, 0 }; ck(dev->CreateQuery(&q, &x), "Query"); if (set) { ctx->End(x.Get()); ctx->Flush(); } return x; }
  bool passed(ID3D11Query *x) { return ctx->GetData(x, nullptr, 0, 0) != S_FALSE; }
  // wait until the chip has finished everything asked of it so far
  void finish() {
    ctx->End(done.Get()); ctx->Flush();
    int64_t t = now100(); while (ctx->GetData(done.Get(), nullptr, 0, 0) == S_FALSE) { if (now100() - t > 5000000) break; Sleep(now100() - t > 5000 ? 1 : 0); }
  }
};

// A picture takes about 50 ms longer than sound to get here from the studio (measured), so sound is placed that much later.
static const int64_t SOUND_LATER = 2400; // samples at 48 kHz

/* ---------------- one H.264 output ---------------- */
struct Job { ComPtr<IMFSample> s; };
class Encoder {
public:
  uint8_t id; uint32_t W, H, fps, kbit; bool cbr, sound;
  std::function<void(const uint8_t *, size_t)> out;
  std::string error, encoderName; std::atomic<bool> failed{ false }, stopping{ false };
  std::atomic<uint32_t> nEnc{ 0 }, nRep{ 0 }, nDrop{ 0 };
private:
  Gpu &g; ComPtr<IMFTransform> mft; ComPtr<IMFMediaEventGenerator> ev; ComPtr<IMFVideoSampleAllocatorEx> pool; DWORD inId = 0, outId = 0;
  ComPtr<ID3D11VideoProcessorEnumerator> en; ComPtr<ID3D11VideoProcessor> vp; uint32_t srcW = 0, srcH = 0;
  std::mutex m; std::condition_variable cv; std::deque<Job> q; std::thread th;
  ComPtr<IMFSample> last; int64_t t0 = 0, slot = -1;
  std::mutex mm; Mkv mkv; bool head = false; int64_t drift = 0; bool fixing = false; Bytes sps, pps; int64_t audioSamples = -1, lateMin = INT64_MAX; int lateN = 0; std::vector<std::pair<int64_t, Bytes>> first; std::deque<std::pair<int64_t, Bytes>> early;

  static void opt(ICodecAPI *c, const GUID &k, uint32_t v) { VARIANT x; VariantInit(&x); x.vt = VT_UI4; x.ulVal = v; c->SetValue(&k, &x); }
  static void flag(ICodecAPI *c, const GUID &k, bool v) { VARIANT x; VariantInit(&x); x.vt = VT_BOOL; x.boolVal = v ? VARIANT_TRUE : VARIANT_FALSE; c->SetValue(&k, &x); }
  ComPtr<IMFMediaType> type(const GUID &sub) {
    ComPtr<IMFMediaType> t; ck(MFCreateMediaType(&t), "Type");
    t->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video); t->SetGUID(MF_MT_SUBTYPE, sub);
    MFSetAttributeSize(t.Get(), MF_MT_FRAME_SIZE, W, H); MFSetAttributeRatio(t.Get(), MF_MT_FRAME_RATE, fps, 1); MFSetAttributeRatio(t.Get(), MF_MT_PIXEL_ASPECT_RATIO, 1, 1);
    t->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive);
    t->SetUINT32(MF_MT_VIDEO_PRIMARIES, MFVideoPrimaries_BT709); t->SetUINT32(MF_MT_TRANSFER_FUNCTION, MFVideoTransFunc_709);
    t->SetUINT32(MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT709); t->SetUINT32(MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235);
    return t;
  }
  void setOutputType() {
    auto t = type(MFVideoFormat_H264);
    t->SetUINT32(MF_MT_AVG_BITRATE, kbit * 1000); t->SetUINT32(MF_MT_MPEG2_PROFILE, eAVEncH264VProfile_High);
    ck(mft->SetOutputType(outId, t.Get(), 0), "The graphics chip cannot encode this size");
  }
  void create() {
    MFT_REGISTER_TYPE_INFO o{ MFMediaType_Video, MFVideoFormat_H264 }; IMFActivate **list = nullptr; UINT32 n = 0;
    ComPtr<IMFAttributes> at; MFCreateAttributes(&at, 1); at->SetBlob(MFT_ENUM_ADAPTER_LUID, (const UINT8 *)&g.luid, sizeof g.luid);
    HRESULT hr = MFTEnum2(MFT_CATEGORY_VIDEO_ENCODER, MFT_ENUM_FLAG_HARDWARE | MFT_ENUM_FLAG_SORTANDFILTER, nullptr, &o, at.Get(), &list, &n);
    if (FAILED(hr) || !n) throw Fail{ "This graphics chip has no H.264 encoder", FAILED(hr) ? hr : MF_E_TOPO_CODEC_NOT_FOUND };
    WCHAR *nm = nullptr; UINT32 nl = 0; if (SUCCEEDED(list[0]->GetAllocatedString(MFT_FRIENDLY_NAME_Attribute, &nm, &nl))) { char b[200]; WideCharToMultiByte(CP_UTF8, 0, nm, -1, b, sizeof b, nullptr, nullptr); encoderName = b; CoTaskMemFree(nm); }
    hr = list[0]->ActivateObject(IID_PPV_ARGS(&mft)); for (UINT32 i = 0; i < n; i++) list[i]->Release(); CoTaskMemFree(list); ck(hr, "The encoder did not start");
    ComPtr<IMFAttributes> a; ck(mft->GetAttributes(&a), "Encoder"); a->SetUINT32(MF_TRANSFORM_ASYNC_UNLOCK, TRUE); a->SetUINT32(MF_LOW_LATENCY, TRUE);
    ck(mft->ProcessMessage(MFT_MESSAGE_SET_D3D_MANAGER, (ULONG_PTR)g.mgr.Get()), "The encoder cannot use this graphics chip");
    if (FAILED(mft->GetStreamIDs(1, &inId, 1, &outId))) inId = outId = 0;
    ComPtr<ICodecAPI> c; mft.As(&c);
    if (c) {
      opt(c.Get(), CODECAPI_AVEncCommonRateControlMode, cbr ? eAVEncCommonRateControlMode_CBR : eAVEncCommonRateControlMode_PeakConstrainedVBR);
      opt(c.Get(), CODECAPI_AVEncCommonMeanBitRate, kbit * 1000); opt(c.Get(), CODECAPI_AVEncCommonMaxBitRate, cbr ? kbit * 1000 : kbit * 1500);
      opt(c.Get(), CODECAPI_AVEncCommonBufferSize, kbit * 1000); opt(c.Get(), CODECAPI_AVEncMPVGOPSize, fps * 2); opt(c.Get(), CODECAPI_AVEncMPVDefaultBPictureCount, 0);
      flag(c.Get(), CODECAPI_AVLowLatencyMode, true);
      if ((uint64_t)W * H * fps > 1920ull * 1080 * 60) opt(c.Get(), CODECAPI_AVEncCommonQualityVsSpeed, 0); // 4K: speed first
    }
    setOutputType();
    auto in = type(MFVideoFormat_NV12); ck(mft->SetInputType(inId, in.Get(), 0), "The encoder does not take this picture");
    ck(mft.As(&ev), "Encoder events");
    ck(MFCreateVideoSampleAllocatorEx(IID_PPV_ARGS(&pool)), "Picture pool"); ck(pool->SetDirectXManager(g.mgr.Get()), "Picture pool");
    ComPtr<IMFAttributes> pa; MFCreateAttributes(&pa, 2); pa->SetUINT32(MF_SA_D3D11_BINDFLAGS, D3D11_BIND_RENDER_TARGET | D3D11_BIND_VIDEO_ENCODER); pa->SetUINT32(MF_SA_D3D11_USAGE, D3D11_USAGE_DEFAULT);
    if (FAILED(pool->InitializeSampleAllocatorEx(4, 10, pa.Get(), in.Get()))) { pa->SetUINT32(MF_SA_D3D11_BINDFLAGS, D3D11_BIND_RENDER_TARGET); ck(pool->InitializeSampleAllocatorEx(4, 10, pa.Get(), in.Get()), "Not enough graphics memory"); }
    ck(mft->ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0), "Encoder"); ck(mft->ProcessMessage(MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0), "Encoder");
  }
  // scale and convert the colours on the chip
  void convert(ID3D11Texture2D *src, uint32_t w, uint32_t h, IMFSample *dst) {
    if (!vp || w != srcW || h != srcH) {
      D3D11_VIDEO_PROCESSOR_CONTENT_DESC d{}; d.InputFrameFormat = D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE; d.InputFrameRate = d.OutputFrameRate = { fps, 1 };
      d.InputWidth = w; d.InputHeight = h; d.OutputWidth = W; d.OutputHeight = H; d.Usage = D3D11_VIDEO_USAGE_PLAYBACK_NORMAL;
      en.Reset(); vp.Reset(); ck(g.vdev->CreateVideoProcessorEnumerator(&d, &en), "Scaler"); ck(g.vdev->CreateVideoProcessor(en.Get(), 0, &vp), "Scaler"); srcW = w; srcH = h;
    }
    ComPtr<ID3D11VideoProcessorInputView> iv; D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC id2{}; id2.ViewDimension = D3D11_VPIV_DIMENSION_TEXTURE2D;
    ck(g.vdev->CreateVideoProcessorInputView(src, en.Get(), &id2, &iv), "The picture could not be read");
    ComPtr<IMFMediaBuffer> b; ck(dst->GetBufferByIndex(0, &b), "Picture"); ComPtr<IMFDXGIBuffer> db; ck(b.As(&db), "Picture");
    ComPtr<ID3D11Texture2D> t; UINT sub = 0; ck(db->GetResource(IID_PPV_ARGS(&t)), "Picture"); db->GetSubresourceIndex(&sub);
    D3D11_TEXTURE2D_DESC td; t->GetDesc(&td); D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC od{};
    if (td.ArraySize > 1) { od.ViewDimension = D3D11_VPOV_DIMENSION_TEXTURE2DARRAY; od.Texture2DArray.FirstArraySlice = sub; od.Texture2DArray.ArraySize = 1; } else od.ViewDimension = D3D11_VPOV_DIMENSION_TEXTURE2D;
    ComPtr<ID3D11VideoProcessorOutputView> ov; ck(g.vdev->CreateVideoProcessorOutputView(t.Get(), en.Get(), &od, &ov), "Picture");
    RECT sr{ 0, 0, (LONG)w, (LONG)h }, dr{ 0, 0, (LONG)W, (LONG)H };
    g.vctx->VideoProcessorSetStreamSourceRect(vp.Get(), 0, TRUE, &sr); g.vctx->VideoProcessorSetStreamDestRect(vp.Get(), 0, TRUE, &dr); g.vctx->VideoProcessorSetOutputTargetRect(vp.Get(), TRUE, &dr);
    g.vctx->VideoProcessorSetStreamAutoProcessingMode(vp.Get(), 0, FALSE); g.vctx->VideoProcessorSetStreamFrameFormat(vp.Get(), 0, D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE);
    g.vctx1->VideoProcessorSetStreamColorSpace1(vp.Get(), 0, DXGI_COLOR_SPACE_RGB_FULL_G22_NONE_P709); g.vctx1->VideoProcessorSetOutputColorSpace1(vp.Get(), DXGI_COLOR_SPACE_YCBCR_STUDIO_G22_LEFT_P709);
    D3D11_VIDEO_PROCESSOR_STREAM st{}; st.Enable = TRUE; st.pInputSurface = iv.Get();
    ck(g.vctx->VideoProcessorBlt(vp.Get(), ov.Get(), 0, 1, &st), "The picture could not be converted");
  }
  void queue(IMFSample *s, int64_t at) {
    s->SetSampleTime(at * 10000000 / fps); s->SetSampleDuration(10000000 / fps); slot = at;
    { std::lock_guard<std::mutex> l(m); q.push_back({ s }); } cv.notify_one();
  }
  size_t waiting() { std::lock_guard<std::mutex> l(m); return q.size(); }
  void emit(const uint8_t *p, size_t n, int64_t t, bool key) {
    auto v = units(p, n); Bytes a; a.reserve(n + 16);
    for (auto &u : v) {
      if (!u.n) continue; int k = u.p[0] & 31;
      if (k == 7) sps.assign(u.p, u.p + u.n); else if (k == 8) pps.assign(u.p, u.p + u.n); else if (k == 5) key = true;
      if (k == 7 || k == 8 || k == 9) continue;
      uint32_t z = (uint32_t)u.n; for (int s = 24; s >= 0; s -= 8) a.push_back((uint8_t)(z >> s)); a.insert(a.end(), u.p, u.p + u.n);
    }
    if (a.empty()) return;
    std::lock_guard<std::mutex> l(mm); Bytes o;
    if (!head) {
      if (!key || sps.size() < 4 || pps.empty()) return;
      Bytes c{ 1, sps[1], sps[2], sps[3], 0xFF, 0xE1, (uint8_t)(sps.size() >> 8), (uint8_t)sps.size() }; c.insert(c.end(), sps.begin(), sps.end());
      c.push_back(1); c.push_back((uint8_t)(pps.size() >> 8)); c.push_back((uint8_t)pps.size()); c.insert(c.end(), pps.begin(), pps.end());
      if (sps[1] >= 100) c.insert(c.end(), { 0xFD, 0xF8, 0xF8, 0 }); // High: 4:2:0, 8 bit
      o = Mkv::header(W, H, fps, c, sound); head = true;
    }
    mkv.block(o, 1, t, key, a.data(), a.size());
    for (auto &e : early) mkv.block(o, 2, e.first, true, e.second.data(), e.second.size());
    early.clear(); out(o.data(), o.size());
  }
  bool pull() {
    MFT_OUTPUT_STREAM_INFO si{}; mft->GetOutputStreamInfo(outId, &si); MFT_OUTPUT_DATA_BUFFER b{}; b.dwStreamID = outId; ComPtr<IMFSample> own;
    if (!(si.dwFlags & (MFT_OUTPUT_STREAM_PROVIDES_SAMPLES | MFT_OUTPUT_STREAM_CAN_PROVIDE_SAMPLES))) {
      ck(MFCreateSample(&own), "Memory"); ComPtr<IMFMediaBuffer> mb; ck(MFCreateMemoryBuffer(std::max<DWORD>(si.cbSize, W * H * 2), &mb), "Memory"); own->AddBuffer(mb.Get()); b.pSample = own.Get();
    }
    DWORD st = 0; HRESULT hr = mft->ProcessOutput(0, 1, &b, &st); if (b.pEvents) b.pEvents->Release();
    if (hr == MF_E_TRANSFORM_STREAM_CHANGE) { ComPtr<IMFMediaType> t; if (SUCCEEDED(mft->GetOutputAvailableType(outId, 0, &t))) mft->SetOutputType(outId, t.Get(), 0); return true; }
    if (hr == MF_E_TRANSFORM_NEED_MORE_INPUT) return false; ck(hr, "The encoder stopped");
    ComPtr<IMFSample> s; if (own) s = own; else s.Attach(b.pSample);
    ComPtr<IMFMediaBuffer> mb; ck(s->ConvertToContiguousBuffer(&mb), "Encoder output"); BYTE *p; DWORD n; int64_t t = 0; UINT32 key = 0; s->GetSampleTime(&t); s->GetUINT32(MFSampleExtension_CleanPoint, &key);
    ck(mb->Lock(&p, nullptr, &n), "Encoder output"); emit(p, n, t, key != 0); mb->Unlock(); nEnc++; return true;
  }
  void run() {
    CoInitializeEx(nullptr, COINIT_MULTITHREADED); int need = 0; bool drained = false, asked = false; int64_t tStop = 0;
    try {
      while (!drained) {
        ComPtr<IMFMediaEvent> e; HRESULT hr = ev->GetEvent(MF_EVENT_FLAG_NO_WAIT, &e); bool busy = false;
        if (SUCCEEDED(hr)) {
          busy = true; MediaEventType t; e->GetType(&t); HRESULT es = S_OK; e->GetStatus(&es); ck(es, "The encoder stopped");
          if (t == METransformNeedInput) need++; else if (t == METransformHaveOutput) pull(); else if (t == METransformDrainComplete) drained = true;
        } else if (hr != MF_E_NO_EVENTS_AVAILABLE) ck(hr, "The encoder stopped");
        if (need > 0) {
          Job j; { std::lock_guard<std::mutex> l(m); if (!q.empty()) { j = q.front(); q.pop_front(); } }
          if (j.s) { ck(mft->ProcessInput(inId, j.s.Get(), 0), "The encoder did not take a picture"); need--; busy = true; }
        }
        if (stopping && !asked && !waiting()) { asked = true; tStop = now100(); mft->ProcessMessage(MFT_MESSAGE_NOTIFY_END_OF_STREAM, 0); mft->ProcessMessage(MFT_MESSAGE_COMMAND_DRAIN, 0); }
        if (asked && now100() - tStop > 30000000) break;
        if (!busy) { std::unique_lock<std::mutex> l(m); cv.wait_for(l, std::chrono::milliseconds(2)); }
      }
    } catch (const Fail &f) { error = text(f); failed = true; }
    CoUninitialize();
  }
public:
  Encoder(Gpu &gpu, uint8_t id, uint32_t w, uint32_t h, uint32_t fps, uint32_t kbit, bool cbr, bool sound) : id(id), W(w & ~1u), H(h & ~1u), fps(fps), kbit(kbit), cbr(cbr), sound(sound), g(gpu) { create(); }
  ~Encoder() { stop(); if (ComPtr<IMFShutdown> s; mft && SUCCEEDED(mft.As(&s))) s->Shutdown(); }
  void start() { th = std::thread([this] { run(); }); }
  void stop() { stopping = true; cv.notify_all(); if (th.joinable()) th.join(); }
  void repeat(int64_t at) {
    ComPtr<IMFSample> s; ComPtr<IMFMediaBuffer> b; if (!last || FAILED(MFCreateSample(&s)) || FAILED(last->GetBufferByIndex(0, &b))) return;
    s->AddBuffer(b.Get()); s->SetUnknown(MF_WRAPPED_OBJECT, last.Get()); nRep++; queue(s.Get(), at);
  }
  // Pictures sit on an even grid (1/fps). One that comes a little early or late takes the nearest free place.
  void frame(ID3D11Texture2D *src, uint32_t w, uint32_t h, int64_t t) {
    if (failed || stopping) return; if (slot < 0) t0 = t;
    int64_t at = ((t - t0) * fps + 5000000) / 10000000; if (at <= slot) { if (slot - at > 0) { nDrop++; return; } at = slot + 1; }
    if (waiting() >= 4) { nDrop++; return; }
    if (at == slot + 2 && waiting() < 2) repeat(slot + 1); // one place was missed: fill it, so the pictures stay evenly spaced
    ComPtr<IMFSample> s; if (FAILED(pool->AllocateSample(&s))) { nDrop++; return; }
    convert(src, w, h, s.Get()); last = s; queue(s.Get(), at);
  }
  // no new picture for a while (a busy moment): repeat the last one, so the stream never pauses
  void idle(int64_t t) {
    if (failed || stopping || slot < 0 || !last) return; int64_t due = ((t - t0) * fps) / 10000000;
    if (due < slot + 2 || waiting() >= 2) return;
    repeat(std::max(slot + 1, due - 1));
  }
  void sendAudio(int64_t samples, const uint8_t *p, size_t n) {
    int64_t ts = samples * 10000 / 48; std::lock_guard<std::mutex> l(mm);
    if (!head) { early.emplace_back(ts, Bytes(p, p + n)); if (early.size() > 500) early.pop_front(); return; }
    Bytes o; mkv.block(o, 2, ts, true, p, n); out(o.data(), o.size());
  }
  // Sound arrives in bursts when the computer is busy. The piece that was least late shows where the sound really belongs,
  // so the first pieces are held back to find it. After that its own sample count is the clock, corrected by at most half a
  // millisecond a piece, because a sound card and the computer's clock drift apart over hours.
  void audio(const uint8_t *p, size_t n, int64_t t) {
    n &= ~(size_t)3; if (!sound || slot < 0 || !n || failed || stopping) return;
    int64_t len = (int64_t)(n / 4), at = (t - t0) * 48 / 10000 - len + SOUND_LATER;
    if (audioSamples < 0) {
      if (at < 0 && first.empty()) return; first.emplace_back(at, Bytes(p, p + n)); if (first.size() < 12) return;
      int64_t sum = 0, best = INT64_MAX; for (auto &f : first) { best = std::min(best, f.first - sum); sum += (int64_t)(f.second.size() / 4); }
      audioSamples = std::max<int64_t>(0, best); for (auto &f : first) { sendAudio(audioSamples, f.second.data(), f.second.size()); audioSamples += (int64_t)(f.second.size() / 4); }
      first.clear(); return;
    }
    int64_t late = at - audioSamples; if (late > 24000) { audioSamples = at; late = 0; lateN = 0; lateMin = INT64_MAX; } // the sound had stopped
    lateMin = std::min(lateMin, late); if (++lateN >= 100) { drift = lateMin; lateN = 0; lateMin = INT64_MAX; }
    int64_t step = std::clamp<int64_t>(drift, -24, 24); if (std::abs(drift) < 240 && !fixing) step = 0; else { fixing = std::abs(drift) > 24; drift -= step; }
    audioSamples += step; sendAudio(audioSamples, p, n); audioSamples += len;
  }
};

/* ---------------- checks that run without the app ---------------- */
static std::string json(const std::string &s) { std::string o; for (char c : s) { if (c == '"' || c == '\\') o += '\\'; if ((unsigned char)c >= 32) o += c; } return o; }
static std::unique_ptr<Gpu> firstGpu(std::string &why) {
  for (UINT i = 0; i < 4; i++) try { auto g = std::make_unique<Gpu>(i); Encoder e(*g, 0, 1280, 720, 30, 4000, true, false); return g; } catch (const Fail &f) { if (why.empty() || f.hr != DXGI_ERROR_NOT_FOUND) why = text(f); }
  return nullptr;
}
static std::string describe(Gpu *g, const std::string &why) {
  if (!g) return "{\"ok\":false,\"why\":\"" + json(why) + "\"}";
  int best = 720; std::string enc;
  for (auto s : { std::pair<int, int>{ 1920, 1080 }, { 2560, 1440 }, { 3840, 2160 } }) try { Encoder e(*g, 0, s.first, s.second, 30, 20000, true, false); best = s.second; enc = e.encoderName; } catch (const Fail &) { break; }
  return "{\"ok\":true,\"gpu\":\"" + json(g->name) + "\",\"encoder\":\"" + json(enc) + "\",\"max\":" + std::to_string(best) + "}";
}
static int selftest(int c, char **v) {
  int W = 3840, H = 2160, fps = c > 3 ? atoi(v[3]) : 30, secs = c > 4 ? atoi(v[4]) : 5, kbit = c > 5 ? atoi(v[5]) : 25000; if (c > 2) sscanf_s(v[2], "%dx%d", &W, &H);
  std::string why; auto g = firstGpu(why); if (!g) { printf("%s\n", why.c_str()); return 1; }
  FILE *f = nullptr; if (c > 6) fopen_s(&f, v[6], "wb"); std::atomic<uint64_t> bytes{ 0 };
  D3D11_TEXTURE2D_DESC d{ (UINT)W, (UINT)H, 1, 1, DXGI_FORMAT_B8G8R8A8_UNORM, { 1, 0 }, D3D11_USAGE_DEFAULT, D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE, 0, 0 };
  ComPtr<ID3D11Texture2D> t; ComPtr<ID3D11RenderTargetView> r; ck(g->dev->CreateTexture2D(&d, nullptr, &t), "Texture"); ck(g->dev->CreateRenderTargetView(t.Get(), nullptr, &r), "Texture");
  ComPtr<ID3D11DeviceContext1> c1; g->ctx.As(&c1); std::vector<int16_t> pcm(1600 * 2);
  Encoder e(*g, 1, W, H, fps, kbit, true, true); e.out = [&](const uint8_t *p, size_t n) { bytes += n; if (f) fwrite(p, 1, n, f); }; e.start();
  int64_t t0 = now100(), cost = 0; int n = secs * fps; double ph = 0;
  for (int i = 0; i < n; i++) {
    int64_t due = t0 + (int64_t)i * 10000000 / fps; while (now100() < due) Sleep(1);
    float bg[4] = { 0.1f, 0.2f, 0.4f, 1 }, fg[4] = { 1, 1, 1, 1 }, red[4] = { 1, 0, 0, 1 }; g->ctx->ClearRenderTargetView(r.Get(), bg);
    D3D11_RECT q{ (i * W / n), H / 4, (i * W / n) + W / 10, H / 2 }, z{ 0, H * 3 / 4, W / 4, H }; c1->ClearView(r.Get(), fg, &q, 1); c1->ClearView(r.Get(), red, &z, 1);
    int64_t a = now100(); e.frame(t.Get(), W, H, a); g->finish(); cost += now100() - a;
    for (int k = 0; k < 1600; k++) { ph += 440 * 6.283185307 / 48000; pcm[k * 2] = pcm[k * 2 + 1] = (int16_t)(6000 * sin(ph)); } e.audio((uint8_t *)pcm.data(), pcm.size() * 2, now100());
  }
  e.stop(); double s = (now100() - t0) / 1e7; if (f) fclose(f);
  printf("%s | %s | %dx%d: %u of %d pictures in %.1f s (%.1f a second), %u dropped, %.1f ms each to convert, %.1f Mbps%s%s\n", g->name.c_str(), e.encoderName.c_str(), W, H, e.nEnc.load(), n, s, e.nEnc / s, e.nDrop.load(), cost / 1e4 / n, bytes * 8 / s / 1e6, e.failed ? " FAILED " : "", e.error.c_str());
  return e.failed ? 1 : 0;
}

/* ---------------- running for the app ---------------- */
struct Msg { char type; Bytes b; int64_t t; };
static std::mutex inLock; static std::condition_variable inCv; static std::deque<Msg> inbox; static bool ended = false;
static uint32_t u32(const Bytes &b, size_t i) { uint32_t v = 0; if (i + 4 <= b.size()) memcpy(&v, &b[i], 4); return v; }
static uint64_t u64(const Bytes &b, size_t i) { uint64_t v = 0; if (i + 8 <= b.size()) memcpy(&v, &b[i], 8); return v; }
static bool readAll(void *p, size_t n) { static HANDLE h = GetStdHandle(STD_INPUT_HANDLE); uint8_t *b = (uint8_t *)p; while (n) { DWORD r = 0; if (!ReadFile(h, b, (DWORD)n, &r, nullptr) || !r) return false; b += r; n -= r; } return true; }
static void reader() {
  for (;;) {
    uint32_t len; if (!readAll(&len, 4) || !len || len > (16u << 20)) break;
    Msg m; m.b.resize(len - 1); if (!readAll(&m.type, 1) || (len > 1 && !readAll(m.b.data(), len - 1))) break; m.t = now100();
    { std::lock_guard<std::mutex> l(inLock); inbox.push_back(std::move(m)); } inCv.notify_one();
  }
  { std::lock_guard<std::mutex> l(inLock); ended = true; } inCv.notify_one();
}
static int serve() {
  std::string why; auto g = firstGpu(why); std::string hello = describe(g.get(), why); send('H', Bytes(hello.begin(), hello.end()));
  std::thread(reader).detach(); std::map<uint8_t, std::unique_ptr<Encoder>> enc; int64_t tStat = 0; HANDLE proc = nullptr; DWORD procId = 0;
  double ms[2] = {}; uint32_t nMs = 0; // convert, finish
  // pictures the chip is still reading; the next one is started meanwhile, and each goes back to the app when it is done
  struct Reading { uint32_t seq; ComPtr<ID3D11Texture2D> t; ComPtr<IDXGIKeyedMutex> km; ComPtr<ID3D11Query> q; int64_t at; }; std::deque<Reading> reading;
  auto giveBack = [](uint32_t seq) { Bytes b; put32(b, seq); send('R', b); };
  auto sweep = [&] { while (!reading.empty() && (g->passed(reading.front().q.Get()) || now100() - reading.front().at > 10000000)) { auto &r = reading.front(); ms[1] += (now100() - r.at) / 1e4; if (r.km) r.km->ReleaseSync(0); r.t.Reset(); giveBack(r.seq); reading.pop_front(); } };
  auto stats = [](uint8_t id, Encoder &e) { Bytes b{ id }; put32(b, e.nEnc); put32(b, e.nRep); put32(b, e.nDrop); send('T', b); };
  auto finish = [&](uint8_t id, bool ok, const std::string &s) { Bytes b{ id, (uint8_t)ok }; b.insert(b.end(), s.begin(), s.end()); send('E', b); };
  for (;;) {
    Msg m{ 0 };
    { std::unique_lock<std::mutex> l(inLock); inCv.wait_for(l, std::chrono::milliseconds(!reading.empty() ? 1 : enc.empty() ? 500 : 5), [] { return !inbox.empty() || ended; }); if (!inbox.empty()) { m = std::move(inbox.front()); inbox.pop_front(); } else if (ended) break; }
    sweep();
    try {
      if (m.type == 'F') {
        uint32_t seq = u32(m.b, 0), pid = u32(m.b, 4), w = u32(m.b, 16), h = u32(m.b, 20); std::string bad; bool kept = false;
        if (g && !enc.empty()) try {
          if (pid != procId) { if (proc) CloseHandle(proc); proc = OpenProcess(PROCESS_DUP_HANDLE, FALSE, pid); procId = pid; }
          HANDLE own = nullptr; if (!DuplicateHandle(proc, (HANDLE)u64(m.b, 8), GetCurrentProcess(), &own, 0, FALSE, DUPLICATE_SAME_ACCESS)) throw Fail{ "The picture could not be shared", HRESULT_FROM_WIN32(GetLastError()) };
          ComPtr<ID3D11Texture2D> t; HRESULT hr = g->dev1->OpenSharedResource1(own, IID_PPV_ARGS(&t)); CloseHandle(own);
          ck(hr, "The picture could not be opened"); // for example when the app draws on another graphics chip
          D3D11_TEXTURE2D_DESC d; t->GetDesc(&d); w = std::min(w, d.Width); h = std::min(h, d.Height);
          ComPtr<IDXGIKeyedMutex> km; if (SUCCEEDED(t.As(&km)) && FAILED(km->AcquireSync(0, 100))) km.Reset();
          int64_t c2 = now100(); for (auto &e : enc) try { e.second->frame(t.Get(), w, h, m.t); } catch (const Fail &f) { e.second->error = text(f); e.second->failed = true; }
          int64_t c3 = now100(); ms[0] += (c3 - c2) / 1e4; nMs++; reading.push_back({ seq, t, km, g->mark(), c3 }); kept = true;
        } catch (const Fail &f) { bad = text(f); }
        if (!kept) giveBack(seq);
        if (!bad.empty()) for (auto &e : enc) { e.second->error = bad; e.second->failed = true; }
      } else if (m.type == 'S') {
        uint8_t id = m.b.at(0); enc.erase(id);
        if (!g) { finish(id, false, why); continue; }
        try {
          auto e = std::make_unique<Encoder>(*g, id, u32(m.b, 1), u32(m.b, 5), u32(m.b, 9), u32(m.b, 13), m.b.at(17) != 0, m.b.at(18) != 0);
          e->out = [id](const uint8_t *p, size_t n) { send('D', Bytes{ id }, p, n); }; e->start(); enc[id] = std::move(e);
        } catch (const Fail &f) { finish(id, false, text(f)); }
      } else if (m.type == 'A') { auto e = enc.find(m.b.at(0)); if (e != enc.end()) { double at = 0; if (m.b.size() > 9) { memcpy(&at, &m.b[1], 8); int64_t age = (int64_t)((epochMs() - at) * 10000); e->second->audio(m.b.data() + 9, m.b.size() - 9, now100() - std::clamp<int64_t>(age, 0, 50000000)); } } }
      else if (m.type == 'X') { auto e = enc.find(m.b.at(0)); if (e != enc.end()) { e->second->stop(); stats(e->first, *e->second);
        if (nMs) { char b[120]; int k = snprintf(b, sizeof b, "per picture: %.1f ms to start, %.1f ms on the graphics chip", ms[0] / nMs, ms[1] / nMs); send('L', Bytes(b, b + k)); memset(ms, 0, sizeof ms); nMs = 0; }
         bool ok = !e->second->failed; std::string s = e->second->error; uint8_t id = e->first; enc.erase(e); finish(id, ok, s); } }
    } catch (const std::out_of_range &) { }
    int64_t t = now100(); for (auto &e : enc) e.second->idle(t);
    for (auto e = enc.begin(); e != enc.end();) if (e->second->failed) { std::string s = e->second->error; uint8_t id = e->first; e = enc.erase(e); finish(id, false, s); } else ++e;
    if (t - tStat > 10000000) { tStat = t; for (auto &e : enc) stats(e.first, *e.second); }
  }
  enc.clear(); return 0;
}
// Load readings from Windows' own performance counters. A reading that this computer doesn't give is null.
static bool readAll(PDH_HCOUNTER h, std::vector<BYTE> &mem, PDH_FMT_COUNTERVALUE_ITEM_W *&items, DWORD &n) {
  DWORD size = 0; n = 0; if (!h || PdhGetFormattedCounterArrayW(h, PDH_FMT_DOUBLE | PDH_FMT_NOCAP100, &size, &n, nullptr) != (PDH_STATUS)PDH_MORE_DATA) return false;
  mem.resize(size); items = (PDH_FMT_COUNTERVALUE_ITEM_W *)mem.data();
  return PdhGetFormattedCounterArrayW(h, PDH_FMT_DOUBLE | PDH_FMT_NOCAP100, &size, &n, items) == ERROR_SUCCESS;
}
static int gauges() {
  SetPriorityClass(GetCurrentProcess(), BELOW_NORMAL_PRIORITY_CLASS);
  PDH_HQUERY q; if (PdhOpenQueryW(nullptr, 0, &q) != ERROR_SUCCESS) return 1;
  auto add = [&](const wchar_t *p) { PDH_HCOUNTER h = nullptr; return PdhAddEnglishCounterW(q, p, 0, &h) == ERROR_SUCCESS ? h : (PDH_HCOUNTER) nullptr; };
  PDH_HCOUNTER use = add(L"\\GPU Engine(*)\\Utilization Percentage"), ded = add(L"\\GPU Adapter Memory(*)\\Dedicated Usage"), sha = add(L"\\GPU Adapter Memory(*)\\Shared Usage"), disk = add(L"\\PhysicalDisk(_Total)\\Disk Write Bytes/sec");
  HANDLE in = GetStdHandle(STD_INPUT_HANDLE); std::vector<BYTE> mem; PDH_FMT_COUNTERVALUE_ITEM_W *it = nullptr; DWORD n = 0;
  PdhCollectQueryData(q);
  for (;;) {
    for (int k = 0; k < 10; k++) { DWORD a; if (!PeekNamedPipe(in, nullptr, 0, nullptr, &a, nullptr)) return 0; Sleep(200); } // the app closed
    PdhCollectQueryData(q); std::string o = "{";
    auto put = [&](const char *k, bool ok, double v) { char b[64]; if (ok) snprintf(b, sizeof b, "%s\"%s\":%.1f", o.size() > 1 ? "," : "", k, v); else snprintf(b, sizeof b, "%s\"%s\":null", o.size() > 1 ? "," : "", k); o += b; };
    // like Task Manager: add up every program on each part of the chip (3D, video encode...), then take the busiest part
    std::map<std::wstring, double> part; bool ok = readAll(use, mem, it, n);
    if (ok) for (DWORD i = 0; i < n; i++) { const wchar_t *e = wcsstr(it[i].szName, L"_luid_"); part[e ? e : it[i].szName] += it[i].FmtValue.doubleValue; }
    double top = 0; for (auto &p : part) top = std::max(top, p.second); put("use", ok, std::min(100.0, std::round(top)));
    double bytes = 0; bool m1 = readAll(ded, mem, it, n); if (m1) for (DWORD i = 0; i < n; i++) bytes += it[i].FmtValue.doubleValue;
    bool m2 = readAll(sha, mem, it, n); if (m2) for (DWORD i = 0; i < n; i++) bytes += it[i].FmtValue.doubleValue; put("mem", m1 || m2, bytes / 1e9);
    PDH_FMT_COUNTERVALUE d{}; bool dk = disk && PdhGetFormattedCounterValue(disk, PDH_FMT_DOUBLE, nullptr, &d) == ERROR_SUCCESS; put("disk", dk, d.doubleValue / 1e6);
    puts((o + "}").c_str()); fflush(stdout);
  }
}

int main(int c, char **v) {
  if (c > 1 && !strcmp(v[1], "--gauges")) return gauges();
  timeBeginPeriod(1); SetPriorityClass(GetCurrentProcess(), ABOVE_NORMAL_PRIORITY_CLASS);
  CoInitializeEx(nullptr, COINIT_MULTITHREADED); if (FAILED(MFStartup(MF_VERSION))) { fprintf(stderr, "Media Foundation is missing\n"); return 1; }
  int r = 1;
  try {
    if (c > 1 && !strcmp(v[1], "--probe")) { std::string why; auto g = firstGpu(why); puts(describe(g.get(), why).c_str()); r = 0; }
    else if (c > 1 && !strcmp(v[1], "--selftest")) r = selftest(c, v);
    else r = serve();
  } catch (const Fail &f) { fprintf(stderr, "%s\n", text(f).c_str()); }
  fflush(stdout); TerminateProcess(GetCurrentProcess(), r); // skip driver clean-up, which can hang
  return r;
}
