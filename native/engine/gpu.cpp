#include "win.hpp"

namespace tally {
std::wstring wide(const std::string& text){
    if(text.empty())return {};
    int n=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,text.data(),int(text.size()),nullptr,0);
    if(n<=0)throw std::runtime_error("Invalid UTF-8");
    std::wstring result(n,0);
    MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,text.data(),int(text.size()),result.data(),n);
    return result;
}
std::string utf8(const std::wstring& text){
    if(text.empty())return {};
    int n=WideCharToMultiByte(CP_UTF8,0,text.data(),int(text.size()),nullptr,0,nullptr,nullptr);
    if(n<=0)throw std::runtime_error("Unable to encode device name");
    std::string result(n,0);
    WideCharToMultiByte(CP_UTF8,0,text.data(),int(text.size()),result.data(),n,nullptr,nullptr);
    return result;
}
GPU::GPU(HWND window,bool software){
    D3D_FEATURE_LEVEL actual{};
    const D3D_FEATURE_LEVEL wanted[]={D3D_FEATURE_LEVEL_11_0};
    const auto flags=D3D11_CREATE_DEVICE_BGRA_SUPPORT|(software?0u:UINT(D3D11_CREATE_DEVICE_VIDEO_SUPPORT));
    check(D3D11CreateDevice(nullptr,software?D3D_DRIVER_TYPE_WARP:D3D_DRIVER_TYPE_HARDWARE,nullptr,flags,wanted,1,
          D3D11_SDK_VERSION,&device,&actual,&context),"Create D3D11 hardware device");
    if(software&&!window)return;
    if(!software){
    check(device.As(&video),"D3D11 video device");
    check(context.As(&processing),"D3D11 video context");
    }
    ComPtr<ID3D11Multithread> mt;
    check(context.As(&mt),"D3D multithread protection");mt->SetMultithreadProtected(TRUE);
    ComPtr<IDXGIDevice1> dxgi;check(device.As(&dxgi),"DXGI device");
    check(dxgi->SetMaximumFrameLatency(1),"Limit driver frame queue");
    ComPtr<IDXGIAdapter> parent;check(dxgi->GetAdapter(&parent),"Get GPU");
    DXGI_ADAPTER_DESC info{};check(parent->GetDesc(&info),"Get GPU name");adapter=utf8(info.Description);
    ComPtr<IDXGIFactory2> factory;
    check(parent->GetParent(IID_PPV_ARGS(&factory)),"DXGI factory");
    DXGI_SWAP_CHAIN_DESC1 d{};
    d.Width=Width;d.Height=Height;d.Format=DXGI_FORMAT_B8G8R8A8_UNORM;
    d.SampleDesc.Count=1;d.BufferUsage=DXGI_USAGE_RENDER_TARGET_OUTPUT;d.BufferCount=3;
    d.Scaling=DXGI_SCALING_STRETCH;d.SwapEffect=DXGI_SWAP_EFFECT_FLIP_DISCARD;
    check(factory->CreateSwapChainForHwnd(device.Get(),window,&d,nullptr,nullptr,&chain),"Create Program swap chain");
    factory->MakeWindowAssociation(window,DXGI_MWA_NO_ALT_ENTER);
}
ComPtr<ID3D11Texture2D> GPU::texture(int w,int h,DXGI_FORMAT format,UINT bind){
    D3D11_TEXTURE2D_DESC d{};d.Width=w;d.Height=h;d.Format=format;d.BindFlags=bind;
    d.ArraySize=1;d.MipLevels=1;d.SampleDesc.Count=1;d.Usage=D3D11_USAGE_DEFAULT;
    ComPtr<ID3D11Texture2D> result;
    check(device->CreateTexture2D(&d,nullptr,&result),"Allocate GPU texture");
    return result;
}
bool GPU::present(ID3D11Texture2D* texture){
    ComPtr<ID3D11Texture2D> back;
    check(chain->GetBuffer(0,IID_PPV_ARGS(&back)),"Get Program buffer");
    {
        std::lock_guard lock(submit);
        context->CopyResource(back.Get(),texture);
    }
    auto hr=chain->Present(0,DXGI_PRESENT_DO_NOT_WAIT);
    if(hr==DXGI_ERROR_WAS_STILL_DRAWING||hr==DXGI_STATUS_OCCLUDED)return false;
    check(hr,"Present Program");return true;
}

void Blitter::convert(ID3D11Texture2D* src,UINT slice,int w,int h,Frame& dest,bool hd,bool full){
    D3D11_TEXTURE2D_DESC in{};src->GetDesc(&in);
    const auto fit=contain(w,h);
    if(in.Width<UINT(w)||in.Height<UINT(h)||slice>=in.ArraySize)
        throw std::runtime_error("Invalid decoder texture dimensions");
    if(!processor||w!=width||h!=height){
        processor.Reset();types.Reset();views={};targets={};
        D3D11_VIDEO_PROCESSOR_CONTENT_DESC spec{};
        spec.InputFrameFormat=D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE;
        spec.InputFrameRate={Hz,1};spec.OutputFrameRate={Hz,1};
        spec.InputWidth=w;spec.InputHeight=h;spec.OutputWidth=Width;spec.OutputHeight=Height;
        spec.Usage=D3D11_VIDEO_USAGE_PLAYBACK_NORMAL;
        check(gpu.video->CreateVideoProcessorEnumerator(&spec,&types),"Enumerate video processor");
        check(gpu.video->CreateVideoProcessor(types.Get(),0,&processor),"Create video processor");
        width=w;height=h;
    }
    D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC iv{};
    iv.ViewDimension=D3D11_VPIV_DIMENSION_TEXTURE2D;iv.Texture2D.ArraySlice=slice;
    ComPtr<ID3D11VideoProcessorInputView> input;
    check(gpu.video->CreateVideoProcessorInputView(src,types.Get(),&iv,&input),"Create input view");
    std::size_t i=0;
    while(i<targets.size()&&targets[i]&&targets[i]!=dest.image.Get())++i;
    if(i>=targets.size())throw std::logic_error("Unexpected texture outside frame pool");
    if(!views[i]){
        D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC ov{};
        ov.ViewDimension=D3D11_VPOV_DIMENSION_TEXTURE2D;
        check(gpu.video->CreateVideoProcessorOutputView(dest.image.Get(),types.Get(),&ov,&views[i]),"Create output view");
        targets[i]=dest.image.Get();
    }
    std::lock_guard lock(gpu.submit);
    auto* c=gpu.processing.Get();auto* p=processor.Get();
    RECT from{0,0,w,h},to{fit.x,fit.y,fit.x+fit.w,fit.y+fit.h};
    D3D11_VIDEO_PROCESSOR_COLOR_SPACE cs{};cs.YCbCr_Matrix=hd?1:0;cs.Nominal_Range=full?2:1;
    D3D11_VIDEO_PROCESSOR_COLOR_SPACE rgb{};rgb.RGB_Range=0;rgb.Nominal_Range=2;
    D3D11_VIDEO_COLOR bg{};bg.RGBA.A=1.f;
    c->VideoProcessorSetOutputBackgroundColor(p,FALSE,&bg);
    c->VideoProcessorSetOutputColorSpace(p,&rgb);
    c->VideoProcessorSetStreamColorSpace(p,0,&cs);
    c->VideoProcessorSetStreamFrameFormat(p,0,D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE);
    c->VideoProcessorSetStreamAutoProcessingMode(p,0,FALSE);
    c->VideoProcessorSetStreamSourceRect(p,0,TRUE,&from);
    c->VideoProcessorSetStreamDestRect(p,0,TRUE,&to);
    D3D11_VIDEO_PROCESSOR_STREAM stream{};stream.Enable=TRUE;stream.pInputSurface=input.Get();
    check(c->VideoProcessorBlt(p,views[i].Get(),0,1,&stream),"GPU color conversion and scaling");
}
} // namespace tally
