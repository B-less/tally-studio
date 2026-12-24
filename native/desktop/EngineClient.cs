using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using Microsoft.Win32.SafeHandles;

namespace Tally.Desktop;

internal record Input(string State, string Detail, string Mode, long Frames, long PoolMisses)
{
    public bool CanShow => Frames > 0 && State is "ready" or "ended";
    public string Summary => State switch {
        "closed" => "Closed",
        "opening" => "Waiting for the first frame…",
        "error" => Detail,
        _ => $"{State}    /    {Mode}    /    {Frames:N0} frames    /    {PoolMisses} pool misses"
    };
}
internal record Box(int X,int Y,int W,int H,int Angle,int Left,int Top,int Right,int Bottom);
internal record Layer(bool Enabled,int Source,Box A,Box B);
internal record Scene(Layer[] Layers,bool LayoutB,int Ms);
internal record Overlay(int Source,int Border,int Color,int Enter,int Exit,int InMs,int OutMs,Box Box,bool On);
internal record Preset(int Effect,int Ms);
internal record Mix(int Pg,int Pv,int Selected,bool Black,int BlackMs,Preset[] Keys,Scene[] Scenes,Overlay[] Overlays,int CutPoint);
internal sealed class Rejected(string message):Exception(message) {}
internal record Reply(int V, int Id, bool Ok, string Error, string Adapter, string FilePath,
                      string Program, Input Camera, Input File, long Rendered,long Presented, long Late,long Busy,
                      Mix Mix,string Atlas,int MonitorHz,bool Auto,double Progress,double BlackLevel,string Stinger);

internal sealed class EngineClient : IDisposable
{
    private readonly string exe = Path.Combine(AppContext.BaseDirectory,"Tally.Engine.exe");
    private static string PipeName()
    {
        using var identity=WindowsIdentity.GetCurrent();
        return (App.Probe?"TallyStudio.P2.Test.":"TallyStudio.P2.") + identity.User!.Value;
    }
    private readonly string pipeName=PipeName();
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private NamedPipeClientStream? pipe;
    private StreamReader? reader;
    private int seq;

    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern bool GetNamedPipeServerProcessId(SafePipeHandle pipe, out uint pid);

    private async Task Attach(int milliseconds)
    {
        Dispose();
        pipe = new NamedPipeClientStream(".",pipeName,PipeDirection.InOut,PipeOptions.Asynchronous,
                                         TokenImpersonationLevel.Identification);
        await pipe.ConnectAsync(milliseconds);
        if (!GetNamedPipeServerProcessId(pipe.SafePipeHandle,out uint pid))
            throw new IOException("Cannot identify the local engine");
        using var process = Process.GetProcessById(checked((int)pid));
        if (!string.Equals(process.MainModule?.FileName,exe,StringComparison.OrdinalIgnoreCase))
            throw new IOException("Another installation owns this engine connection");
        reader = new StreamReader(pipe,new UTF8Encoding(false,true),false,4096,true);
    }
    public async Task Connect()
    {
        if(App.Probe){await Attach(20000);return;}
        try { await Attach(500); }
        catch (TimeoutException)
        {
            if (!System.IO.File.Exists(exe)) throw new FileNotFoundException("Place Tally.Engine.exe next to the desktop app.");
            if (!Process.GetProcessesByName("Tally.Engine").Any(p=> {
                using (p) { try { return string.Equals(p.MainModule?.FileName,exe,StringComparison.OrdinalIgnoreCase); }
                catch { return false; } }
            })) {
                using var started = Process.Start(new ProcessStartInfo(exe){
                    UseShellExecute=false,WorkingDirectory=AppContext.BaseDirectory
                });
            }
            await Attach(10000);
        }
    }
    public async Task<Reply> Send(string op="status",string? argument=null,object? body=null)
    {
        if(pipe==null || reader==null) throw new IOException("Disconnected");
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(8));
        int id=++seq;
        var request=new Dictionary<string,object>{{"v",1},{"id",id},{"op",op}};
        if(body!=null) request["body"]=body;
        if(argument!=null) request[op is "file.open" or "stinger.load"?"path":"source"]=argument;
        var data=Encoding.UTF8.GetBytes(JsonSerializer.Serialize(request,Json)+"\n");
        if(data.Length>131072)throw new Rejected("Request exceeds the pipe limit");
        await pipe.WriteAsync(data.AsMemory(),timeout.Token);
        var line=await reader.ReadLineAsync(timeout.Token) ?? throw new EndOfStreamException("Program engine closed.");
        var result=JsonSerializer.Deserialize<Reply>(line,Json);
        if(result!=null && !result.Ok)throw new Rejected(result.Error);
        if(result==null || result.V!=1 || result.Id!=id)
            throw new IOException(result?.Error ?? "Invalid engine response");
        return result;
    }
    public void Dispose()
    {
        reader?.Dispose();pipe?.Dispose();reader=null;pipe=null;
    }
}
