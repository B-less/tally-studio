#pragma once
#include "mixer.hpp"
#include <windows.h>
#include <d3d11.h>
#include <d3d11_4.h>
#include <dxgi1_3.h>
#include <wrl/client.h>
#include <atomic>
#include <chrono>
#include <sstream>
#include <thread>
#include <utility>
#include <vector>
#include <functional>
#include <filesystem>
#include <condition_variable>

namespace tally {
using Microsoft::WRL::ComPtr;
using namespace std::chrono_literals;
inline void check(HRESULT hr,const char* action) {
    if(FAILED(hr)){
        std::ostringstream msg;msg<<action<<" (HRESULT 0x"<<std::hex<<static_cast<unsigned long>(hr)<<")";
        throw std::runtime_error(msg.str());
    }
}
struct Apartment {
    Apartment(){check(CoInitializeEx(nullptr,COINIT_MULTITHREADED),"Initialize COM");}
    ~Apartment(){CoUninitialize();}
};
struct Handle {
    HANDLE value{};
    explicit Handle(HANDLE raw):value(raw){}
    Handle(const Handle&)=delete;
    Handle& operator=(const Handle&)=delete;
    ~Handle(){if(value&&value!=INVALID_HANDLE_VALUE)CloseHandle(value);}
};
inline Tick now(){
    static const auto freq=[](){LARGE_INTEGER f{};QueryPerformanceFrequency(&f);return f.QuadPart;}();
    LARGE_INTEGER t{};QueryPerformanceCounter(&t);
    return t.QuadPart/freq*1'000'000+(t.QuadPart%freq)*1'000'000/freq;
}
// QPC remains the timebase. A one-shot kernel timer only supplies the wakeup.
class DeadlineTimer {
    Handle handle{CreateWaitableTimerExW(nullptr,nullptr,CREATE_WAITABLE_TIMER_HIGH_RESOLUTION,
                                        TIMER_MODIFY_STATE|SYNCHRONIZE)};
public:
    DeadlineTimer(){
        if(!handle.value)handle.value=CreateWaitableTimerW(nullptr,FALSE,nullptr);
        if(!handle.value)throw std::runtime_error("Cannot allocate pacing timer");
    }
    HANDLE arm(Tick microseconds){
        LARGE_INTEGER due{};due.QuadPart=-10*std::max<Tick>(1,microseconds);
        if(!SetWaitableTimer(handle.value,&due,0,nullptr,nullptr,FALSE))
            throw std::runtime_error("Cannot arm pacing timer");
        return handle.value;
    }
};
std::wstring wide(const std::string&);
std::string utf8(const std::wstring&);
struct Frame {ComPtr<ID3D11Texture2D> image;ComPtr<ID3D11ShaderResourceView> view;Tick pts=0;};
struct GPU {
    ComPtr<ID3D11Device> device;
    ComPtr<ID3D11DeviceContext> context;
    ComPtr<ID3D11VideoDevice> video;
    ComPtr<ID3D11VideoContext> processing;
    ComPtr<IDXGISwapChain1> chain;
    std::recursive_mutex submit;
    std::string adapter;
    explicit GPU(HWND,bool software=false);
    ComPtr<ID3D11Texture2D> texture(int,int,DXGI_FORMAT,UINT flags);
    bool present(ID3D11Texture2D*);
};
class Blitter {
    GPU& gpu;
    ComPtr<ID3D11VideoProcessorEnumerator> types;
    ComPtr<ID3D11VideoProcessor> processor;
    std::array<ComPtr<ID3D11VideoProcessorOutputView>,3> views;
    std::array<ID3D11Texture2D*,3> targets{};
    int width=0,height=0;
public:
    explicit Blitter(GPU& g):gpu(g){}
    void convert(ID3D11Texture2D*,UINT,int,int,Frame&,bool,bool);
};
struct Source {
    GPU& gpu;
    Pool<Frame> frames;
    Blitter blit;
    std::atomic_bool stop{false};
    std::atomic_uint64_t produced{0},starved{0};
    mutable std::mutex guard;
    std::string state="closed",detail,mode;
    std::thread worker;
    std::function<void()> interrupt;
    explicit Source(GPU&);
    ~Source(){close();}
    void open(std::function<void(Source&)>);
    void close();
    void output(ID3D11Texture2D*,UINT,int,int,Tick,const char*,bool hd=true,bool full=false);
    void completed();
    Json snapshot()const;
};
void camera(Source&);
void playFile(Source&,const std::string&);
struct Surface {
    ComPtr<ID3D11Texture2D> texture;
    ComPtr<ID3D11RenderTargetView> target;
    ComPtr<ID3D11ShaderResourceView> view;
};
using Stinger=std::vector<ComPtr<ID3D11ShaderResourceView>>;
std::shared_ptr<Stinger> readStinger(GPU&,const std::string&);
class Renderer {
    GPU& g;
    ComPtr<ID3D11VertexShader> vertex;
    ComPtr<ID3D11PixelShader> pixel;
    ComPtr<ID3D11SamplerState> sampler;
    ComPtr<ID3D11Buffer> params;
    ComPtr<ID3D11BlendState> alpha;
    ComPtr<ID3D11RasterizerState> raster;
    Surface blank,cool,warm,from,to,out,preview,atlas;
    ComPtr<IDXGIKeyedMutex> mutex;
    Handle shared{nullptr};
    std::mutex nameLock;
    std::string resource;
    std::array<ID3D11ShaderResourceView*,Sources> feeds{};
    void makeAtlas();
    void clear(Surface&);
    void draw(Surface&,ID3D11ShaderResourceView*,Box={},float=1,int=0,int=0,
              int=0,float=1,int=0,float=0,ID3D11ShaderResourceView* =nullptr,
              ID3D11ShaderResourceView* =nullptr,float=.5f);
    void scene(Surface&,const Shot&);
public:
    explicit Renderer(GPU&);
    std::string name(){std::lock_guard guard(nameLock);return resource;}
    ID3D11Texture2D* render(const Mixer&,Tick,ID3D11ShaderResourceView*,ID3D11ShaderResourceView*,
                            const Stinger*,bool);
};

struct Engine {
    GPU gpu;
    Source cam,file;
    Renderer renderer;
    std::mutex state;
    Mixer mixer;
    std::string filePath,stingPath;
    std::shared_ptr<Stinger> stinger;
    std::atomic_uint64_t rendered{0};
    std::atomic_uint64_t presented{0},skipped{0},busy{0};
    std::atomic_int monitorHz{20};
    std::atomic<Tick> watching{0};
    Tick nextMonitor=0,nextRate=0;
    std::uint64_t lastMiss=0,lastBusy=0;
    explicit Engine(HWND hwnd,bool warp=false):gpu(hwnd,warp),cam(gpu),file(gpu),renderer(gpu){}
    Json execute(const Request&);
    void render();
};
inline bool warpProbe=false;
std::wstring pipeName();
void serve(Engine&,HANDLE,HANDLE);
} // namespace tally
