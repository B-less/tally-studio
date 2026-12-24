#include "win.hpp"
#include "shader.hpp"
#include <d3dcompiler.h>
#include <wincodec.h>
#include <iomanip>
namespace tally {
namespace {
struct Constants {
    float rect[4],crop[4],shape[4],ink[4],flags[4];
};
ComPtr<ID3DBlob> compile(const char* entry,const char* profile){
    ComPtr<ID3DBlob> code,errors;
    auto hr=D3DCompile(signalShader,sizeof(signalShader)-1,"mix.hlsl",nullptr,nullptr,entry,profile,
                       D3DCOMPILE_OPTIMIZATION_LEVEL3,0,&code,&errors);
    if(FAILED(hr)&&errors)throw std::runtime_error(static_cast<const char*>(errors->GetBufferPointer()));
    check(hr,"Compile compositor shader");return code;
}
Surface target(GPU& g){
    Surface s;
    s.texture=g.texture(Width,Height,DXGI_FORMAT_B8G8R8A8_UNORM,D3D11_BIND_RENDER_TARGET|D3D11_BIND_SHADER_RESOURCE);
    check(g.device->CreateRenderTargetView(s.texture.Get(),nullptr,&s.target),"Create canvas");
    check(g.device->CreateShaderResourceView(s.texture.Get(),nullptr,&s.view),"Read canvas");
    return s;
}
}
Renderer::Renderer(GPU& gpu):g(gpu){
    auto vs=compile("vs","vs_5_0"),ps=compile("ps","ps_5_0");
    auto* d=g.device.Get();
    check(d->CreateVertexShader(vs->GetBufferPointer(),vs->GetBufferSize(),nullptr,&vertex),"Vertex shader");
    check(d->CreatePixelShader(ps->GetBufferPointer(),ps->GetBufferSize(),nullptr,&pixel),"Pixel shader");
    D3D11_BUFFER_DESC cb{};cb.ByteWidth=sizeof(Constants);cb.Usage=D3D11_USAGE_DYNAMIC;
    cb.BindFlags=D3D11_BIND_CONSTANT_BUFFER;cb.CPUAccessFlags=D3D11_CPU_ACCESS_WRITE;
    check(d->CreateBuffer(&cb,nullptr,&params),"Mixer parameters");
    D3D11_SAMPLER_DESC sm{};sm.Filter=D3D11_FILTER_MIN_MAG_MIP_LINEAR;sm.MaxLOD=D3D11_FLOAT32_MAX;
    sm.AddressU=sm.AddressV=sm.AddressW=D3D11_TEXTURE_ADDRESS_CLAMP;
    sm.ComparisonFunc=D3D11_COMPARISON_NEVER;sm.MaxAnisotropy=1;
    check(d->CreateSamplerState(&sm,&sampler),"Mixer sampler");
    D3D11_BLEND_DESC blendDesc{};
    blendDesc.RenderTarget[0]={TRUE,D3D11_BLEND_SRC_ALPHA,D3D11_BLEND_INV_SRC_ALPHA,D3D11_BLEND_OP_ADD,
                              D3D11_BLEND_ONE,D3D11_BLEND_INV_SRC_ALPHA,D3D11_BLEND_OP_ADD,D3D11_COLOR_WRITE_ENABLE_ALL};
    check(d->CreateBlendState(&blendDesc,&alpha),"Compositing");
    D3D11_RASTERIZER_DESC rs{};rs.FillMode=D3D11_FILL_SOLID;rs.CullMode=D3D11_CULL_NONE;rs.DepthClipEnable=TRUE;
    check(d->CreateRasterizerState(&rs,&raster),"Raster state");
    blank=target(g);cool=target(g);warm=target(g);from=target(g);to=target(g);out=target(g);preview=target(g);
    clear(blank);
    if(g.chain)makeAtlas();
}
void Renderer::makeAtlas(){
    std::lock_guard guard(nameLock);
    resource.clear();atlas={};mutex.Reset();
    if(shared.value){CloseHandle(shared.value);shared.value=nullptr;}
    D3D11_TEXTURE2D_DESC d{};
    d.Width=1280;d.Height=504;d.MipLevels=d.ArraySize=d.SampleDesc.Count=1;
    d.Format=DXGI_FORMAT_B8G8R8A8_UNORM;d.BindFlags=D3D11_BIND_RENDER_TARGET|D3D11_BIND_SHADER_RESOURCE;
    d.MiscFlags=D3D11_RESOURCE_MISC_SHARED_NTHANDLE|D3D11_RESOURCE_MISC_SHARED_KEYEDMUTEX;
    GUID id{};wchar_t label[48]{};
    ComPtr<IDXGIResource1> dx;
    if(FAILED(CoCreateGuid(&id))||!StringFromGUID2(id,label,48)||
       FAILED(g.device->CreateTexture2D(&d,nullptr,&atlas.texture))||
       FAILED(g.device->CreateRenderTargetView(atlas.texture.Get(),nullptr,&atlas.target))||
       FAILED(atlas.texture.As(&dx))||FAILED(atlas.texture.As(&mutex)))return;
    std::wstring name=L"Local\\TallyStudio-"+std::wstring(label);
    if(FAILED(dx->CreateSharedHandle(nullptr,DXGI_SHARED_RESOURCE_READ|DXGI_SHARED_RESOURCE_WRITE,
                                     name.c_str(),&shared.value))){mutex.Reset();return;}
    resource=utf8(name);
}
void Renderer::clear(Surface& dst){
    const float color[]={0,0,0,1};
    g.context->ClearRenderTargetView(dst.target.Get(),color);
}
void Renderer::draw(Surface& dst,ID3D11ShaderResourceView* src,Box b,float opacity,int border,
                    int color,int mode,float progress,int effect,float seconds,ID3D11ShaderResourceView* second,
                    ID3D11ShaderResourceView* custom,float point){
    auto* c=g.context.Get();
    constexpr float inks[][3]={{1,1,1},{.19f,.94f,.8f},{1,.34f,.38f},{1,.76f,.24f},{0,0,0}};
    Constants k{{b.x*.01f,b.y*.01f,b.w*.01f,b.h*.01f},
                {b.left*.01f,b.top*.01f,b.right*.01f,b.bottom*.01f},
                {b.angle*.01745329252f,opacity,float(border),progress},
                {inks[color][0],inks[color][1],inks[color][2],custom?1.f:0.f},
                {float(mode),float(effect),seconds,point}};
    if(mode==3){k.ink[0]=1.f-opacity;k.shape[1]=1.f;}
    D3D11_MAPPED_SUBRESOURCE mapped{};
    check(c->Map(params.Get(),0,D3D11_MAP_WRITE_DISCARD,0,&mapped),"Write mixer constants");
    memcpy(mapped.pData,&k,sizeof(k));c->Unmap(params.Get(),0);
    ID3D11ShaderResourceView* views[]={src,second,custom};
    c->OMSetRenderTargets(1,dst.target.GetAddressOf(),nullptr);
    c->PSSetShaderResources(0,3,views);
    c->Draw(3,0);
    ID3D11ShaderResourceView* empty[3]{};c->PSSetShaderResources(0,3,empty);
    c->OMSetRenderTargets(0,nullptr,nullptr);
}
void Renderer::scene(Surface& dst,const Shot& shot){
    clear(dst);
    for(int i=0;i<shot.count;i++){
        auto& item=shot.items[i];auto* src=feeds[item.source];
        if(src)draw(dst,src,item.box);
    }
}
ID3D11Texture2D* Renderer::render(const Mixer& m,Tick t,ID3D11ShaderResourceView* cam,
        ID3D11ShaderResourceView* file,const Stinger* sting,bool monitor){
    std::lock_guard lock(g.submit);
    auto* c=g.context.Get();
    c->IASetInputLayout(nullptr);c->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
    c->VSSetShader(vertex.Get(),nullptr,0);c->PSSetShader(pixel.Get(),nullptr,0);
    c->PSSetSamplers(0,1,sampler.GetAddressOf());c->PSSetConstantBuffers(0,1,params.GetAddressOf());
    c->RSSetState(raster.Get());c->OMSetBlendState(alpha.Get(),nullptr,0xffffffff);
    auto viewport=[&](float x,float y,float w,float h){
        D3D11_VIEWPORT vp{x,y,w,h,0,1};c->RSSetViewports(1,&vp);
    };
    viewport(0,0,Width,Height);
    const float p=m.transition.value(t),dim=m.black.value(t);
    int fx=m.keys[m.selected].effect;
    Shot a(m,m.pg,t),b(m,m.pv,t);
    bool publish=false;
    if(monitor&&mutex){
        auto result=mutex->AcquireSync(0,0);
        if(result==S_OK)publish=true;
        else if(result!=HRESULT(WAIT_TIMEOUT))makeAtlas();
    }
    bool used[Sources]={};
    auto mark=[&](const Shot& s){for(int i=0;i<s.count;++i)used[s.items[i].source]=true;};
    mark(a);if(p>0||publish)mark(b);
    for(auto& o:m.overlays)if(o.show.value(t)>0)used[o.source]=true;
    const float seconds=float(t%3600000000LL)*.000001f;
    if(used[3]||publish)draw(cool,nullptr,{},1,0,0,1,0,0,seconds);
    if(used[4]||publish)draw(warm,nullptr,{},1,0,0,2,0,0,seconds);
    feeds={blank.view.Get(),cam,file,cool.view.Get(),warm.view.Get()};
    if(p>0&&fx==Merge){
        if(publish)scene(preview,b);
        mergeShots(a,b,p);
    }
    scene(from,a);
    if(p>0||publish)scene(to,b);
    ID3D11ShaderResourceView* overlay=nullptr;
    if(p>0&&fx==Sting&&sting&&!sting->empty()){
        auto i=std::min(sting->size()-1,size_t(p*float(sting->size())));
        overlay=(*sting)[i].Get();
    }
    if(p<=0)c->CopyResource(out.texture.Get(),from.texture.Get());
    else draw(out,from.view.Get(),{},1,0,0,3,p,fx,0,to.view.Get(),overlay,m.cutPoint*.01f);
    for(auto& o:m.overlays){
        auto* src=feeds[o.source];float k=ease(o.show.value(t));
        if(!src||k<=0)continue;
        Box box=o.box;float opacity=1;int mode=0;
        switch(o.show.end>0?o.enter:o.exit){
            case 0:opacity=k;break;
            case 1:mode=4;break;
            case 2:box.x+=(100-box.x)*(1-k);break;
            case 3:box.y+=(100-box.y)*(1-k);break;
            case 4:box.x+=box.w*(1-k)*.5f;box.y+=box.h*(1-k)*.5f;box.w*=k;box.h*=k;break;
        }
        draw(out,src,box,opacity,o.border,o.color,mode,k);
    }
    if(dim>0)draw(out,blank.view.Get(),{},dim);
    if(publish){
        clear(atlas);
        viewport(0,0,640,360);draw(atlas,(p>0&&fx==Merge?preview:to).view.Get());
        viewport(640,0,640,360);draw(atlas,out.view.Get());
        for(int i=0;i<Sources;i++){
            viewport(float(i*256),360,256,144);
            if(feeds[i])draw(atlas,feeds[i]);
        }
        if(FAILED(mutex->ReleaseSync(1)))makeAtlas();
    }
    return out.texture.Get();
}
std::shared_ptr<Stinger> readStinger(GPU& g,const std::string& name){
    if(name.empty())return {};
    namespace fs=std::filesystem;
    fs::path path(wide(name));
    auto stem=path.stem().wstring();
    size_t split=stem.find_last_not_of(L"0123456789")+1;
    auto digits=stem.substr(split);
    ensure(_wcsicmp(path.extension().c_str(),L".png")==0&&!digits.empty()&&digits.size()<=8,
           "Choose a numbered PNG sequence, for example wipe0001.png");
    auto first=std::stoul(digits);
    ComPtr<IWICImagingFactory> factory;
    check(CoCreateInstance(CLSID_WICImagingFactory,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&factory)),"PNG decoder");
    auto frames=std::make_shared<Stinger>();std::uint64_t bytes=0;
    UINT w=0,h=0;
    for(unsigned i=0;;i++){
        std::wostringstream current;
        current<<stem.substr(0,split)<<std::setfill(L'0')<<std::setw(int(digits.size()))<<first+i<<path.extension().wstring();
        auto item=path.parent_path()/current.str();
        if(!fs::is_regular_file(item))break;
        ensure(i<180,"Stinger exceeds 180 frames");
        ComPtr<IWICBitmapDecoder> decoder;ComPtr<IWICBitmapFrameDecode> frame;
        check(factory->CreateDecoderFromFilename(item.c_str(),nullptr,GENERIC_READ,WICDecodeMetadataCacheOnDemand,&decoder),"Open PNG");
        GUID format{};check(decoder->GetContainerFormat(&format),"PNG format");ensure(format==GUID_ContainerFormatPng,"Expected PNG");
        check(decoder->GetFrame(0,&frame),"Read PNG");UINT x=0,y=0;check(frame->GetSize(&x,&y),"PNG size");
        if(!i){w=x;h=y;}
        ensure(x==w&&y==h&&w&&h&&w<=1920&&h<=1080,"Use matching PNG dimensions up to 1920 by 1080");
        bytes+=4ULL*w*h;ensure(bytes<=256ULL*1024*1024,"Stinger exceeds 256 MiB of decoded frames");
        ComPtr<IWICFormatConverter> conv;check(factory->CreateFormatConverter(&conv),"Convert PNG");
        check(conv->Initialize(frame.Get(),GUID_WICPixelFormat32bppBGRA,WICBitmapDitherTypeNone,
                         nullptr,0,WICBitmapPaletteTypeCustom),"Decode straight alpha");
        std::vector<BYTE> pixels(w*h*4);check(conv->CopyPixels(nullptr,w*4,UINT(pixels.size()),pixels.data()),"Read PNG pixels");
        D3D11_TEXTURE2D_DESC d{};d.Width=w;d.Height=h;d.ArraySize=d.MipLevels=d.SampleDesc.Count=1;
        d.Format=DXGI_FORMAT_B8G8R8A8_UNORM;d.Usage=D3D11_USAGE_IMMUTABLE;d.BindFlags=D3D11_BIND_SHADER_RESOURCE;
        D3D11_SUBRESOURCE_DATA data{pixels.data(),4*w,0};
        ComPtr<ID3D11Texture2D> tex;ComPtr<ID3D11ShaderResourceView> view;
        check(g.device->CreateTexture2D(&d,&data,&tex),"Upload PNG");
        check(g.device->CreateShaderResourceView(tex.Get(),nullptr,&view),"Read stinger texture");
        frames->push_back(view);
    }
    ensure(frames->size()>=2,"Select the first of at least two consecutive numbered PNGs");
    return frames;
}
} // namespace tally
