#include "core.hpp"
#include <iostream>
#include <thread>
#include <atomic>
using namespace tally;
#define VERIFY(x) do{if(!(x))throw std::runtime_error(#x);}while(false)
template<class F> void fails(F f){
    try{f();}catch(const std::exception&){return;}
    throw std::runtime_error("Expected rejection");
}
static void clock_test(){
    for(Rate rate: {Rate{60,1},Rate{60000,1001},Rate{24000,1001},Rate{25,1}}){
        for(Tick i=0;i<=8LL*3600*60;i+=37){
            VERIFY(rate.due(rate.at(i))==i);
            if(i>0)VERIFY(rate.due(rate.at(i)-1)==i-1);
        }
    }
    VERIFY(Rate{}.at(8LL*3600*60)==28'800'000'000LL);
    Cadence c;VERIFY(c.poll(0));VERIFY(!c.poll(1));VERIFY(c.poll(1000000));
    VERIFY(c.missed==59);VERIFY(c.next==61);VERIFY(!c.poll(1000000));
}
static void framing(){
    auto f=contain(1280,720);VERIFY(f.w==1920&&f.h==1080&&f.x==0&&f.y==0);
    f=contain(640,480);VERIFY(f.w==1440&&f.x==240);
    f=contain(1920,800);VERIFY(f.y==140&&f.h==800);
    f=contain(1080,1920);VERIFY(f.h==1080&&f.w==607);
    fails([]{contain(0,0);});fails([]{contain(-5,2160);});
}
static void pool(){
    int allocations=0;
    Pool<int> p([&]{allocations++;return std::make_shared<int>();});
    VERIFY(!p.read());auto a=p.acquire();*a=1;p.publish(std::move(a));
    auto held=p.read();auto b=p.acquire();*b=2;p.publish(std::move(b));
    auto second=p.read();auto c=p.acquire();*c=3;p.publish(std::move(c));
    VERIFY(!p.acquire());VERIFY(*held==1&&*second==2&&*p.read()==3);
    held.reset();VERIFY(bool(p.acquire()));p.clear();VERIFY(!p.read());
    for(int i=0;i<10000;++i)p.publish(p.acquire());
    VERIFY(allocations==3);
}
static void concurrency(){
    struct Sample{int seq=0,checksum=0;};
    Pool<Sample> pool([]{return std::make_shared<Sample>();});
    std::atomic<bool> done=false,valid=true;
    std::atomic<int> reads=0;
    std::thread consumer([&]{
        int prev=0;
        do{
            if(auto s=pool.read()){
                if(s->seq<prev||s->checksum!=~s->seq)valid=false;
                prev=s->seq;++reads;
            }
        }while(!done.load());
    });
    for(int i=1;i<=100000;i++){
        auto f=pool.acquire();
        if(!f){valid=false;break;}
        f->seq=i;f->checksum=~i;pool.publish(std::move(f));
        if(i==1)while(!reads)std::this_thread::yield();
    }
    done=true;consumer.join();
    VERIFY(valid&&reads>0&&pool.read()->seq==100000);
}
static void protocol(){
    VERIFY(parse(R"({"v":1,"id":5,"op":"status"})").id==5);
    VERIFY(parse(R"({"v":1,"id":1,"op":"camera.open"})").op==Op::Camera);
    VERIFY(parse(R"({"v":1,"id":4,"op":"file.open","path":"D:\\Shots\\day one.mp4"})").op==Op::File);
    VERIFY(parse(R"({"v":1,"id":2,"op":"source.show","source":"camera"})").source=="camera");
    VERIFY(parse(R"({"v":1,"id":3,"op":"source.close","source":"file"})").op==Op::Close);
    for(auto s:{"not json",R"({"v":2,"id":1,"op":"status"})",R"({"v":1,"id":0,"op":"status"})",
        R"({"v":1,"id":3,"op":"status","path":"x"})",R"({"v":1,"id":1,"op":"source.show","source":"network"})",
        R"({"v":1,"id":3,"op":"file.open","path":"https://example.invalid/a"})",
        R"({"v":1,"id":2,"op":"file.open","path":"C:\\f\u0000.mp4"})",
        R"({"v":1,"id":1,"op":"source.close"})",R"({"v":1,"id":1,"op":"stream.start"})"})
        fails([s]{parse(s);});
    fails([]{parse(std::string(MaxLine+1,'x'));});
    VERIFY(!drivePath(R"(\\host\file.mp4)"));
}
int main(int argc,char** argv){
    try{
        std::string test=argc>1?argv[1]:"";
        if(test=="clock")clock_test();
        else if(test=="framing")framing();
        else if(test=="pool")pool();
        else if(test=="concurrency")concurrency();
        else if(test=="protocol")protocol();
        else return 2;
        std::cout<<test<<" passed\n";return 0;
    }catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 1;}
}
