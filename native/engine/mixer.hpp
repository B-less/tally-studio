#pragma once
#include "core.hpp"
#include <cmath>
namespace tally {
constexpr int Sources=5, Layers=10, Channels=8;
enum Fx {Fade,Wipe,Slide,Fly,Zoom,Cube,Merge,Sting};
inline void ensure(bool ok,const char* msg="Invalid mixer settings"){
    if(!ok)throw std::invalid_argument(msg);
}
inline int number(const Json& j,const char* key,int lo,int hi){
    const auto& v=j.at(key);
    ensure(v.is_number_integer()&&v>=lo&&v<=hi);
    return v.get<int>();
}
inline bool flag(const Json& j,const char* key){return j.at(key).get<bool>();}
inline float ease(float u){return u*u*(3.f-2.f*u);}
inline float blend(float a,float b,float t){return a+(b-a)*t;}
struct Ramp {
    float start=0,end=0;
    Tick time=0,length=0;
    float value(Tick t)const{
        if(length<=0||t>=time+length)return end;
        return blend(start,end,std::clamp(float(t-time)/float(length),0.f,1.f));
    }
    void go(float to,int ms,Tick t){
        start=value(t);end=to;time=t;
        length=Tick(1000.f*float(ms)*std::abs(start-end));
    }
    void set(float v){start=end=v;length=0;}
};
// Layout coordinates are percentages of the 16:9 canvas. Crops are percentages of the source.
struct Box {
    float x=0,y=0,w=100,h=100,angle=0,left=0,top=0,right=0,bottom=0;
    static Box read(const Json& j){
        Box b{float(number(j,"x",-100,100)),float(number(j,"y",-100,100)),
              float(number(j,"w",1,200)),float(number(j,"h",1,200)),float(number(j,"angle",-360,360)),
              float(number(j,"left",0,99)),float(number(j,"top",0,99)),
              float(number(j,"right",0,99)),float(number(j,"bottom",0,99))};
        ensure(b.left+b.right<100&&b.top+b.bottom<100,"Crop removes the whole picture");
        return b;
    }
    Json json()const{
        return {{"x",int(x)},{"y",int(y)},{"w",int(w)},{"h",int(h)},{"angle",int(angle)},
                {"left",int(left)},{"top",int(top)},{"right",int(right)},{"bottom",int(bottom)}};
    }
};
inline Box tween(Box a,Box b,float t){
    return {blend(a.x,b.x,t),blend(a.y,b.y,t),blend(a.w,b.w,t),blend(a.h,b.h,t),
            blend(a.angle,b.angle,t),blend(a.left,b.left,t),blend(a.top,b.top,t),
            blend(a.right,b.right,t),blend(a.bottom,b.bottom,t)};
}
struct Layer {
    bool enabled=false;
    int source=3;
    Box a{62,62,34,34},b{4,4,46,46};
    Json json()const{return {{"enabled",enabled},{"source",source},{"a",a.json()},{"b",b.json()}};}
    static Layer read(const Json& j){
        return {flag(j,"enabled"),number(j,"source",0,Sources-1),Box::read(j.at("a")),Box::read(j.at("b"))};
    }
};
struct Scene {
    std::array<Layer,Layers> layers{};
    Ramp move;
    int ms=700;
    Json json()const{
        Json entries=Json::array();
        for(auto& l:layers)entries.push_back(l.json());
        return {{"layers",entries},{"layoutB",move.end>0},{"ms",ms}};
    }
    static Scene read(const Json& j){
        Scene s;
        ensure(j.at("layers").is_array()&&j.at("layers").size()==Layers);
        for(int i=0;i<Layers;i++)s.layers[i]=Layer::read(j.at("layers").at(i));
        s.move.set(flag(j,"layoutB")?1.f:0.f);s.ms=number(j,"ms",50,10000);
        return s;
    }
};
struct Overlay {
    int source=4,border=3,color=0,enter=0,exit=2,inMs=350,outMs=350;
    Box box{65,6,30,30};
    Ramp show;
    Json json()const{
        return {{"source",source},{"border",border},{"color",color},{"enter",enter},{"exit",exit},
                {"inMs",inMs},{"outMs",outMs},{"box",box.json()},{"on",show.end>0}};
    }
    static Overlay read(const Json& j){
        Overlay o;
        o.source=number(j,"source",0,Sources-1);o.border=number(j,"border",0,40);
        o.color=number(j,"color",0,4);o.enter=number(j,"enter",0,4);o.exit=number(j,"exit",0,4);
        o.inMs=number(j,"inMs",50,10000);o.outMs=number(j,"outMs",50,10000);
        o.box=Box::read(j.at("box"));o.show.set(flag(j,"on")?1.f:0.f);
        return o;
    }
};
struct Preset {
    int effect=Fade,ms=600;
    Json json()const{return {{"effect",effect},{"ms",ms}};}
    static Preset read(const Json& j){return {number(j,"effect",0,Sting),number(j,"ms",50,10000)};}
};
struct Mixer {
    int pg=0,pv=3,selected=0,cutPoint=50;
    std::array<Preset,4> keys{{{Fade,600},{Wipe,500},{Cube,800},{Sting,950}}};
    std::array<Scene,Sources> scenes{};
    std::array<Overlay,Channels> overlays{};
    Ramp transition,black;
    bool automatic=false;
    int blackMs=600;
    Mixer(){
        for(int i=0;i<Channels;++i){
            auto& o=overlays[i];o.box.x=float(4+(i%4)*24);o.box.y=i<4?5.f:73.f;
            o.box.w=o.box.h=20.f;o.source=4-i%2;
        }
    }
    void cut(){std::swap(pg,pv);transition.set(0);automatic=false;}
    void advance(Tick t){if(automatic&&transition.value(t)>=1.f)cut();}
    bool moving()const{return automatic||transition.end>0;}
    Json json()const{
        Json buttons=Json::array(),inputs=Json::array(),channels=Json::array();
        for(auto& k:keys)buttons.push_back(k.json());
        for(auto& s:scenes)inputs.push_back(s.json());
        for(auto& o:overlays)channels.push_back(o.json());
        return {{"pg",pg},{"pv",pv},{"selected",selected},{"black",black.end>0},{"blackMs",blackMs},
                {"keys",buttons},{"scenes",inputs},{"overlays",channels},{"cutPoint",cutPoint}};
    }
    static Mixer read(const Json& j){
        Mixer m;
        m.pg=number(j,"pg",0,Sources-1);m.pv=number(j,"pv",0,Sources-1);
        m.selected=number(j,"selected",0,3);m.cutPoint=number(j,"cutPoint",1,99);
        m.black.set(flag(j,"black")?1.f:0.f);m.blackMs=number(j,"blackMs",50,10000);
        for(auto key:{"keys","scenes","overlays"})ensure(j.at(key).is_array());
        ensure(j.at("keys").size()==4&&j.at("scenes").size()==Sources&&j.at("overlays").size()==Channels);
        for(int i=0;i<4;i++)m.keys[i]=Preset::read(j.at("keys").at(i));
        for(int i=0;i<Sources;i++)m.scenes[i]=Scene::read(j.at("scenes").at(i));
        for(int i=0;i<Channels;i++)m.overlays[i]=Overlay::read(j.at("overlays").at(i));
        return m;
    }
    void apply(const Json& cmd,Tick t){
        advance(t);
        auto action=cmd.at("action").get<std::string>();
        auto idle=[&]{ensure(!moving(),"Finish the transition first");};
        auto input=[&]{return number(cmd,"input",0,Sources-1);};
        auto channel=[&]{return number(cmd,"index",0,Channels-1);};
        if(action=="preview"){idle();pv=input();}
        else if(action=="cut")cut();
        else if(action=="auto"){
            ensure(!automatic,"Auto is already running");
            transition.go(1,keys[selected].ms,t);automatic=true;
        }else if(action=="bar"){
            ensure(!automatic,"Auto is running");
            int pos=number(cmd,"position",0,1000);
            if(pos==1000)cut();else transition.set(float(pos)/1000.f);
        }else if(action=="key"){
            idle();int index=number(cmd,"index",0,3);
            if(cmd.contains("value"))keys[index]=Preset::read(cmd.at("value"));
            selected=index;
        }else if(action=="blackTime"){blackMs=number(cmd,"ms",50,10000);
        }else if(action=="black"){
            blackMs=number(cmd,"ms",50,10000);black.go(1.f-black.end,blackMs,t);
        }else if(action=="overlay"){
            int i=channel();
            auto o=Overlay::read(cmd.at("value"));
            bool on=o.show.end>0;
            o.show=overlays[i].show;
            if(on!=(o.show.end>0))o.show.go(on?1.f:0.f,on?o.inMs:o.outMs,t);
            overlays[i]=o;
        }else if(action=="layer"){
            int i=input(),n=number(cmd,"index",0,Layers-1);
            scenes[i].layers[n]=Layer::read(cmd.at("value"));
        }else if(action=="move"){
            auto& s=scenes[input()];bool b=flag(cmd,"layoutB");
            s.ms=number(cmd,"ms",50,10000);s.move.go(b?1.f:0.f,s.ms,t);
        }else if(action=="point"){idle();cutPoint=number(cmd,"value",1,99);}
        else if(action=="restore"){*this=read(cmd.at("value"));}
        else if(action=="validate"){(void)read(cmd.at("value"));}
        else throw std::invalid_argument("Unknown mixer action");
    }
};
// Match repeated raw inputs by ordinal, including the scene background.
struct Shot {
    struct Item {int source;Box box;};
    std::array<Item,Layers+1> items{};
    int count=1;
    Shot(const Mixer& m,int id,Tick now){
        const auto& scene=m.scenes[id];
        items[0]={id,{}};
        float p=ease(scene.move.value(now));
        for(auto& l:scene.layers)if(l.enabled)
            items[count++]={l.source,tween(l.a,l.b,p)};
    }
};
inline void mergeShots(Shot& a,Shot& b,float p){
    std::array<bool,Layers+1> matched{};
    for(int i=0;i<a.count;i++)for(int j=0;j<b.count;j++)
        if(!matched[j]&&a.items[i].source==b.items[j].source){
            a.items[i].box=b.items[j].box=tween(a.items[i].box,b.items[j].box,p);
            matched[j]=true;break;
        }
}
inline int monitorRate(int current,Tick late,bool busy){
    if(late>0||busy)return std::max(5,current/2);
    return std::min(20,current+1);
}
} // namespace tally
