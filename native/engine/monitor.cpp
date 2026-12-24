// This library belongs to the WPF process. The engine never owns a WPF HWND.
#include "win.hpp"
namespace {
using namespace tally;
struct Panel {
    ComPtr<ID3D11Device> device;
    ComPtr<ID3D11DeviceContext> ctx;
    ComPtr<ID3D11Texture2D> atlas;
    ComPtr<IDXGIKeyedMutex> mutex;
    struct Tile {
        ComPtr<IDXGISwapChain1> chain;
        ComPtr<ID3D11Texture2D> buffer;
        D3D11_BOX area{};
    };
    std::array<Tile,7> tiles{};
    Panel(HWND* hosts,const wchar_t* name,int warp){
        D3D_FEATURE_LEVEL actual{};
        check(D3D11CreateDevice(nullptr,warp?D3D_DRIVER_TYPE_WARP:D3D_DRIVER_TYPE_HARDWARE,nullptr,D3D11_CREATE_DEVICE_BGRA_SUPPORT,
             nullptr,0,D3D11_SDK_VERSION,&device,&actual,&ctx),"Monitor GPU");
        ComPtr<ID3D11Device1> dev;check(device.As(&dev),"Shared texture device");
        check(dev->OpenSharedResourceByName(name,DXGI_SHARED_RESOURCE_READ|DXGI_SHARED_RESOURCE_WRITE,
              IID_PPV_ARGS(&atlas)),"Open engine monitor");
        check(atlas.As(&mutex),"Sync monitor");
        ComPtr<IDXGIDevice> dx;check(device.As(&dx),"Monitor DXGI");
        ComPtr<IDXGIAdapter> adapter;check(dx->GetAdapter(&adapter),"Monitor adapter");
        ComPtr<IDXGIFactory2> factory;check(adapter->GetParent(IID_PPV_ARGS(&factory)),"Monitor factory");
        for(UINT i=0;i<tiles.size();++i){
            auto& tile=tiles[i];auto hwnd=hosts[i];
            DXGI_SWAP_CHAIN_DESC1 d{};
            d.Width=i<2?640:256;d.Height=i<2?360:144;d.Format=DXGI_FORMAT_B8G8R8A8_UNORM;
            d.SampleDesc.Count=1;d.BufferUsage=DXGI_USAGE_RENDER_TARGET_OUTPUT;d.BufferCount=2;
            d.Scaling=DXGI_SCALING_STRETCH;d.SwapEffect=DXGI_SWAP_EFFECT_DISCARD;
            check(factory->CreateSwapChainForHwnd(device.Get(),hwnd,&d,nullptr,nullptr,&tile.chain),"Tile chain");
            factory->MakeWindowAssociation(hwnd,DXGI_MWA_NO_ALT_ENTER);
            check(tile.chain->GetBuffer(0,IID_PPV_ARGS(&tile.buffer)),"Monitor buffer");
            UINT x=i<2?640*i:256*(i-2),y=i<2?0:360;
            tile.area={x,y,0,x+d.Width,y+d.Height,1};
        }
    }
    int tick(){
        auto hr=mutex->AcquireSync(1,0);
        if(hr==HRESULT(WAIT_TIMEOUT))return 0;
        if(hr!=S_OK)return -1;
        for(auto& tile:tiles)
            ctx->CopySubresourceRegion(tile.buffer.Get(),0,0,0,0,atlas.Get(),0,&tile.area);
        ctx->Flush();
        if(FAILED(mutex->ReleaseSync(0)))return -1;
        for(auto& tile:tiles){
            hr=tile.chain->Present(0,DXGI_PRESENT_DO_NOT_WAIT);
            if(FAILED(hr)&&hr!=DXGI_ERROR_WAS_STILL_DRAWING)return -1;
        }
        return 1;
    }
};
}
extern "C" __declspec(dllexport) void* __cdecl TSOpen(HWND* hosts,const wchar_t* name,int warp){
    try{return new Panel(hosts,name,warp);}catch(...){return nullptr;}
}
extern "C" __declspec(dllexport) int __cdecl TSFrame(void* p){
    return static_cast<Panel*>(p)->tick();
}
extern "C" __declspec(dllexport) void __cdecl TSClose(void* p){delete static_cast<Panel*>(p);}
