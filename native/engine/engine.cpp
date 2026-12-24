#include "win.hpp"
#include <fstream>
namespace tally {
Source::Source(GPU& g):gpu(g),frames([&g]{
    auto slot=std::make_shared<Frame>();
    slot->image=g.texture(Width,Height,DXGI_FORMAT_B8G8R8A8_UNORM,
                          D3D11_BIND_RENDER_TARGET|D3D11_BIND_SHADER_RESOURCE);
    check(g.device->CreateShaderResourceView(slot->image.Get(),nullptr,&slot->view),"Input view");
    return slot;
}),blit(g){}
void Source::open(std::function<void(Source&)> run){
    close();stop=false;produced=0;starved=0;
    {std::lock_guard lock(guard);state="opening";detail.clear();mode.clear();}
    worker=std::thread([this,run=std::move(run)]{
        try{Apartment apartment;run(*this);}
        catch(const std::exception& e){
            if(!stop){std::lock_guard lock(guard);state="error";detail=e.what();}
        }
    });
}
void Source::close(){
    stop=true;
    std::function<void()> wake;
    {std::lock_guard lock(guard);wake=std::move(interrupt);interrupt={};}
    if(wake)wake();
    if(worker.joinable())worker.join();
    frames.clear();produced=0;starved=0;
    std::lock_guard lock(guard);state="closed";mode.clear();detail.clear();
}
void Source::output(ID3D11Texture2D* input,UINT slice,int w,int h,Tick pts,
                    const char* route,bool hd,bool full){
    auto frame=frames.acquire();
    if(!frame){++starved;return;}
    blit.convert(input,slice,w,h,*frame,hd,full);
    frame->pts=pts;
    frames.publish(std::move(frame));
    if(++produced==1){
        std::lock_guard lock(guard);
        mode=std::to_string(w)+"x"+std::to_string(h)+" / "+route;
        state="ready";
    }
}
void Source::completed(){std::lock_guard lock(guard);state="ended";}
Json Source::snapshot()const{
    std::lock_guard lock(guard);
    return {{"state",state},{"detail",detail},{"mode",mode},
            {"frames",produced.load()},{"poolMisses",starved.load()}};
}
Json Engine::execute(const Request& r){
    std::string error;
    const int index=r.source=="camera"?1:2;
    Source& source=index==1?cam:file;
    watching=now();
    if(warpProbe)std::ofstream("engine-test.txt",std::ios::app)<<"Received "<<r.id<<" at "<<now()<<" render "<<rendered.load()<<"\n";
    try{
        switch(r.op){
        case Op::Status:break;
        case Op::Camera:ensure(bool(gpu.video),"Video devices disabled during WARP test");cam.open(camera);break;
        case Op::File:ensure(bool(gpu.video),"File input disabled during WARP test");filePath=r.path;file.open([path=r.path](Source& src){playFile(src,path);});break;
        case Op::Show:{
            ensure(bool(source.frames.read()),"No frame available yet");
            std::lock_guard guard(state);
            mixer.pg=index;mixer.transition.set(0);mixer.automatic=false;
            break;
        }
        case Op::Close:{
            {
                std::lock_guard guard(state);
                if(mixer.pg==index)mixer.pg=0;
                if(mixer.pv==index)mixer.pv=0;
            }
            source.close();if(index==2)filePath.clear();break;
        }
        case Op::Stinger:{
            auto pending=readStinger(gpu,r.path);
            std::lock_guard guard(state);
            ensure(!mixer.moving(),"Wait for the transition to finish");
            stinger.swap(pending);stingPath=r.path;break;
        }
        case Op::Mix:{
            std::lock_guard guard(state);
            if(r.body.at("action")=="preview"){
                auto id=number(r.body,"input",0,Sources-1);
                if(id==1||id==2)ensure(bool((id==1?cam:file).frames.read()),"Input is not ready");
            }
            mixer.apply(r.body,now());break;
        }
        }
    }catch(const Json::exception&){error="Invalid mixer data";}
    catch(const std::exception& e){error=e.what();}
    Mixer snapshot;
    Tick t=now();
    {std::lock_guard guard(state);mixer.advance(t);snapshot=mixer;}
    if(warpProbe)std::ofstream("engine-test.txt",std::ios::app)<<"Ready "<<r.id<<" at "<<now()<<" render "<<rendered.load()<<"\n";
    const char* names[]={"black","camera","file","orbit","dusk"};
    return {{"v",1},{"id",r.id},{"ok",error.empty()},{"error",error},
        {"adapter",gpu.adapter},{"filePath",filePath},{"camera",cam.snapshot()},{"file",file.snapshot()},
        {"rendered",rendered.load()},{"program",names[snapshot.pg]},{"atlas",renderer.name()},{"monitorHz",monitorHz.load()},
        {"mix",snapshot.json()},{"auto",snapshot.automatic},{"progress",snapshot.transition.value(t)},
        {"blackLevel",snapshot.black.value(t)},{"stinger",stingPath},
        {"presented",presented.load()},{"late",skipped.load()},{"busy",busy.load()}};
}
void Engine::render(){
    Tick t=now();
    Mixer current;std::shared_ptr<Stinger> custom;
    {std::lock_guard lock(state);mixer.advance(t);current=mixer;custom=stinger;}
    if(t>=nextRate){
        auto late=skipped.load(),blocked=busy.load();
        monitorHz=monitorRate(monitorHz.load(),Tick(late-lastMiss),blocked>lastBusy);
        lastMiss=late;lastBusy=blocked;nextRate=t+1000000;
    }
    bool watch=t>=nextMonitor&&t-watching.load()<1500000;
    if(watch)nextMonitor=t+1000000/monitorHz.load()-1000;
    auto c=cam.frames.read(),f=file.frames.read();
    auto* picture=renderer.render(current,t,c?c->view.Get():nullptr,f?f->view.Get():nullptr,custom.get(),watch);
    ++rendered;
    if(gpu.present(picture))++presented;else ++busy;
}
} // namespace tally
