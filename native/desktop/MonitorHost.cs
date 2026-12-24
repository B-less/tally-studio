using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Threading;
namespace Tally.Desktop;

// The host owns its own child window. No handle from the control panel is passed to the engine.
public sealed class MonitorHost : HwndHost
{
    [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true,ExactSpelling=true)]
    private static extern nint CreateWindowExW(int ex,string cls,string name,int style,
        int x,int y,int w,int h,nint parent,nint menu,nint instance,nint args);
    [DllImport("user32.dll")]private static extern bool DestroyWindow(nint handle);
    protected override HandleRef BuildWindowCore(HandleRef parent)
    {
        nint h=CreateWindowExW(0,"STATIC","",0x50000104,0,0,64,36,parent.Handle,0,0,0);
        if(h==0)throw new System.ComponentModel.Win32Exception();
        return new HandleRef(this,h);
    }
    protected override void DestroyWindowCore(HandleRef window)=>DestroyWindow(window.Handle);
    public Action? Pressed;
    protected override nint WndProc(nint hwnd,int msg,nint w,nint l,ref bool handled)
    {
        if(msg==0x201 && Pressed!=null){
            Dispatcher.BeginInvoke(Pressed);handled=true;return 0;
        }
        return base.WndProc(hwnd,msg,w,l,ref handled);
    }
}
internal sealed class MonitorWall : IDisposable
{
    [DllImport("Tally.Monitor.dll",CallingConvention=CallingConvention.Cdecl,ExactSpelling=true,CharSet=CharSet.Unicode)]
    private static extern nint TSOpen([In] nint[] hwnd,string name,int warp);
    [DllImport("Tally.Monitor.dll",CallingConvention=CallingConvention.Cdecl)]
    private static extern int TSFrame(nint panel);
    [DllImport("Tally.Monitor.dll",CallingConvention=CallingConvention.Cdecl)]
    private static extern void TSClose(nint panel);
    public int Frames {get;private set;}
    private nint monitor;
    private string current="";
    private readonly DispatcherTimer timer=new(DispatcherPriority.Background){Interval=TimeSpan.FromMilliseconds(24)};
    private long retry;
    public MonitorWall(){
        timer.Tick+=(_,_)=>{
            if(monitor==0)return;
            int result=TSFrame(monitor);
            if(result<0)Dispose();else Frames+=result;
        };
    }
    public bool Attach(string name,MonitorHost[] hosts)
    {
        if(name!=current)Dispose();
        if(monitor!=0)return true;
        if(name.Length==0||hosts.Any(h=>h.Handle==0)||Environment.TickCount64<retry)return false;
        retry=Environment.TickCount64+1800;
        monitor=TSOpen(hosts.Select(h=>h.Handle).ToArray(),name,App.Probe?1:0);
        if(monitor==0)return false;
        current=name;timer.Start();return true;
    }
    public void Dispose(){
        timer.Stop();
        if(monitor!=0)TSClose(monitor);
        monitor=0;current="";
    }
}
public sealed class WideFrame : System.Windows.Controls.Decorator
{
    private static Size Fit(Size area){
        double w=Math.Min(area.Width,area.Height*16/9);
        if(double.IsInfinity(w))w=320;
        return new Size(w,w*9/16);
    }
    protected override Size MeasureOverride(Size available){
        Size s=Fit(available);Child?.Measure(s);return s;
    }
    protected override Size ArrangeOverride(Size size){
        Size s=Fit(size);Child?.Arrange(new Rect((size.Width-s.Width)/2,(size.Height-s.Height)/2,s.Width,s.Height));return size;
    }
}
