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
Source::Source(GPU& g):gpu(g),frames([&g]{
    auto slot=std::make_shared<Frame>();
    slot->image=g.texture(Width,Height,DXGI_FORMAT_B8G8R8A8_UNORM,
                          D3D11_BIND_RENDER_TARGET|D3D11_BIND_SHADER_RESOURCE);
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
    Source* s=r.source=="camera"?&cam:&file;
    switch(r.op){
        case Op::Status:break;
        case Op::Camera:cam.open(camera);break;
        case Op::File:filePath=r.path;file.open([path=r.path](Source& src){playFile(src,path);});break;
        case Op::Show:
            if(!s->frames.read())error="No frame available yet";
            else program=s;
            break;
        case Op::Close:
            if(program.load()==s)program=nullptr;
            s->close();if(s==&file)filePath.clear();break;
    }
    auto* active=program.load();
    return {{"v",1},{"id",r.id},{"ok",error.empty()},{"error",error},
        {"adapter",gpu.adapter},{"filePath",filePath},{"camera",cam.snapshot()},{"file",file.snapshot()},
        {"program",active==&cam?"camera":active==&file?"file":"black"},
        {"presented",presented.load()},{"late",skipped.load()},{"busy",busy.load()}};
}
void Engine::render(){
    const auto* selected=program.load();
    auto frame=selected?selected->frames.read():nullptr;
    if(gpu.present(frame))++presented;else ++busy;
}
} // namespace tally
