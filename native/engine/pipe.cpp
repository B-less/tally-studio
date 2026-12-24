#include "win.hpp"
#include <sddl.h>

namespace tally {
namespace {
struct LocalUser {
    std::wstring sid;
    PSECURITY_DESCRIPTOR descriptor=nullptr;
    LocalUser(){
        HANDLE h=nullptr;
        if(!OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&h))throw std::runtime_error("Process identity unavailable");
        Handle token(h);DWORD bytes=0;
        GetTokenInformation(h,TokenUser,nullptr,0,&bytes);
        std::vector<unsigned char> user(bytes);
        if(!GetTokenInformation(h,TokenUser,user.data(),bytes,&bytes))throw std::runtime_error("User identity unavailable");
        LPWSTR text=nullptr;
        if(!ConvertSidToStringSidW(reinterpret_cast<TOKEN_USER*>(user.data())->User.Sid,&text))
            throw std::runtime_error("User SID unavailable");
        sid=text;LocalFree(text);
        auto acl=L"D:P(A;;GA;;;"+sid+L")";
        if(!ConvertStringSecurityDescriptorToSecurityDescriptorW(acl.c_str(),SDDL_REVISION_1,&descriptor,nullptr))
            throw std::runtime_error("Apply control pipe access list");
    }
    ~LocalUser(){if(descriptor)LocalFree(descriptor);}
};
// Always reap a pending OVERLAPPED before returning its storage to the stack.
bool finish(HANDLE pipe,OVERLAPPED& ov,HANDLE stop,DWORD timeout,DWORD& count){
    HANDLE waits[]={stop,ov.hEvent};
    if(WaitForMultipleObjects(2,waits,FALSE,timeout)!=WAIT_OBJECT_0+1){
        CancelIoEx(pipe,&ov);GetOverlappedResult(pipe,&ov,&count,TRUE);return false;
    }
    return GetOverlappedResult(pipe,&ov,&count,FALSE)!=0;
}
bool transfer(HANDLE pipe,HANDLE stop,HANDLE event,char* data,DWORD capacity,DWORD& count,bool writing){
    OVERLAPPED ov{};ov.hEvent=event;ResetEvent(event);
    BOOL done=writing?WriteFile(pipe,data,capacity,&count,&ov):ReadFile(pipe,data,capacity,&count,&ov);
    if(done)return count>0;
    return GetLastError()==ERROR_IO_PENDING&&finish(pipe,ov,stop,15000,count)&&count>0;
}
void client(Engine& engine,HANDLE pipe,HANDLE stop,HANDLE event){
    std::string pending;char chunk[4096];
    while(WaitForSingleObject(stop,0)==WAIT_TIMEOUT){
        DWORD count=0;
        if(!transfer(pipe,stop,event,chunk,sizeof(chunk),count,false))return;
        pending.append(chunk,count);
        for(;;){
            auto split=pending.find('\n');
            if(split==std::string::npos)break;
            if(split>MaxLine)return;
            auto line=pending.substr(0,split);pending.erase(0,split+1);
            Json result;
            try{result=engine.execute(parse(line));}
            catch(const std::exception&){
                result={{"v",1},{"id",0},{"ok",false},{"error","Invalid command or engine unavailable"}};
            }
            auto out=result.dump(-1,' ',false,Json::error_handler_t::replace)+"\n";
            for(size_t pos=0;pos<out.size();pos+=count){
                if(!transfer(pipe,stop,event,out.data()+pos,DWORD(out.size()-pos),count,true))return;
            }
        }
        if(pending.size()>MaxLine)return;
    }
}
} // namespace
std::wstring pipeName(){if(warpProbe)return L"\\\\.\\pipe\\TallyStudio.P2.Test."+LocalUser{}.sid;return L"\\\\.\\pipe\\TallyStudio.P2."+LocalUser{}.sid;}
void serve(Engine& engine,HANDLE stop,HANDLE started){
    Apartment apartment;LocalUser account;
    SECURITY_ATTRIBUTES sa{sizeof(SECURITY_ATTRIBUTES),account.descriptor,FALSE};
    Handle pipe(CreateNamedPipeW(pipeName().c_str(),
        PIPE_ACCESS_DUPLEX|FILE_FLAG_OVERLAPPED|FILE_FLAG_FIRST_PIPE_INSTANCE,
        PIPE_TYPE_BYTE|PIPE_READMODE_BYTE|PIPE_WAIT|PIPE_REJECT_REMOTE_CLIENTS,
        1,32768,32768,1000,&sa));
    if(pipe.value==INVALID_HANDLE_VALUE)throw std::runtime_error("Control pipe unavailable. Is the engine already running?");
    Handle event(CreateEventW(nullptr,TRUE,FALSE,nullptr));
    if(!event.value)throw std::runtime_error("Pipe event unavailable");
    SetEvent(started);
    while(WaitForSingleObject(stop,0)==WAIT_TIMEOUT){
        OVERLAPPED ov{};ov.hEvent=event.value;ResetEvent(event.value);
        DWORD count=0;bool connected=ConnectNamedPipe(pipe.value,&ov)!=0;
        if(!connected){
            const DWORD code=GetLastError();
            if(code==ERROR_PIPE_CONNECTED)connected=true;
            else if(code==ERROR_IO_PENDING)connected=finish(pipe.value,ov,stop,INFINITE,count);
        }
        if(connected)client(engine,pipe.value,stop,event.value);
        DisconnectNamedPipe(pipe.value);
    }
}
} // namespace tally
