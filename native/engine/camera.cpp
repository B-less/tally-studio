#include "win.hpp"
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <mferror.h>

namespace tally {
namespace {
struct EndCapture {
    Source& owner;
    ComPtr<IMFMediaSource> source;
    ~EndCapture(){
        std::lock_guard lock(owner.guard);
        if(owner.interrupt)source->Shutdown();
        owner.interrupt={};
    }
};
struct Devices {
    IMFActivate** list=nullptr;
    UINT32 count=0;
    ~Devices(){
        for(UINT32 i=0;i<count;i++)list[i]->Release();
        CoTaskMemFree(list);
    }
};
struct Mapped {
    IMFMediaBuffer* buffer;
    BYTE* data=nullptr;
    DWORD size=0;
    explicit Mapped(IMFMediaBuffer* b):buffer(b){check(b->Lock(&data,nullptr,&size),"Lock camera buffer");}
    ~Mapped(){buffer->Unlock();}
};
struct Choice {ComPtr<IMFMediaType> type;double score;};
void choose(IMFSourceReader* r){
    constexpr DWORD id=static_cast<DWORD>(MF_SOURCE_READER_FIRST_VIDEO_STREAM);
    std::vector<Choice> choices;
    for(DWORD i=0;i<1024;++i){
        ComPtr<IMFMediaType> t;
        auto hr=r->GetNativeMediaType(id,i,&t);
        if(hr==MF_E_NO_MORE_TYPES)break;
        check(hr,"Enumerate camera modes");
        GUID subtype{};UINT32 w=0,h=0,n=0,d=0,interlace=0;
        if(FAILED(t->GetGUID(MF_MT_SUBTYPE,&subtype))||
           FAILED(MFGetAttributeSize(t.Get(),MF_MT_FRAME_SIZE,&w,&h))||!w||!h||
           w>3840||h>2160||w%2||h%2)continue;
        if(SUCCEEDED(t->GetUINT32(MF_MT_INTERLACE_MODE,&interlace))&&
           interlace!=MFVideoInterlace_Progressive&&interlace!=MFVideoInterlace_Unknown)continue;
        const bool raw=subtype==MFVideoFormat_NV12||subtype==MFVideoFormat_YUY2;
        if(!raw&&subtype!=MFVideoFormat_MJPG)continue;
        MFGetAttributeRatio(t.Get(),MF_MT_FRAME_RATE,&n,&d);
        double fps=d?double(n)/d:0.;
        const double score=(w<=Width&&h<=Height?1e9:0)+
            (fps>=29.?1e8:0)+double(w)*h*10+std::min(fps,60.)*1000+
            (raw?300:0)+(subtype==MFVideoFormat_NV12?10:0);
        choices.push_back({t,score});
    }
    std::sort(choices.begin(),choices.end(),[](auto& a,auto& b){return a.score>b.score;});
    for(const auto& choice:choices){
        auto* t=choice.type.Get();GUID subtype{};t->GetGUID(MF_MT_SUBTYPE,&subtype);
        if(FAILED(r->SetCurrentMediaType(id,nullptr,t)))continue;
        if(subtype!=MFVideoFormat_MJPG)return;
        for(const GUID format:{MFVideoFormat_NV12,MFVideoFormat_YUY2}){
            ComPtr<IMFMediaType> raw;
            check(MFCreateMediaType(&raw),"Request decoded camera mode");
            check(raw->SetGUID(MF_MT_MAJOR_TYPE,MFMediaType_Video),"Video media type");
            check(raw->SetGUID(MF_MT_SUBTYPE,format),"Video format");
            if(SUCCEEDED(r->SetCurrentMediaType(id,nullptr,raw.Get())))return;
        }
    }
    throw std::runtime_error("No usable progressive NV12, YUY2 or decodable MJPEG camera mode");
}
} // namespace

void camera(Source& owner){
    constexpr DWORD id=static_cast<DWORD>(MF_SOURCE_READER_FIRST_VIDEO_STREAM);
    ComPtr<IMFAttributes> filter;
    check(MFCreateAttributes(&filter,1),"Create camera filter");
    check(filter->SetGUID(MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE,MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_GUID),"Camera filter");
    Devices devices;
    check(MFEnumDeviceSources(filter.Get(),&devices.list,&devices.count),"Enumerate video cameras");
    if(!devices.count)throw std::runtime_error("No video camera detected");
    EndCapture active{owner,{}};
    check(devices.list[0]->ActivateObject(IID_PPV_ARGS(&active.source)),"Activate first camera");
    {
        std::lock_guard lock(owner.guard);
        owner.interrupt=[s=active.source]{s->Shutdown();};
    }
    if(owner.stop)return;
    ComPtr<IMFDXGIDeviceManager> manager;UINT token=0;
    check(MFCreateDXGIDeviceManager(&token,&manager),"DXGI manager");
    check(manager->ResetDevice(owner.gpu.device.Get(),token),"Attach capture GPU");
    ComPtr<IMFAttributes> options;check(MFCreateAttributes(&options,3),"Reader options");
    check(options->SetUnknown(MF_SOURCE_READER_D3D_MANAGER,manager.Get()),"Set capture GPU");
    check(options->SetUINT32(MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS,TRUE),"Allow camera hardware transforms");
    ComPtr<IMFSourceReader> reader;
    check(MFCreateSourceReaderFromMediaSource(active.source.Get(),options.Get(),&reader),"Open camera reader");
    check(reader->SetStreamSelection(static_cast<DWORD>(MF_SOURCE_READER_ALL_STREAMS),FALSE),"Disable other streams");
    check(reader->SetStreamSelection(id,TRUE),"Select camera video");
    choose(reader.Get());
    ComPtr<IMFMediaType> type;
    check(reader->GetCurrentMediaType(id,&type),"Read negotiated camera mode");
    UINT32 w=0,h=0;
    check(MFGetAttributeSize(type.Get(),MF_MT_FRAME_SIZE,&w,&h),"Get camera size");
    if(!w||!h||w%2||h%2||w>3840||h>2160)throw std::runtime_error("Camera dimensions out of range");
    GUID format{};
    check(type->GetGUID(MF_MT_SUBTYPE,&format),"Get pixel format");
    const bool nv12=format==MFVideoFormat_NV12;
    if(!nv12&&format!=MFVideoFormat_YUY2)throw std::runtime_error("Camera did not negotiate NV12 or YUY2");
    const UINT row=nv12?w:w*2;
    const UINT rows=nv12?h+h/2:h;
    ComPtr<ID3D11Texture2D> upload;
    while(!owner.stop){
        DWORD flags=0;LONGLONG pts=0;ComPtr<IMFSample> sample;
        check(reader->ReadSample(id,0,nullptr,&flags,&pts,&sample),"Camera read failed");
        if(owner.stop)break;
        if(flags&(MF_SOURCE_READERF_ERROR|MF_SOURCE_READERF_ENDOFSTREAM))
            throw std::runtime_error("Camera disconnected or stream ended");
        if(flags&MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED)
            throw std::runtime_error("Camera mode changed. Close and reopen the camera.");
        if(!sample)continue;
        ComPtr<IMFMediaBuffer> buffer;
        check(sample->GetBufferByIndex(0,&buffer),"Camera buffer");
        ComPtr<IMFDXGIBuffer> dx;
        if(SUCCEEDED(buffer.As(&dx))){
            ComPtr<ID3D11Texture2D> surface;UINT index=0;
            check(dx->GetResource(IID_PPV_ARGS(&surface)),"Read camera texture");
            check(dx->GetSubresourceIndex(&index),"Camera surface index");
            D3D11_TEXTURE2D_DESC desc{};surface->GetDesc(&desc);
            owner.output(surface.Get(),index/desc.MipLevels,w,h,pts/10,"DXGI surface",h>=720);
            continue;
        }
        // Lock on a contiguous MF buffer yields the minimum packed stride for 2-D images.
        // Respect declared padding for a non-2D source, and never read past current length.
        buffer.Reset();check(sample->ConvertToContiguousBuffer(&buffer),"Pack camera planes");
        Mapped data(buffer.Get());
        UINT32 pitch=row;
        if(data.size!=row*rows){
            UINT32 declared=0;
            if(SUCCEEDED(type->GetUINT32(MF_MT_DEFAULT_STRIDE,&declared))&&declared>=row)pitch=declared;
        }
        if(std::uint64_t(pitch)*rows>data.size)throw std::runtime_error("Truncated camera sample");
        if(!upload)upload=owner.gpu.texture(w,h,nv12?DXGI_FORMAT_NV12:DXGI_FORMAT_YUY2,0);
        {
            std::lock_guard lock(owner.gpu.submit);
            owner.gpu.context->UpdateSubresource(upload.Get(),0,nullptr,data.data,pitch,0);
        }
        owner.output(upload.Get(),0,w,h,pts/10,nv12?"NV12 upload":"YUY2 upload",h>=720);
    }
}
} // namespace tally
