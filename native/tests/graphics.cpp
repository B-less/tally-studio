#include "win.hpp"
#include <iostream>
#include <set>
using namespace tally;
// Deliberate readback in the test executable only.
int main(){
    try{
        Apartment mta;
        GPU gpu(nullptr,true);
        Renderer render(gpu);
        Mixer m;
        auto solid=[&](float r,float g,float b,float alpha){
            auto texture=gpu.texture(Width,Height,DXGI_FORMAT_B8G8R8A8_UNORM,D3D11_BIND_RENDER_TARGET|D3D11_BIND_SHADER_RESOURCE);
            ComPtr<ID3D11RenderTargetView> target;
            check(gpu.device->CreateRenderTargetView(texture.Get(),nullptr,&target),"Color target");
            const float rgba[]={r,g,b,alpha};
            gpu.context->ClearRenderTargetView(target.Get(),rgba);
            ComPtr<ID3D11ShaderResourceView> view;
            check(gpu.device->CreateShaderResourceView(texture.Get(),nullptr,&view),"Color field");return view;
        };
        auto red=solid(1,0,0,1),blue=solid(0,0,1,1);
        Stinger stinger{solid(0,1,0,.5f)};
        D3D11_TEXTURE2D_DESC d{};d.Width=Width;d.Height=Height;d.SampleDesc.Count=d.ArraySize=d.MipLevels=1;
        d.Format=DXGI_FORMAT_B8G8R8A8_UNORM;d.Usage=D3D11_USAGE_STAGING;d.CPUAccessFlags=D3D11_CPU_ACCESS_READ;
        ComPtr<ID3D11Texture2D> read;
        check(gpu.device->CreateTexture2D(&d,nullptr,&read),"Allocate test readback");
        auto samples=[&](const Stinger* custom=nullptr){
            auto* image=render.render(m,1000000,red.Get(),blue.Get(),custom,false);
            gpu.context->CopyResource(read.Get(),image);
            D3D11_MAPPED_SUBRESOURCE map{};
            check(gpu.context->Map(read.Get(),0,D3D11_MAP_READ,0,&map),"Read pixels");
            std::array<unsigned,3> result{};
            for(int i=0;i<3;i++){
                auto* row=static_cast<BYTE*>(map.pData)+540*map.RowPitch;
                result[i]=reinterpret_cast<unsigned*>(row)[240+720*i]&0xffffff;
            }
            gpu.context->Unmap(read.Get(),0);return result;
        };
        ensure(samples()[1]==0,"Black is not black");
        m.pg=1;m.pv=2;
        ensure(samples()[1]==0xff0000,"Red route failed");
        m.cut();ensure(samples()[1]==0xff,"Blue route failed");m.cut();
        m.transition.set(.5f);
        for(int i=0;i<=Sting;i++){
            m.keys[0].effect=i;
            auto v=samples();std::cout<<"Effect "<<i<<" samples "<<std::hex<<v[0]<<" "<<v[1]<<" "<<v[2]<<"\n";
            if(i==Fly)ensure(v[0]==0xff0000&&v[2]==0xff,"Fly enters from right");
            if(i==Wipe)ensure(v[0]==0xff&&v[2]==0xff0000,"Reveal direction");
            if(i==Slide||i==Cube)ensure(v[0]>0x800000&&v[2]<=0xff&&v[2]>128,"Slide or cube direction");
            if(i==Fade||i==Zoom||i==Merge)ensure((v[1]>>16)>=126&&(v[1]&255)>=126,"Blend failed");
            if(i==Sting)ensure(v[1]!=0xff&&v[1]!=0xff0000,"Stinger mask failed");
        }
        unsigned color=samples(&stinger)[1];
        ensure((color>>16)==0&&((color>>8)&255)>=126&&(color&255)>=126,"Straight alpha");
        m.transition.set(0);
        m.scenes[1].layers[9]={true,2,{25,25,50,50},{0,0,100,100}};
        auto v=samples();ensure(v[0]==0xff0000&&v[1]==0xff&&v[2]==0xff0000,"Layer 10");
        m.overlays[7].source=1;m.overlays[7].box={};m.overlays[7].show.set(1);
        ensure(samples()[1]==0xff0000,"Overlay 8");
        m.black.set(1);ensure(samples()[1]==0,"Full fade must cover overlays");
        m.black.set(0);m.overlays[7].show.set(0);
        m.pg=3;auto cool=samples();m.pg=4;auto warm=samples();
        ensure(cool!=warm&&warm[1]!=0&&cool[1]!=0,"Generated inputs");
        std::cout<<"WARP compositor checks passed\n";
        return 0;
    }catch(const std::exception& e){std::cerr<<e.what()<<"\n";return 1;}
}
