#pragma once
#include "core.hpp"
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
struct Frame {ComPtr<ID3D11Texture2D> image;Tick pts=0;};
struct GPU {
    ComPtr<ID3D11Device> device;
    ComPtr<ID3D11DeviceContext> context;
    ComPtr<ID3D11VideoDevice> video;
    ComPtr<ID3D11VideoContext> processing;
    ComPtr<IDXGISwapChain1> chain;
    std::recursive_mutex submit;
    std::string adapter;
    explicit GPU(HWND);
    ComPtr<ID3D11Texture2D> texture(int,int,DXGI_FORMAT,UINT flags);
    bool present(const std::shared_ptr<const Frame>&);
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
struct Engine {
    GPU gpu;
    Source cam,file;
    std::string filePath; // Accessed only by the pipe thread.
    std::atomic<Source*> program{nullptr};
    std::atomic_uint64_t presented{0},skipped{0},busy{0};
    explicit Engine(HWND hwnd):gpu(hwnd),cam(gpu),file(gpu){}
    Json execute(const Request&);
    void render();
};
std::wstring pipeName();
void serve(Engine&,HANDLE,HANDLE);
} // namespace tally
