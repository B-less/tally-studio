#include "win.hpp"
extern "C" {
#include <libavformat/avformat.h>
#include <libavcodec/avcodec.h>
#include <libavutil/hwcontext.h>
#include <libavutil/hwcontext_d3d11va.h>
#include <libavutil/error.h>
#include <libavutil/log.h>
}

namespace tally {
namespace {
void require(int code,const char* what){
    if(code>=0)return;
    char detail[AV_ERROR_MAX_STRING_SIZE]{};
    av_strerror(code,detail,sizeof(detail));
    throw std::runtime_error(std::string(what)+" ("+detail+")");
}
struct Decoder{
    AVFormatContext* fmt=avformat_alloc_context();
    AVCodecContext* codec=nullptr;
    AVBufferRef* hw=nullptr;
    AVPacket* packet=av_packet_alloc();
    AVFrame* frame=av_frame_alloc();
    AVDictionary* options=nullptr;
    ~Decoder(){
        av_packet_free(&packet);av_frame_free(&frame);
        avcodec_free_context(&codec);av_buffer_unref(&hw);
        avformat_close_input(&fmt);av_dict_free(&options);
    }
};
AVPixelFormat selectHardware(AVCodecContext*,const AVPixelFormat* formats){
    for(auto p=formats;*p!=AV_PIX_FMT_NONE;++p)
        if(*p==AV_PIX_FMT_D3D11)return *p;
    return AV_PIX_FMT_NONE;
}
void lockGPU(void* p){static_cast<GPU*>(p)->submit.lock();}
void unlockGPU(void* p){static_cast<GPU*>(p)->submit.unlock();}
int cancel(void* p){return static_cast<Source*>(p)->stop.load()?1:0;}
} // namespace

void playFile(Source& source,const std::string& path){
    if(!drivePath(path)||!std::filesystem::is_regular_file(wide(path)))
        throw std::runtime_error("Selected file is unavailable");
    av_log_set_level(AV_LOG_QUIET);
    Decoder d;
    if(!d.fmt||!d.packet||!d.frame)throw std::bad_alloc();
    d.fmt->interrupt_callback={cancel,&source};
    require(av_dict_set(&d.options,"protocol_whitelist","file",0),"Restrict file transport");
    require(av_dict_set(&d.options,"format_whitelist","mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpegts",0),"Restrict demuxers");
    require(avformat_open_input(&d.fmt,path.c_str(),nullptr,&d.options),"Open local movie");
    require(avformat_find_stream_info(d.fmt,nullptr),"Inspect movie");
    const AVCodec* codec=nullptr;
    const int track=av_find_best_stream(d.fmt,AVMEDIA_TYPE_VIDEO,-1,-1,&codec,0);
    require(track,"Find a video track");
    auto* stream=d.fmt->streams[track];
    const auto* params=stream->codecpar;
    if(params->width<=0||params->height<=0||params->width>3840||params->height>2160)
        throw std::runtime_error("File dimensions outside 3840 by 2160");
    if(params->field_order!=AV_FIELD_UNKNOWN&&params->field_order!=AV_FIELD_PROGRESSIVE)
        throw std::runtime_error("Use progressive footage in Phase 1");
    bool supported=false;
    for(int i=0;;i++){
        auto* config=avcodec_get_hw_config(codec,i);
        if(!config)break;
        if(config->device_type==AV_HWDEVICE_TYPE_D3D11VA&&
           (config->methods&AV_CODEC_HW_CONFIG_METHOD_HW_DEVICE_CTX))supported=true;
    }
    if(!supported)throw std::runtime_error("FFmpeg has no D3D11VA path for this codec");
    d.hw=av_hwdevice_ctx_alloc(AV_HWDEVICE_TYPE_D3D11VA);
    if(!d.hw)throw std::runtime_error("D3D11VA unavailable in this FFmpeg build");
    auto* base=reinterpret_cast<AVHWDeviceContext*>(d.hw->data);
    auto* dev=static_cast<AVD3D11VADeviceContext*>(base->hwctx);
    dev->device=source.gpu.device.Get();dev->device->AddRef();
    dev->lock=lockGPU;dev->unlock=unlockGPU;dev->lock_ctx=&source.gpu;
    require(av_hwdevice_ctx_init(d.hw),"Attach FFmpeg to the Program GPU");
    d.codec=avcodec_alloc_context3(codec);
    if(!d.codec)throw std::bad_alloc();
    require(avcodec_parameters_to_context(d.codec,params),"Set decoder parameters");
    d.codec->hw_device_ctx=av_buffer_ref(d.hw);
    if(!d.codec->hw_device_ctx)throw std::bad_alloc();
    d.codec->get_format=selectHardware;
    d.codec->pkt_timebase=stream->time_base;
    d.codec->thread_count=1;
    require(avcodec_open2(d.codec,codec,nullptr),"Start D3D11 video decoder");
    const AVRational fps=av_guess_frame_rate(d.fmt,stream,nullptr);
    const AVRational us{1,1'000'000};
    const Tick step=fps.num>0&&fps.den>0?av_rescale_q(1,av_inv_q(fps),us):33'333;
    DeadlineTimer timer;
    Tick epoch=0,first=AV_NOPTS_VALUE,last=-1;
    auto drain=[&]{
        while(!source.stop){
            auto rc=avcodec_receive_frame(d.codec,d.frame);
            if(rc==AVERROR(EAGAIN)||rc==AVERROR_EOF)return;
            require(rc,"Hardware decode failed. Try H.264 8-bit 4:2:0 SDR");
            auto* f=d.frame;
            if(f->format!=AV_PIX_FMT_D3D11||!f->data[0])
                throw std::runtime_error("Decoder did not return a D3D11 texture");
            if(f->color_trc==AVCOL_TRC_SMPTE2084||f->color_trc==AVCOL_TRC_ARIB_STD_B67||
               (f->flags&AV_FRAME_FLAG_INTERLACED))
                throw std::runtime_error("Use progressive SDR footage in Phase 1");
            Tick pts=f->best_effort_timestamp;
            if(!epoch)epoch=now();
            if(pts!=AV_NOPTS_VALUE){
                pts=av_rescale_q(pts,stream->time_base,us);
                if(first==AV_NOPTS_VALUE)first=pts-(last<0?0:last+step);
                pts-=first;
            }else pts=last<0?0:last+step;
            if(pts<last)pts=last+step;
            if(pts>86'400'000'000LL)throw std::runtime_error("File timestamp exceeds one day");
            last=pts;
            // Wait before touching the immediate context. Camera and Program stay independent.
            while(!source.stop){
                const Tick left=pts-(now()-epoch);
                if(left<=0)break;
                if(WaitForSingleObject(timer.arm(std::min<Tick>(left,20000)),100)==WAIT_FAILED)
                    throw std::runtime_error("File timing wait failed");
            }
            if(source.stop)return;
            auto* texture=reinterpret_cast<ID3D11Texture2D*>(f->data[0]);
            const auto index=static_cast<UINT>(reinterpret_cast<std::uintptr_t>(f->data[1]));
            const bool hd=f->colorspace==AVCOL_SPC_BT709||
                (f->colorspace==AVCOL_SPC_UNSPECIFIED&&f->height>=720);
            source.output(texture,index,f->width,f->height,pts,"D3D11VA",hd,f->color_range==AVCOL_RANGE_JPEG);
            av_frame_unref(f);
        }
    };
    while(!source.stop){
        const int result=av_read_frame(d.fmt,d.packet);
        if(result==AVERROR_EOF)break;
        require(result,"Read movie packet");
        if(d.packet->stream_index==track){
            require(avcodec_send_packet(d.codec,d.packet),"Submit video packet to hardware decoder");
            drain();
        }
        av_packet_unref(d.packet);
    }
    if(source.stop)return;
    require(avcodec_send_packet(d.codec,nullptr),"Flush decoder");drain();
    if(!source.produced)throw std::runtime_error("File contained no decodable frames");
    source.completed();
}
} // namespace tally
