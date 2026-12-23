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
        klass.lpszClassName=L"TallyStudioP1Output";klass.hCursor=LoadCursorW(nullptr,IDC_ARROW);
        if(!RegisterClassW(&klass))throw std::runtime_error("Register Program window");
        RECT r{0,0,960,540};AdjustWindowRect(&r,WS_OVERLAPPEDWINDOW,FALSE);
        handle=CreateWindowExW(0,klass.lpszClassName,L"Tally Studio  |  Program",WS_OVERLAPPEDWINDOW,
            CW_USEDEFAULT,CW_USEDEFAULT,r.right-r.left,r.bottom-r.top,nullptr,nullptr,instance,nullptr);
        if(!handle)throw std::runtime_error("Create Program window");
    }
    ~Window(){if(handle)DestroyWindow(handle);}
};
void run(HINSTANCE instance){
    Apartment apartment;Foundation mf;Window window(instance);Engine engine(window.handle);
    Handle stop(CreateEventW(nullptr,TRUE,FALSE,nullptr)),started(CreateEventW(nullptr,TRUE,FALSE,nullptr));
    if(!stop.value||!started.value)throw std::runtime_error("Engine events unavailable");
    std::exception_ptr pipeError;
    std::thread ipc([&]{
        try{serve(engine,stop.value,started.value);}
        catch(...){pipeError=std::current_exception();SetEvent(stop.value);SetEvent(started.value);}
    });
    auto shutdown=[&]{SetEvent(stop.value);ipc.join();};
    try{
        WaitForSingleObject(started.value,INFINITE);
        if(WaitForSingleObject(stop.value,0)!=WAIT_OBJECT_0)ShowWindow(window.handle,SW_SHOW);
        DeadlineTimer timer;Cadence cadence;Tick epoch=now();bool done=false;
        while(!done&&WaitForSingleObject(stop.value,0)==WAIT_TIMEOUT){
            MSG message{};
            while(PeekMessageW(&message,nullptr,0,0,PM_REMOVE)){
                if(message.message==WM_QUIT){done=true;break;}
                TranslateMessage(&message);DispatchMessageW(&message);
            }
            if(done)break;
            const Tick elapsed=now()-epoch;
            if(cadence.poll(elapsed)){
                engine.skipped=cadence.missed;
                engine.render();
            }
            const auto waitUs=cadence.rate.at(cadence.next)-(now()-epoch);
            if(waitUs>0){
                HANDLE waits[]={stop.value,timer.arm(waitUs)};
                if(MsgWaitForMultipleObjectsEx(2,waits,INFINITE,QS_ALLINPUT,MWMO_INPUTAVAILABLE)==WAIT_FAILED)
                    throw std::runtime_error("Program timing wait failed");
            }
        }
    }catch(...){shutdown();throw;}
    shutdown();if(pipeError)std::rethrow_exception(pipeError);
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
    try{run(instance);return 0;}
    catch(const std::exception& e){
        MessageBoxW(nullptr,tally::wide(e.what()).c_str(),L"Tally Studio engine",MB_OK|MB_ICONERROR);return 1;
    }
}
