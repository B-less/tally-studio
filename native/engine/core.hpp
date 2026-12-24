#pragma once
#include <array>
#include <algorithm>
#include <cstdint>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string>
#include <string_view>
#include <nlohmann/json.hpp>

namespace tally {
using Json=nlohmann::json;
using Tick=std::int64_t;
constexpr int Width=1920, Height=1080, Hz=60;
constexpr std::size_t MaxLine=131072;
struct Rate {
    int num=Hz, den=1;
    // Integer deadlines, relative to one epoch. A late frame never moves the epoch.
    Tick at(Tick frame) const {
        return (frame/num)*1'000'000*den+(frame%num)*1'000'000*den/num;
    }
    Tick due(Tick elapsed) const {
        if(elapsed<0) return -1;
        return ((elapsed+1)*num-1)/(1'000'000LL*den);
    }
};
struct Cadence {
    Rate rate{};
    Tick next=0, missed=0;
    bool poll(Tick elapsed) {
        const auto frame=rate.due(elapsed);
        if(frame<next) return false;
        missed+=frame-next;
        next=frame+1;
        return true;
    }
};
struct Fit {int x,y,w,h;};
inline Fit contain(int w,int h) {
    if(w<=0||h<=0||w>16384||h>16384) throw std::invalid_argument("Unsupported frame dimensions");
    const int ow=std::max(1,std::min(Width,Height*w/h));
    const int oh=std::max(1,std::min(Height,Width*h/w));
    return {(Width-ow)/2,(Height-oh)/2,ow,oh};
}

// Exactly one producer per pool. The producer keeps a write lease until publish.
// No slot is reused while a consumer or the last publication still owns it.
template<class Frame,std::size_t N=3> class Pool {
    std::array<std::shared_ptr<Frame>,N> slots;
    mutable std::mutex gate;
    std::shared_ptr<const Frame> latest;
public:
    template<class Make> explicit Pool(Make make) {
        for(auto& slot:slots)slot=make();
    }
    std::shared_ptr<Frame> acquire() {
        std::lock_guard lock(gate);
        for(auto& slot:slots)if(slot.use_count()==1)return slot;
        return {};
    }
    void publish(std::shared_ptr<Frame> f) {
        if(!f)throw std::invalid_argument("Empty frame");
        std::lock_guard lock(gate);
        latest=std::move(f);
    }
    std::shared_ptr<const Frame> read()const{
        std::lock_guard lock(gate);return latest;
    }
    void clear(){std::lock_guard lock(gate);latest.reset();}
};
enum class Op {Status,Camera,File,Show,Close,Mix,Stinger};
struct Request {int id;Op op;std::string source,path;Json body{};};
inline bool drivePath(std::string_view p){
    return p.size()>3&&p.size()<=3000&&((p[0]>='A'&&p[0]<='Z')||(p[0]>='a'&&p[0]<='z'))&&
        p[1]==':'&&(p[2]=='\\'||p[2]=='/')&&p.find(':',2)==p.npos&&
        std::none_of(p.begin(),p.end(),[](unsigned char c){return c<32;});
}
inline Request parse(std::string_view line){
    if(line.size()>MaxLine) throw std::invalid_argument("Request too large");
    auto j=Json::parse(line,[](int depth,Json::parse_event_t,Json&){
        if(depth>10)throw std::invalid_argument("Unexpected nesting");
        return true;
    });
    if(!j.is_object()||!j.contains("v")||j["v"]!=1||!j["v"].is_number_integer()||
       !j.contains("id")||!j["id"].is_number_integer()||j["id"]<1||j["id"]>2147483647||
       !j.contains("op")||!j["op"].is_string()) throw std::invalid_argument("Invalid request envelope");
    Request r{j.at("id").get<int>(),Op::Status,{},{}};
    const auto op=j.at("op").get<std::string>();
    if(op=="camera.open")r.op=Op::Camera;
    else if(op=="mix"){
        if(j.size()!=4||!j.at("body").is_object())throw std::invalid_argument("Invalid mixer message");
        r.op=Op::Mix;r.body=j.at("body");return r;
    }else if(op=="file.open"||op=="stinger.load"){
        r.op=op=="file.open"?Op::File:Op::Stinger;r.path=j.at("path").get<std::string>();
        if(!(r.op==Op::Stinger&&r.path.empty())&&!drivePath(r.path))throw std::invalid_argument("Choose an absolute local file path");
    }else if(op=="source.show"||op=="source.close"){
        r.op=op=="source.show"?Op::Show:Op::Close;
        r.source=j.at("source").get<std::string>();
        if(r.source!="camera"&&r.source!="file")throw std::invalid_argument("Invalid source");
    }else if(op!="status")throw std::invalid_argument("Unknown command");
    if(j.size()!=(r.op==Op::File||r.op==Op::Stinger||r.op==Op::Show||r.op==Op::Close?4u:3u))
        throw std::invalid_argument("Unexpected fields");
    return r;
}
} // namespace tally
