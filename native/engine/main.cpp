#include "win.hpp"
#include <mfapi.h>

namespace {
using namespace tally;
struct Foundation {
    Foundation(){check(MFStartup(MF_VERSION),"Start Media Foundation");}
    ~Foundation(){MFShutdown();}
};
LRESULT CALLBACK windowProc(HWND window,UINT msg,WPARAM w,LPARAM l){
    if(msg==WM_ERASEBKGND)return 1;
    if(msg==WM_CLOSE){PostQuitMessage(0);return 0;}
    if(msg==WM_KEYDOWN&&w==VK_ESCAPE&&IsZoomed(window)){ShowWindow(window,SW_RESTORE);return 0;}
    if(msg==WM_SIZING){
        auto* rc=reinterpret_cast<RECT*>(l);RECT margin{};
        AdjustWindowRect(&margin,WS_OVERLAPPEDWINDOW,FALSE);
        auto cw=rc->right-rc->left-margin.right+margin.left;
        auto h=std::max(1L,cw*9/16)+margin.bottom-margin.top;
        if(w==WMSZ_TOP||w==WMSZ_TOPLEFT||w==WMSZ_TOPRIGHT)rc->top=rc->bottom-h;
        else rc->bottom=rc->top+h;
        return TRUE;
    }
    return DefWindowProcW(window,msg,w,l);
}
struct Window {
    HWND handle{};
    explicit Window(HINSTANCE instance){
        WNDCLASSW klass{};
        klass.hInstance=instance;klass.lpfnWndProc=windowProc;
        klass.lpszClassName=L"TallyStudioP2Output";klass.hCursor=LoadCursorW(nullptr,IDC_ARROW);
        if(!RegisterClassW(&klass))throw std::runtime_error("Register Program window");
        RECT r{0,0,960,540};AdjustWindowRect(&r,WS_OVERLAPPEDWINDOW,FALSE);
        handle=CreateWindowExW(0,klass.lpszClassName,L"Tally Studio  |  Program",WS_OVERLAPPEDWINDOW,
            CW_USEDEFAULT,CW_USEDEFAULT,r.right-r.left,r.bottom-r.top,nullptr,nullptr,instance,nullptr);
        if(!handle)throw std::runtime_error("Create Program window");
    }
    ~Window(){if(handle)DestroyWindow(handle);}
};
void run(HINSTANCE instance,bool warp){
    Apartment apartment;Foundation mf;Window window(instance);Engine engine(window.handle,warp);
    Handle stop(CreateEventW(nullptr,TRUE,FALSE,nullptr)),started(CreateEventW(nullptr,TRUE,FALSE,nullptr));
    if(!stop.value||!started.value)throw std::runtime_error("Engine events unavailable");
    std::exception_ptr pipeError;
    std::thread ipc([&]{
        try{serve(engine,stop.value,started.value);}
        catch(...){pipeError=std::current_exception();SetEvent(stop.value);SetEvent(started.value);}
    });
    std::exception_ptr renderError;
    std::thread video;
    auto shutdown=[&]{
        SetEvent(stop.value);
        // DXGI can call into the HWND owner during Present. Keep pumping through shutdown.
        if(video.joinable()){
            HANDLE h=video.native_handle();
            while(MsgWaitForMultipleObjects(1,&h,FALSE,INFINITE,QS_ALLINPUT)==WAIT_OBJECT_0+1){
                MSG msg{};while(PeekMessageW(&msg,nullptr,0,0,PM_REMOVE))DispatchMessageW(&msg);
            }
            video.join();
        }
        ipc.join();
    };
    try{
        WaitForSingleObject(started.value,INFINITE);
        if(WaitForSingleObject(stop.value,0)!=WAIT_OBJECT_0)ShowWindow(window.handle,SW_SHOWNOACTIVATE);
        video=std::thread([&]{
            try{
                Apartment mta;
                DeadlineTimer timer;Cadence cadence;Tick epoch=now();
                if(warp)cadence.rate={8,1};
                HANDLE waits[]={stop.value,nullptr};
                while(WaitForSingleObject(stop.value,0)==WAIT_TIMEOUT){
                    if(cadence.poll(now()-epoch)){
                        engine.skipped=cadence.missed;
                        engine.render();
                    }
                    Tick left=cadence.rate.at(cadence.next)-(now()-epoch);
                    if(left>0){
                        waits[1]=timer.arm(left);
                        if(WaitForMultipleObjects(2,waits,FALSE,INFINITE)==WAIT_FAILED)
                            throw std::runtime_error("Video clock wait failed");
                    }
                }
            }catch(...){renderError=std::current_exception();SetEvent(stop.value);}
        });
        while(WaitForSingleObject(stop.value,0)==WAIT_TIMEOUT){
            MSG msg{};
            while(PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)){
                if(msg.message==WM_QUIT){SetEvent(stop.value);break;}
                TranslateMessage(&msg);DispatchMessageW(&msg);
            }
            if(MsgWaitForMultipleObjectsEx(1,&stop.value,INFINITE,QS_ALLINPUT,MWMO_INPUTAVAILABLE)==WAIT_FAILED)
                throw std::runtime_error("Window wait failed");
        }
    }catch(...){shutdown();throw;}
    shutdown();
    if(renderError)std::rethrow_exception(renderError);
    if(pipeError)std::rethrow_exception(pipeError);
}
} // namespace
int WINAPI wWinMain(HINSTANCE instance,HINSTANCE,PWSTR command,int){
    if(command && std::wstring_view(command)==L"--self-test"){
        try {
            tally::Apartment apartment;
            Foundation mf;
            return tally::pipeName().empty() ? 2 : 0;
        } catch (...) { return 3; }
    }
    bool warp=command&&std::wstring_view(command)==L"--warp-test";
    tally::warpProbe=warp;
    try{run(instance,warp);return 0;}
    catch(const std::exception& e){
        if(warp){OutputDebugStringW(tally::wide(e.what()).c_str());return 4;}
        MessageBoxW(nullptr,tally::wide(e.what()).c_str(),L"Tally Studio engine",MB_OK|MB_ICONERROR);return 1;
    }
}
