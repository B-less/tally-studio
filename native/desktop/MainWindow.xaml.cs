using System.IO;
using System.Windows;
using System.Windows.Threading;
using Microsoft.Win32;
namespace Tally.Desktop;

public partial class MainWindow : Window
{
    private readonly EngineClient client=new();
    private readonly DispatcherTimer poll=new(){Interval=TimeSpan.FromMilliseconds(500)};
    private Reply? state;
    private Project? saved;
    private readonly SemaphoreSlim requests=new(1,1);
    private bool busy,closed;
    private string? recovery;

    public MainWindow()
    {
        InitializeComponent();
        poll.Tick+=async (_,_)=> { if(!busy && !closed) await Run(()=>client.Send()); };
        Enable();
    }
    private async void OnLoaded(object sender,RoutedEventArgs e)=>await Start();
    private void OnClosed(object? sender,EventArgs e){closed=true;poll.Stop();client.Dispose();}
    private async void ConnectAgain(object sender,RoutedEventArgs e)=>await Start();
    private async Task Start()
    {
        await Run(async ()=>{
            await client.Connect();
            var r=await client.Send();
            saved=null;recovery=null;
            if(r.Camera.State=="closed" && r.File.State=="closed") {
                foreach(var path in new[]{Project.Recovery,Project.Recovery+".bak"}){
                    try {
                        var p=Project.Read(path);
                        if(p.Camera||p.FilePath!="")recovery=path;
                        break;
                    }catch{ }
                }
                if(recovery!=null) Note.Text="A saved session is available. Recover reopens its inputs with your confirmation.";
            }
            else recovery=null;
            return r;
        },true);
        if(state!=null&&!closed)poll.Start();
    }
    private void Enable()
    {
        var active=state!=null&&!busy;
        CameraOpen.IsEnabled=Choose.IsEnabled=SaveButton.IsEnabled=OpenProjectButton.IsEnabled=active;
        CameraShow.IsEnabled=active&&state!.Camera.CanShow&&state.Program!="camera";
        FileShow.IsEnabled=active&&state!.File.CanShow&&state.Program!="file";
        CameraClose.IsEnabled=active&&state!.Camera.State!="closed";
        FileClose.IsEnabled=active&&state!.File.State!="closed";
        RestoreButton.Visibility=recovery!=null?Visibility.Visible:Visibility.Collapsed;
        RestoreButton.IsEnabled=active;
        Reconnect.Visibility=state==null&&!busy?Visibility.Visible:Visibility.Collapsed;
    }
    private async Task Run(Func<Task<Reply>> work,bool foreground=false)
    {
        if(closed)return;
        if(!foreground&&busy)return;
        await requests.WaitAsync();
        if(closed){requests.Release();return;}
        busy=true;
        if(foreground){Enable();Note.Text="";}
        try {
            var r=await work();if(closed)return;
            state=r;
            CameraInfo.Text=r.Camera.Summary;FileInfo.Text=r.File.Summary;
            string file=Path.GetFileName(r.FilePath);
            Clip.Text=file.Length==0?"Video file":file;
            Active.Text=r.Program switch {"camera"=>"Camera","file"=>file,_=>"Black"};
            Signal.Text="Engine connected";
            Counters.Text=$"{r.Presented:N0} presented     {r.Late:N0} late     {r.Busy:N0} busy or hidden";
            Adapter.Text=r.Adapter;
            var p=Project.Capture(r);
            if (p!=saved && (p.Camera||p.FilePath!=""||saved!=null)) {
                try {p.Write(Project.Recovery);saved=p;recovery=null;}
                catch(Exception ex){Note.Text="Autosave failed. "+ex.Message;}
            }
        } catch(Exception ex) {
            poll.Stop();client.Dispose();state=null;
            Signal.Text="Offline";Active.Text="Engine disconnected";
            Counters.Text="";Adapter.Text="";Note.Text=ex.Message;
        } finally {busy=false;requests.Release();if(!closed) Enable();}
    }
    private async Task Command(string op,string? argument=null)
    {
        if((op=="file.open"&&state?.Program=="file")||(op=="camera.open"&&state?.Program=="camera")||
           (op=="source.close"&&state?.Program==argument))
            if(!Confirm("This removes the current Program picture. Proceed?"))return;
        await Run(()=>client.Send(op,argument),true);
    }
    private static bool Confirm(string text)=>MessageBox.Show(text,"Tally Studio",
        MessageBoxButton.YesNo,MessageBoxImage.Question,MessageBoxResult.No)==MessageBoxResult.Yes;
    private async void OpenCamera(object s,RoutedEventArgs e)=>await Command("camera.open");
    private async void CloseCamera(object s,RoutedEventArgs e)=>await Command("source.close","camera");
    private async void ShowCamera(object s,RoutedEventArgs e)=>await Command("source.show","camera");
    private async void CloseFile(object s,RoutedEventArgs e)=>await Command("source.close","file");
    private async void ShowFile(object s,RoutedEventArgs e)=>await Command("source.show","file");
    private async void ChooseFile(object s,RoutedEventArgs e)
    {
        var dlg=new OpenFileDialog{Filter="Video|*.mp4;*.mov;*.mkv;*.avi;*.ts;*.webm",CheckFileExists=true};
        if(dlg.ShowDialog(this)!=true)return;
        if(dlg.FileName.Length>3000 || dlg.FileName.Length<4 || dlg.FileName[1]!=':'){
            Note.Text="Choose a video on a local drive.";return;
        }
        await Command("file.open",dlg.FileName);
    }
    private void SaveProject(object s,RoutedEventArgs e)
    {
        var dlg=new SaveFileDialog{Filter="Tally project|*.json",FileName="Studio.json"};
        if(dlg.ShowDialog(this)!=true||state==null)return;
        try { Project.Capture(state).Write(dlg.FileName);Note.Text="Project saved."; }
        catch(Exception ex){Note.Text=ex.Message;}
    }
    private async void Restore(object s,RoutedEventArgs e){if(recovery!=null)await Load(recovery);}
    private async void OpenProject(object s,RoutedEventArgs e)
    {
        var dlg=new OpenFileDialog{Filter="Tally project|*.json",CheckFileExists=true};
        if(dlg.ShowDialog(this)==true)await Load(dlg.FileName);
    }
    private async Task Load(string path)
    {
        Project p;
        try{p=Project.Read(path);}
        catch(Exception ex){Note.Text=ex.Message;return;}
        if(p.FilePath!=""&&!File.Exists(p.FilePath)){Note.Text="The video file could not be found.";return;}
        if(!Confirm($"Replace the current inputs?\nCamera will {(p.Camera?"open":"stay off")}.\nVideo file: {(p.FilePath==""?"None":p.FilePath)}"))return;
        await Run(async ()=>{
            await client.Send("source.close","file");
            var r=await client.Send("source.close","camera");
            if(p.Camera)r=await client.Send("camera.open");
            if(p.FilePath!="")r=await client.Send("file.open",p.FilePath);
            if(p.Program=="black")return r;
            for(int i=0;i<100&&!closed;i++){
                Input src=p.Program=="camera"?r.Camera:r.File;
                if(src.CanShow)return await client.Send("source.show",p.Program);
                if(src.State=="error")break;
                await Task.Delay(100);r=await client.Send();
            }
            Note.Text="Program was left black because the saved input was unavailable.";
            return r;
        },true);
    }
}
