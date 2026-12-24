#include "mixer.hpp"
#include <iostream>
using namespace tally;
#define REQUIRE(...) ensure((__VA_ARGS__),#__VA_ARGS__)
template<class F>void rejects(F f){
    try{f();}catch(const std::exception&){return;}
    throw std::runtime_error("Invalid operation accepted");
}
void buses(){
    Mixer m;
    m.apply({{"action","preview"},{"input",4}},0);
    REQUIRE(m.pg==0&&m.pv==4);
    m.apply({{"action","cut"}},10);REQUIRE(m.pg==4&&m.pv==0);
    m.apply({{"action","bar"},{"position",450}},20);
    rejects([&]{m.apply({{"action","preview"},{"input",1}},22);});
    REQUIRE(std::abs(m.transition.value(24)-.45f)<.001f);
    m.apply({{"action","bar"},{"position",1000}},25);
    REQUIRE(m.pg==0&&m.pv==4&&!m.moving());
    m.apply({{"action","auto"}},50);
    m.advance(600049);REQUIRE(m.automatic&&m.pg==0);
    m.advance(600050);m.advance(900000);REQUIRE(!m.moving()&&m.pg==4);
    m.apply({{"action","black"},{"ms",1000}},1000000);
    REQUIRE(m.black.value(1500000)==.5f);
    m.apply({{"action","black"},{"ms",1000}},1500000);
    REQUIRE(m.black.value(1750000)==.25f&&m.black.value(2000000)==0);
    REQUIRE(monitorRate(20,2,false)==10&&monitorRate(5,0,true)==5&&monitorRate(19,0,false)==20);
}
void layers(){
    Mixer m;
    for(int i=0;i<10;++i){
        Layer l{true,4,{10,10,80,80},{50,50,40,40}};
        m.apply({{"action","layer"},{"input",3},{"index",i},{"value",l.json()}},1);
    }
    m.apply({{"action","move"},{"input",3},{"ms",1000},{"layoutB",true}},0);
    Shot a(m,3,500000);REQUIRE(a.count==11&&a.items[10].box.x==30);
    Shot b(m,4,500000);mergeShots(a,b,.5f);
    REQUIRE(a.items[1].box.x==15&&b.items[0].box.x==15&&a.items[2].box.x==30);
    m.apply({{"action","move"},{"input",3},{"ms",1000},{"layoutB",false}},500000);
    REQUIRE(Shot(m,3,1000000).items[10].box.x==10);
}
void overlays(){
    Mixer m;
    for(int i=0;i<8;i++){
        Json j=m.overlays[i].json();j["on"]=true;j["border"]=i;j["inMs"]=1000;
        m.apply({{"action","overlay"},{"index",i},{"value",j}},0);
    }
    for(int i=0;i<8;i++)REQUIRE(m.overlays[i].show.value(500000)==.5f&&m.overlays[i].border==i);
    auto j=m.overlays[7].json();j["on"]=false;
    m.apply({{"action","overlay"},{"index",7},{"value",j}},500000);
    REQUIRE(m.overlays[7].show.value(800000)==0&&m.overlays[0].show.value(800000)>.7f);
}
void projects(){
    Mixer m;
    Json doc=m.json();
    for(int i=0;i<=Sting;i++){
        m.apply({{"action","key"},{"index",i%4},{"value",Preset{i,1000}.json()}},0);
        REQUIRE(m.keys[m.selected].effect==i);
    }
    doc=m.json();
    Json wire={{"v",1},{"id",1},{"op","mix"},{"body",{{"action","restore"},{"value",doc}}}};
    auto r=parse(wire.dump());Mixer n;n.apply(r.body,1);
    REQUIRE(n.json()==doc);
    auto invalid=doc;invalid["scenes"][4]["layers"][9]["a"]["left"]=90;
    invalid["scenes"][4]["layers"][9]["a"]["right"]=10;
    rejects([&]{n.apply({{"action","restore"},{"value",invalid}},2);});
    REQUIRE(n.json()==doc);
    rejects([&]{n.apply({{"action","key"},{"index",4}},0);});
    rejects([&]{n.apply({{"action","bar"},{"position",-1}},0);});
    rejects([&]{n.apply({{"action","point"},{"value",100}},0);});
    rejects([&]{n.apply({{"action","overlay"},{"index",8}},0);});
    rejects([&]{n.apply({{"action","preview"},{"input",5}},0);});
}
int main(int argc,char** argv){
    try{
        auto test=std::string(argc==2?argv[1]:"");
        if(test=="buses")buses();else if(test=="layers")layers();else if(test=="overlays")overlays();
        else if(test=="projects")projects();else return 2;
        std::cout<<test<<" passed\n";return 0;
    }catch(const std::exception& e){std::cerr<<e.what()<<"\n";return 1;}
}
